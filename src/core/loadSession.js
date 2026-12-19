// One disposable LoadSession per launch / restore / retry / arrival.
//
// Every per-load flag, hold, handle and stamp the renderer and its readiness owners used to scatter
// over `renderer._*` and `state.render.*` lives here, in one object that is created at a loading
// mode change and dropped whole. A session carries one cancellation token (`signal`): aborting it
// runs the registered cleanups (a held graph-publication gate resolves, a roster iterator closes, a
// scheduled first paint is forgotten) and detaches every continuation that captured it.
//
// Pure module: no Three.js, no DOM, no timers. Destination leases belong to the sector bank.

import { wallNowMs } from './wallNow.js';
import { createBootWorkMeter } from './bootWork.js';
import { SF_DEV } from './devMode.js';

// Both the departure roster and the incoming asset lease need the current
// occupants of every line touching the pilot, including a tow from another ship.
export function collectPlayerTowBodies(state, ids, rows) {
  const pilot = state.entities?.get?.(state.playerId);
  const retain = (id, generation) => {
    if (id == null || ids.has(id)) return;
    const body = state.entities?.get?.(id);
    if (!body || body.alive === false || body._noMesh
        || (generation != null && body.occupantGeneration !== generation)) return;
    ids.add(id);
    rows?.push(body);
  };
  if (pilot && pilot.alive !== false) {
    retain(state.playerId);
    const lines = state.combat?.attachments?.byId;
    const tether = state.player?.tether;
    if (tether?.active && (!tether.attachmentId || !lines)) retain(tether.targetId, tether.targetGeneration);
    for (const key in lines) {
      const line = lines[key];
      if (line?.state !== 'active') continue;
      if (line.ownerId === state.playerId && (line.ownerGeneration == null || line.ownerGeneration === pilot.occupantGeneration)) {
        retain(line.targetId, line.targetGeneration);
      } else if (line.targetId === state.playerId && (line.targetGeneration == null || line.targetGeneration === pilot.occupantGeneration)) {
        retain(line.ownerId, line.ownerGeneration);
      }
    }
  }
}

/** Promise handles the pre-submit gate counts: it holds the first draw behind every unsettled one. */
export const OPENING_ADMISSION_HANDLES = Object.freeze([
  'pipelinePrecompile', 'exactPipelineWarmup', 'openingSubmission', 'liveSceneCook',
  'authoredGpuAdmission', 'requiredShipMeshes', 'openingGpuResidency', 'liveScenePresent', 'postOpeningPipelines',
]);

// ---- Boot stage ledger: every launch names and times the waits a player sits through ----
//
// The load card shows the plain label of the earliest wait still running, and the session log
// carries every span with its kind and milliseconds. Storage is a typed array in flight; a name is
// written only when its stage first appears, and a fixed token array makes a late settlement close
// only the span it began. The User Timing mark name required for each begin/end is the one string
// a step builds; nothing else allocates after the ledger exists.
export const BOOT_STEP_KINDS = Object.freeze(['fetch', 'decode', 'compile', 'compute', 'upload', 'draw']);

export const BOOT_STEP_TABLE = Object.freeze({
  pipelinePrecompile: { kind: 'compile', label: 'Compiling shaders' },
  exactPipelineWarmup: { kind: 'compile', label: 'Compiling shaders' },
  openingSubmission: { kind: 'compute', label: 'Setting the stage' },
  liveSceneCook: { kind: 'compile', label: 'Warming the lights' },
  authoredGpuAdmission: { kind: 'decode', label: 'Loading ships' },
  requiredShipMeshes: { kind: 'decode', label: 'Building ships' },
  'required-meshes': { kind: 'decode', label: 'Building ships' },
  openingGpuResidency: { kind: 'upload', label: 'Loading ships' },
  liveScenePresent: { kind: 'draw', label: 'Almost there' },
  postOpeningPipelines: { kind: 'compile', label: 'Compiling shaders' },
  plan: { kind: 'compute', label: 'Getting the ship ready' },
  sim: { kind: 'compute', label: 'Getting the ship ready' },
  save: { kind: 'fetch', label: 'Opening your save' },
  bodies: { kind: 'decode', label: 'Loading ships' },
  programs: { kind: 'compile', label: 'Compiling shaders' },
});

const BOOT_LEDGER_CAPACITY = 32;
const BOOT_LEDGER_OPEN = -1;

/** Write one User Timing mark. Direct global call: bootTimeline's helper is inert in player builds. */
export function bootStepMark(name) {
  try { globalThis.performance?.mark?.(`sf:boot:${name}`); } catch (_) { /* no User Timing */ }
}

/**
 * One page-wide stage ledger. `begin`/`end` write a Float64Array slot (start, end, kind) and a
 * User Timing mark; the name string is created only the first time a name appears. Capacity is
 * fixed, so a 33rd distinct stage is dropped rather than growing the page forever.
 */
export function createBootLedger(clock) {
  const values = new Float64Array(BOOT_LEDGER_CAPACITY * 3);
  const tokens = new Float64Array(BOOT_LEDGER_CAPACITY);
  const names = [];
  const slotByName = new Map();
  const listeners = [];
  let count = 0;
  let nextToken = 0;
  const now = typeof clock === 'function' ? clock : wallNowMs;

  function notify() {
    for (let i = 0; i < listeners.length; i++) {
      try { listeners[i](); } catch (_) { /* a listener's own problem */ }
    }
  }

  function begin(name, atMs) {
    const key = String(name);
    let slot = slotByName.get(key);
    if (slot === undefined) {
      if (count >= BOOT_LEDGER_CAPACITY) return 0;
      slot = count++;
      slotByName.set(key, slot);
      names[slot] = key;
      const entry = BOOT_STEP_TABLE[key];
      values[slot * 3 + 2] = entry ? BOOT_STEP_KINDS.indexOf(entry.kind) : -1;
    } else if (values[slot * 3 + 1] === BOOT_LEDGER_OPEN) {
      return tokens[slot]; // already running: one span per name, never a duplicate
    }
    const startMs = Number.isFinite(atMs) ? atMs : now();
    values[slot * 3] = startMs < 0 ? 0 : startMs;
    values[slot * 3 + 1] = BOOT_LEDGER_OPEN;
    tokens[slot] = ++nextToken;
    bootStepMark(`step-${key}-start`);
    notify();
    return tokens[slot];
  }

  function end(name, atMs, ok, token) {
    const slot = slotByName.get(String(name));
    if (slot === undefined) return false;
    if (values[slot * 3 + 1] !== BOOT_LEDGER_OPEN) return false;
    // A settlement from an abandoned launch must not close the next launch's span for this stage.
    if (token !== undefined && tokens[slot] !== token) return false;
    const endMs = Number.isFinite(atMs) ? atMs : now();
    values[slot * 3 + 1] = endMs < 0 ? 0 : endMs;
    // `ok` is part of the call contract for stage owners; the span table reports completed times.
    void ok;
    bootStepMark(`step-${name}-end`);
    notify();
    return true;
  }

  function spans() {
    const out = new Array(count);
    for (let i = 0; i < count; i++) {
      const startMs = values[i * 3];
      const endMs = values[i * 3 + 1];
      const kindIndex = values[i * 3 + 2];
      const closed = endMs !== BOOT_LEDGER_OPEN;
      out[i] = {
        name: names[i],
        kind: BOOT_STEP_KINDS[kindIndex] || 'compute',
        startMs,
        endMs: closed ? endMs : null,
        ms: closed ? Math.max(0, endMs - startMs) : null,
      };
    }
    return out;
  }

  function open() {
    const out = [];
    for (let i = 0; i < count; i++) {
      if (values[i * 3 + 1] === BOOT_LEDGER_OPEN) out.push(names[i]);
    }
    return out;
  }

  function label() {
    // The earliest still-open span by start time, not first-ever slot: a stage that reopened on a
    // later launch must not outrank a stage that has actually been running longer.
    let best = -1;
    for (let i = 0; i < count; i++) {
      if (values[i * 3 + 1] !== BOOT_LEDGER_OPEN) continue;
      if (best < 0 || values[i * 3] < values[best * 3]) best = i;
    }
    if (best < 0) return null;
    const entry = BOOT_STEP_TABLE[names[best]];
    return entry ? entry.label : names[best];
  }

  function onChange(fn) {
    if (typeof fn !== 'function') return () => {};
    listeners.push(fn);
    return () => {
      const index = listeners.indexOf(fn);
      if (index >= 0) listeners.splice(index, 1);
    };
  }

  return { begin, end, spans, open, label, onChange };
}

export const bootLedger = createBootLedger(wallNowMs);

// ---- The load report: the one record of load-stage timers that gave up ----
//
// A launch has no wall-clock ceiling; total load time is unbounded while work moves, and the one
// exit for a launch that can never finish is the load stall watch. Stage timers survive only until
// the job that replaces their stage (LOAD-16, LOAD-17, LOAD-19). Every timer that today lets its
// stage finish without its work reports one row here: { stage, ms, pending }. A row never fails a
// load; it is the receipt that names the stage which was skipped and the work still outstanding.
// Dev builds log it; the test runner turns the throw on to prove a wedged stage is loud.
const LOAD_REPORT_CAPACITY = 64;
const timedOutStages = [];
export const loadReport = Object.freeze({
  /** Timed-out load stages, oldest first, capped so a wedged loop cannot grow the page forever. */
  timedOutStages,
});

let throwOnLoadTimeout = false;
/** Test-only loud mode: a timed-out stage throws instead of continuing. Never on in a shipped or
 *  dev build (a slow but working load there must not become a crash). */
export function setLoadTimeoutThrows(on) {
  throwOnLoadTimeout = on === true;
  return throwOnLoadTimeout;
}
export function loadTimeoutThrows() { return throwOnLoadTimeout; }

function pendingUnitsText(pending) {
  if (pending == null) return 'no named work';
  if (typeof pending === 'string') return pending;
  // "1 of its work units" reads right at every count, so this boot-closure module needs no plural chooser.
  if (typeof pending === 'number') return `${pending} of its work units`;
  if (Array.isArray(pending)) return `${pending.length} of its work units`;
  try { return JSON.stringify(pending); } catch (_) { return 'unnamed work'; }
}

/**
 * Report one stage timer that expired with its work unfinished. `ms` is the timer's own budget.
 * Returns the recorded row; throws only when a test has turned the loud mode on.
 */
export function noteLoadTimerExpired(stage, pending = null, ms = null) {
  const row = { stage: String(stage || 'load-stage'), ms: Number.isFinite(ms) ? ms : null, pending };
  timedOutStages.push(row);
  if (timedOutStages.length > LOAD_REPORT_CAPACITY) timedOutStages.shift();
  if (throwOnLoadTimeout) {
    const error = new Error(`load stage ${row.stage} timed out with ${pendingUnitsText(pending)} still pending`);
    error.code = 'LOAD_STAGE_TIMED_OUT';
    error.stage = row.stage;
    error.pending = pending;
    throw error;
  }
  if (SF_DEV) {
    try {
      console.warn(`[load] ${row.stage} gave up${row.ms === null ? '' : ` after ${row.ms} ms`} with ${pendingUnitsText(pending)} still pending`);
    } catch (_) { /* a host without console must not fail the load */ }
  }
  return row;
}

// Names the stage-owning jobs write when they finish their own work. This job defines them and
// writes the loading-step spans; each later stage job calls its own mark through writeBootMark.
export const BOOT_MARK_NAMES = Object.freeze([
  'sf:boot:worker-evaluated',
  'sf:boot:sim-init',
  'sf:boot:new-game-boot',
  'sf:boot:content-fetched',
  'sf:boot:content-decoded',
  'sf:boot:programs-compiled',
  'sf:boot:programs-after-load',
]);

const BOOT_MARK_SET = new Set(BOOT_MARK_NAMES);

export function writeBootMark(name, detail) {
  if (!BOOT_MARK_SET.has(name)) return false;
  try {
    const perf = globalThis.performance;
    if (!perf || typeof perf.mark !== 'function') return false;
    perf.mark(name, detail == null ? undefined : { detail });
    return true;
  } catch (_) {
    return false;
  }
}

const watchedOpeningHandles = new WeakMap();
const watchedSessionHandles = new WeakMap();

/** Watch the opening-admission promises once each; safe to call every frame. */
export function watchOpeningHandles(session, ledger = bootLedger) {
  const promises = session && session.promises;
  if (!promises) return;
  // A replaced or retried launch leaves unresolved handles behind. Their spans must end, or the
  // next load's card reads a dead stage as still running (and the log pins the old start time).
  if (session.aborted === true) return;
  let sessionTokens = watchedSessionHandles.get(session);
  for (const key of OPENING_ADMISSION_HANDLES) {
    const handle = promises[key];
    if (!handle || typeof handle.then !== 'function') continue;
    // One watch per (promise, stage): the submission drain is also the exact-pipeline warmup, so
    // one underlying promise carries two stage names. Both rows belong in the table.
    let watchedKeys = watchedOpeningHandles.get(handle);
    if (!watchedKeys) { watchedKeys = new Set(); watchedOpeningHandles.set(handle, watchedKeys); }
    if (watchedKeys.has(key)) continue;
    watchedKeys.add(key);
    if (!sessionTokens) {
      sessionTokens = new Map();
      watchedSessionHandles.set(session, sessionTokens);
      if (typeof session.onAbort === 'function') {
        session.onAbort(() => {
          for (const [name, held] of sessionTokens) ledger.end(name, undefined, false, held);
        });
      }
    }
    // A newer handle for a stage that is still running owns the span from its own arrival: close
    // the span the older handle began, then begin a fresh one at the current clock. Without this,
    // begin would hand the new handle the old token (and the old start time), so the older handle
    // settling late would end the newer wait.
    const stage = key === 'requiredShipMeshes' ? 'required-meshes' : key;
    const prior = sessionTokens.get(stage);
    if (prior !== undefined) ledger.end(stage, undefined, false, prior);
    const token = ledger.begin(stage);
    if (token === 0) continue; // capacity: no slot exists, so there is nothing to close
    sessionTokens.set(stage, token);
    // The token makes a late settlement from an abandoned launch a no-op: it can only close the
    // span it began, never a later launch's reopened span for the same stage.
    Promise.resolve(handle).then(
      () => {
        const closed = ledger.end(stage, undefined, true, token);
        if (closed && !session.aborted && session.veil?.work && sessionTokens.get(stage) === token) {
          session.veil.work.sequence++; // one real progress step: the session tells its subscribers
        }
      },
      () => { ledger.end(stage, undefined, false, token); },
    );
  }
}

const SESSION_KINDS = Object.freeze(['boot', 'launch', 'restore', 'sector']);

function createPicture() {
  return {
    ready: false, owner: null, phase: null, prepared: false, preparedLeaves: new WeakMap(),
    envFrozen: false, admission: null, admissionCohort: null, plan: null, receipt: null,
    shadowAdmission: null, preSubmitRefusals: 0, diagnosticsDeferred: false,
    hashes: null, hashesVerified: false, globalProgramKeys: null, openingProgramKeys: null,
    resourceIdentitySets: null, firstDrawSubmittedAt: null, firstVisibleGpuCounts: null,
    firstDrawIdentity: null, firstDrawObservation: null, preSubmitValidation: null, validation: null,
  };
}

// Fields of `picture` the Swarm Again / F9 recook must NOT carry: the ready flag, its owner and
// its phase are cleared before the recook decision is made, so the new session starts unready
// while the cooked GPU set, the opening receipt and the first-draw stamps stay.
const PICTURE_NOT_CARRIED = Object.freeze(['ready', 'owner', 'phase']);

function createOpening() {
  return {
    loadingAdmission: null, loadingMeshesReady: null, requestMeshes: null, pendingPostOpeningSector: null,
    preSubmitDrain: null, admissionWatch: null, currentActor: null,
  };
}

function createPromises() {
  return {
    pipelinePrecompile: null, exactPipelineWarmup: null, openingSubmission: null,
    postOpeningPipelines: null, liveSceneCook: null, authoredGpuAdmission: null,
    requiredShipMeshes: null, openingGpuResidency: null, liveScenePresent: null, openingLiveSector: null,
  };
}

function createHolds() {
  return {
    deferMeshStreaming: false, firstFlightDeferred: true, firstFlightDeferredUntil: null,
    firstFlightResidencyUntil: null, graphPublicationGate: null, graphPublicationFrozen: false,
    vfxFrozen: false, waitForGraphPublicationRelease: null, sectorShellAdmission: false,
    sectorShellAdmissionSerial: null,
  };
}

function createPaint() {
  // `tracked`: a renderer owns this session, so the first-draw stamp is real evidence (a title-time
  // session with no renderer yet is not).
  return { firstPlayableFrameAt: null, tracked: false, task: null, scheduled: false, scheduledAtMs: null, rearms: 0 };
}

function createRoster() {
  return { liveSectorFirstFlightIds: null, arrivalIds: null, arrivalIter: null };
}

function createCensus() {
  return { cookLedger: null, requiredPackageAdmission: null };
}

// The loading veil's per-launch record, the hard admission gates the reveal waits on, and the
// no-progress watch that fails a wedged load. Presenter-written stamps start null.
function createVeil() {
  return {
    // The opaque world-load interval ends at the fade, before the sim hold
    // releases. Only the opening submit and the final reveal need the canvas.
    opaque: false, openingSubmitted: false, reveal: null,
    holdsSim: false, readinessTerm: null, readiness: null, residentLift: false, drain: null,
    shownAt: null, shownSource: null, shows: null,
    liftAt: null, liftCost: null, hideCost: null, pollCost: null, liftReason: null, stage: null, preroll: null,
    // Hard gates (R27): named work a launch must finish before the veil lifts. Keyed by the gate
    // object itself; `hardGateFailure` is the one fatal failure not yet raised.
    hardGates: new Map(), hardGateFailure: null, hardGateBestEffortFailures: [],
    stallWatch: null, work: createBootWorkMeter(),
  };
}

// What survives the loading-mode swap. The veil is shown at Play, before the mode changes, so its
// shown record, its running stall watch and the title's still-open hand-over gates (registered at
// Play with no run generation) belong to the launch that the new session begins, not to the one it
// replaces. Every other veil field starts fresh.
function carryVeil(prev, next) {
  const from = prev.veil;
  const to = next.veil;
  to.opaque = from.opaque;
  to.shownAt = from.shownAt;
  to.shownSource = from.shownSource;
  to.shows = from.shows;
  to.stallWatch = from.stallWatch;
  from.stallWatch = null;
  for (const [gate, entry] of from.hardGates) {
    if (entry.generation === undefined) to.hardGates.set(gate, entry);
  }
}

let nextSessionId = 1;

// Real progress is `veil.work.sequence`: the work meter bumps it per accepted unit, the stage
// ledger per closed stage and pipelineReadiness per settled hard gate. Make it an accessor on this
// session's own meter so every one of those producers notifies the session without knowing it.
function observeProgress(session) {
  const work = session.veil.work;
  let sequence = Number(work.sequence) || 0;
  Object.defineProperty(work, 'sequence', {
    configurable: true, enumerable: true,
    get() { return sequence; },
    set(value) {
      const next = Number(value) || 0;
      if (next === sequence) return;
      sequence = next;
      if (session.aborted) return;
      session.verdict.step += 1;
      session._emit('progress', session.verdict.step);
    },
  });
}

// The renderer stamps `paint.firstPlayableFrameAt` when the opening picture is submitted. Make that
// stamp the session's submission event, so the reveal is decided on the receipt, not on a poll.
function observeSubmission(session) {
  const paint = session.paint;
  let at = paint.firstPlayableFrameAt;
  Object.defineProperty(paint, 'firstPlayableFrameAt', {
    configurable: true, enumerable: true,
    get() { return at; },
    set(value) {
      const was = Number.isFinite(at);
      at = value;
      const now = Number.isFinite(value);
      if (now) session.verdict.submittedAt = value;
      else if (was) session.verdict.submittedAt = null;
      if (now && !was && !session.aborted) session._emit('submitted', value);
    },
  });
}

// Plain words for the named hard gates (src/render/pipelineReadiness.js registers them).
const GATE_WORDS = Object.freeze({
  'post-opening-pipelines': 'Compiling shaders',
  'foundry-hall': 'Raising the arena',
});

function blockingStage(session, ledger = bootLedger) {
  // The earliest wait still open in the ledger is the one the player is sitting through.
  const open = ledger && typeof ledger.label === 'function' ? ledger.label() : null;
  if (open) return open;
  // A named hard gate the reveal waits on with no ledger span.
  const gates = session?.veil?.hardGates;
  if (gates && gates.size) {
    for (const gate of gates.values()) {
      const name = gate && gate.name;
      if (name) return GATE_WORDS[name] || 'Finishing the hangar';
    }
  }
  const pending = session?.veil?.work?.pending?.();
  if (pending) return pending.kind === 'programs' ? 'Compiling shaders' : 'Loading ships';
  return null;
}

/** Native film and progress have their own clock. Keep the world journal for the reveal. */
export function loadOwnsFrame(state) {
  const veil = state?.render?.loadSession?.veil;
  return veil?.opaque === true && !veil.reveal;
}

export class LoadSession {
  constructor({ generation = null, kind = 'boot', keepGpu = false } = {}) {
    this.id = nextSessionId++;
    this.generation = generation;
    this.kind = SESSION_KINDS.includes(kind) ? kind : 'boot';
    this.keepGpu = keepGpu === true;
    this._controller = new AbortController();
    this.signal = this._controller.signal;
    this.aborted = false;
    this.abortReason = null;
    this.disposed = false;
    this._abortHooks = [];
    this.picture = createPicture();
    this.opening = createOpening();
    this.promises = createPromises();
    this.holds = createHolds();
    this.paint = createPaint();
    this.roster = createRoster();
    this.census = createCensus();
    this.veil = createVeil();
    // LOAD-17: the session is the one verdict the loading screen and the boot continuation follow.
    // `step` is the index of real progress (every veil.work.sequence change: a counted unit, a
    // closed stage, a settled hard gate); `submittedAt` is the renderer's first-picture receipt;
    // `failure` is the one fatal reason. Subscribers hear 'progress', 'submitted', 'failed' and
    // 'aborted' synchronously; nothing here runs a timer or decides readiness from a clock.
    this.verdict = { state: 'loading', step: 0, submittedAt: null, failure: null };
    this._listeners = [];
    observeProgress(this);
    observeSubmission(this);
    // The one load report of the page (see noteLoadTimerExpired). Every session exposes it, so a
    // probe reads `getLoadSession(state).report.timedOutStages` and a row raised before a renderer
    // exists is never lost.
    this.report = loadReport;
  }

  /** True while nothing has aborted or replaced this session. */
  isActive() {
    return !this.aborted;
  }

  /** Hear this session's progress, submission, failure and abort. Returns the unsubscribe. */
  subscribe(fn) {
    if (typeof fn !== 'function' || this.aborted) return () => {};
    this._listeners.push(fn);
    return () => {
      const index = this._listeners.indexOf(fn);
      if (index >= 0) this._listeners.splice(index, 1);
    };
  }

  _emit(type, detail) {
    const listeners = this._listeners;
    for (let i = 0; i < listeners.length; i++) {
      try { listeners[i](type, this, detail); } catch (_) { /* a subscriber's own problem */ }
    }
  }

  /** The one fatal verdict. Recorded once; an aborted session cannot fail (its owner is gone). */
  fail(failure = {}) {
    if (this.aborted || this.verdict.state === 'failed') return false;
    const stage = blockingStage(this);
    this.verdict.state = 'failed';
    this.verdict.failure = { ...failure, blocking: failure.blocking ?? stage };
    this._emit('failed', this.verdict.failure);
    return true;
  }

  /** What the load is waiting on right now, in player words (null when nothing is open). */
  blockingStage(ledger = bootLedger) {
    return blockingStage(this, ledger);
  }

  // Called instead of a presentation. The opening cook already posed the
  // scene. Submit that picture once for the renderer's real paint receipt.
  // A refused draw or a missing restored pilot still owes the submission.
  serviceFrame(state, render) {
    if (this.aborted || state.render?.loadSession !== this || !render || render._contextLost) return;
    if (state.mode !== 'flight' || !this.veil.holdsSim) return;
    if (this.veil.openingSubmitted && Number.isFinite(this.paint.firstPlayableFrameAt)
        && state.render.contextRecovery?.awaitingWorldSubmit == null) return;
    if (render.submitOpeningPicture?.(this) !== true) return;
    const restore = state.render.continueAdmission;
    if (restore && restore.admission === state.render.admissionRunGeneration && !restore.submittedFrame) return;
    this.veil.openingSubmitted = true;
  }

  // A tow can be outside the camera census but already connected to the pilot
  // on the incoming side. Admit both ends before the departing mesh sweep. Read
  // the small live line table, never the sector's entity list.
  bindSectorRoster(state, ids = new Set(), rows = null) {
    if (this.aborted) return;
    collectPlayerTowBodies(state, ids, rows);
    this.roster.liveSectorFirstFlightIds = ids;
  }

  armSectorAdmission(state, serial) {
    if (this.aborted || (this.holds.sectorShellAdmission && this.holds.sectorShellAdmissionSerial === serial)) return;
    this.holds.sectorShellAdmission = true;
    this.holds.sectorShellAdmissionSerial = serial;
    this.roster.arrivalIds = null;
    this.bindSectorRoster(state);
  }

  /** Run `fn(reason)` once when this session aborts (immediately when it already has). */
  onAbort(fn) {
    if (typeof fn !== 'function') return () => {};
    if (this.aborted) {
      try { fn(this.abortReason); } catch (_) { /* cleanup is best effort */ }
      return () => {};
    }
    this._abortHooks.push(fn);
    return () => {
      const index = this._abortHooks.indexOf(fn);
      if (index >= 0) this._abortHooks.splice(index, 1);
    };
  }

  abort(reason = 'aborted') {
    if (this.aborted) return false;
    // Subscribers hear the abort first, while they can still tell which session it was, and are
    // then dropped: a late completion of this session can never reach a presenter again.
    if (this.verdict.state === 'loading') this.verdict.state = 'aborted';
    this._emit('aborted', reason);
    this._listeners = [];
    this.aborted = true;
    this.disposed = true;
    this.abortReason = reason;
    const hooks = this._abortHooks;
    this._abortHooks = [];
    // Cleanups first (a gate resolves, an iterator closes), then the token cascades to the
    // sector-load children and to every fetch/decode that captured the signal.
    for (const fn of hooks) {
      try { fn(reason); } catch (_) { /* cleanup is best effort */ }
    }
    this._cleanup();
    try { this._controller.abort(reason); } catch (_) { /* already aborted */ }
    return true;
  }

  _cleanup() {
    const holds = this.holds;
    const gate = holds.graphPublicationGate;
    if (gate && typeof gate.resolveRelease === 'function') {
      try { gate.resolveRelease(); } catch (_) { /* best effort */ }
    }
    const iter = this.roster.arrivalIter;
    if (iter && typeof iter.return === 'function') {
      try { iter.return(); } catch (_) { /* best effort */ }
    }
    this.roster.arrivalIter = null;
    this.roster.arrivalIds = null;
    this.roster.liveSectorFirstFlightIds = null;
    holds.sectorShellAdmission = false;
    holds.sectorShellAdmissionSerial = null;
    const watch = this.veil.stallWatch;
    this.veil.stallWatch = null;
    if (watch && typeof watch.stop === 'function') {
      try { watch.stop(); } catch (_) { /* best effort */ }
    }
    this.opening.requestMeshes = null;
    this.veil.hardGates.clear();
    this.veil.opaque = false;
    this.veil.reveal = null;
    this.paint.task = null;
    this.paint.scheduled = false;
    this.paint.scheduledAtMs = null;
  }
}

export function createLoadSession(options = {}) {
  return new LoadSession(options);
}

/**
 * The live session of a state, a renderer or a render-state object. Reading never allocates once a
 * session exists; the first read of something that has none (a title that touches render state
 * before the renderer starts, a bare render object) adopts a fresh one, so the renderer's own
 * `ensureLoadSession` later finds it and carries its values over.
 */
export function getLoadSession(src) {
  if (!src) return null;
  const own = src._loadSession;
  if (own) return own.disposed ? followLive(src, own) : own;
  const render = src.render;
  if (render && typeof render === 'object') return render.loadSession || adoptSession(src, null, render);
  return src.loadSession || adoptSession(src, src.state, null);
}

/** The live session without adopting one (null when there is none yet). */
function peekSession(src) {
  if (!src) return null;
  const own = src._loadSession;
  if (own) return own.disposed ? followLive(src, own) : own;
  const render = src.render;
  if (render && typeof render === 'object') return render.loadSession || null;
  return src.loadSession || (src.state && src.state.render && src.state.render.loadSession) || null;
}

// A renderer facade keeps its own pointer. When the session it holds was replaced from outside it
// (the failure pane's Retry or Back retires the failed launch), the state's live session is the
// one owner: follow it instead of writing into the retired object.
function followLive(src, own) {
  const live = src.state && src.state.render && typeof src.state.render === 'object'
    ? src.state.render.loadSession : null;
  if (live && live !== own && !live.disposed) {
    src._loadSession = live;
    live.paint.tracked = true;
    return live;
  }
  return own;
}

function adoptSession(src, state, render) {
  const existing = state && state.render && typeof state.render === 'object' ? state.render.loadSession : null;
  if (existing) { src._loadSession = existing; return existing; }
  const session = createLoadSession();
  if (render) {
    installSession(null, { render }, session);
  } else if (state && state.render && typeof state.render === 'object') {
    installSession(src, state, session);
  } else {
    // A bare render-state object (or a facade owner with no state): the session hangs off it.
    Object.defineProperty(src, 'loadSession', {
      value: session, writable: true, configurable: true, enumerable: false,
    });
  }
  return session;
}

// LOAD-17: who is listening for the active session to change (the loading presenter follows the
// launch it covers, not the one it was created with).
const installListeners = [];
export function onLoadSessionInstalled(fn) {
  if (typeof fn !== 'function') return () => {};
  installListeners.push(fn);
  return () => {
    const index = installListeners.indexOf(fn);
    if (index >= 0) installListeners.splice(index, 1);
  };
}

function installSession(owner, state, session) {
  const before = state && state.render && typeof state.render === 'object' ? state.render.loadSession : undefined;
  installSessionPointers(owner, state, session);
  if (before !== session && state && state.render && typeof state.render === 'object') {
    for (const fn of installListeners.slice()) {
      try { fn(session, before || null, state.render); } catch (_) { /* a listener's own problem */ }
    }
  }
}

function installSessionPointers(owner, state, session) {
  if (owner) {
    owner._loadSession = session;
    session.paint.tracked = true;
  }
  const render = state && state.render;
  if (render) {
    // Non-enumerable: a clone or dump of render state must not walk the whole session.
    Object.defineProperty(render, 'loadSession', {
      value: session, writable: true, configurable: true, enumerable: false,
    });
  }
}

/**
 * Make `owner` and `state.render` agree on one live session, creating the first one when neither has
 * any. Safe to call from every entry point (idempotent). Returns the session.
 */
export function ensureLoadSession(owner, state, options = {}) {
  let session = peekSession(owner) || peekSession(state);
  if (session && !session.disposed
      && (!owner || owner._loadSession === session)
      && (!state || !state.render || state.render.loadSession === session)) return session;
  if (!session || session.disposed) session = createLoadSession(options);
  installSession(owner, state, session);
  return session;
}

/**
 * Drop the previous session whole (abort it, run its cleanups) and install a fresh one. `keepGpu`
 * carries ONLY `picture` across (minus ready/owner/phase) so a same-sector recook does not
 * recompile the cooked set.
 */
export function replaceLoadSession(owner, state, { reason = 'replaced', keepGpu = false, generation = null, kind = 'launch' } = {}) {
  const prev = peekSession(owner) || peekSession(state);
  const next = createLoadSession({ generation, kind, keepGpu });
  if (keepGpu === true && prev) {
    for (const key of Object.keys(next.picture)) {
      if (PICTURE_NOT_CARRIED.includes(key)) continue;
      next.picture[key] = prev.picture[key];
    }
  }
  // Pointers swap first so a cleanup that reads the live session sees the new one, then the old
  // session aborts: any late write from a captured continuation lands on the detached object.
  if (prev) carryVeil(prev, next);
  installSession(owner, state, next);
  if (prev) prev.abort(reason);
  return next;
}

/** Teardown: abort the live session and leave a blank one so late readers never see null. */
export function dropLoadSession(owner, state, reason = 'dropped') {
  const prev = peekSession(owner) || peekSession(state);
  const next = createLoadSession({ kind: 'boot' });
  installSession(owner, state, next);
  if (prev) prev.abort(reason);
  return next;
}

const STAGE_KEY = /^(paint|holds|veil|picture|promises|census|opening|roster)\.([A-Za-z]\w*)$/;

/**
 * Stage a unit-test literal onto its session: every key written as `'group.field'` (and the bare
 * `keepGpu`) on `target`, `target.render` or `target.state.render` is written to the live session of
 * `target` and removed from the literal, so one literal can carry both the fake render fields and
 * the per-load state a test needs. Returns `target`. Production code never calls this.
 */
export function stageLoadSession(target) {
  const owners = [target];
  if (target && typeof target === 'object') {
    if (target.render && typeof target.render === 'object') owners.push(target.render);
    if (target.state && target.state.render && typeof target.state.render === 'object') owners.push(target.state.render);
  }
  const session = getLoadSession(target);
  for (const source of owners) {
    for (const key of Object.keys(source)) {
      const hit = STAGE_KEY.exec(key);
      if (hit) session[hit[1]][hit[2]] = source[key];
      else if (key !== 'keepGpu') continue;
      else session.keepGpu = source[key];
      delete source[key];
    }
  }
  return target;
}
