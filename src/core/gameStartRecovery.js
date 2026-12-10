// Remember the player's public launch intent, rather than rebuilding a failed partial world.
// Registered before the save owner so even an immediate load failure has a retry target.
export function installGameStartRecovery(bus, { retryPreparedRun } = {}) {
  let intent = null;
  let failed = false;
  // A payload that cannot be cloned must not throw inside the bus listener — the retry
  // would die with the exception and the failure latch would stay set forever.
  const cloneIntent = (payload) => {
    try { return structuredClone(payload); } catch (_) { return payload; }
  };
  const remember = (event) => (payload = {}) => {
    intent = { event, payload: cloneIntent(payload) };
    failed = false;
  };
  const unsubs = [
    bus.on('game:new', remember('game:new')),
    bus.on('game:load', remember('game:load')),
    bus.on('game:startFailed', () => { failed = true; }),
    bus.on('game:retryStart', () => {
      if (!failed || !intent) return;
      failed = false;
      if (intent.event === 'game:new' && retryPreparedRun?.() === true) return;
      bus.emit(intent.event, cloneIntent(intent.payload));
    }),
    bus.on('game:exitToMenu', () => { intent = null; failed = false; }),
  ];
  return () => { for (const unsub of unsubs) unsub(); intent = null; failed = false; };
}

const WORKER_RESTART_KEY = 'spaceface.worker-restart';
const WORKER_RESTART_LIMIT = 2;

// The lane, render journal and presenters all belong to one document. Re-enter the normal boot
// and Continue path with a fresh lane. Keep only the retry budget and checkpoint in this tab.
export function createWorkerRestartSession(view) {
  let storage;
  let pending = null;
  let reloading = false;
  try {
    storage = view?.sessionStorage;
    const record = JSON.parse(storage?.getItem(WORKER_RESTART_KEY) ?? 'null');
    if (Number.isInteger(record?.attempts) && record.attempts >= 1 && record.attempts <= WORKER_RESTART_LIMIT) {
      pending = record;
    }
  } catch { /* Without tab storage an automatic reload cannot be bounded. */ }

  return {
    get pending() { return pending; },
    get reloading() { return reloading; },
    restart(checkpoint, onReloadError) {
      if (reloading) return true;
      const attempts = (pending?.attempts ?? 0) + 1;
      if (!storage || attempts > WORKER_RESTART_LIMIT) return false;
      try { storage.setItem(WORKER_RESTART_KEY, JSON.stringify({ attempts, checkpoint })); }
      catch { return false; }
      reloading = true;
      // Leave the reconnecting plate a paint before the old document goes away.
      view.setTimeout(() => {
        try { view.location.reload(); }
        catch (error) { reloading = false; onReloadError(error); }
      }, 100);
      return true;
    },
    clear() {
      pending = null;
      try { storage?.removeItem(WORKER_RESTART_KEY); } catch { /* best effort */ }
    },
  };
}

// A previous campaign's autosave must never open when a new pilot or a Swarm run loses its lane.
// Recovery follows the newest durable save — manual (quick/numbered) or autosave alike —
// not merely the slot that was loaded. Completions carry the envelope stamp so a receipt
// that settles late for an older capture never replaces newer progress.
export function trackWorkerRecoverySlot(bus) {
  let slot = null;
  let savedAtMs = null;
  const clear = () => { slot = null; savedAtMs = null; };
  const stampMsOf = (value) => {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    const ms = Date.parse(value ?? '');
    return Number.isFinite(ms) ? ms : null;
  };
  bus.on('game:new', clear);
  bus.on('game:exitToMenu', clear);
  bus.on('save:restoreCommitted', (receipt) => {
    if (!receipt?.slot) return;
    slot = receipt.slot;
    savedAtMs = null;
  });
  bus.on('save:completed', (receipt) => {
    if (!receipt?.slot) return;
    const stampMs = stampMsOf(receipt.savedAt);
    if (stampMs !== null) {
      if (savedAtMs !== null && stampMs < savedAtMs) return;
      savedAtMs = stampMs;
    }
    slot = receipt.slot;
  });
  bus.on('save:deleted', (receipt) => { if (receipt?.slot === slot) clear(); });
  return () => slot;
}
