// The one owner of the simulation worker's birth: spawn, first message and
// spawn clock. main.js starts the worker as its module evaluates, during
// game-graph streaming behind the already-mounted title (the earliest point
// main.js owns; the title chunk itself never spawns), stores the channel on
// ctx, and bootBody hands that same channel to createSimLaneRuntime — one
// spawn site only, never a second Worker from the lane. Tests inject a channelFactory
// (or a fake Worker here) and keep their immediate-init contract; a lane
// built without either reuses the live singleton, else this module's
// browser channel.
//
// Adapted 2026-12-10: the 06a move of the worker URL table to src/core has
// not landed, so the table is still read from src/render/runtimeWorkers.js.
// This module is imported only by main.js and simLaneMain.js (both already
// in the game graph), never by the title chunk, so the title closure is
// unchanged. When 06a lands, only the import below moves.
import { runtimeWorkerUrl } from '../render/runtimeWorkers.js';
import { wallNowMs } from '../core/wallNow.js';

// The worker rehearsal's existing wall budget (rehearseSimWorkload's default
// in scripts/lib/simRehearsal.mjs). The budget clock starts at spawn, so a
// Launch pressed right after spawn waits out what remains of it and
// a Launch after it waits for nothing. The rehearsal itself is unchanged
// inside the worker (it runs during init and ready still gates Launch).
export const SIM_WORKER_PREPARE_BUDGET_MS = 6000;
// Pre-boot queue room for prepare + init + a shutdown that races boot.
export const SIM_WORKER_PRE_BOOT_QUEUE_CAP = 3;

/** Milliseconds of the spawn-time rehearsal budget still owed at `nowMs`. */
export function simWorkerRehearsalRemainingMs({
  spawnedAtMs, nowMs, budgetMs = SIM_WORKER_PREPARE_BUDGET_MS,
} = {}) {
  if (!Number.isFinite(spawnedAtMs) || !Number.isFinite(nowMs)) return 0;
  return Math.max(0, budgetMs - Math.max(0, nowMs - spawnedAtMs));
}

/**
 * Resolve once the spawn-time rehearsal budget has elapsed: a Launch at t=0
 * waits the remaining budget, a Launch after it resolves at once. A missing
 * spawn clock (injected test channels) resolves at once — ready still gates.
 */
export function waitForSimWorkerRehearsalBudget({
  spawnedAtMs,
  nowMs = wallNowMs(),
  budgetMs = SIM_WORKER_PREPARE_BUDGET_MS,
  setTimer = setTimeout,
} = {}) {
  const remaining = simWorkerRehearsalRemainingMs({ spawnedAtMs, nowMs, budgetMs });
  if (remaining <= 0) return Promise.resolve();
  return new Promise((resolve) => { setTimer(resolve, remaining); });
}

// The channel contract simLaneMain consumes. A browser Worker is the default;
// a verification lane (node twin) may inject an adapter with the same surface:
//   post(msg, transfer?) / onMessage(cb) / onError(cb) / terminate()
export function createBrowserChannel({ WorkerImpl, url } = {}) {
  const WorkerCtor = WorkerImpl ?? globalThis.Worker;
  const worker = new WorkerCtor(
    // Retail path resolves workers/wholeSimBrowserWorker.js against the document
    // base (the bundle emits it as a shared-chunk ESM program — same esbuild
    // call as main so vendored deps dedupe); dev keeps the raw-module
    // ./wholeSimBrowserWorker.js sibling.
    url ?? runtimeWorkerUrl('simLane', import.meta.url),
    { type: 'module' },
  );
  const messageHandlers = [];
  const errorHandlers = [];
  const preBootMessages = [];
  let workerBooted = false;
  let workerTerminated = false;
  // The channel is spawned at main module evaluation, but the lane registers
  // its error handler only later, when createSimLaneRuntime runs. Buffer the
  // first error that arrives with no handler registered (a script-load or
  // CSP failure) and replay it to the first registrant instead of dropping
  // it into a 180-second silent ceiling wait. The replay is deferred to a
  // microtask: the lane registers mid-construction, and a synchronous replay
  // would fail the lane before its close() machinery exists (TDZ bindings
  // later in the constructor), leaving a dead lane posting init forever.
  // After construction returns, close() completes, pending init rejects and
  // the channel terminates — boot fails fast.
  let bufferedError = null;
  const notifyError = (error) => {
    if (errorHandlers.length === 0) {
      if (bufferedError === null) bufferedError = error;
      return;
    }
    for (const h of errorHandlers) {
      try { h(error); } catch (_) {}
    }
  };
  // In a shared realm replies never arrive here (the frame drains the reply ring); this
  // carries setup traffic, and every reply only where the realm has no SharedArrayBuffer.
  worker.onmessage = (event) => {
    const msg = event && event.data;
    // The worker posts `boot` only after its onmessage handler is installed.
    // Hold the first messages (prepare, init and a possible close-before-ready
    // shutdown) until that handshake, so module evaluation cannot consume a
    // directive before the worker has a receiver. The normal seq-keyed
    // ready/error contract is unchanged; the caller's startup deadline still
    // bounds this wait.
    if (msg?.kind === 'boot' && !workerBooted) {
      workerBooted = true;
      for (const { msg: queued, transfer } of preBootMessages.splice(0)) {
        try { worker.postMessage(queued, transfer); }
        catch (error) {
          notifyError(error);
          break;
        }
      }
    }
    for (const h of messageHandlers) {
      try { h(msg); } catch (_) { /* handler faults are caller bugs */ }
    }
  };
  worker.onerror = (event) => {
    const error = (event && (event.error || event.message)) || 'worker error';
    if (errorHandlers.length) event?.preventDefault?.();
    notifyError(error);
  };
  // Deserialization failures (a postMessage payload the structured-clone pass
  // could not materialize — e.g. a mis-bound SAB descriptor) arrive here, not
  // on onerror/onmessage. Surface them through the same error path so they
  // quarantine the lane instead of dropping silently.
  worker.onmessageerror = (event) => {
    notifyError(new Error(`worker message deserialization failed: ${(event && event.type) || 'messageerror'}`));
  };
  return {
    post(msg, transfer = []) {
      if (workerTerminated) throw new Error('sim worker channel is terminated');
      if (workerBooted) { worker.postMessage(msg, transfer); return; }
      // Before ready, callers can queue only prepare plus init plus a
      // close-triggered shutdown. Keep this seam bounded and fail through
      // the existing caller error path if that invariant ever changes.
      if (preBootMessages.length >= SIM_WORKER_PRE_BOOT_QUEUE_CAP) throw new Error('sim worker pre-boot message queue is full');
      preBootMessages.push({ msg, transfer });
    },
    onMessage(cb) { messageHandlers.push(cb); },
    onError(cb) {
      errorHandlers.push(cb);
      if (bufferedError !== null && errorHandlers.length === 1) {
        const error = bufferedError;
        bufferedError = null;
        queueMicrotask(() => { try { cb(error); } catch (_) { /* handler faults are caller bugs */ } });
      }
    },
    terminate() {
      workerTerminated = true;
      preBootMessages.length = 0;
      try { worker.terminate(); } catch (_) {}
    },
    raw: worker,
  };
}

let liveSimWorkerChannel = null;

/** The channel startSimWorker spawned this session, or null after terminate. */
export function getSimWorkerChannel() {
  return liveSimWorkerChannel;
}

/**
 * Spawn the simulation worker (once) and return its channel. The first
 * message is `prepare`, sent at spawn while the game graph is still
 * streaming in behind the mounted title; the worker runs its boot
 * rehearsal on it then, so init never waits on the rehearsal. The worker's
 * own `boot` message stays its ready handshake. A second call returns the
 * same channel. terminate() clears the singleton, so a true teardown may
 * spawn afresh.
 *
 * The prepare fields mirror the init payload's rehearsal gate as traced in
 * simLaneMain's initPayload: profile 'production' and bootRehearsal true
 * (the lane's workerClockMode is 'worker-local'). The rehearsal host needs
 * the scenario contract on its init (a browser realm cannot read it off
 * disk), so when a contractPromise is given the prepare posts only once it
 * resolves — still before the init bootBody sends, because bootBody awaits
 * that same promise first. bootBody's init remains the fallback rehearsal
 * path if prepare never posts.
 */
export function startSimWorker({
  channelFactory, WorkerImpl, url, now = wallNowMs,
  profile = 'production', bootRehearsal = true, scenarioContract = null, contractPromise = null,
} = {}) {
  if (liveSimWorkerChannel) return liveSimWorkerChannel;
  const channel = typeof channelFactory === 'function'
    ? channelFactory()
    : createBrowserChannel({ WorkerImpl, url });
  const spawnedAtMs = now();
  liveSimWorkerChannel = channel;
  channel.spawnedAtMs = spawnedAtMs;
  channel.rehearsalRemainingMs = (nowMs = now()) => simWorkerRehearsalRemainingMs({ spawnedAtMs, nowMs });
  channel.waitForRehearsalBudget = (options = {}) => waitForSimWorkerRehearsalBudget({ spawnedAtMs, ...options });
  const terminateChannel = typeof channel.terminate === 'function' ? channel.terminate.bind(channel) : null;
  channel.terminate = () => {
    if (liveSimWorkerChannel === channel) liveSimWorkerChannel = null;
    terminateChannel?.();
  };
  const postPrepare = (contract) => {
    const msg = {
      kind: 'prepare', profile, bootRehearsal,
      scenarioContract: contract?.document ?? scenarioContract ?? null,
    };
    if (contract?.path != null) msg.scenarioContractPath = contract.path;
    if (contract?.sha256 != null) msg.scenarioContractHash = contract.sha256;
    channel.post(msg);
  };
  if (contractPromise && typeof contractPromise.then === 'function') {
    // A late post into a terminated channel is a teardown already decided;
    // a rejected contract fails bootBody at its own await before any init.
    contractPromise.then((contract) => {
      try { postPrepare(contract); } catch (_) { /* channel already gone */ }
    }, () => {});
  } else {
    try {
      postPrepare(null);
    } catch (error) {
      if (liveSimWorkerChannel === channel) liveSimWorkerChannel = null;
      try { terminateChannel?.(); } catch (_) { /* already failing */ }
      throw error;
    }
  }
  return channel;
}
