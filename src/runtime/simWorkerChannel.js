// The one owner of the simulation worker's birth: spawn, first message and
// spawn clock. main.js starts the worker as its module evaluates, during
// game-graph streaming behind the already-mounted title (the earliest point
// main.js owns; the title chunk itself never spawns), stores the channel on
// ctx, and bootBody hands that same channel to createSimLaneRuntime — one
// spawn site only, never a second Worker from the lane. Tests inject a channelFactory
// (or a fake Worker here) and keep their immediate-init contract; a lane
// built without either reuses the live singleton, else this module's
// browser channel.
import { runtimeAssetUrl, runtimeWorkerUrl } from '../core/runtimeWorkerUrls.js';
import { wallNowMs } from '../core/wallNow.js';
import { fetchBootText } from './bootFetch.js';
import { createSharedPoseTable } from '../core/simPoseTable.js';
import { createRenderTable } from '../core/renderTable.js';
import { createSharedGameplayFactChannel } from '../core/simGameplayFactChannel.js';
import { createSimEventRingBuffer } from '../core/simEventRing.js';
import { createLaneSabJournalArena } from '../core/simLaneJournal.js';
import { collectLocalSharedStoreKeys } from '../save/sharedPlayerStore.js';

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

// ---- init at title (fh2 …07) --------------------------------------------------------
// The whole init payload is built here at spawn, while the title is still up:
// the shared tables and the SAB arena are plain allocations, the storage keys
// are a localStorage scan, the census bytes are one fetch, and the 47-A
// contract already rides the prepare kick. None of it needs the game graph
// (registry, systems, renderer) — every import above is a leaf allocation
// module both realms already load. createSimLaneRuntime adopts these parts
// (channel.simInitParts) instead of allocating them at bootBody time, and a
// lane built on a channel without a frame-zero init (injected test channels)
// asks this module to build the same parts and payload on the lane path.
// Settings ride a snapshot taken at spawn; an edit after init reaches the
// worker through the existing title-edit replay (titleEntry) and the lane's
// settings:changed forward, so there is no second settings path.

/** Allocate the shared tables, event ring, SAB arena and pose port init ships. */
export function buildSimInitParts({
  sab = false, extendedFlightTiming = false, withPoseChannel = true,
} = {}) {
  const poseTable = createSharedPoseTable();
  const gameplayFactChannel = createSharedGameplayFactChannel();
  const renderTableDescriptor = createRenderTable({ shared: true });
  const leanRingBuffer = createSimEventRingBuffer({ shared: true });
  const leanRingShared = !!leanRingBuffer && typeof SharedArrayBuffer === 'function'
    && leanRingBuffer instanceof SharedArrayBuffer && globalThis.crossOriginIsolated !== false;
  const poseChannel = withPoseChannel === true && typeof MessageChannel === 'function'
    ? new MessageChannel() : null;
  return {
    poseTable,
    gameplayFactChannel,
    renderTableDescriptor,
    renderTableForWorker: renderTableDescriptor?.shared === true ? renderTableDescriptor : null,
    leanRingBuffer,
    leanRingShared,
    // Render-table/lean diagnostics on the lane read these back off the parts.
    sabArena: sab === true ? createLaneSabJournalArena() : null,
    poseChannel,
    extendedFlightTiming: extendedFlightTiming === true,
  };
}

/** The durable-storage snapshot init seeds the worker's boot reconciliation with. */
export function collectSimInitStorageKeys({ storage = globalThis.localStorage, racingKeys = [] } = {}) {
  let initialSharedStoreKeys = null;
  try { initialSharedStoreKeys = collectLocalSharedStoreKeys(storage); }
  catch (_) { initialSharedStoreKeys = null; }
  const initialRacingStorage = {};
  try {
    for (const key of racingKeys) {
      const value = storage?.getItem?.(key);
      if (typeof value === 'string') initialRacingStorage[key] = value;
    }
  } catch (_) { /* browser storage can be unavailable */ }
  return { initialSharedStoreKeys, initialRacingStorage };
}

function cloneInitSettings(settings) {
  if (!settings || typeof settings !== 'object') return {};
  try { return structuredClone(settings); }
  catch (_) {
    try { return JSON.parse(JSON.stringify(settings)); }
    catch (_) { return { ...settings }; }
  }
}

function simInitSystemProfile() {
  try {
    return typeof globalThis !== 'undefined' && globalThis.location
      ? (new URLSearchParams(globalThis.location.search).get('simProfile') === '1'
        || ((typeof __SPACEFACE_DEV__ === 'undefined' || __SPACEFACE_DEV__) && typeof localStorage !== 'undefined' && localStorage.getItem('sf.simProfile') === '1'))
      : false;
  } catch (_) { return false; }
}

/**
 * Assemble the one init payload from allocated parts plus the spawn-time
 * fields. The field set mirrors the payload simLaneMain used to build at
 * bootBody time; `sab` (the resolved SAB flag, possibly undefined on test
 * lanes) only picks the combat-draw transport label.
 */
export function buildSimInitPayload({
  parts, seq, generation = 0, admissionGeneration = 0,
  profile = 'production', clockMode = 'worker-local', bootRehearsal = true,
  timeScale = 0, timeEffectsSnapshot = null, seed = 1, settings = {},
  initialSharedStoreKeys = null, initialRacingStorage = {},
  domainMirroring = null, viewport = null, shipInputSnapshots = false,
  scenarioContract = null, scenarioContractPath = null, scenarioContractHash = null,
  modelTruthCensusUrl = null, modelTruthCensusBytes = null,
  sab = false, systemProfile = null,
} = {}) {
  const poseTable = parts?.poseTable ?? null;
  return {
    kind: 'init',
    seq,
    generation,
    admissionGeneration,
    profile,
    clockMode,
    bootRehearsal,
    timeScale: Number.isFinite(timeScale) ? timeScale : 0,
    timeEffectsSnapshot: timeEffectsSnapshot ?? null,
    seed: (Number(seed) >>> 0) || 1,
    settings: cloneInitSettings(settings),
    initialSharedStoreKeys,
    initialRacingStorage,
    domainMirroring: domainMirroring ?? null,
    bridgeAll: true,
    shipInputSnapshots: shipInputSnapshots === true,
    tacticalAI: true,
    viewport: viewport ?? {
      w: (typeof window !== 'undefined' && window && Number.isFinite(window.innerWidth)) ? window.innerWidth : 0,
      h: (typeof window !== 'undefined' && window && Number.isFinite(window.innerHeight)) ? window.innerHeight : 0,
    },
    scenarioContract: scenarioContract ?? null,
    scenarioContractPath: scenarioContractPath ?? null,
    scenarioContractHash: scenarioContractHash ?? null,
    modelTruthCensusUrl: modelTruthCensusUrl ?? null,
    modelTruthCensusBytes: modelTruthCensusBytes ?? null,
    sabArena: parts?.sabArena ?? null,
    poseTable,
    gameplayFactChannel: parts?.gameplayFactChannel ?? null,
    ...(parts?.renderTableForWorker ? { renderTable: parts.renderTableForWorker } : {}),
    ...(clockMode === 'worker-local'
      ? { eventRing: parts?.leanRingShared ? parts.leanRingBuffer : { spillOnly: true } } : {}),
    combatDrawTransport: clockMode === 'worker-local'
      ? (poseTable && sab !== false ? 'shared' : 'transfer') : null,
    ...(parts?.poseChannel ? { posePort: parts.poseChannel.port2 } : {}),
    ...(parts?.extendedFlightTiming === true ? { extendedFlightTiming: true } : {}),
    systemProfile: systemProfile ?? simInitSystemProfile(),
  };
}

/** Transfer list for an init payload: the pose port and the census bytes, when present. */
export function simInitTransferList(payload, parts) {
  const transfer = [];
  if (parts?.poseChannel) transfer.push(parts.poseChannel.port2);
  if (payload?.modelTruthCensusBytes) transfer.push(payload.modelTruthCensusBytes);
  return transfer;
}

// The channel contract simLaneMain consumes. A browser Worker is the default;
// a verification lane (node twin) may inject an adapter with the same surface:
//   post(msg, transfer?) / onMessage(cb) / onError(cb) / terminate()
export function createBrowserChannel({ WorkerImpl, url } = {}) {
  const WorkerCtor = WorkerImpl ?? globalThis.Worker;
  const worker = new WorkerCtor(
    // Retail path resolves workers/wholeSimBrowserWorker.js against the document
    // base (the bundle emits it as a shared-chunk ESM program — same esbuild
    // call as main so vendored deps dedupe). Dev uses the raw source URL.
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
  // The same gap for a kind:'error' message (a rehearsal or init exception
  // inside the worker): buffered while no message handler is registered and
  // replayed deferred to the first registrant, so the lane fails at once
  // instead of waiting out the startup ceiling.
  let bufferedErrorMessage = null;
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
    if (msg?.kind === 'error' && messageHandlers.length === 0 && bufferedErrorMessage === null) {
      bufferedErrorMessage = msg;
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
    onMessage(cb) {
      messageHandlers.push(cb);
      if (bufferedErrorMessage !== null && messageHandlers.length === 1) {
        const msg = bufferedErrorMessage;
        bufferedErrorMessage = null;
        queueMicrotask(() => { try { cb(msg); } catch (_) { /* handler faults are caller bugs */ } });
      }
    },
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
  initFields = null, censusUrl = null, censusFetchText = null,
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
  let preparePosted = false;
  const postPrepare = (contract) => {
    const msg = {
      kind: 'prepare', profile, bootRehearsal,
      scenarioContract: contract?.document ?? scenarioContract ?? null,
    };
    if (contract?.path != null) msg.scenarioContractPath = contract.path;
    if (contract?.sha256 != null) msg.scenarioContractHash = contract.sha256;
    channel.post(msg);
    preparePosted = true;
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
  // Init at title: when the caller supplies the spawn-time fields (main.js at
  // module evaluation), allocate the parts now, fetch the census bytes in
  // parallel with the contract, and post init right after prepare. The lane
  // adopts channel.simInitParts and the ready reply for channel.simInitSeq
  // whenever bootBody builds it — possibly long after the worker answered,
  // so a ready that lands before the lane registers is buffered here and
  // replayed to the first registrant (deferred to a microtask, like the
  // buffered-error replay, so the lane's pending-init entry exists by then).
  // The first pre-adoption kind:'error' (a rehearsal or init exception in
  // the worker) rides the same deferred replay, so the lane fails at once
  // instead of the title waiting out the startup ceiling.
  // A census fetch failure posts init without bytes: the worker falls back
  // to its own census download from modelTruthCensusUrl, as before.
  if (initFields && typeof initFields === 'object') {
    const parts = buildSimInitParts({
      sab: initFields.sab === true,
      extendedFlightTiming: initFields.extendedFlightTiming === true,
      withPoseChannel: initFields.withPoseChannel !== false,
    });
    const initSeq = 'sim-init-title';
    channel.simInitParts = parts;
    channel.simInitSeq = initSeq;
    let bufferedReady = null;
    let bufferedStartupError = null;
    let readyReplayed = false;
    let startupErrorReplayed = false;
    let laneAdopted = false;
    if (typeof channel.onMessage === 'function') {
      const registerHandler = channel.onMessage.bind(channel);
      registerHandler((msg) => {
        if (msg?.kind === 'ready' && msg.seq === initSeq && bufferedReady === null) bufferedReady = msg;
        else if (msg?.kind === 'error' && !laneAdopted && bufferedStartupError === null) bufferedStartupError = msg;
      });
      channel.onMessage = (cb) => {
        laneAdopted = true;
        registerHandler(cb);
        if (bufferedStartupError !== null && !startupErrorReplayed) {
          startupErrorReplayed = true;
          const msg = bufferedStartupError;
          bufferedStartupError = null;
          queueMicrotask(() => { try { cb(msg); } catch (_) { /* handler faults are caller bugs */ } });
        }
        if (bufferedReady !== null && !readyReplayed) {
          readyReplayed = true;
          const msg = bufferedReady;
          queueMicrotask(() => { try { cb(msg); } catch (_) { /* handler faults are caller bugs */ } });
        }
      };
      channel.simInitReadyResult = () => bufferedReady;
    }
    const resolvedCensusUrl = censusUrl
      ?? runtimeAssetUrl('src/data/modelTruthCensus.json', import.meta.url);
    const censusPromise = (async () => {
      try {
        const text = censusFetchText
          ? await censusFetchText(resolvedCensusUrl)
          : await fetchBootText(resolvedCensusUrl, { label: 'Model truth census' });
        if (text == null) return null;
        if (text instanceof ArrayBuffer) return text;
        if (ArrayBuffer.isView(text)) return text.buffer.slice(text.byteOffset, text.byteOffset + text.byteLength);
        return new TextEncoder().encode(String(text)).buffer;
      } catch (_) { return null; }
    })();
    const contractForInit = contractPromise && typeof contractPromise.then === 'function'
      ? contractPromise.then((contract) => contract, () => null)
      : Promise.resolve(null);
    Promise.allSettled([contractForInit, censusPromise]).then(([contractSettled, censusSettled]) => {
      if (liveSimWorkerChannel !== channel) return;
      const contract = contractSettled.status === 'fulfilled' ? contractSettled.value : null;
      try {
        if (!preparePosted) postPrepare(contract);
      } catch (_) { return; }
      const censusBytes = censusSettled.status === 'fulfilled' ? censusSettled.value : null;
      const { sab: _sab, extendedFlightTiming: _eft, withPoseChannel: _wpc, ...initFieldValues } = initFields;
      const payload = buildSimInitPayload({
        parts,
        seq: initSeq,
        ...initFieldValues,
        scenarioContract: contract?.document ?? initFields.scenarioContract ?? null,
        scenarioContractPath: contract?.path ?? initFields.scenarioContractPath ?? null,
        scenarioContractHash: contract?.sha256 ?? initFields.scenarioContractHash ?? null,
        modelTruthCensusUrl: resolvedCensusUrl,
        modelTruthCensusBytes: censusBytes,
        sab: initFields.sab,
      });
      channel.simInitPayload = payload;
      try {
        const transfer = simInitTransferList(payload, parts);
        if (transfer.length) channel.post(payload, transfer);
        else channel.post(payload);
      } catch (_) { /* a terminated channel already decided the teardown */ }
    });
  }
  return channel;
}
