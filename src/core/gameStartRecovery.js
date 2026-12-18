import { SIM_WORKER_UNAVAILABLE_CODE, SIM_WORKER_UNAVAILABLE_TEXT } from './simLaneLaunchWait.js';
import STORAGE_KEYS from '../save/storageKeys.json' with { type: 'json' };

const installed = new WeakMap();

export function matchesLaunchGeneration(payload, currentGeneration) {
  const generation = payload?.continueAdmission ?? payload?.transitionGeneration
    ?? payload?.admissionRunGeneration ?? payload?.generation ?? payload?.transitionToken?.generation;
  return generation == null || currentGeneration == null || generation === currentGeneration;
}

// Remember the player's public launch intent, rather than rebuilding a failed partial world.
// Registered before the save owner so even an immediate load failure has a retry target.
export function installGameStartRecovery(bus, {
  retryPreparedRun, retryStartingWorker, currentGeneration, workerRestart, guard, workerContinue, failRestore, flightCheckpoint,
} = {}) {
  installed.get(bus)?.();
  let intent = null;
  let failure = null;
  let enteredFlight = false;
  let laneFailure = null;
  function retryWorker() {
    if (enteredFlight || !retryStartingWorker?.()) return false;
    laneFailure = null;
    return true;
  }
  // A payload that cannot be cloned must not throw inside the bus listener — the retry
  // would die with the exception and the failure latch would stay set forever.
  const cloneIntent = (payload) => {
    try { return structuredClone(payload); } catch (_) { return payload; }
  };
  const remember = (event) => (payload = {}) => {
    intent = { event, payload: cloneIntent(payload) };
    failure = null;
    enteredFlight = false;
    // A worker can die before the title hands over its queued press.
    if (laneFailure) queueMicrotask(reportLaneFailure);
  };
  function reportLaneFailure() {
    if (!intent || failure || !laneFailure) return;
    bus.emit('game:startFailed', {
      code: SIM_WORKER_UNAVAILABLE_CODE, stage: laneFailure.site || 'sim-worker-ready',
      error: laneFailure.error, retryable: true, transitionGeneration: currentGeneration?.(),
      text: enteredFlight ? 'The flight simulation stopped. Retry to reconnect or return to the menu.'
        : SIM_WORKER_UNAVAILABLE_TEXT,
    });
  }
  const unsubs = [
    bus.on('game:new', remember('game:new')),
    bus.on('game:load', remember('game:load')),
    bus.on('ui:loadingHidden', payload => {
      if (payload?.mode === 'flight') enteredFlight = true;
    }),
    bus.on('sim:laneFailed', (payload) => {
      laneFailure = payload ?? {};
      reportLaneFailure();
    }),
    bus.on('save:error', payload => {
      if (payload?.continueAdmission == null || failure || laneFailure) return;
      const token = workerContinue?.take(payload);
      if (token) failRestore(payload, token);
    }),
    bus.on('game:startFailed', (payload) => {
      if (!intent || failure || !matchesLaunchGeneration(payload, currentGeneration?.())) return;
      failure = payload ?? {};
      if (laneFailure) guard?.begin('failed-lane');
      else guard?.cancelPendingLaunch();
    }),
    bus.on('game:retryStart', (request) => {
      // The loading card also offers Retry before the starting deadline.
      if (request?.source === 'worker-wait' && intent && !failure) {
        failure = { code: SIM_WORKER_UNAVAILABLE_CODE, stage: 'sim-worker-ready' };
      }
      if (!failure || !intent || (failure.code === SIM_WORKER_UNAVAILABLE_CODE && failure.retryable === false)) return;
      const failed = failure;
      failure = null;
      // Before ready there is no world to restore. Replay the press on the
      // new channel only after its sink and launch wait are installed.
      if (laneFailure || failed.code === SIM_WORKER_UNAVAILABLE_CODE) {
        guard?.cancelPendingLaunch();
        // Only replacement failure should trigger the tab restart. Keep
        // replay of the stored launch outside the catch.
        let replaced = false;
        let replacementError = failed.error;
        try { replaced = retryWorker(); }
        catch (error) { replacementError = error; }
        if (replaced) {
          bus.emit(intent.event, cloneIntent(intent.payload));
          return;
        }
        const retry = intent;
        const unavailable = (error = replacementError) => {
          if (intent !== retry) return;
          bus.emit('game:startFailed', {
            ...failed, error,
            code: SIM_WORKER_UNAVAILABLE_CODE, retryable: false,
            text: 'SpaceFace could not restart this flight. Go back to the menu and launch again.',
          });
        };
        if (!workerRestart) return unavailable();
        const checkpoint = (enteredFlight && flightCheckpoint?.()) || (retry.event === 'game:new'
          ? { newGame: retry.payload } : { load: retry.payload });
        if (!workerRestart.restart(checkpoint, unavailable)) unavailable();
        return;
      }
      if (intent.event === 'game:new' && retryPreparedRun?.() === true) return;
      bus.emit(intent.event, cloneIntent(intent.payload));
    }),
    bus.on('game:exitToMenu', () => {
      intent = failure = null;
      workerRestart?.cancelReload?.();
      if (laneFailure) workerRestart?.backToMenu?.();
      else if (workerRestart?.pending) workerRestart.clear();
    }),
  ];
  const dispose = () => {
    if (installed.get(bus) !== dispose) return;
    installed.delete(bus);
    for (const unsub of unsubs) unsub();
    intent = failure = null;
  };
  dispose.hasIntent = () => intent !== null;
  dispose.retryWorker = retryWorker;
  installed.set(bus, dispose);
  return dispose;
}

const WORKER_RESTART_KEY = STORAGE_KEYS.ephemeralTabKeys.workerRestart;
const WORKER_RESTART_LIMIT = 2;

// The lane, render journal and presenters all belong to one document. Re-enter the normal boot
// and Continue path with a fresh lane. Keep only the retry budget and checkpoint in this tab.
export function createWorkerRestartSession(view) {
  let storage;
  let pending = null;
  let reloading = false;
  let reloadId;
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
      // The preexisting record (budget consumed before this call) and the record
      // this call is about to schedule stay distinct. `pending` is never assigned
      // the scheduled record, so a failed schedule/reload can discard only its own
      // stored text below while the consumed budget survives in memory for this
      // document; Back (cancelReload/clear) is the only path that spends it.
      const previous = pending;
      const attempts = (previous?.attempts ?? 0) + 1;
      if (!storage || attempts > WORKER_RESTART_LIMIT) return false;
      const scheduled = { attempts, checkpoint };
      let scheduledText;
      try {
        scheduledText = JSON.stringify(scheduled);
        storage.setItem(WORKER_RESTART_KEY, scheduledText);
      } catch { return false; }
      // Discard just this scheduling: remove the storage slot only while it still
      // holds this call's exact text. A different record now owned by a newer
      // attempt is neither removed nor overwritten, and an unreadable slot is
      // left alone rather than blindly cleared.
      const discardScheduled = () => {
        try {
          if (storage.getItem(WORKER_RESTART_KEY) === scheduledText) storage.removeItem(WORKER_RESTART_KEY);
        } catch { /* best effort: identity unverifiable, preserve the other record */ }
      };
      reloading = true;
      try {
        // Leave the reconnecting plate a paint before the old document goes away.
        reloadId = view.setTimeout(() => {
          if (!reloading) return;
          try { view.location.reload(); }
          catch (error) {
            reloading = false;
            discardScheduled();
            onReloadError?.(error);
          }
        }, 100);
      } catch {
        // Timer could not be scheduled: undo this call's storage write and let
        // the synchronous false return make the caller report the failure once,
        // exactly like a storage write failure above.
        reloading = false;
        discardScheduled();
        return false;
      }
      return true;
    },
    backToMenu() {
      this.clear();
      // The closed worker cannot service a second launch in this document.
      view.location.reload();
    },
    cancelReload() {
      if (!reloading) return;
      view.clearTimeout?.(reloadId);
      reloading = false;
      this.clear();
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
//
// Every durable slot of the current campaign stays a candidate, so deleting the newest
// save (from the pause menu's save screen) falls back to the newest slot that still
// survives instead of stranding the player at the title. A committed restore starts a
// new campaign's candidate set at the loaded slot; reloading the same slot keeps it.
// The slot named by a game:load press (Continue, Load Game) is held as pending until
// its restore commits, fails or the run exits — a worker death in that window recovers
// the slot the player actually pressed, not the previous campaign's save.
export function trackWorkerRecoverySlot(bus) {
  const candidates = new Map(); // slot -> { stampMs, seq }
  let choice = null;
  let pending = null;
  let seq = 0;
  const clear = () => { candidates.clear(); choice = null; pending = null; };
  const stampMsOf = (value) => {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    const ms = Date.parse(value ?? '');
    return Number.isFinite(ms) ? ms : null;
  };
  const remember = (slot, stampMs) => {
    const known = candidates.get(slot);
    const keptStamp = stampMs !== null && known?.stampMs !== null && known?.stampMs !== undefined
      ? Math.max(stampMs, known.stampMs)
      : (stampMs ?? known?.stampMs ?? null);
    candidates.set(slot, { stampMs: keptStamp, seq: ++seq });
    return keptStamp;
  };
  const newestSurviving = () => {
    let best = null;
    let bestStamp = -Infinity;
    let bestSeq = -1;
    for (const [slot, candidate] of candidates) {
      const stamp = candidate.stampMs ?? -Infinity;
      if (stamp > bestStamp || (stamp === bestStamp && candidate.seq > bestSeq)) {
        best = slot; bestStamp = stamp; bestSeq = candidate.seq;
      }
    }
    return best;
  };
  bus.on('game:new', clear);
  bus.on('game:exitToMenu', clear);
  bus.on('game:load', (payload) => {
    const slot = payload?.slot;
    // 'latest' is an alias the tracker cannot resolve; the menus that press
    // Continue/Load Game always name the concrete slot.
    if (typeof slot === 'string' && slot && slot !== 'latest') pending = slot;
  });
  const campaignSlot = receipt => receipt.campaignId && receipt.fileSlot
    ? receipt.campaignId + ':' + receipt.fileSlot : receipt.slot;
  bus.on('save:restoreCommitted', (receipt) => {
    if (!receipt?.slot) return;
    const slot = campaignSlot(receipt);
    pending = null;
    if (slot !== choice) {
      const stampMs = candidates.get(slot)?.stampMs ?? null;
      candidates.clear();
      candidates.set(slot, { stampMs, seq: ++seq });
    } else {
      remember(slot, candidates.get(slot)?.stampMs ?? null);
    }
    choice = slot;
  });
  bus.on('save:completed', (receipt) => {
    if (!receipt?.slot) return;
    const slot = campaignSlot(receipt);
    const stampMs = stampMsOf(receipt.savedAt);
    const choiceStamp = choice ? (candidates.get(choice)?.stampMs ?? null) : null;
    remember(slot, stampMs);
    // A receipt that settles late for an older capture stays a surviving
    // candidate but never replaces the newer choice.
    if (stampMs !== null && choiceStamp !== null && stampMs < choiceStamp) return;
    choice = slot;
  });
  bus.on('save:error', (receipt) => {
    if (!pending) return;
    // The deferred-restore catch reports the generic 'latest' alias for the
    // load already in flight; a named slot only fails its own pending load.
    if (receipt?.slot === pending || receipt?.slot === 'latest') pending = null;
  });
  bus.on('save:deleted', (receipt) => {
    if (receipt?.allAdventure) return clear();
    if (!receipt?.slot) return;
    candidates.delete(receipt.slot);
    if (pending === receipt.slot) pending = null;
    if (choice === receipt.slot) choice = newestSurviving();
  });
  return () => pending ?? choice;
}
