// One disposable LoadSession per launch / restore / retry / arrival.
//
// Every per-load flag, hold, handle and stamp the renderer and its readiness owners used to scatter
// over `renderer._*` and `state.render.*` lives here, in one object that is created at a loading
// mode change and dropped whole. A session carries one cancellation token (`signal`): aborting it
// runs the registered cleanups (a held graph-publication gate resolves, a roster iterator closes, a
// scheduled first paint is forgotten) and detaches every continuation that captured it.
//
// Pure module: no Three.js, no DOM, no timers. The sector loader's per-owner child tokens
// (`sectorLoad`) hang off the same signal, so a parent abort cascades to every in-flight lease.

import { wallNowMs } from './wallNow.js';
import { createBootWorkMeter } from './bootWork.js';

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

// Names the stage-owning jobs write when they finish their own work. This job defines them and
// writes the loading-step spans; each later stage job calls its own mark through writeBootMark.
export const BOOT_MARK_NAMES = Object.freeze([
  'sf:boot:worker-evaluated',
  'sf:boot:sim-rehearsal',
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
          session.veil.work.sequence++;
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
    loadingAdmission: null, loadingMeshesReady: null, pendingPostOpeningSector: null,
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
  to.shownAt = from.shownAt;
  to.shownSource = from.shownSource;
  to.shows = from.shows;
  to.stallWatch = from.stallWatch;
  from.stallWatch = null;
  for (const [gate, entry] of from.hardGates) {
    if (entry.generation === undefined) to.hardGates.set(gate, entry);
  }
}

/**
 * Per-owner child tokens for the sector loader: `charge | crossing | recovery | arrival` each hold
 * at most one lease. A child aborts when the session aborts, when the same owner begins a new
 * destination (retarget), or when the owner is cancelled by name.
 */
class SectorLoadTokens {
  constructor(session) {
    this._session = session;
    this.byOwner = new Map();
  }

  /** Lease `sectorId` for `owner`; any earlier lease of that owner is cancelled (retarget). */
  begin(sectorId, { owner = 'charge' } = {}) {
    const session = this._session;
    const prior = this.byOwner.get(owner);
    if (prior) this._end(prior, 'retarget');
    const controller = new AbortController();
    const entry = { sectorId: sectorId == null ? null : String(sectorId), owner, controller, signal: controller.signal };
    if (session.aborted) controller.abort(session.abortReason);
    else session.signal.addEventListener('abort', () => this._end(entry, session.abortReason), { once: true });
    this.byOwner.set(owner, entry);
    return entry;
  }

  /** Cancel one owner's lease only (a jump abort cancels 'charge', never 'crossing' or 'arrival'). */
  cancel({ owner = 'charge', reason = 'cancelled' } = {}) {
    const entry = this.byOwner.get(owner);
    if (!entry) return false;
    this._end(entry, reason);
    return true;
  }

  /** The destination was entered: the named owners' lease on `sectorId` becomes the arrival lease. */
  promote(sectorId, fromOwners = ['charge', 'recovery']) {
    const sid = sectorId == null ? null : String(sectorId);
    let promoted = null;
    for (const owner of fromOwners) {
      const entry = this.byOwner.get(owner);
      if (!entry || entry.sectorId !== sid) continue;
      this.byOwner.delete(owner);
      promoted = entry;
    }
    if (!promoted) return null;
    const previousArrival = this.byOwner.get('arrival');
    if (previousArrival && previousArrival !== promoted) this._end(previousArrival, 'arrival-replaced');
    promoted.owner = 'arrival';
    this.byOwner.set('arrival', promoted);
    return promoted;
  }

  active(owner) {
    const entry = this.byOwner.get(owner);
    return entry && !entry.signal.aborted ? entry : null;
  }

  _end(entry, reason) {
    if (this.byOwner.get(entry.owner) === entry) this.byOwner.delete(entry.owner);
    if (!entry.signal.aborted) entry.controller.abort(reason);
  }
}

let nextSessionId = 1;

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
    this.sectorLoad = new SectorLoadTokens(this);
  }

  /** True while nothing has aborted or replaced this session. */
  isActive() {
    return !this.aborted;
  }

  // A tow can be outside the camera census but already connected to the pilot
  // on the incoming side. Admit both ends before the departing mesh sweep. Read
  // the small live line table, never the sector's entity list.
  bindSectorRoster(state, ids = new Set(), rows = null) {
    if (this.aborted) return;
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
    this.veil.hardGates.clear();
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
  if (own) return own;
  const render = src.render;
  if (render && typeof render === 'object') return render.loadSession || adoptSession(src, null, render);
  return src.loadSession || adoptSession(src, src.state, null);
}

/** The live session without adopting one (null when there is none yet). */
function peekSession(src) {
  if (!src) return null;
  const own = src._loadSession;
  if (own) return own;
  const render = src.render;
  if (render && typeof render === 'object') return render.loadSession || null;
  return src.loadSession || (src.state && src.state.render && src.state.render.loadSession) || null;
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

function installSession(owner, state, session) {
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
