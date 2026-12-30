import { SIM_WORKER_UNAVAILABLE_CODE, SIM_WORKER_UNAVAILABLE_TEXT } from './simLaneLaunchWait.js';
import STORAGE_KEYS from '../save/storageKeys.json' with { type: 'json' };

const installed = new WeakMap();

export function launchGenerationOf(payload) {
  return payload?.continueAdmission ?? payload?.transitionGeneration
    ?? payload?.admissionRunGeneration ?? payload?.generation ?? payload?.transitionToken?.generation;
}

export function matchesLaunchGeneration(payload, currentGeneration) {
  const generation = launchGenerationOf(payload);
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
  // A synchronous double-dispatch of the worker-wait Retry (same turn) must
  // launch one replacement, not two; a later genuine press is a fresh attempt.
  let workerWaitRetryPending = false;
  // Arm the same-turn guard and clear it at the microtask checkpoint: a later
  // press in a new turn is a fresh attempt, a second dispatch in this turn is not.
  const armWorkerWaitRetryPending = () => {
    if (workerWaitRetryPending) return;
    workerWaitRetryPending = true;
    queueMicrotask(() => { workerWaitRetryPending = false; });
  };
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
    // A replay is itself a public intent. Never remember its authority for a later retry or reload.
    if (payload?.replayToken != null) {
      const { replayToken, ...options } = payload;
      payload = options;
    }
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
      text: enteredFlight ? 'The flight simulation stopped. Try again or return to the menu.'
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
      const current = currentGeneration?.();
      if (!intent || failure || !matchesLaunchGeneration(payload, current)) return;
      // A late load rejection for a superseded try must not fail a flight that
      // already entered; a real in-flight lane death arrives via laneFailure.
      // Attribution decides which post-entry failures are superseded: a
      // failure stamped with the current claim's generation is this claim's
      // own (a restored frame that never presented after entry) and must arm
      // Retry so the prepared run resumes — resume is not supersede. With no
      // generation authority there is nothing to contradict the legacy
      // unstamped verdict, so it stands. Only an unstamped failure under a
      // live authority is unattributable after entry — guarded transitions
      // stamp their own failures, so that shape belongs to an older try.
      if (enteredFlight && !laneFailure && launchGenerationOf(payload) == null
        && current != null) return;
      failure = payload ?? {};
      if (laneFailure) guard?.begin('failed-lane');
      else guard?.cancelPendingLaunch();
    }),
    bus.on('game:retryStart', (request) => {
      const replayToken = request?.replayToken;
      // The loading card also offers Retry before the starting deadline.
      if (request?.source === 'worker-wait' && intent && !failure && !workerWaitRetryPending) {
        failure = { code: SIM_WORKER_UNAVAILABLE_CODE, stage: 'sim-worker-ready' };
        armWorkerWaitRetryPending();
      }
      if (!failure || !intent || (failure.code === SIM_WORKER_UNAVAILABLE_CODE && failure.retryable === false)) return;
      const replay = () => {
        const payload = cloneIntent(intent.payload);
        bus.emit(intent.event, replayToken == null ? payload : { ...payload, replayToken });
      };
      const failed = failure;
      failure = null;
      // A latch-first worker-wait retry consumed a pre-existing failure without
      // synthesising one above; arm the same-turn guard here as well, or the
      // replay's fresh intent lets a second dispatch in this turn synthesise a
      // second failure and launch a second replacement.
      if (request?.source === 'worker-wait') armWorkerWaitRetryPending();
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
          replay();
          return;
        }
        const retry = intent;
        let reported = false;
        const unavailable = (error = replacementError) => {
          // One terminal per retry attempt, however often the fallback reports.
          if (reported || intent !== retry) return;
          reported = true;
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
      if (intent.event === 'game:new' && retryPreparedRun?.(replayToken) === true) return;
      replay();
    }),
    bus.on('game:exitToMenu', () => {
      const hadLaneFailure = laneFailure;
      intent = failure = null;
      // Reset owns the whole attempt: a stale lane death must not report
      // against the next press.
      laneFailure = null;
      enteredFlight = false;
      workerWaitRetryPending = false;
      workerRestart?.cancelReload?.();
      if (hadLaneFailure) workerRestart?.backToMenu?.();
      else if (workerRestart?.pending) workerRestart.clear();
    }),
  ];
  const dispose = () => {
    if (installed.get(bus) !== dispose) return;
    installed.delete(bus);
    for (const unsub of unsubs) unsub();
    intent = failure = null;
    laneFailure = null;
    enteredFlight = false;
    workerWaitRetryPending = false;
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
  // Restarts already spent on a saved Swarm round that came back and is being flown again.
  let spent = null;
  let reloading = false;
  let reloadId;
  // Each scheduled reload owns a sequence token: a queued callback from a
  // cancelled/superseded schedule is a stale continuation, never this attempt.
  let scheduleSeq = 0;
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
      const again = spent != null && spent.savedRound === checkpoint?.savedRound ? spent.attempts : 0;
      const attempts = (previous?.attempts ?? again) + 1;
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
      const seq = ++scheduleSeq;
      try {
        // Leave the reconnecting plate a paint before the old document goes away.
        reloadId = view.setTimeout(() => {
          if (!reloading || seq !== scheduleSeq) return;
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
      this.clear();
    },
    /**
     * The restarted flight is on screen, so this recovery is over. A saved round keeps its count:
     * if it crashes again it uses up the same limit, and getting past it starts a new one.
     */
    landed(savedRound) {
      const attempts = pending?.attempts;
      this.clear();
      if (savedRound != null && attempts) spent = { attempts, savedRound };
    },
    clear() {
      spent = null;
      scheduleSeq += 1;
      reloading = false;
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
