import { createPacePresentation } from '../render/pacePresentation.js';
import { collectCameraWitness } from '../render/cameraWitness.js';
import { beginWorldFrame, getWorldFrame, resetWorldFrame, setWorldClockPublishTarget } from '../render/worldFrame.js';
import { readFrameOriginSeq } from '../render/frameCoordinates.js';
// The worker steps independently. Sample its clock at callback entry, then service replies and draw.
import { ensurePerfRuntime, perfNow } from './perfRuntime.js';
import { ensureFrameTruth, frameTruthRequestedByParam, resolveSimGapSchedule, createSimGapGate } from './frameTruth.js';
import { ensureHitchRecorder } from './hitchRecorder.js';
import { getLatestSnapshotFence } from '../render/snapshotFence.js';
import { opaqueSortStats, opaqueSwitchCounts } from '../render/opaqueStateSort.js';
import { createRuntimeWitness, createInertRuntimeWitness, collectRuntimeWitnessSample } from './runtimeWitness.js';
import { LOOP_FIXED_DT } from './simulationRunner.js';
import { mustRescheduleAfterFrame } from './frameLiveness.js';
import { collectJournalPresentationEntities, collectJournalPresentationEntitiesChunked } from '../world/presentationSources.js';
import { normalizeFrameCap, resolveFrameCap } from './videoSettingsDefaults.js';
import { readWorldRunState, shouldSkipFlightDraw, shouldSkipFullTickSystems } from './presentationFreeze.js';
import { createCommittedCombatPictureHost } from '../runtime/committedCombatFrame.js';
import { PRESENTATION_LISTENER_DRAIN_BUDGET, SECTOR_ENTER_DRAIN_BUDGET, SECTOR_ENTER_LISTENER_BUDGET } from './eventBus.js';
import { syncFocusLossHold } from './focusLossHold.js';
import { subscribeFrameRateLog } from './frameRateLog.js';
import { setFocusPausePlate, worldHoldPlateVisible } from '../render/focusPausePlate.js';
import { advancePresentationHolds, createTimeEffects, readTimeEffectsRequests } from './timeEffects.js';
import { getTitleDwellRunner } from './titleDwellRunner.js';
import { afterPresent, beginPacedFrame, endPacedFrame, idlePacedFrames } from './pacedSlice.js';
import { pumpUiFrame } from '../ui/uiFrameClock.js';
import { loadOwnsFrame } from './loadSession.js';
import { observeInputLifecycle, registerScreenHandler } from './inputCapture.js';

// Consecutive failing frames before the loop calls the picture dead. 30 is half a second at 60 Hz:
// long enough that a single hitch, a context blip or one bad entity cannot trip it, short enough
// that a player who is looking at a frozen world has not been looking at it for long.
const PRESENTATION_STALL_FRAMES = 30;
const GRAPHICS_RECOVERY_TIMEOUT_MS = 60_000;

const _frameCapArgs = { cap: 0, vsync: true, displayHz: 60 };
const _capStepArgs = { cap: 0, displayHz: 60, debt: 0, frameDt: 0 };
const _capStepScratch = { present: true, debt: 0 };
export const LOOP_LIFECYCLE_STATES = Object.freeze({
  FOREGROUND_VISIBLE: 'foreground-visible',
  FOREGROUND_OCCLUDED: 'foreground-occluded',
  HIDDEN_OR_MINIMIZED: 'hidden-or-minimized',
  SYSTEM_SUSPENDED: 'system-suspended',
  RESTORING: 'restoring',
});

function isPresentingState(state) {
  return state === LOOP_LIFECYCLE_STATES.FOREGROUND_VISIBLE
    || state === LOOP_LIFECYCLE_STATES.FOREGROUND_OCCLUDED
    || state === LOOP_LIFECYCLE_STATES.RESTORING;
}

function isShellState(state) {
  return state === LOOP_LIFECYCLE_STATES.FOREGROUND_VISIBLE
    || state === LOOP_LIFECYCLE_STATES.FOREGROUND_OCCLUDED
    || state === LOOP_LIFECYCLE_STATES.HIDDEN_OR_MINIMIZED
    || state === LOOP_LIFECYCLE_STATES.SYSTEM_SUSPENDED;
}

function stepElapsedFrameCapDebtInto({ cap, displayHz, debt, frameDt }, out) {
  const hz = Number(displayHz) > 0 ? Number(displayHz) : 60;
  const limit = Number.isFinite(cap) && cap > 0 ? cap : 0;
  if (limit <= 0 || limit >= hz) {
    out.present = true;
    out.debt = 0;
    return out;
  }
  // Callbacks land on display refreshes, so a due picture can arrive a hair before its
  // nominal interval (a 33.2 ms pair of 60 Hz refreshes is 0.996 of a 30 fps interval).
  // Half a refresh of slack keeps that picture instead of holding the old one a whole
  // extra refresh; the slack is carried back as negative debt, so the long-run rate
  // never exceeds the cap.
  const slack = 0.5 * limit / hz;
  const carried = Number.isFinite(debt) ? Math.max(-slack, debt) : 0;
  const elapsed = Number.isFinite(frameDt) && frameDt > 0 ? frameDt : 0;
  const next = carried + elapsed * limit;
  out.present = next + slack >= 1;
  // A late callback can owe several intervals, but presents once. Retain its phase
  // without replaying missed pictures in a burst when callback throughput recovers.
  out.debt = out.present ? next - Math.floor(next + slack) : next;
  return out;
}

function createCompletedTickRecord() {
  return {
    sequence: 0,
    tick: 0,
    simTime: 0,
    stateDigestMarker: 0,
    inputSequence: 0,
    inputCommandSeq: 0,
    inputWallMs: 0,
    lifecycleGeneration: 0,
    journalStart: 0,
    journalEnd: 0,
  };
}

// One fixed-capacity numeric frame history for diagnostics, owned by the presentation host.
// Rows are written only while at least one diagnostic subscribes (push is a no-op otherwise, so
// a player bundle pays nothing); readers pull from their own cursor via readSince and never
// block the frame — pump() isolates each subscriber in its own guard. No per-frame allocation:
// columns are preallocated Float64Arrays and push reads fields from the caller's reused scratch.
export const FRAME_SAMPLE_RING_CAPACITY = 600;
export const FRAME_SAMPLE_FIELDS = Object.freeze([
  'wallMs', 'rawDtMs', 'frameDtMs', 'callbackMs', 'presented', 'distinct', 'capSkip', 'live',
  'resumed', 'docked', 'steps', 'executedFrames', 'simTimeS', 'tick', 'frameCapSkips',
  'presentMs', 'renderMs', 'renderPrepareMs', 'renderDrawMs', 'renderPostMs', 'uiMs', 'vfxMs',
  'feelMs', 'inputToPhotonMs', 'inputStampMs', 'applyMs', 'simStepP99Ms', 'wakeLateP99Ms',
  'stallMs', 'drawCalls', 'trianglesK', 'heapMB', 'programCount', 'programSwitches',
  'materialSwitches', 'opaqueDraws', 'litMaterials', 'effectMaterials', 'replyAgeMs',
  'workerWorkMs', 'workerStepsMs', 'workerPackMs', 'playoutDelayMs', 'extrapolateMs',
  'bufferDepthPacks', 'playbackRate', 'timeScale', 'poseEpoch', 'presentedTimeS',
  'simGapApplications', 'simGapHeldFrames', 'popIn', 'playerX', 'playerZ', 'playerVX', 'playerVZ',
]);

export function createFrameSampleRing(capacity = FRAME_SAMPLE_RING_CAPACITY) {
  const size = Math.max(1, Math.floor(capacity) || FRAME_SAMPLE_RING_CAPACITY);
  const columns = {};
  for (const field of FRAME_SAMPLE_FIELDS) columns[field] = new Float64Array(size);
  const subscribers = new Set();
  const ring = {
    capacity: size,
    fields: FRAME_SAMPLE_FIELDS,
    columns,
    write: 0,
    count: 0,
    seq: 0,
    // Last-changed provenance strings (references only; updated when the host sample changes).
    poseSourceName: null,
    laneName: null,
    transportName: null,
    sectorName: null,
    get active() { return subscribers.size > 0; },
    subscribe(fn) {
      if (typeof fn !== 'function') return () => {};
      subscribers.add(fn);
      let released = false;
      return () => {
        if (released) return;
        released = true;
        subscribers.delete(fn);
      };
    },
    push(values) {
      if (!subscribers.size || !values) return false;
      const index = this.write;
      for (let i = 0; i < FRAME_SAMPLE_FIELDS.length; i++) {
        const field = FRAME_SAMPLE_FIELDS[i];
        const value = values[field];
        columns[field][index] = Number.isFinite(value) ? value : 0;
      }
      if (typeof values.poseSource === 'string') this.poseSourceName = values.poseSource;
      if (typeof values.lane === 'string') this.laneName = values.lane;
      if (typeof values.transport === 'string') this.transportName = values.transport;
      if (typeof values.sector === 'string') this.sectorName = values.sector;
      this.write = (index + 1) % size;
      if (this.count < size) this.count++;
      this.seq++;
      return true;
    },
    pump() {
      for (const fn of subscribers) {
        try { fn(this); } catch (_) { /* a diagnostic reader must never abort the frame */ }
      }
    },
    readSince(cursor, visit) {
      const from = Number.isFinite(cursor) ? Math.max(0, Math.floor(cursor)) : this.seq;
      const oldest = this.seq - this.count;
      const skipped = Math.max(0, oldest - from);
      for (let seq = Math.max(from, oldest); seq < this.seq; seq++) visit(this, seq % size, seq);
      return { cursor: this.seq, skipped };
    },
    latestIndex() { return this.count ? (this.write - 1 + size) % size : -1; },
  };
  return ring;
}

function teardownMessage(error) {
  if (error instanceof Error && typeof error.message === 'string' && error.message) {
    return error.message;
  }
  return String(error);
}

/**
 * Build the one-shot runtime shutdown transaction used by main.js. Each phase is attempted once in
 * strict ownership order, and failures are returned as scalar receipts so navigation teardown never
 * has to retain or rethrow foreign Error objects.
 */
export function createPresentationRuntimeCloser({
  stopPresentation = null,
  detachProducers = null,
  closeSimulation = null,
  closeJournal = null,
} = {}) {
  let finalReceipt = null;
  let activeReceipt = null;
  let closing = false;
  let stopAttempted = false;
  let detachAttempted = false;
  let presentationStopped = false;
  let producersDetached = false;
  let simulationClosed = false;
  let journalClosed = false;
  const permanentErrors = [];

  return function closePresentationRuntime() {
    if (finalReceipt) return finalReceipt;
    if (closing) return activeReceipt;

    const result = {
      closed: false,
      presentationStopped,
      producersDetached,
      simulationClosed,
      journalClosed,
      errorCount: 0,
      errors: [...permanentErrors],
    };

    // Publish the in-flight receipt before invoking callbacks so a reentrant close observes the
    // same transaction. Only a fully closed receipt is cached permanently; bounded transport
    // phases may need a later retry after an in-flight lease settles.
    activeReceipt = result;
    closing = true;

    function attempt(stage, callback, onSuccess, { persistent = false } = {}) {
      try {
        if (typeof callback === 'function') callback();
        onSuccess();
      } catch (error) {
        const receiptError = Object.freeze({ stage, message: teardownMessage(error) });
        result.errors.push(receiptError);
        if (persistent) permanentErrors.push(receiptError);
      }
    }

    if (!stopAttempted) {
      stopAttempted = true;
      attempt('stopPresentation', stopPresentation, () => {
        presentationStopped = true;
      }, { persistent: true });
    }
    if (!detachAttempted) {
      detachAttempted = true;
      attempt('detachProducers', detachProducers, () => {
        producersDetached = true;
      }, { persistent: true });
    }
    if (!simulationClosed) {
      attempt('closeSimulation', closeSimulation, () => {
        simulationClosed = true;
      });
    }
    if (simulationClosed && !journalClosed) {
      attempt('closeJournal', closeJournal, () => {
        journalClosed = true;
      });
    }

    result.presentationStopped = presentationStopped;
    result.producersDetached = producersDetached;
    result.simulationClosed = simulationClosed;
    result.journalClosed = journalClosed;
    result.errorCount = result.errors.length;
    result.closed = simulationClosed && journalClosed;
    Object.freeze(result.errors);
    Object.freeze(result);
    closing = false;
    if (result.closed) finalReceipt = result;
    return result;
  };
}

/**
 * Start presentation scheduling around one explicit SimulationRunner.
 * Dependencies are injectable so lifecycle policy can be verified without real timers or DOM work.
 */
export function createPresentationRunner(state, registry, simulationRunner, deps = {}) {
  const pacePresentation = createPacePresentation(state);
  if (!simulationRunner || typeof simulationRunner.prepareWithoutAdvance !== 'function') {
    throw new TypeError('PresentationRunner requires a SimulationRunner');
  }
  const requestFrame = deps.frameHost?.requestFrame || deps.requestFrame
    || globalThis.requestAnimationFrame?.bind(globalThis);
  const cancelFrame = deps.frameHost?.cancelFrame || deps.cancelFrame
    || globalThis.cancelAnimationFrame?.bind(globalThis);
  const hasVisibilityTarget = Object.prototype.hasOwnProperty.call(deps, 'visibilityTarget');
  const visibilityTarget = hasVisibilityTarget
    ? deps.visibilityTarget
    : globalThis.document;
  const focusTarget = Object.prototype.hasOwnProperty.call(deps, 'focusTarget')
    ? deps.focusTarget
    : (typeof globalThis.window !== 'undefined' ? globalThis.window : null);
  const lifecyclePort = Object.prototype.hasOwnProperty.call(deps, 'lifecyclePort')
    ? deps.lifecyclePort
    : globalThis.window?.spacefaceLifecycle;
  const nowMs = deps.nowMs
    || (() => (typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now()));
  const onSimulationFailure = typeof deps.onSimulationFailure === 'function'
    ? deps.onSimulationFailure
    : null;
  const onPresentationFailure = typeof deps.onPresentationFailure === 'function'
    ? deps.onPresentationFailure
    : null;
  const measureNow = deps.perfNow || perfNow;
  const presentationJournal = deps.presentationJournal
    || registry?.ctx?.presentationJournal
    || null;
  const bus = registry?.ctx?.bus || null;
  const ui = registry.get?.('ui');
  const audio = registry.get?.('audio');
  if (bus && typeof bus.setEmitSliceBudget === 'function') {
    bus.setEmitSliceBudget('sector:enter', SECTOR_ENTER_LISTENER_BUDGET);
  }
  // The frame pump owns the presentation-tier listener drain — burst-event presentation
  // tails (kill/despawn vfx, toasts, mesh unbinds) slice across frames instead of running
  // inside the emit that fired them.
  if (bus && typeof bus.claimPresentationDrain === 'function') {
    bus.claimPresentationDrain();
  }
  if (state && state.world) state.world.sliceArrival = true;

  if (typeof requestFrame !== 'function') {
    throw new Error('PresentationRunner requires requestAnimationFrame');
  }

  let shellState = LOOP_LIFECYCLE_STATES.FOREGROUND_VISIBLE;
  let shellSequence = -1;
  let documentHidden = visibilityTarget?.visibilityState === 'hidden';

  function requestedState() {
    if (shellState === LOOP_LIFECYCLE_STATES.SYSTEM_SUSPENDED) {
      return LOOP_LIFECYCLE_STATES.SYSTEM_SUSPENDED;
    }
    // Electron publishes real window state. Chromium `document.hidden` can stick true on Windows
    // while that window is still on screen (occlusion, show:false→show, alt-tab return). Trusting
    // the stuck flag used to cancel rAF forever: 3D and movement died, HTML HUD/pause stayed live.
    if (shellSequence > 0) {
      if (shellState === LOOP_LIFECYCLE_STATES.HIDDEN_OR_MINIMIZED) {
        return LOOP_LIFECYCLE_STATES.HIDDEN_OR_MINIMIZED;
      }
      return shellState === LOOP_LIFECYCLE_STATES.FOREGROUND_OCCLUDED
        ? LOOP_LIFECYCLE_STATES.FOREGROUND_OCCLUDED
        : LOOP_LIFECYCLE_STATES.FOREGROUND_VISIBLE;
    }
    if (documentHidden || shellState === LOOP_LIFECYCLE_STATES.HIDDEN_OR_MINIMIZED) {
      return LOOP_LIFECYCLE_STATES.HIDDEN_OR_MINIMIZED;
    }
    return shellState === LOOP_LIFECYCLE_STATES.FOREGROUND_OCCLUDED
      ? LOOP_LIFECYCLE_STATES.FOREGROUND_OCCLUDED
      : LOOP_LIFECYCLE_STATES.FOREGROUND_VISIBLE;
  }

  let destroyed = false;
  let contextOutageStartedAt = null;
  let transportClosed = false;
  let frameHandle = null;
  let last = nowMs();
  const frameHistory = { ticks: [], count: 0 };
  const frameInput = { history: frameHistory, carry: false };
  resetWorldFrame();
  let lifecycleState = requestedState();
  let restoreTarget = LOOP_LIFECYCLE_STATES.FOREGROUND_VISIBLE;
  let suspended = !isPresentingState(lifecycleState);
  // Sliced emits exist to bound work inside a presented frame — while nothing is
  // presenting (boot, loading, hidden) that bound only delays listener work past
  // its window. Suspension makes emits deliver inline and flushes any parked
  // tail at the transition; the first call covers a runner minted mid-suspension.
  const syncEmitSliceSuspension = () => {
    if (bus && typeof bus.setEmitSliceSuspended === 'function') {
      bus.setEmitSliceSuspended(suspended);
    }
  };
  syncEmitSliceSuspension();
  let unsubscribeLifecycle = null;
  let unsubscribeInputLifecycle = null;
  let lifecycleGeneration = 0;
  const lineMarkHud = registry.get?.('masslineHud');
  let lineMarkRender = null;
  let submittedLineMark = null;
  let submittedLineMarkLifecycle = -1;
  let submittedLineMarkAdmission = -1;
  attachLineMarkReader();
  let hasCompletedTick = false;
  // P7 input-to-photon: highest input-command sequence a presented frame has reflected so far.
  let lastPhotonInputSeq = 0;
  let hasPendingJournal = false;
  let pendingJournalStart = 0;
  let pendingJournalEnd = 0;
  let pendingJournalFullRebuild = false;
  let pendingJournalRebuildGeneration = 0;
  let postRestoreFramePending = false;
  let lastPresentedMoment = NaN;
  // Per-callback facts the frame-sample tail push reads (declared at runner scope because the
  // finally tail cannot see try-block locals): this callback presented the same simulated
  // moment as the previous present, and the frame cap skipped its present.
  let framePresentSameMoment = false;
  let frameCapSkipped = false;
  let acknowledgedJournalSequence = presentationJournal
    && presentationJournal.getPendingCount?.() > 0
    && presentationJournal.getOldestSequence?.() > 0
    ? presentationJournal.getOldestSequence() - 1
    : (presentationJournal?.getWriteSequence?.() || 0);

  const latestCompletedTick = createCompletedTickRecord();
  const pictureHost = createCommittedCombatPictureHost();
  let pendingPresentationTail = null;
  const presentationFrame = {
    sequence: 0,
    frameDt: 0,
    worldFrame: null,
    // Raw callback timing is retained for diagnostics and hidden-tab re-entry.
    // Presentation intervals, including cap-skipped callbacks, live on worldFrame.
    rawFrameDt: 0,
    worldSubmitted: null,
    committedPicture: null,
    pictureReceipt: null,
    lineAcquisition: null,
    recordPictureSubmitted,
    lifecycleState,
    lifecycleGeneration,
    completedTickCount: 0,
    completedTick: null,
    journal: presentationJournal,
    journalStart: 0,
    journalEnd: 0,
    journalRecordCount: 0,
    journalFullRebuild: false,
    journalRebuildGeneration: 0,
    journalValid: presentationJournal !== null,
  };
  const diagnostics = {
    lifecycleState,
    requestedLifecycleState: lifecycleState,
    restoreTarget: null,
    suspended,
    visibilityState: visibilityTarget?.visibilityState || 'unavailable',
    shellState,
    shellSequence,
    lifecycleGeneration,
    lastLifecycleReason: 'startup',
    requestedFrames: 0,
    executedFrames: 0,
    renderUpdates: 0,
    completedTicksConsumed: 0,
    skippedPresentationTicks: 0,
    suspendCount: 0,
    resumeCount: 0,
    lifecycleTransitionCount: 0,
    staleShellCommandCount: 0,
    duplicateShellCommandCount: 0,
    invalidShellCommandCount: 0,
    nativeFocusInputReleaseCount: 0,
    timestampResetCount: 0,
    restoreFrameCount: 0,
    postRestoreFrameCount: 0,
    lastPostRestoreFrameDt: 0,
    stepsThisFrame: 0,
    maxStepsObserved: 0,
    shedBacklogFrames: 0,
    // E1 gap harness (?simGap=): presented frames whose completed packs were withheld.
    simGapHeldFrames: 0,
    simGapApplications: 0,
    // Presents that showed the same simulated moment as the present before them while time was
    // passing. The pilot reads each one as the ship losing its place; the count must stay zero.
    duplicateMomentPresents: 0,
    // Presented hold accounting: a repeated moment while time passes is a fence/dry-world hold.
    // Wall milliseconds, not frame count, so a 2 s pin is 2000 and can be gated. lastPresentedGapMs
    // is the last present interval; presentedGapsOver100 counts intervals >=100 ms.
    lastPresentedGapMs: 0,
    maxPresentedGapMs: 0,
    presentedGapsOver100: 0,
    heldPresentMs: 0,
    maxHeldPresentMs: 0,
    heldPresentStreakFrames: 0,
    // Completed >=100 ms hold episodes, newest last. A max-delta across a sampling window cannot
    // see a new hold smaller than an earlier max; episodes carry their own wall time.
    heldPresentEpisodes: [],
    presentFirst: 'restore-only',
    lastPresentMs: 0,
    frameCapSkips: 0,
    frameCapDebt: 0,
    lastLeftoverMs: 0,
    journalAvailable: presentationJournal !== null,
    journalRangeMergeCount: 0,
    journalRangeErrorCount: 0,
    journalAcknowledgementCount: 0,
    journalRecordsAcknowledged: 0,
    journalRetainedFrameCount: 0,
    journalRebuildAttemptCount: 0,
    journalRebuildCount: 0,
    journalRebuildFailureCount: 0,
    acknowledgedJournalSequence,
    destroyed: false,
    transportClosed: false,
    stopCount: 0,
    transportCloseAttemptCount: 0,
    transportCloseCount: 0,
    teardownErrorCount: 0,
    lastTeardownErrorStage: null,
    lastTeardownErrorMessage: null,
    lastFrameError: null,
    frameErrorCount: 0,
    simulationFailureNotified: false,
    simulationFailure: null,
    // frameErrorCount is cumulative history: it answers "did this session ever throw".
    // consecutiveFrameErrors is state: it answers "is the canvas dead right now". Those are
    // different questions and one counter cannot carry both, which is why a renderer that threw
    // on every frame for ten minutes used to be indistinguishable from one that hiccupped once.
    consecutiveFrameErrors: 0,
    presentationStalled: false,
    presentationStallCount: 0,
    presentationFailureNotified: false,
    presentationFailure: null,
  };

  const readWitnessSample = (into) => collectRuntimeWitnessSample(state, {
    diagnostics,
    lifecycleState,
    suspended,
    into,
  }, nowMs());
  const witness = (typeof __SPACEFACE_DEV__ === 'undefined' || __SPACEFACE_DEV__) ? createRuntimeWitness({ nowMs, readSample: readWitnessSample,
    readCamera: () => collectCameraWitness(state) }) : createInertRuntimeWitness();
  state.runtimeWitness = witness;
  // One frame recorder: the hitch recorder takes one sample per presented frame (the frame tail
  // below) into the bounded player-report ring and proof. A development build also hands it the
  // frame-truth trace as detail, fed from the frame-sample ring row for that same callback (see
  // createFrameSampleRing), with the overlay (?frameTruth=1 or Ctrl+Alt+F) and the JSON trace
  // export (Ctrl+Alt+J) dispatched through the input owner. A player bundle has no trace (null).
  // The host publishes the ring on state so render-side readers (pose age) consume the same
  // rows. Rows are written only while a diagnostic subscribes.
  const frameSampleRing = createFrameSampleRing();
  state.frameSampleRing = frameSampleRing;
  const frameSampleScratch = {};
  let frameSamplePrevLive = -1;
  let frameSampleLastResetCount = 0;
  let unsubscribeFrameRateLog = null;
  let unsubscribeWitnessRing = null;
  let unsubscribeDiagnosticKeys = null;
  const frameTruth = ensureFrameTruth(state);
  const hitchRecorder = ensureHitchRecorder(state, { frameTruth, bus: deps.bus || null, frameSampleRing });
  // Recovery replaces the runner (and its ring) while the recorder singleton survives: always
  // re-point its dev detail feed at this runner's ring.
  hitchRecorder.setFrameRing?.(frameSampleRing);
  if (frameTruth) {
    // The hotkey export reads the live fence; registering the provider here keeps
    // `trace.fence` populated without importing a render module into frameTruth.
    frameTruth.fenceProvider = getLatestSnapshotFence;
    if (frameTruthRequestedByParam(typeof globalThis.location !== 'undefined'
      ? globalThis.location.search : '')) {
      frameTruth.setOverlayVisible(true);
    }
    // Name the active stall script in the trace so before/after exports self-identify.
    try {
      const search = typeof globalThis.location !== 'undefined'
        ? globalThis.location.search : '';
      const gapParam = new URLSearchParams(search).get('simGap');
      if (gapParam) {
        frameTruth.note = `${frameTruth.note ? `${frameTruth.note} ` : ''}simGap=${gapParam}`;
      }
    } catch (_) { /* note is cosmetic */ }
    // E5 probe: every trace export carries the sim-lane transport state (lane, SAB journal,
    // worker clock) next to crossOriginIsolated/sharedArrayBuffer, so "the SAB lane active"
    // is citable from the same evidence.
    frameTruth.extraProviders.push(() => ({
      simLane: simulationRunner.getDiagnostics ? simulationRunner.getDiagnostics() : null,
    }));
  }
  // E1 diagnostic gap harness: withhold COMPLETED PACKS (not worker steps) for the requested
  // wall time. ?simGap=400 → one 400 ms gap at 2 s; ?simGap=400@2000@5000 repeats.
  let simGapGate = null;
  try {
    const search = typeof globalThis.location !== 'undefined'
      ? globalThis.location.search : '';
    const schedule = resolveSimGapSchedule(search);
    if (schedule) {
      if (schedule.warning) console.warn(`[loop] ${schedule.warning}`);
      if (schedule.ms > 0) {
        simGapGate = createSimGapGate(schedule, nowMs());
        frameTruth?.noteEvent('simGap', { ms: schedule.ms, atMs: schedule.atMs, periodMs: schedule.periodMs });
      }
    }
  } catch (_) { /* the harness is optional */ }
  if ((typeof __SPACEFACE_DEV__ === 'undefined' || __SPACEFACE_DEV__) && typeof globalThis.window !== 'undefined') {
    globalThis.window.__SF_WITNESS__ = witness;
  }
  let previousMotionSample = null;
  let lastMotionHoldReportMs = -Infinity;
  let motionHoldReports = 0;
  // E10: 1 Hz heap-sample gate for the frame-truth recorder (see the frame finally block).
  let frameTruthHeapLastAtMs = 0;
  // E10/E1: scratch for the fence's presented player pose — reused, never allocated per frame.
  const frameTruthPoseScratch = { x: 0, y: 0, z: 0 };
  const frameTruthPoseScratchProxy = { pos: frameTruthPoseScratch, vx: 0, vz: 0 };
  // E10: caller-owned scratch for the fence/lane probes read once per presented frame. The
  // recorder and the playout diagnostics fill these in place; no per-frame object churn.
  const frameTruthLaneScratch = {};
  const frameTruthPlayoutScratch = {};
  const frameTruthPerfScratch = {};
  const frameTruthIngestScratch = {};
  let frameTruthLastGapResets = 0;
  function captureWitness() {
    try {
      const sample = witness.observe(state, {
        diagnostics,
        lifecycleState,
        suspended,
        wallMs: nowMs(),
      });
      if (!sample) return;
      const previous = previousMotionSample;
      previousMotionSample = sample;
      // Observe the existing 1 Hz recorder, not every drawn frame. A coasting
      // body whose authoritative pose holds while the renderer keeps drawing
      // is the reported symptom, including intentional pauses. Record its
      // actual clock owner rather than classifying it as a generic slow frame.
      if (!previous || sample.mode !== 'flight' || previous.mode !== 'flight'
        || sample.suspended || sample.documentHidden || !sample.hasPos || !previous.hasPos
        || sample.speed < 5 || previous.speed < 5
        || sample.executedFrames <= previous.executedFrames
        || !sample.worldSubmissionsObserved || !previous.worldSubmissionsObserved
        || sample.worldSubmittedFrames <= previous.worldSubmittedFrames
        || Math.hypot(sample.posX - previous.posX, sample.posZ - previous.posZ) > 0.05
        || sample.wallMs - previous.wallMs < 900
        || state.ui?.docked || state.ui?.screenStack?.length || state.ui?.agentFeedbackActive === true
        || motionHoldReports >= 8 || sample.wallMs - lastMotionHoldReportMs < 10000) return;
      const sim = simulationRunner.getDiagnostics?.() || {};
      motionHoldReports++;
      lastMotionHoldReportMs = sample.wallMs;
      console.info('[world-motion-hold]', JSON.stringify({
        schema: 'spaceface.worldMotionHold.v1',
        wallMs: sample.wallMs, durationMs: sample.wallMs - previous.wallMs,
        simTime: sample.simTime, previousSimTime: previous.simTime,
        tick: sample.tick, previousTick: previous.tick, speed: sample.speed,
        pos: { x: sample.posX, z: sample.posZ }, clockScale: sample.clockScale,
        shellState, lifecycle: lifecycleState, frames: sample.executedFrames - previous.executedFrames,
        worldSubmissions: sample.worldSubmittedFrames - previous.worldSubmittedFrames,
        pauseRequests: readTimeEffectsRequests(state),
        tether: { active: state.player?.tether?.active === true, targetId: state.player?.tether?.targetId ?? null },
        worker: sim.workerClockLastDiagnostics || null,
        workerLive: sim.workerClockLive || null,
        sabEnvelopeActive: sim.sabEnvelopeActive ?? null,
        workerWork: sim.workerLastReplyWork || null,
        replyCount: sim.replyCount ?? null,
      }));
    } catch (_) { /* witness must never abort the loop */ }
  }

  simulationRunner.setLifecycleGeneration?.(lifecycleGeneration);
  // The flight reveal veil (loadingPresenter) holds the sim at its spawn state until the world is
  // on screen. On the worker lane the clock runs in the worker, so the hold must reach it the
  // moment the veil arms (not at the next rAF, which a slow first draw delays by seconds), and
  // no lifecycle resume may restart the clock while the veil still holds.
  const flightVeilHeld = () => !!(state.render && state.render.loadSession?.veil?.holdsSim === true);
  let veilClockHeld = false;
  let graphicsClockHeld = false;
  let workerClockWanted = false;
  function applyWorkerClock(reason) {
    simulationRunner.setClockActive?.(!destroyed && workerClockWanted && !veilClockHeld && !graphicsClockHeld, reason);
  }
  function syncFlightVeilClock() {
    const held = flightVeilHeld();
    if (held === veilClockHeld) return;
    veilClockHeld = held;
    applyWorkerClock(held ? 'flight-veil' : 'flight-veil-lift');
  }
  function syncGraphicsFlightHold(held) {
    if (destroyed || held === graphicsClockHeld) return;
    graphicsClockHeld = held;
    const reason = held ? 'graphics-context-lost' : 'graphics-context-restored';
    diagnostics.lifecycleGeneration = ++lifecycleGeneration;
    clearSubmittedLineMark();
    simulationRunner.setLifecycleGeneration?.(lifecycleGeneration, { discardFlightInput: true });
    releaseHeldControls(reason);
    last = nowMs();
    applyWorkerClock(reason);
    deps.onGraphicsRecoveryChanged?.(held);
  }
  function bindFlightHoldHooks() {
    const render = state.render;
    if (render) {
      render.onFlightVeilHoldChanged = syncFlightVeilClock;
      render.onGraphicsFlightHoldChanged = syncGraphicsFlightHold;
      syncGraphicsFlightHold(render.contextRecovery?.simPaused === true);
    }
  }
  bindFlightHoldHooks();
  function setWorkerClockActive(active, reason) {
    workerClockWanted = active === true;
    veilClockHeld = flightVeilHeld();
    applyWorkerClock(veilClockHeld ? 'flight-veil' : reason);
  }

  function schedule() {
    if (destroyed || suspended || frameHandle !== null) return;
    frameHandle = requestFrame(frame);
    diagnostics.requestedFrames++;
  }

  function cancelScheduledFrame() {
    if (frameHandle === null) return;
    if (typeof cancelFrame === 'function') cancelFrame(frameHandle);
    frameHandle = null;
  }

  function recordTeardownError(stage, error, errors) {
    diagnostics.teardownErrorCount++;
    diagnostics.lastTeardownErrorStage = stage;
    diagnostics.lastTeardownErrorMessage = teardownMessage(error);
    errors.push(error);
  }

  function stop() {
    if (destroyed) return false;
    destroyed = true;
    pendingPresentationTail = null;
    diagnostics.destroyed = true;
    diagnostics.stopCount++;
    idlePacedFrames();
    if (!suspended) setAudioLifecycle('suspendForLifecycle', 'stop');
    const errors = [];
    try {
      if (lineMarkRender?.getSubmittedLineMark === readSubmittedLineMark) delete lineMarkRender.getSubmittedLineMark;
      lineMarkRender = null;
      clearSubmittedLineMark();
    } catch (error) { recordTeardownError('clearSubmittedLineMark', error, errors); }
    try { setWorkerClockActive(false, 'stop'); }
    catch (error) { recordTeardownError('stopSimulationClock', error, errors); }
    if (state.render?.onGraphicsFlightHoldChanged === syncGraphicsFlightHold) {
      delete state.render.onGraphicsFlightHoldChanged;
    }
    witness.stop();
    try { unsubscribeFrameRateLog?.(); }
    catch (error) { recordTeardownError('unsubscribeFrameRateLog', error, errors); }
    unsubscribeFrameRateLog = null;
    try { unsubscribeWitnessRing?.(); }
    catch (error) { recordTeardownError('unsubscribeWitnessRing', error, errors); }
    unsubscribeWitnessRing = null;
    try { unsubscribeDiagnosticKeys?.(); }
    catch (error) { recordTeardownError('unsubscribeDiagnosticKeys', error, errors); }
    unsubscribeDiagnosticKeys = null;

    const handle = frameHandle;
    frameHandle = null;
    if (handle !== null && typeof cancelFrame === 'function') {
      try {
        cancelFrame(handle);
      } catch (error) {
        recordTeardownError('cancelFrame', error, errors);
      }
    }
    const inputUnsubscribe = unsubscribeInputLifecycle;
    unsubscribeInputLifecycle = null;
    if (inputUnsubscribe) {
      try {
        inputUnsubscribe();
      } catch (error) {
        recordTeardownError('unsubscribeInputLifecycle', error, errors);
      }
    }
    const unsubscribe = unsubscribeLifecycle;
    unsubscribeLifecycle = null;
    if (unsubscribe) {
      try {
        unsubscribe();
      } catch (error) {
        recordTeardownError('unsubscribeLifecycle', error, errors);
      }
    }

    if (errors.length > 0) {
      throw new AggregateError(errors, 'PresentationRunner stop failed');
    }
    return true;
  }

  function close() {
    if (transportClosed) return false;
    diagnostics.transportCloseAttemptCount++;
    const errors = [];
    try {
      stop();
    } catch (error) {
      errors.push(error);
    }
    let simulationClosed = false;
    try {
      simulationRunner.close?.();
      simulationClosed = true;
    } catch (error) {
      recordTeardownError('closeSimulation', error, errors);
    }
    if (simulationClosed) {
      transportClosed = true;
      diagnostics.transportClosed = true;
      diagnostics.transportCloseCount++;
    }
    if (errors.length > 0) {
      throw new AggregateError(errors, 'PresentationRunner close failed');
    }
    return true;
  }

  function worldVisibilityHidden() {
    return lifecycleState === LOOP_LIFECYCLE_STATES.HIDDEN_OR_MINIMIZED
      || lifecycleState === LOOP_LIFECYCLE_STATES.SYSTEM_SUSPENDED;
  }

  function publishWorldOwners() {
    simulationRunner.setWorldRunOwners?.({
      hidden: worldVisibilityHidden(),
      restoring: lifecycleState === LOOP_LIFECYCLE_STATES.RESTORING,
    });
  }

  function recordState(next, reason) {
    if (next !== lifecycleState) diagnostics.lifecycleTransitionCount++;
    lifecycleState = next;
    diagnostics.lifecycleState = next;
    diagnostics.lastLifecycleReason = reason;
    publishWorldOwners();
  }

  function releaseHeldControls(reason) {
    const inputOwner = typeof registry.get === 'function' ? registry.get('input') : null;
    if (!inputOwner || typeof inputOwner.releaseHeldControls !== 'function') return;
    try {
      inputOwner.releaseHeldControls(reason);
    } catch (error) {
      console.error('[loop] failed to release held controls:', error);
    }
  }

  function setAudioLifecycle(method, reason) {
    try {
      audio?.[method]?.(reason);
    } catch (error) {
      console.error(`[loop] failed to ${method} audio:`, error);
    }
  }

  function enterNonPresenting(next, reason) {
    const wasSuspended = suspended;
    suspended = true;
    pendingPresentationTail = null;
    idlePacedFrames();
    setWorkerClockActive(false, reason);
    syncEmitSliceSuspension();
    diagnostics.suspended = true;
    diagnostics.restoreTarget = null;
    diagnostics.stepsThisFrame = 0;
    postRestoreFramePending = false;
    recordState(next, reason);
    cancelScheduledFrame();
    if (!wasSuspended) {
      diagnostics.suspendCount++;
      releaseHeldControls(reason);
      setAudioLifecycle('suspendForLifecycle', reason);
    }
  }

  function enterRestoring(target, reason) {
    restoreTarget = target;
    diagnostics.restoreTarget = target;
    if (lifecycleState === LOOP_LIFECYCLE_STATES.RESTORING) {
      diagnostics.lastLifecycleReason = reason;
      schedule();
      return;
    }

    // A new return from suspension starts a foreground recovery window. Focus and
    // visibility updates during that same restore keep the existing deadline.
    contextOutageStartedAt = null;
    const wasSuspended = suspended;
    // Advance the presentation generation before telling a worker-owned clock to
    // pause. A tick may already be in flight when the lifecycle edge arrives;
    // the pause boundary must carry the new generation so that any reply
    // produced after the edge cannot be mistaken for the pre-restore frame.
    lifecycleGeneration++;
    diagnostics.lifecycleGeneration = lifecycleGeneration;
    clearSubmittedLineMark();
    simulationRunner.setLifecycleGeneration?.(lifecycleGeneration, { discardFlightInput: true });
    setWorkerClockActive(false, reason);
    suspended = false;
    syncEmitSliceSuspension();
    diagnostics.suspended = false;
    recordState(LOOP_LIFECYCLE_STATES.RESTORING, reason);
    if (wasSuspended) diagnostics.resumeCount++;
    frameInput.carry = false;
    last = nowMs();
    diagnostics.timestampResetCount++;
    diagnostics.stepsThisFrame = 0;
    schedule();
  }

  function synchronizeLifecycle(reason) {
    const next = requestedState();
    diagnostics.requestedLifecycleState = next;
    if (!isPresentingState(next)) {
      if (suspended && lifecycleState === next) {
        diagnostics.lastLifecycleReason = reason;
        return;
      }
      enterNonPresenting(next, reason);
      return;
    }

    if (suspended || lifecycleState === LOOP_LIFECYCLE_STATES.RESTORING) {
      enterRestoring(next, reason);
      return;
    }

    diagnostics.restoreTarget = null;
    recordState(next, reason);
    setWorkerClockActive(true, reason);
    schedule();
  }

  function onVisibilityChange() {
    if (destroyed) return;
    diagnostics.visibilityState = visibilityTarget?.visibilityState || 'unavailable';
    documentHidden = diagnostics.visibilityState === 'hidden';
    synchronizeLifecycle('document-visibility');
  }

  // Every focus-loss edge funnels through here so the hold and its plate can
  // never disagree. Ruling (owner, 2026-11-21): a hold that stops the world is
  // always visible — an open screen already says "paused", so the plate only
  // speaks when flight would otherwise freeze silently.
  function applyFocusLossHold(blurred) {
    let outcome = { paused: false, muted: false };
    try { outcome = syncFocusLossHold(state, blurred); } catch (_) { /* the clock owner reports its own errors */ }
    const screenSpeaks = !!(state.ui && Array.isArray(state.ui.screenStack)
      && state.ui.screenStack.length);
    try { setFocusPausePlate(outcome.paused === true && !screenSpeaks); } catch (_) { /* cosmetic */ }
    return outcome;
  }

  function onWindowBlur() {
    if (destroyed) return;
    // Once the desktop shell has reported native focus, DOM focus events are
    // only a fallback: their independent delivery order must not re-pause a
    // window the shell has already confirmed focused.
    if (shellSequence > 0) return;
    applyFocusLossHold(true);
  }

  function onWindowFocus() {
    // Like blur, this fallback may arrive after a newer native focus transition.
    if (shellSequence > 0) return;
    onInputResume();
  }

  function onInputResume() {
    if (destroyed) return;
    if (shellState === LOOP_LIFECYCLE_STATES.SYSTEM_SUSPENDED) return;
    // Browsers can deliver blur without a matching focus on return. Active interaction proves
    // focus even when rAF kept running: otherwise the focus pause freezes the world indefinitely.
    // Clear only that owner's hold; loading, menus and context recovery retain theirs.
    applyFocusLossHold(false);
    if (!suspended) return;
    documentHidden = false;
    diagnostics.visibilityState = 'visible';
    synchronizeLifecycle('input-resume');
  }

  function onShellLifecycle(command) {
    if (destroyed) return;
    if (!command || !isShellState(command.state)
      || !Number.isSafeInteger(command.sequence) || command.sequence <= 0) {
      diagnostics.invalidShellCommandCount++;
      return;
    }
    if (command.sequence < shellSequence) {
      diagnostics.staleShellCommandCount++;
      return;
    }
    if (command.sequence === shellSequence) {
      diagnostics.duplicateShellCommandCount++;
      return;
    }

    const previousShellState = shellState;
    shellSequence = command.sequence;
    shellState = command.state;
    diagnostics.shellSequence = shellSequence;
    diagnostics.shellState = shellState;
    // Native focus can change without a DOM event while menus still get frames.
    ui?.input?.onShellFocus?.(shellState === LOOP_LIFECYCLE_STATES.FOREGROUND_VISIBLE);
    if (command.state === LOOP_LIFECYCLE_STATES.FOREGROUND_VISIBLE
      || command.state === LOOP_LIFECYCLE_STATES.FOREGROUND_OCCLUDED) {
      // The accepted native state owns both focus edges, including a missing
      // DOM blur/focus. Other pause sources retain their independent requests.
      applyFocusLossHold(command.state === LOOP_LIFECYCLE_STATES.FOREGROUND_OCCLUDED);
    }
    // Native Electron focus loss can omit the DOM blur/focus pair, so the input
    // owner's own blur release may never fire — and foreground-occluded still
    // presents, so the suspend boundary never runs either. A key released
    // while the window was unfocused would read held again on resume. The
    // accepted occluded edge is the blur release, once per transition into it;
    // hidden/suspended release at the non-presenting boundary as before, and a
    // re-reported occluded state or a rejected command never reaches this.
    if (command.state === LOOP_LIFECYCLE_STATES.FOREGROUND_OCCLUDED
      && previousShellState !== LOOP_LIFECYCLE_STATES.FOREGROUND_OCCLUDED) {
      diagnostics.nativeFocusInputReleaseCount++;
      releaseHeldControls(typeof command.reason === 'string' && command.reason
        ? command.reason
        : 'shell-focus-loss');
    }
    synchronizeLifecycle(typeof command.reason === 'string' && command.reason
      ? command.reason
      : 'shell');
  }

  function notifySimulationFailure() {
    if (diagnostics.simulationFailureNotified) return;
    const simDiagnostics = simulationRunner.getDiagnostics?.() || null;
    if (!simDiagnostics || simDiagnostics.closed !== true) return;
    const message = typeof simDiagnostics.closeCauseMessage === 'string'
      && simDiagnostics.closeCauseMessage.length > 0
      ? simDiagnostics.closeCauseMessage
      : null;
    if (!message) return;
    diagnostics.simulationFailureNotified = true;
    const failure = Object.freeze({
      message,
      site: typeof simDiagnostics.closeCauseSite === 'string' && simDiagnostics.closeCauseSite
        ? simDiagnostics.closeCauseSite
        : null,
      tick: state.tick,
      simTime: state.simTime,
    });
    diagnostics.simulationFailure = failure;
    try {
      stop();
    } catch (error) {
      console.error('[loop] presentation stop after simulation failure:', error);
    }
    if (onSimulationFailure) {
      try {
        onSimulationFailure(failure);
      } catch (error) {
        console.error('[loop] onSimulationFailure callback failed:', error);
      }
    }
  }

  function notifyPresentationFailure(code, message) {
    if (destroyed || diagnostics.presentationFailureNotified || !onPresentationFailure) return;
    const render = state.render;
    const recovery = render?.contextRecovery;
    // Teardown releases the renderer and its recovery owner before showing the error pane.
    const graphics = recovery ? Object.freeze({
      contextLost: render.contextLost === true,
      awaitingRestoreEvent: recovery.contextEventLost === true,
      awaitingWorldSubmit: recovery.awaitingWorldSubmit ?? null,
      rebuilding: Boolean(recovery.activeRebuild),
      pending: recovery.pending === true,
      losses: recovery.losses ?? 0,
      restoreEvents: state.contextRestoreSeq ?? 0,
      restoreSource: recovery.restoreSource ?? null,
      canvasReplacements: recovery.canvasReplacements ?? 0,
      canvasAllocationAttempts: recovery.canvasAllocationAttempts ?? 0,
      canvasAllocationError: recovery.canvasAllocationError ?? null,
      generation: recovery.generation ?? 0,
      retries: recovery.retryCount ?? 0,
      openingAtLoss: recovery.openingAtLoss ? Object.freeze({ ...recovery.openingAtLoss }) : null,
    }) : null;
    const failure = Object.freeze({
      code, message, tick: state.tick, simTime: state.simTime, graphics,
      headline: 'Graphics interrupted',
      fills: 'The flight picture could not recover safely.',
      detail: 'Restart from the main menu to recover. Progress since your last save may be lost.',
      verbLabel: 'Restart to main menu',
    });
    diagnostics.presentationFailureNotified = true;
    diagnostics.presentationFailure = failure;
    try { stop(); }
    catch (error) { console.error('[loop] presentation stop after graphics failure:', error); }
    try { onPresentationFailure(failure); }
    catch (error) { console.error('[loop] onPresentationFailure callback failed:', error); }
  }

  function checkGraphicsRecovery(now) {
    const render = state.render;
    const recovery = render?.contextRecovery;
    if (recovery?.terminal === true) {
      notifyPresentationFailure('GRAPHICS_RECOVERY_FAILED', recovery.lastError || 'Graphics recovery failed');
      return;
    }
    const waitingForPicture = recovery?.simPaused === true && recovery.awaitingWorldSubmit != null;
    if (render?.contextLost !== true && recovery?.pending !== true && !waitingForPicture) {
      contextOutageStartedAt = null;
      return;
    }
    if (contextOutageStartedAt === null) contextOutageStartedAt = now;
    if (now - contextOutageStartedAt >= GRAPHICS_RECOVERY_TIMEOUT_MS) {
      const message = waitingForPicture ? 'The rebuilt graphics never displayed a flight frame' : 'Graphics recovery timed out';
      notifyPresentationFailure('GRAPHICS_RECOVERY_TIMED_OUT', recovery?.lastError || message);
    }
  }

  function requestJournalRebuild(reason) {
    if (!presentationJournal || typeof presentationJournal.requestRebuild !== 'function') return;
    try { presentationJournal.requestRebuild(reason); } catch (_) { /* derived channel only */ }
  }

  function resetPendingJournal() {
    hasPendingJournal = false;
    pendingJournalStart = acknowledgedJournalSequence;
    pendingJournalEnd = acknowledgedJournalSequence;
    pendingJournalFullRebuild = false;
    pendingJournalRebuildGeneration = 0;
  }

  function mergeJournalRange(start, end) {
    if (!presentationJournal || start === end) return true;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)
      || start < 0 || end < start
      || (typeof presentationJournal.hasRange === 'function'
        && !presentationJournal.hasRange(start, end))) {
      diagnostics.journalRangeErrorCount++;
      requestJournalRebuild('presentation-range-invalid');
      return false;
    }
    if (hasPendingJournal && start > pendingJournalEnd) {
      diagnostics.journalRangeErrorCount++;
      requestJournalRebuild('presentation-range-gap');
      return false;
    }
    if (!hasPendingJournal) {
      pendingJournalStart = start;
      pendingJournalEnd = end;
      hasPendingJournal = true;
    } else {
      pendingJournalStart = Math.min(pendingJournalStart, start);
      pendingJournalEnd = Math.max(pendingJournalEnd, end);
    }
    diagnostics.journalRangeMergeCount++;
    return true;
  }

  // A journal rebuild used to collect + republish every journal row inside one
  // presented frame. Both legs advance bounded work per call: the collect walks the
  // chunked twin on a wall-clock deadline (per-row steps are ~sub-µs, so a fixed row
  // cap would drag the O(entities) consume() fallback across many presents), and
  // rebuildFromSteps publishes rows against the same per-present budget. needsRebuild
  // stays set across the suspension, so the commit below only lands when the stepped
  // generator actually finishes — a mid-suspension journal write invalidates the
  // attempt and the next call re-collects. Consecutive invalidated attempts escalate
  // to one synchronous drain, which no foreign write can interleave mid-flight.
  const JOURNAL_REBUILD_COLLECT_MS = 4;
  const JOURNAL_REBUILD_INVALIDATED_MAX = 3;
  let steppedJournalRebuild = null;
  let journalRebuildInvalidations = 0;

  function commitJournalRebuild() {
    const start = presentationJournal.getLastRebuildStart?.() || 0;
    const end = presentationJournal.getLastRebuildEnd?.() || start;
    simulationRunner.alignJournalCursor?.(end);
    pendingJournalStart = start;
    pendingJournalEnd = end;
    pendingJournalFullRebuild = true;
    pendingJournalRebuildGeneration = presentationJournal.getRebuildGeneration?.() || 0;
    hasPendingJournal = true;
    diagnostics.journalRebuildCount++;
    journalRebuildInvalidations = 0;
    return true;
  }

  function syncJournalRebuildEscalation(tick) {
    const rebuildTick = Number.isSafeInteger(tick) && tick >= 0
      ? tick
      : (Number.isSafeInteger(state.tick) && state.tick >= 0 ? state.tick : 0);
    const entities = collectJournalPresentationEntities(state);
    if (typeof presentationJournal.rebuildFrom !== 'function'
        || presentationJournal.rebuildFrom(entities, rebuildTick) !== true) {
      diagnostics.journalRebuildFailureCount++;
      return false;
    }
    return commitJournalRebuild();
  }

  function rebuildJournalIfNeeded() {
    if (!presentationJournal || typeof presentationJournal.needsRebuild !== 'function') return false;
    if (!steppedJournalRebuild && !presentationJournal.needsRebuild()) return false;
    try {
      if (!steppedJournalRebuild) {
        diagnostics.journalRebuildAttemptCount++;
        presentationJournal.clearSuppressedDestroyIds?.();
        const collectOut = [];
        steppedJournalRebuild = {
          collectIter: collectJournalPresentationEntitiesChunked(state, collectOut),
          collectOut,
          tick: Number.isSafeInteger(state.tick) && state.tick >= 0 ? state.tick : 0,
          publishIter: null,
        };
      }
      const job = steppedJournalRebuild;
      if (!job.publishIter) {
        const collectDeadline = nowMs() + JOURNAL_REBUILD_COLLECT_MS;
        let step = job.collectIter.next();
        while (!step.done && nowMs() < collectDeadline) step = job.collectIter.next();
        if (!step.done) return false;
        // Collect-phase writes are suppressed without flagging the attempt — most
        // classes self-heal (the publish re-reads live pose for members; a write for
        // a non-member trips *-without-spawn after commit), but a suppressed destroy
        // naming a collected id would commit a zombie spawn that never re-writes.
        // Doom on exactly that class instead of any suppression, or every busy
        // collect falls through to the atomic escalation the stepped twin replaced.
        // Only a LIVE collected row collides: the publish loop skips rows whose
        // alive flag flipped before its turn, so a destroy-without-recycle costs
        // the journal nothing — its id simply drops out of the committed set.
        const suppressedDestroys = presentationJournal.getSuppressedDestroyIds?.();
        if (suppressedDestroys && suppressedDestroys.size > 0) {
          const entities = step.value || [];
          const collectedLiveIds = new Set();
          for (const entity of entities) {
            if (entity && Number.isSafeInteger(entity.id) && entity.alive !== false) {
              collectedLiveIds.add(entity.id);
            }
          }
          let doomed = false;
          for (const entityId of suppressedDestroys) {
            if (collectedLiveIds.has(entityId)) { doomed = true; break; }
          }
          if (doomed) {
            const tick = job.tick;
            steppedJournalRebuild = null;
            if (++journalRebuildInvalidations >= JOURNAL_REBUILD_INVALIDATED_MAX) {
              return syncJournalRebuildEscalation(tick);
            }
            return false;
          }
        }
        presentationJournal.clearSuppressedDestroyIds?.();
        const entities = step.value || [];
        if (typeof presentationJournal.rebuildFromSteps !== 'function') {
          if (presentationJournal.rebuildFrom(entities, job.tick) !== true) {
            steppedJournalRebuild = null;
            diagnostics.journalRebuildFailureCount++;
            return false;
          }
        } else {
          // The completed collect doubles as the consume() fallback's world sample
          // while the publish leg is still in flight — populateJournalFrame hands
          // it to the publisher so a tick-consuming present doesn't re-pay the
          // whole-set sync collect against the same GameState.
          job.entities = entities;
          job.publishIter = presentationJournal.rebuildFromSteps(entities, job.tick);
        }
      }
      if (job.publishIter) {
        // publishSpawn is a cheap ring append — debit the same wall-clock window the
        // collect leg uses so most rebuilds commit inside a single present.
        const publishDeadline = nowMs() + JOURNAL_REBUILD_COLLECT_MS;
        let step = job.publishIter.next();
        while (!step.done && nowMs() < publishDeadline) step = job.publishIter.next();
        if (!step.done) return false;
        const result = step.value;
        const tick = job.tick;
        steppedJournalRebuild = null;
        if (result !== true) {
          // 'invalidated' already re-requested the rebuild — needsRebuild still set, so the
          // next present starts a fresh collect. Anything else is a genuine failure the
          // journal also reported via its own requestRebuild.
          if (result === 'invalidated') {
            if (++journalRebuildInvalidations >= JOURNAL_REBUILD_INVALIDATED_MAX) {
              return syncJournalRebuildEscalation(tick);
            }
          } else {
            diagnostics.journalRebuildFailureCount++;
          }
          return false;
        }
      }
      steppedJournalRebuild = null;
      return commitJournalRebuild();
    } catch (_) {
      steppedJournalRebuild = null;
      diagnostics.journalRebuildFailureCount++;
      requestJournalRebuild('presentation-rebuild-error');
      return false;
    }
  }

  function populateJournalFrame() {
    const valid = presentationJournal !== null
      && !(presentationJournal.needsRebuild?.() === true);
    presentationFrame.journalStart = hasPendingJournal
      ? pendingJournalStart
      : acknowledgedJournalSequence;
    presentationFrame.journalEnd = hasPendingJournal
      ? pendingJournalEnd
      : acknowledgedJournalSequence;
    presentationFrame.journalRecordCount = hasPendingJournal
      ? Math.max(0, pendingJournalEnd - pendingJournalStart)
      : 0;
    presentationFrame.journalFullRebuild = pendingJournalFullRebuild;
    presentationFrame.journalRebuildGeneration = pendingJournalRebuildGeneration;
    presentationFrame.journalValid = valid;
    // While a stepped rebuild is mid-publish its completed collect is the
    // canonical live-GameState sample — the publisher's fallback mirrors it
    // instead of re-collecting the whole set inside the presented frame.
    presentationFrame.rebuildCollectedEntities = steppedJournalRebuild
        && steppedJournalRebuild.publishIter
        && Array.isArray(steppedJournalRebuild.entities)
      ? steppedJournalRebuild.entities : null;
    // While the collect leg is still pacing, its accumulating prefix is a
    // strictly-fresher live sample than the fallback's whole-set sync collect.
    // The publisher applies it with retire suppressed — the retire sweep is
    // what makes a partial sample dangerous, and the flag kills it.
    presentationFrame.rebuildCollectPrefix = steppedJournalRebuild
        && !steppedJournalRebuild.publishIter
        && Array.isArray(steppedJournalRebuild.collectOut)
      ? steppedJournalRebuild.collectOut : null;
    // Destroyed-but-uncollected ids hold stale rows through the collect window
    // — the publisher hides them on the prefix feed until the publish retire
    // frees their slots. The journal returns the live set; it clears only on
    // collect completion, when the publish feed stops consulting it anyway.
    presentationFrame.rebuildSuppressedDestroyIds = steppedJournalRebuild
        && !steppedJournalRebuild.publishIter
      ? presentationJournal.getSuppressedDestroyIds?.() : null;
  }

  function acknowledgePresentedJournal() {
    if (!hasPendingJournal || !presentationJournal
      || presentationJournal.needsRebuild?.() === true) return;
    // The publisher's stepped apply may legitimately stop short of the merged
    // range end. Acks must track what was actually applied — discarding the
    // merged end evicts records the pending visit still owes, and the next
    // resume hits a not-retained range that forces a journal rebuild storm.
    const appliedSeq = Number.isSafeInteger(presentationFrame.journalAppliedSequence)
      ? presentationFrame.journalAppliedSequence
      : pendingJournalEnd;
    const ackEnd = Math.max(pendingJournalStart, Math.min(pendingJournalEnd, appliedSeq));
    const recordCount = Math.max(0, ackEnd - pendingJournalStart);
    presentationJournal.discardThrough?.(ackEnd);
    acknowledgedJournalSequence = ackEnd;
    diagnostics.acknowledgedJournalSequence = acknowledgedJournalSequence;
    diagnostics.journalAcknowledgementCount++;
    diagnostics.journalRecordsAcknowledged += recordCount;
    if (ackEnd >= pendingJournalEnd) {
      resetPendingJournal();
    } else {
      // Keep the un-applied tail pending: the next present's merge extends the
      // same window, and the suspended visit continues from its own watermark.
      pendingJournalStart = ackEnd;
    }
  }

  function readSubmittedLineMark() {
    return !destroyed && !suspended && lineMarkRender === state.render
      && submittedLineMarkLifecycle === lifecycleGeneration
      && submittedLineMarkAdmission === (state.render?.admissionRunGeneration ?? 0)
      && currentWorldRun().pictureEligible && !worldHoldPlateVisible() ? submittedLineMark : null;
  }

  function clearSubmittedLineMark() {
    submittedLineMark = null;
    lineMarkHud?.clearSubmittedLineMark?.();
  }

  function attachLineMarkReader() {
    if (typeof lineMarkHud?.paintSubmittedLineMark !== 'function' || lineMarkRender === state.render) return;
    if (lineMarkRender?.getSubmittedLineMark === readSubmittedLineMark) delete lineMarkRender.getSubmittedLineMark;
    lineMarkRender = state.render;
    submittedLineMark = null;
    if (lineMarkRender) lineMarkRender.getSubmittedLineMark = readSubmittedLineMark;
  }

  function recordPictureSubmitted() {
    if (destroyed || suspended || presentationFrame.lifecycleGeneration !== lifecycleGeneration) {
      clearSubmittedLineMark();
      return;
    }
    // onPictureSubmitted can synchronously deliver positional combat sounds.
    try { audio?.captureListener?.(); }
    catch (error) { console.error('[loop] listener capture failed:', error); }
    if (!currentWorldRun().pictureEligible || worldHoldPlateVisible()) {
      clearSubmittedLineMark();
      return;
    }
    const admission = state.render?.admissionRunGeneration ?? 0;
    const packetLane = typeof simulationRunner.readPictureForPresentation === 'function';
    let receipt = null;
    if (packetLane) {
      if (presentationFrame.committedPicture?.admissionGeneration !== admission) {
        clearSubmittedLineMark();
        return;
      }
      const origin = globalThis.performance?.timeOrigin;
      receipt = pictureHost.submit(Number.isFinite(origin) ? origin + measureNow() : Date.now());
      if (!receipt) return;
      presentationFrame.pictureReceipt = receipt;
    }
    if (typeof lineMarkHud?.paintSubmittedLineMark === 'function') {
      attachLineMarkReader();
      const acquisition = packetLane ? presentationFrame.lineAcquisition : state.masslineAcquisition ?? null;
      submittedLineMark = lineMarkHud.paintSubmittedLineMark(state, readSubmittedLineMark(), acquisition);
      submittedLineMarkLifecycle = lifecycleGeneration;
      submittedLineMarkAdmission = admission;
    }
    if (receipt) simulationRunner.onPictureSubmitted?.(receipt);
  }

  function queuePresentationTail(tailMs) {
    const generation = lifecycleGeneration;
    if (pendingPresentationTail?.generation === generation) {
      pendingPresentationTail.tailMs = Math.max(pendingPresentationTail.tailMs, tailMs);
      return;
    }
    const task = { generation, tailMs };
    pendingPresentationTail = task;
    const drain = (deadline = Infinity) => {
      if (pendingPresentationTail !== task) return;
      pendingPresentationTail = null;
      if (destroyed || suspended || lifecycleGeneration !== generation) return;
      const remaining = Math.max(0.1, deadline - measureNow());
      try { bus.drainPresentationTail(PRESENTATION_LISTENER_DRAIN_BUDGET, Math.min(remaining, task.tailMs)); }
      catch (error) { console.error('[loop] presentation listener error:', error); }
    };
    if (deps.scheduleCompatibility) deps.scheduleCompatibility(drain);
    else afterPresent({
      run: drain,
      isCurrent: () => pendingPresentationTail === task && !destroyed && !suspended && lifecycleGeneration === generation,
      maxWaitMs: 48,
    }).catch(error => {
      if (pendingPresentationTail === task) pendingPresentationTail = null;
      console.error('[loop] presentation tail scheduling failed:', error);
    });
  }

  function canSelectCommittedPicture() {
    return typeof simulationRunner.readPictureForPresentation === 'function'
      && currentWorldRun().pictureEligible;
  }

  const worldRunScratch = {};
  function currentWorldRun(operation = false) {
    // The live lane owns the clock, operations and accepted-picture sample.
    // Local runners have no worker, so only the presentation owners apply.
    return simulationRunner.readWorldRun?.() ?? readWorldRunState(state, {
      clockActive: !destroyed && workerClockWanted && !veilClockHeld && !graphicsClockHeld,
      hidden: worldVisibilityHidden(),
      restoring: lifecycleState === LOOP_LIFECYCLE_STATES.RESTORING,
      operation,
      pictureStale: worldHoldPlateVisible(),
    }, worldRunScratch);
  }

  function beginCallback(now, frameDt) {
    // Expire the page's timed holds once per callback, even through cap skips,
    // loading or a refused draw. Deadlines are page-relative, unlike wallNowMs.
    // The simulation keeps ownership of rate easing. An ordinary slow-time
    // request has no impact deadline and leaves manual steering responsive.
    frameInput.deliberateHold = advancePresentationHolds(state, nowMs);
    const history = simulationRunner.readFrameTicks?.(frameHistory) ?? frameHistory;
    const render = state.render;
    const worldRun = currentWorldRun(history.held === true);
    frameInput.frame = diagnostics.executedFrames;
    frameInput.wallNowMs = (globalThis.performance?.timeOrigin ?? 0) + now;
    frameInput.wallDt = frameDt;
    frameInput.history = history;
    frameInput.originEpoch = readFrameOriginSeq(state);
    frameInput.enterSerial = state.world?.enterSerial ?? 0;
    frameInput.lifecycleGeneration = lifecycleGeneration;
    frameInput.admissionGeneration = render?.admissionRunGeneration ?? 0;
    frameInput.worldRun = worldRun;
    setWorldClockPublishTarget(render);
    const record = beginWorldFrame(frameInput);
    simulationRunner.retainFramePair?.(record.bracket);
    frameInput.carry = false;
    return record;
  }

  function presentLastCompletedSnapshot(record, frameDt, restoring, perf, rawFrameDt) {
    // E1 gap harness: while the wall gate is open, completed packs stay in the runner's
    // completed ring and the fence keeps extrapolating. The worker keeps stepping; only
    // presentation consumption is withheld, so the gap is independent of the work budget.
    const simGapHeld = simGapGate ? simGapGate.shouldHold(nowMs()) : false;
    if (simGapHeld) diagnostics.simGapHeldFrames++;
    const selectionGeneration = lifecycleGeneration;
    const packet = !simGapHeld && !restoring && canSelectCommittedPicture()
      ? simulationRunner.readPictureForPresentation() : null;
    const selectedPicture = pictureHost.begin(packet, presentationFrame.sequence + 1, selectionGeneration);
    const lineAcquisition = selectedPicture ? state.masslineAcquisition ?? null : null;
    const completedTickCount = simGapHeld
      ? 0
      : simulationRunner.consumeLatestCompletedTick(latestCompletedTick);
    if (simGapGate && simGapGate.applications > diagnostics.simGapApplications) {
      diagnostics.simGapApplications = simGapGate.applications;
    }
    if (completedTickCount > 0) hasCompletedTick = true;
    diagnostics.completedTicksConsumed += completedTickCount;
    if (completedTickCount > 1) diagnostics.skippedPresentationTicks += completedTickCount - 1;

    const rebuiltJournal = rebuildJournalIfNeeded();
    if (!rebuiltJournal && presentationJournal?.needsRebuild?.() !== true && completedTickCount > 0) {
      // The replacement supersedes a partially applied range and its old cursor.
      if (latestCompletedTick.fullRebuild === true) resetPendingJournal();
      if (mergeJournalRange(latestCompletedTick.journalStart, latestCompletedTick.journalEnd)
        && latestCompletedTick.fullRebuild === true) {
        pendingJournalFullRebuild = true;
        pendingJournalRebuildGeneration = latestCompletedTick.rebuildGeneration || 0;
      }
    }

    const presentedMoment = record.gameT;
    const presentedGapMs = record.wallDt * 1000;
    diagnostics.lastPresentedGapMs = presentedGapMs;
    if (presentedGapMs > diagnostics.maxPresentedGapMs) {
      diagnostics.maxPresentedGapMs = presentedGapMs;
    }
    if (presentedGapMs >= 100) diagnostics.presentedGapsOver100++;
    const sameMoment = !record.cut && record.worldState === 'running' && record.pictureStale !== true
      && record.wallDt > 0 && record.rate > 0
      && presentedMoment === lastPresentedMoment;
    framePresentSameMoment = sameMoment;
    if (sameMoment) {
      diagnostics.duplicateMomentPresents++;
      diagnostics.heldPresentStreakFrames++;
      diagnostics.heldPresentMs += presentedGapMs;
      if (diagnostics.heldPresentMs > diagnostics.maxHeldPresentMs) {
        diagnostics.maxHeldPresentMs = diagnostics.heldPresentMs;
      }
    } else {
      if (diagnostics.heldPresentMs >= 100) {
        if (diagnostics.heldPresentEpisodes.length >= 8) diagnostics.heldPresentEpisodes.shift();
        diagnostics.heldPresentEpisodes.push({
          atMs: measureNow(),
          heldMs: diagnostics.heldPresentMs,
        });
      }
      diagnostics.heldPresentMs = 0;
      diagnostics.heldPresentStreakFrames = 0;
    }
    lastPresentedMoment = presentedMoment;
    presentationFrame.sequence++;
    presentationFrame.worldFrame = record;
    presentationFrame.frameDt = frameDt;
    presentationFrame.rawFrameDt = rawFrameDt;
    presentationFrame.worldSubmitted = null;
    presentationFrame.pictureReceipt = null;
    presentationFrame.journalAppliedSequence = null;
    const selectionCurrent = selectedPicture?.admissionGeneration === (state.render?.admissionRunGeneration ?? 0)
      && selectionGeneration === lifecycleGeneration && canSelectCommittedPicture();
    presentationFrame.committedPicture = selectionCurrent ? selectedPicture
      : pictureHost.begin(null, presentationFrame.sequence, lifecycleGeneration);
    presentationFrame.lineAcquisition = selectionCurrent ? lineAcquisition : null;
    if (state && state.render) {
      // The presented interval is wall time since the last present, not the last rAF callback.
      // At a 30 Hz cap the callback dt is 16.7 ms while the picture cadence is 33.3 ms.
      const presentMs = presentedGapMs;
      state.render.lastPresentDtMs = presentMs;
      // Smoothed cadence of THIS host: heavy-admission gates judge a frame "late" against it, so a
      // steady 50 ms machine still admits models instead of deferring every beat (pop-in).
      if (Number.isFinite(presentMs) && presentMs > 0 && presentMs < 1000) {
        const prior = state.render.presentDtBaselineMs;
        state.render.presentDtBaselineMs = Number.isFinite(prior) ? prior + (presentMs - prior) * 0.05 : presentMs;
      }
    }
    pacePresentation.frame(record.wallDt);
    presentationFrame.lifecycleState = lifecycleState;
    presentationFrame.lifecycleGeneration = lifecycleGeneration;
    // A window packet host may submit while choosing the frame used by the HUD.
    const presentationStart = measureNow();
    simulationRunner.presentPendingWindowProjectiles?.();
    presentationFrame.completedTickCount = completedTickCount;
    presentationFrame.completedTick = hasCompletedTick ? latestCompletedTick : null;
    populateJournalFrame();
    let presentationAccepted = false;
    let presentationMs = 0;
    try {
      presentationAccepted = registry.renderUpdate(presentationFrame) !== false;
    } finally {
      presentationMs = measureNow() - presentationStart;
      diagnostics.lastPresentMs = presentationMs;
      perf.recordPresentationFrame?.(presentationMs);
    }
    const worldSubmitted = presentationAccepted && presentationFrame.worldSubmitted !== false;
    if (worldSubmitted && typeof deps.onPresented === 'function') {
      try { deps.onPresented(); } catch { /* the paint-freshness hook is best-effort */ }
    }
    // The consumed edge can outlive a refused draw. Keep it eligible for the first world submit
    // that actually covers its completed tick, even when no new completion arrives on that rAF.
    if (worldSubmitted && hasCompletedTick
      && latestCompletedTick.inputCommandSeq > lastPhotonInputSeq
      && latestCompletedTick.inputWallMs > 0
      && latestCompletedTick.lifecycleGeneration === lifecycleGeneration
      && currentWorldRun().pictureEligible && !worldHoldPlateVisible()) {
      const packetLane = typeof simulationRunner.readPictureForPresentation === 'function';
      const receipt = presentationFrame.pictureReceipt;
      if (!packetLane || (receipt && receipt.coverageTick >= latestCompletedTick.tick)) {
        perf.recordInputToPhoton?.(Math.max(0, measureNow() - latestCompletedTick.inputWallMs),
          latestCompletedTick.inputWallMs);
        lastPhotonInputSeq = latestCompletedTick.inputCommandSeq;
      }
    }
    diagnostics.renderUpdates++;
    diagnostics.consecutiveFrameErrors = 0;
    if (diagnostics.presentationStalled) {
      diagnostics.presentationStalled = false;
      console.warn('[loop] presentation recovered after '
        + `${diagnostics.presentationStallFrames || 0} frozen frame(s)`);
      diagnostics.presentationStallFrames = 0;
      frame._errs = 0;
    }
    if (presentationJournal?.isClosed?.() === true) resetPendingJournal();
    else if (presentationAccepted) acknowledgePresentedJournal();
    else if (hasPendingJournal) diagnostics.journalRetainedFrameCount++;
    return worldSubmitted;
  }

  // Warm sim steps behind the veil (see advanceSimulation): one per presented frame, at most
  // VEIL_WARM_MAX_STEPS per hold. Reset whenever the hold is re-armed.
  const VEIL_WARM_MAX_STEPS = 8;
  const veilWarm = { count: 0, sawHold: false };
  function shouldTakeVeilWarmStep() {
    if (veilWarm.count >= VEIL_WARM_MAX_STEPS) return false;
    if (shouldSkipFullTickSystems(state)) return false;
    if (!(Number(state.timeScale) > 0)) return false;
    const r = state.render;
    if (!r || !Number.isFinite(r.loadSession?.paint?.firstPlayableFrameAt)) return false;
    return true;
  }

  function advanceSimulation(frameDt, restoring, perf) {
    const simFrameStart = measureNow();
    // The worker schedules itself. Flush controls and sample the latest completed pair.
    // The flight reveal veil (loadingPresenter) also holds the worker clock at its spawn state
    // until the world is on screen.
    const veilHeld = flightVeilHeld();
    if (veilHeld && !veilWarm.sawHold) veilWarm.count = 0;
    veilWarm.sawHold = veilHeld;
    bindFlightHoldHooks();
    syncFlightVeilClock();
    const warmEligible = !restoring && veilHeld && shouldTakeVeilWarmStep();
    // The veil pauses the worker clock (syncFlightVeilClock), so the bounded warm is queued as one
    // explicit worker step per presented frame; rAF still only flushes/presents.
    const workerWarmStep = warmEligible
      && typeof simulationRunner.stepOnce === 'function' && simulationRunner.stepOnce() !== false;
    if (workerWarmStep) {
      // Veil warm steps: one fixed step per presented frame behind the opaque veil (up to
      // VEIL_WARM_MAX_STEPS, ending with the hold) once the first playable frame is on screen, so
      // the cold first step and the first interval ticks of slower systems land behind the veil
      // instead of in the first seconds the player sees. After release, normal catch-up applies.
      veilWarm.count++;
      diagnostics.veilWarmSteps = (diagnostics.veilWarmSteps || 0) + 1;
    }
    const stepResult = !restoring && !veilHeld && !simGapGate && canSelectCommittedPicture()
      ? simulationRunner.prepareWithoutAdvance({ deferPoseProjection: true })
      : simulationRunner.prepareWithoutAdvance();

    if (!restoring && postRestoreFramePending) {
      diagnostics.postRestoreFrameCount++;
      diagnostics.lastPostRestoreFrameDt = frameDt;
      postRestoreFramePending = false;
    }

    diagnostics.stepsThisFrame = stepResult.steps;
    diagnostics.maxStepsObserved = Math.max(diagnostics.maxStepsObserved, stepResult.steps);
    if (stepResult.shedBacklog) diagnostics.shedBacklogFrames++;
    perf.recordSimFrame(measureNow() - simFrameStart);
    const { a, b, alpha } = getWorldFrame().bracket;
    perf.recordLoop(stepResult.steps, stepResult.shedBacklog,
      a === b ? 0 : alpha * LOOP_FIXED_DT, stepResult.shedSteps);
    perf.tier1?.recordStepsThisFrame(stepResult.steps);
  }

  function frame(now) {
    frameHandle = null;
    if (destroyed || suspended || !isPresentingState(lifecycleState)) return;

    beginPacedFrame(1000 / (Number(state.render?.displayHz) || 60));
    diagnostics.executedFrames++;
    const restoring = lifecycleState === LOOP_LIFECYCLE_STATES.RESTORING;
    const callbackStart = measureNow();
    let perf = null;
    let renderedSnapshot = false;
    framePresentSameMoment = false;
    frameCapSkipped = false;
    let completedPresentation = false;
    let programSwitches = null;
    let opaqueSorts = null;
    let opaqueDraws = null;
    let materialSwitches = null;
    let litMaterials = null;
    let effectMaterials = null;
    const frameGeneration = lifecycleGeneration;
    let frameDt = restoring ? 0 : (now - last) / 1000;
    if (!Number.isFinite(frameDt) || frameDt < 0) frameDt = 0;
    // Raw rAF delta before the loop's safety clamp. The frame-truth FPS/hitch summary must
    // read the true interval: a 2.6 s callback clamped to 0.25 s reported 4 fps as 4 fps
    // forever and could never show the hitch that actually happened.
    const rawFrameDt = frameDt;
    if (frameDt > 0.25) frameDt = 0.25;
    last = now;
    // Declared at frame scope so the finally's frame-truth ingest can read the present cost
    // even when the present threw (the value then is the last measured one, or 0).
    let presentationMs = 0;

    try {
      const worldFrame = beginCallback(now, frameDt);
      try { simulationRunner.noteAnimationFrame?.(now); } catch (_) { /* optional */ }
      perf = ensurePerfRuntime(state);
      // Tier-1 counter frame boundary. Presentation-side by construction: this is the rAF callback,
      // not a sim step, so it cannot perturb sim state, ordering or RNG draw counts, and it adds
      // nothing to PRODUCTION_UPDATE_ORDER or the manifest hash (invariants #2 and #3).
      if ((typeof __SPACEFACE_DEV__ === 'undefined' || __SPACEFACE_DEV__)) perf.tier1?.beginFrame();
      // G — one heap sample per frame, at the counter frame boundary. Nondeterministic by
      // construction (GC scheduling is the VM's), so sampleHeap feeds the segregated
      // snapshot().nondeterministic.allocation block and can never enter DETERMINISTIC_FIELDS.
      // performance.memory is Chromium-only: every link in this chain is optional so the absent
      // case is a no-op — a throw here would escape into the rAF loop's catch and be logged
      // every frame (handoff §9 trap 8).
      // The getter is not free in Chromium (it builds a MemoryInfo from V8 heap statistics —
      // ~50–90 µs per frame on the quiet VM profile), and sampleHeap discards the value while
      // Tier-1 counters are off (the production default). Read it only when a capture is live.
      const tier1 = perf.tier1;
      if (tier1 && (typeof tier1.isEnabled !== 'function' || tier1.isEnabled())) {
        tier1.sampleHeap(globalThis.performance?.memory?.usedJSHeapSize);
      }
      const fixedDt = Number.isFinite(simulationRunner.fixedDt)
        ? simulationRunner.fixedDt
        : LOOP_FIXED_DT;
      // The budget is the cadence the loop is actually on: 30 Hz on the integrated profile, an
      // uncapped/60 Hz route otherwise. Backlog and hitch attribution compare against this, never a
      // hardcoded 60 Hz when the player sees 30.
      const liveCap = Number(state.render && state.render.frameCap) || 0;
      const frameBudgetMs = liveCap > 0 ? 1000 / liveCap : fixedDt * 1000;
      perf.beginFrame(
        frameDt,
        callbackStart,
        now,
        frameBudgetMs,
      );

      ui?.sampleInput?.(frameDt);
      if (shouldSkipFullTickSystems(state) && !(Number(state.timeScale) > 0)
        && typeof registry.keepalive === 'function') {
        registry.keepalive(0, frameDt);
      }

      // The callback record is already fixed. Draining a newer reply here may
      // update the mirror but cannot retime this picture.
      let presentationError = null;
      if (!destroyed && !suspended) advanceSimulation(frameDt, restoring, perf);
      // Shell jobs can cancel a load or request its reveal. Run them after controls
      // and before deciding whether this callback can present a world.
      if (!destroyed && !suspended) pumpUiFrame(now);
      // Observe progress independently of the presentation cap.
      try { simulationRunner.heartbeat?.(now); } catch (_) { /* the heartbeat transport owns failures */ }
      const skipPresentation = destroyed || suspended
        || (!restoring && lifecycleState === LOOP_LIFECYCLE_STATES.RESTORING);
      // Keep transporting worker replies and draining sector listeners, but
      // leave completed pictures and journal ranges for the first real frame.
      const covered = !skipPresentation && loadOwnsFrame(state);
      if (covered) {
        presentationFrame.worldSubmitted = false;
        presentationFrame.pictureReceipt = null;
        lastPresentedMoment = NaN;
        state.render.loadSession.serviceFrame(state, registry.get?.('render'), registry.get?.('ui'));
        completedPresentation = true;
      }
      // Player frame-cap (Settings → Video). Sim keeps its own deadlines. Only the GPU present
      // is gated. Fractional debt accrues from elapsed time: a busy 60 Hz display delivering
      // 30 callbacks/s must still present all of them under a 30 fps cap. Counting callbacks
      // at the panel's nominal refresh instead used to halve that overloaded rate again.
      const video = (state && state.settings && state.settings.video) || {};
      const dtMs = frameDt * 1000;
      if (!covered && !restoring && dtMs > 1 && dtMs < 80) {
        const prev = Number(state.render && state.render.displayHzEmaMs) || 16.67;
        const ema = prev * 0.9 + dtMs * 0.1;
        if (!state.render) state.render = {};
        state.render.displayHzEmaMs = ema;
        // Learn the panel's refresh only from a cadence the loop is not itself producing:
        // a saturated machine reports its own throughput — a starved 60 Hz display reading
        // ~31 Hz then clamps a user frameCap (60/45) to the ghost rate. Count a streak of
        // intervals hugging the EMA; any hitch or saturation jitter resets it, so only a
        // genuinely vsync-locked stretch writes displayHz.
        const jitter = Math.abs(dtMs - ema);
        const locked = jitter <= Math.max(0.9, ema * 0.05);
        state.render.displayHzLockedFrames = locked
          ? (state.render.displayHzLockedFrames | 0) + 1
          : 0;
        if (diagnostics.executedFrames > 45 && state.render.displayHzLockedFrames >= 30) {
          const hz = Math.round(1000 / ema);
          if (hz >= 30 && hz <= 360) state.render.displayHz = hz;
        }
      }
      const displayHz = Number(state.render && state.render.displayHz) || 60;
      _frameCapArgs.cap = normalizeFrameCap(video.frameCap);
      _frameCapArgs.vsync = video.vsync !== false;
      _frameCapArgs.displayHz = displayHz;
      const effectiveCap = restoring
        ? 0
        : resolveFrameCap(_frameCapArgs);
      if (state && state.render) state.render.frameCap = effectiveCap;
      let capStep = _capStepScratch;
      if (covered) {
        capStep.present = false;
        capStep.debt = 0;
      } else if (skipPresentation) {
        capStep.present = false;
        capStep.debt = diagnostics.frameCapDebt;
      } else if (diagnostics.executedFrames <= 1) {
        capStep.present = true;
        capStep.debt = 0;
      } else {
        _capStepArgs.cap = effectiveCap;
        _capStepArgs.displayHz = displayHz;
        _capStepArgs.debt = diagnostics.frameCapDebt;
        _capStepArgs.frameDt = frameDt;
        capStep = stepElapsedFrameCapDebtInto(_capStepArgs, _capStepScratch);
      }
      diagnostics.frameCapDebt = capStep.debt;
      const capSkip = !covered && !skipPresentation && !capStep.present;
      frameInput.carry = capSkip;
      frameCapSkipped = capSkip;
      if (capSkip) diagnostics.frameCapSkips++;
      let submittedPacket = false;
      if (!covered && !skipPresentation && !capSkip) {
        const sortsBefore = opaqueSortStats?.sorts;
        const drawsBefore = opaqueSortStats?.draws;
        const switchesBefore = opaqueSwitchCounts.programs;
        const materialSwitchesBefore = opaqueSwitchCounts.materials;
        const litMaterialsBefore = opaqueSortStats?.litMaterials;
        const effectMaterialsBefore = opaqueSortStats?.effectMaterials;
        try {
          const veil = state.render?.loadSession?.veil;
          renderedSnapshot = presentLastCompletedSnapshot(worldFrame, frameDt, restoring, perf, rawFrameDt);
          if (renderedSnapshot && veil?.reveal && veil === state.render?.loadSession?.veil) {
            const restore = state.render.continueAdmission;
            if (!restore || restore.admission !== state.render.admissionRunGeneration
                || restore.submittedFrame === state.render.worldSubmittedFrames) veil.reveal();
          }
          // The two switch counts are kept in every build: the session proof scores them.
          if (renderedSnapshot) {
            programSwitches = opaqueSwitchCounts.programs - switchesBefore;
            materialSwitches = opaqueSwitchCounts.materials - materialSwitchesBefore;
          }
          if (renderedSnapshot && opaqueSortStats) {
            opaqueSorts = opaqueSortStats.sorts - sortsBefore;
            opaqueDraws = opaqueSortStats.draws - drawsBefore;
            litMaterials = opaqueSortStats.litMaterials - litMaterialsBefore;
            effectMaterials = opaqueSortStats.effectMaterials - effectMaterialsBefore;
          }
          presentationMs = diagnostics.lastPresentMs;
          completedPresentation = true;
          // The ten-second frame-rate reader consumes presented rows from the frame-sample
          // ring in the tail below (subscribeFrameRateLog); nothing is sampled here.
        } catch (error) {
          presentationError = error;
          presentationMs = diagnostics.lastPresentMs || 0;
        }
        submittedPacket = presentationFrame.pictureReceipt !== null;
      }

      // Shader submission belongs to renderer setup, outside presentation.
      const remainMs = Math.max(0, frameBudgetMs - (measureNow() - callbackStart));
      diagnostics.lastLeftoverMs = remainMs;
      const sliceBus = registry?.ctx?.bus;
      if (sliceBus && typeof sliceBus.drainEmitSlice === 'function') {
        const sliceMs = remainMs;
        sliceBus.drainEmitSlice(SECTOR_ENTER_DRAIN_BUDGET, Math.min(4, Math.max(0.5, sliceMs)));
      }
      if (sliceBus && typeof sliceBus.drainPresentationTail === 'function') {
        // Fresh measure again (the emit slice spent too): remainMs=0 must not hand the tail
        // an unbounded window — a scaled backlog would drain unbounded inside the frame that
        // already missed budget. The 0.5 ms floor keeps the queue moving at ~1 listener —
        // but a kill clump or sector teardown enqueues ~10+ tails per entity at 1–4 ms each,
        // so a spent frame at the floor trails real choreography for tens of frames. Scale
        // the floor (not the ceiling) with the backlog, bounded at 2 ms: the queue drains
        // ~4x faster while an overrun never spends more than that bounded fraction extra.
        const tailMs = Math.max(0, frameBudgetMs - (measureNow() - callbackStart));
        const tailPending = typeof sliceBus.pendingPresentationCount === 'function'
          ? sliceBus.pendingPresentationCount() : 0;
        const tailFloorMs = Math.min(2, 0.5 + Math.max(0, tailPending - 32) / 64);
        const tailBudgetMs = Math.min(4, Math.max(tailFloorMs, tailMs));
        // Only an explicitly refused submission needs the compatibility
        // drain before retry. Cap skips and covered frames still have a host.
        if (tailPending && (submittedPacket || presentationFrame.worldSubmitted !== false || capSkip || covered)) {
          queuePresentationTail(tailBudgetMs);
        } else if (tailPending && pendingPresentationTail?.generation !== lifecycleGeneration) {
          sliceBus.drainPresentationTail(PRESENTATION_LISTENER_DRAIN_BUDGET, tailBudgetMs);
        }
      }
      if (presentationError) throw presentationError;
    } catch (err) {
      if (hasPendingJournal) diagnostics.journalRetainedFrameCount++;
      // One bad frame must never kill the whole loop; log a bounded number and keep running.
      frame._errs = (frame._errs || 0) + 1;
      diagnostics.frameErrorCount = (diagnostics.frameErrorCount || 0) + 1;
      diagnostics.lastFrameError = err && typeof err.message === 'string' && err.message
        ? err.message.slice(0, 240)
        : String(err).slice(0, 240);
      diagnostics.consecutiveFrameErrors = (diagnostics.consecutiveFrameErrors || 0) + 1;
      diagnostics.presentationStallFrames = diagnostics.consecutiveFrameErrors;
      if (frame._errs <= 20) console.error('[loop] frame error:', err);
      else if (frame._errs === 21) console.error('[loop] further frame errors suppressed');
      // Half a second of consecutive failures at 60 Hz. Below this it is a blip and suppressing the
      // log is right; at or above it the 3D picture is frozen while the HUD keeps animating, and
      // silence is the bug. Report the transition once, loudly, and keep the flag readable so the
      // owner that can actually repair the latch — context restore, presentation scheduling — can
      // see it. Never stop the loop and never skip work to keep the HUD alive: that hides the
      // freeze instead of fixing it.
      if (!diagnostics.presentationStalled
        && diagnostics.consecutiveFrameErrors >= PRESENTATION_STALL_FRAMES) {
        diagnostics.presentationStalled = true;
        diagnostics.presentationStallCount++;
        // D111: a frozen-picture report is only actionable with the frozen moment's evidence
        // attached — the loop diagnostics, the simulation closeCauseSite (null while the sim
        // is merely unschedulable rather than dead), the time-effects request ledger (a
        // 'window-focus-loss' scale-0 hold reads identical to a freeze on a screenshot), and
        // the graphics-context state — so the report discriminates a stopped scheduler, a
        // simulation exception, a native stall and an intentional pause.
        const simDiagnostics = simulationRunner.getDiagnostics?.() || null;
        let timeEffectRequests = null;
        try {
          timeEffectRequests = createTimeEffects(state).describeRequests();
        } catch (_) { timeEffectRequests = null; }
        let glContextLost = null;
        try {
          const gl = state && state.render && state.render.renderer
            && typeof state.render.renderer.getContext === 'function'
            ? state.render.renderer.getContext() : null;
          glContextLost = gl && typeof gl.isContextLost === 'function' ? gl.isContextLost() : null;
        } catch (_) { glContextLost = null; }
        diagnostics.presentationStallEvidence = Object.freeze({
          loop: { ...diagnostics },
          simulation: simDiagnostics,
          closeCauseSite: simDiagnostics && typeof simDiagnostics.closeCauseSite === 'string'
            ? simDiagnostics.closeCauseSite : null,
          timeEffectRequests,
          graphicsContext: {
            glContextLost,
            renderContextLost: state && state.render ? state.render.contextLost === true : null,
            contextRecoveryPending: !!(state && state.render && state.render.contextRecovery
              && state.render.contextRecovery.pending === true),
          },
        });
        console.error('[loop] PRESENTATION STALLED: '
          + `${diagnostics.consecutiveFrameErrors} consecutive frame errors — the 3D canvas is `
          + 'frozen while the loop and HUD keep running. Last error: '
          + `${diagnostics.lastFrameError}`,
          diagnostics.presentationStallEvidence);
      }
      notifySimulationFailure();
      if (diagnostics.presentationStalled) {
        notifyPresentationFailure('PRESENTATION_FAILED', diagnostics.lastFrameError);
      }
    } finally {
      // The displayed frame record is now final. Loading, a cap skip or a
      // refused draw still advances the mix, using the last submitted listener.
      if (!destroyed && !suspended && frameGeneration === lifecycleGeneration) {
        try { audio?.update?.(frameDt, now); }
        catch (error) { console.error('[loop] audio update failed:', error); }
      }
      // The tail must never abort the frame function: a throw past this finally's catch path
      // skips schedule() and dies silently — frameHandle is already null and nothing else
      // reschedules. Keep every tail consumer inside its own guard so schedule() stays
      // unconditional.
      try {
        if (perf && typeof perf.recordFrameCallback === 'function') {
          perf.recordFrameCallback(measureNow() - callbackStart);
        }
        // Presentation-side: the title dwell runner's report() keeps the frame-callback cost it sees.
        getTitleDwellRunner().noteFrameCost(measureNow() - callbackStart);
        // One frame sample, one recorder call. The hitch recorder reads it into the bounded
        // player-report ring and proof; a development build's frame-truth trace is fed from the
        // same sample inside the recorder. Every probe read here already exists and fills
        // caller-owned scratch; a missing one records as 0 and never aborts the loop. Nothing
        // here waits on, flushes or polls another thread or the GPU for recording.
        const paceActive = !currentWorldRun().frameHeld;
        if (!paceActive) hitchRecorder.interruptFlightTiming();
        if (renderedSnapshot || diagnostics.stepsThisFrame > 0) {
          const sampledAt = measureNow();
          const laneSample = simulationRunner.getFrameTruthSample?.(frameTruthLaneScratch) || null;
          const renderInfo = state.render && state.render.diagnostics
            ? state.render.diagnostics.info : null;
          // performance.memory builds a MemoryInfo (~50–90 µs in Chromium) — sample it at 1 Hz,
          // never per frame, and only when the browser exposes it.
          let heapMB = null;
          if (now - frameTruthHeapLastAtMs >= 1000) {
            frameTruthHeapLastAtMs = now;
            const memory = typeof performance !== 'undefined' ? performance.memory : null;
            heapMB = memory && Number.isFinite(memory.usedJSHeapSize)
              ? memory.usedJSHeapSize / 1048576 : null;
          }
          const sample = frameTruthIngestScratch;
          sample.rawFrameDtMs = rawFrameDt * 1000;
          sample.frameWallMs = now;
          sample.framePresented = renderedSnapshot;
          sample.presentationEpoch = frameGeneration;
          sample.paceActive = paceActive;
          sample.callbackMs = measureNow() - callbackStart;
          if (perf && typeof perf.readFrameSample === 'function') {
            perf.readFrameSample(frameTruthPerfScratch);
            sample.renderMs = frameTruthPerfScratch.renderMs;
            // MEASURE-SPLIT-1 fix 3: prepare/draw/post breakdown (sums to
            // renderMs within 0.5 ms). Same reused scratch, zero allocation.
            sample.renderPrepareMs = frameTruthPerfScratch.renderPrepareMs;
            sample.renderDrawMs = frameTruthPerfScratch.renderDrawMs;
            sample.renderPostMs = frameTruthPerfScratch.renderPostMs;
            sample.uiMs = frameTruthPerfScratch.uiMs;
            sample.vfxMs = frameTruthPerfScratch.vfxMs;
            sample.feelMs = frameTruthPerfScratch.feelMs;
            sample.inputToPhotonMs = frameTruthPerfScratch.inputToPhotonMs;
            sample.inputStampMs = frameTruthPerfScratch.inputStampMs;
          }
          sample.steps = diagnostics.stepsThisFrame;
          sample.tick = state.tick;
          sample.applyMs = laneSample ? laneSample.applyMs : null;
          sample.simStepP99Ms = laneSample?.simStepP99Ms ?? null;
          sample.wakeLateP99Ms = laneSample?.wakeLateP99Ms ?? null;
          sample.stallMs = laneSample ? laneSample.stallMs : null;
          sample.drawCalls = renderInfo
            ? (renderInfo.render && Number.isFinite(renderInfo.render.calls)
              ? renderInfo.render.calls : renderInfo.calls)
            : null;
          sample.trianglesK = renderInfo
            ? ((renderInfo.render && Number.isFinite(renderInfo.render.triangles)
              ? renderInfo.render.triangles : renderInfo.triangles) / 1000)
            : null;
          sample.heapMB = heapMB;
          sample.programCount = renderInfo
            ? (Number.isFinite(renderInfo.programs) ? renderInfo.programs
              : (Array.isArray(renderInfo.programs) ? renderInfo.programs.length
                : (renderInfo.memory && Number.isFinite(renderInfo.memory.programs) ? renderInfo.memory.programs : null)))
            : null;
          sample.programSwitches = programSwitches;
          sample.materialSwitches = materialSwitches;
          sample.opaqueDraws = opaqueDraws;
          sample.litMaterials = litMaterials;
          sample.effectMaterials = effectMaterials;
          if (frameTruth) {
            // Development detail only: the trace's playout, presented-pose and provenance
            // columns. A player bundle never reads the fence or builds these.
            const fence = getLatestSnapshotFence();
            const playout = fence && typeof fence.getPlayoutDiagnostics === 'function'
              ? fence.getPlayoutDiagnostics(frameTruthPlayoutScratch) : null;
            if (playout && Number.isFinite(playout.gapResets)
              && playout.gapResets > frameTruthLastGapResets) {
              // E1: a forward-gap re-seat is a presentation discontinuity worth a trace event.
              const resets = playout.gapResets - frameTruthLastGapResets;
              frameTruthLastGapResets = playout.gapResets;
              frameTruth.noteEvent('playoutGapReset', {
                count: resets,
                gapMs: playout.lastGapResetGapMs,
                rawFrameMs: playout.lastGapResetRawElapsedMs,
                simTimeS: playout.lastGapResetSimTimeS,
              });
            }
            const playerRow = state.entities && Number.isSafeInteger(state.playerId)
              ? (state.entities.get(state.playerId) || null) : null;
            // The pose the player SAW is the fence's presented bracket, not the mirrored row
            // (which updates at reply rate). The hold/jump metric must measure the picture.
            let presentedPoseRow = playerRow;
            let poseSource = 'mirrored';
            if (fence && typeof fence.presentedRowPose === 'function' && playerRow) {
              const presented = fence.presentedRowPose(state.playerId, frameTruthPoseScratch);
              if (presented) {
                frameTruthPoseScratchProxy.pos = presented;
                frameTruthPoseScratchProxy.vx = Number.isFinite(playerRow.vx) ? playerRow.vx
                  : (playerRow.vel && Number.isFinite(playerRow.vel.x) ? playerRow.vel.x : 0);
                frameTruthPoseScratchProxy.vz = Number.isFinite(playerRow.vz) ? playerRow.vz
                  : (playerRow.vel && Number.isFinite(playerRow.vel.z) ? playerRow.vel.z : 0);
                presentedPoseRow = frameTruthPoseScratchProxy;
                poseSource = 'presented';
              }
            }
            sample.frameDtMs = frameDt * 1000;
            sample.presentMs = presentationMs;
            sample.simTimeS = state.simTime;
            sample.replyAgeMs = laneSample ? laneSample.replyAgeMs : null;
            sample.workerWorkMs = laneSample ? laneSample.workerWorkMs : null;
            sample.workerStepsMs = laneSample ? laneSample.workerStepsMs : null;
            sample.workerPackMs = laneSample ? laneSample.workerPackMs : null;
            sample.playoutDelayMs = playout ? playout.delayMs : null;
            sample.extrapolateMs = playout ? playout.extrapolateMs : null;
            sample.bufferDepthPacks = playout ? playout.bufferDepthPacks : null;
            sample.playbackRate = playout ? playout.playbackRate : (Number(state.timeScale) || 0);
            sample.timeScale = Number(state.timeScale) || 0;
            sample.poseEpoch = playout ? playout.poseEpoch : null;
            sample.poseSource = poseSource;
            sample.presentedTimeS = playout ? playout.presentedTimeS : null;
            sample.docked = !!(state.ui && state.ui.docked === true);
            sample.simGapApplications = diagnostics.simGapApplications;
            sample.simGapHeldFrames = diagnostics.simGapHeldFrames;
            sample.playerRow = presentedPoseRow;
            sample.popIn = state.render?.drawMisses?.popIn ?? null;
            sample.lane = 'worker';
            sample.transport = simulationRunner.clockOwner;
            sample.mode = state.mode;
            sample.sector = state.world && state.world.currentSectorId != null
              ? String(state.world.currentSectorId) : null;
          }
          hitchRecorder.observeFrame(sample, sampledAt);
          // One numeric history row per sampled callback, only while a diagnostic subscribes:
          // presentation is complete, so readers pump from their own cursors after the push and
          // nothing here waits on them. A missing probe records 0 via the ring push conversion.
          if (frameSampleRing.active) {
            const row = frameSampleScratch;
            const live = state.mode === 'flight' && Number(state.timeScale) > 0
              && !(state.ui && state.ui.docked === true)
              && !(state.render && state.render.loadSession?.veil?.holdsSim === true)
              && !documentHidden && !suspended;
            let resumed = 0;
            if (diagnostics.timestampResetCount !== frameSampleLastResetCount) {
              resumed = 1;
              frameSampleLastResetCount = diagnostics.timestampResetCount;
            }
            if (frameSamplePrevLive === 0 && live) resumed = 1;
            if (frameSamplePrevLive < 0) resumed = 1;
            frameSamplePrevLive = live ? 1 : 0;
            const prow = sample.playerRow || null;
            row.wallMs = now;
            row.rawDtMs = sample.rawFrameDtMs;
            row.frameDtMs = sample.frameDtMs;
            row.callbackMs = sample.callbackMs;
            row.presented = renderedSnapshot ? 1 : 0;
            row.distinct = renderedSnapshot && !framePresentSameMoment ? 1 : 0;
            row.capSkip = frameCapSkipped ? 1 : 0;
            row.live = live ? 1 : 0;
            row.resumed = resumed;
            row.docked = state.ui && state.ui.docked === true ? 1 : 0;
            row.steps = sample.steps;
            row.executedFrames = diagnostics.executedFrames;
            row.simTimeS = Number.isFinite(sample.simTimeS) ? sample.simTimeS : state.simTime;
            row.tick = sample.tick;
            row.frameCapSkips = diagnostics.frameCapSkips;
            row.presentMs = sample.presentMs;
            row.renderMs = sample.renderMs;
            row.renderPrepareMs = sample.renderPrepareMs;
            row.renderDrawMs = sample.renderDrawMs;
            row.renderPostMs = sample.renderPostMs;
            row.uiMs = sample.uiMs;
            row.vfxMs = sample.vfxMs;
            row.feelMs = sample.feelMs;
            row.inputToPhotonMs = sample.inputToPhotonMs;
            row.inputStampMs = sample.inputStampMs;
            row.applyMs = sample.applyMs;
            row.simStepP99Ms = sample.simStepP99Ms;
            row.wakeLateP99Ms = sample.wakeLateP99Ms;
            row.stallMs = sample.stallMs;
            row.drawCalls = sample.drawCalls;
            row.trianglesK = sample.trianglesK;
            row.heapMB = sample.heapMB;
            row.programCount = sample.programCount;
            row.programSwitches = sample.programSwitches;
            row.materialSwitches = sample.materialSwitches;
            row.opaqueDraws = sample.opaqueDraws;
            row.litMaterials = sample.litMaterials;
            row.effectMaterials = sample.effectMaterials;
            row.replyAgeMs = sample.replyAgeMs;
            row.workerWorkMs = sample.workerWorkMs;
            row.workerStepsMs = sample.workerStepsMs;
            row.workerPackMs = sample.workerPackMs;
            row.playoutDelayMs = sample.playoutDelayMs;
            row.extrapolateMs = sample.extrapolateMs;
            row.bufferDepthPacks = sample.bufferDepthPacks;
            row.playbackRate = sample.playbackRate;
            row.timeScale = Number.isFinite(sample.timeScale) ? sample.timeScale : (Number(state.timeScale) || 0);
            row.poseEpoch = sample.poseEpoch;
            row.presentedTimeS = sample.presentedTimeS;
            row.simGapApplications = sample.simGapApplications;
            row.simGapHeldFrames = sample.simGapHeldFrames;
            row.popIn = sample.popIn;
            row.playerX = prow && prow.pos ? prow.pos.x : 0;
            row.playerZ = prow && prow.pos ? prow.pos.z : 0;
            row.playerVX = prow ? prow.vx : 0;
            row.playerVZ = prow ? prow.vz : 0;
            row.poseSource = sample.poseSource;
            row.lane = sample.lane;
            row.transport = sample.transport;
            row.sector = sample.sector;
            frameSampleRing.push(row);
            frameSampleRing.pump();
          }
        }
        // In the same `finally` as recordFrameCallback so a frame that threw still closes its
        // counter frame. Without this an error would fold two frames' counts into one and
        // silently understate the per-frame peak, which is the number the zero-budgets are
        // actually about.
        if (perf) {
          // Renderer diagnostics publish the completed multipass frame after renderUpdate.
          // Sampling here binds draw/triangle and residency facts to this presentation frame;
          // sampling at the opening boundary would silently report the preceding frame instead.
          perf.tier1?.sampleRendererFrame(renderedSnapshot ? state.render?.diagnostics?.info : null);
          if (opaqueSorts !== null) {
            perf.tier1?.sampleOpaqueSortFrame(opaqueSorts, opaqueDraws, programSwitches,
              materialSwitches, litMaterials, effectMaterials);
          }
          if ((typeof __SPACEFACE_DEV__ === 'undefined' || __SPACEFACE_DEV__)) perf.tier1?.endFrame();
        }
      } catch (tailErr) {
        frame._tailErrs = (frame._tailErrs || 0) + 1;
        if (frame._tailErrs <= 20) console.error('[loop] frame tail error:', tailErr);
        else if (frame._tailErrs === 21) console.error('[loop] further frame tail errors suppressed');
      }
    }

    try {
      if (!destroyed && !suspended) checkGraphicsRecovery(now);
      // renderUpdate may synchronously trigger the full terminal closer. Never complete a restore
      // transition after its audio/listener/transport owners have already been destroyed.
      if (!mustRescheduleAfterFrame({ destroyed })) return;
      if (destroyed) return;
      // A paused, loading, or blacked-out scene can legitimately skip a world draw. A refused
      // draw in uncovered flight must first recover its picture before the worker moves ahead.
      const restoreReady = renderedSnapshot || (restoring && completedPresentation
        && (presentationFrame.worldSubmitted === null || state.mode !== 'flight'
          || loadOwnsFrame(state) || shouldSkipFullTickSystems(state) || shouldSkipFlightDraw(state)));
      if (restoring && restoreReady && lifecycleState === LOOP_LIFECYCLE_STATES.RESTORING) {
        diagnostics.restoreFrameCount++;
        diagnostics.restoreTarget = null;
        setAudioLifecycle('resumeFromLifecycle', 'restore-frame-complete');
        recordState(restoreTarget, 'restore-frame-complete');
        // Restore rendering and synchronous owner wake-up are presentation work, not elapsed
        // foreground simulation time. Start the ordinary fixed-step clock after that work commits.
        last = nowMs();
        diagnostics.timestampResetCount++;
        postRestoreFramePending = true;
        setWorkerClockActive(true, 'restore-frame-complete');
      }
    } catch (tailErr) {
      frame._tailErrs = (frame._tailErrs || 0) + 1;
      if (frame._tailErrs <= 20) console.error('[loop] frame tail error:', tailErr);
      else if (frame._tailErrs === 21) console.error('[loop] further frame tail errors suppressed');
    }
    if (!destroyed && !suspended) endPacedFrame();
    schedule();
  }

  unsubscribeInputLifecycle = observeInputLifecycle({
    onVisibilityChange, onWindowBlur, onWindowFocus, onInputResume,
  }, focusTarget, visibilityTarget);
  // Diagnostic hotkeys route through the input owner: one shortcut handler registered with
  // inputCapture dispatches Ctrl+Alt+F/J to frame truth and Ctrl+Shift+H to the hitch recorder.
  // Neither recorder owns a window listener any more. Dev-only, and only with a real target.
  if ((typeof __SPACEFACE_DEV__ === 'undefined' || __SPACEFACE_DEV__) && focusTarget) {
    try {
      const disposeDiagnosticKeys = registerScreenHandler({
        shortcut: 'diagnostics',
        onKeyCapture(event) {
          if (frameTruth && typeof frameTruth.onDiagnosticKey === 'function'
            && frameTruth.onDiagnosticKey(event)) return true;
          return hitchRecorder && typeof hitchRecorder.onDiagnosticKey === 'function'
            ? hitchRecorder.onDiagnosticKey(event) : false;
        },
      }, focusTarget, visibilityTarget);
      if (typeof disposeDiagnosticKeys === 'function') unsubscribeDiagnosticKeys = disposeDiagnosticKeys;
    } catch (_) { /* diagnostic hotkeys are optional */ }
  }
  if (lifecyclePort && typeof lifecyclePort.subscribe === 'function') {
    const unsubscribe = lifecyclePort.subscribe(onShellLifecycle);
    if (typeof unsubscribe === 'function') unsubscribeLifecycle = unsubscribe;
  }
  if (suspended && diagnostics.suspendCount === 0) {
    idlePacedFrames();
    setAudioLifecycle('suspendForLifecycle', 'startup');
  } else if (!suspended && audio?.rt?._lifecycleSuspended && lifecycleState !== LOOP_LIFECYCLE_STATES.RESTORING) {
    // Worker recovery replaces the runner, keeping the page registry and context.
    setAudioLifecycle('resumeFromLifecycle', 'restart');
  }
  // Diagnostic readers subscribe to the frame-sample ring (dev only; a player bundle never
  // publishes rows). The witness cadence rides the ring pump — observe() still gates itself to
  // its 1 Hz period — and the frame-rate reader consumes presented+live rows from its cursor.
  // Pose age needs no subscription: it drains rows from state.frameSampleRing on its own calls.
  if (typeof __SPACEFACE_DEV__ === 'undefined' || __SPACEFACE_DEV__) {
    unsubscribeFrameRateLog = subscribeFrameRateLog(frameSampleRing, state);
    if (typeof witness.attachFrameRing === 'function') {
      unsubscribeWitnessRing = witness.attachFrameRing(frameSampleRing, captureWitness);
    }
  }
  publishWorldOwners();
  setWorkerClockActive(!suspended && lifecycleState !== LOOP_LIFECYCLE_STATES.RESTORING, 'startup');
  if (suspended) deps.frameHost?.stop();
  else schedule();

  return {
    simulationRunner,
    stop,
    close,
    destroy: close,
    isSuspended: () => suspended,
    getLifecycleState: () => lifecycleState,
    getPresentationFrame: () => presentationFrame,
    getWitness: () => witness,
    getFrameSampleRing: () => frameSampleRing,
    subscribeFrameSamples: (fn) => frameSampleRing.subscribe(fn),
    getDiagnostics: () => ({
      ...diagnostics,
      simulation: simulationRunner.getDiagnostics?.() || null,
    }),
    stepOnce: () => simulationRunner.stepOnce?.(),
  };
}
