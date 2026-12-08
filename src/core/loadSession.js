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

/** Promise handles the pre-submit gate counts: it holds the first draw behind every unsettled one. */
export const OPENING_ADMISSION_HANDLES = Object.freeze([
  'pipelinePrecompile', 'exactPipelineWarmup', 'openingSubmission', 'liveSceneCook',
  'authoredGpuAdmission', 'openingGpuResidency', 'liveScenePresent',
]);

// ---- Boot stage ledger: every launch names and times the waits a player sits through ----
//
// The load card shows the plain label of the earliest wait still running, and the session log
// carries every span with its kind and milliseconds. Storage is a typed array in flight; strings
// are built only at read time, so a step costs no allocation after its name has a slot.
export const BOOT_STEP_KINDS = Object.freeze(['fetch', 'decode', 'compile', 'compute', 'upload', 'draw']);

export const BOOT_STEP_TABLE = Object.freeze({
  pipelinePrecompile: { kind: 'compile', label: 'Compiling shaders' },
  exactPipelineWarmup: { kind: 'compile', label: 'Compiling shaders' },
  openingSubmission: { kind: 'compute', label: 'Setting the stage' },
  liveSceneCook: { kind: 'compile', label: 'Warming the lights' },
  authoredGpuAdmission: { kind: 'decode', label: 'Loading ships' },
  openingGpuResidency: { kind: 'upload', label: 'Loading ships' },
  liveScenePresent: { kind: 'draw', label: 'Almost there' },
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
  const names = [];
  const slotByName = new Map();
  const listeners = [];
  let count = 0;
  const now = typeof clock === 'function' ? clock : () => globalThis.performance?.now?.() ?? Date.now();

  function notify() {
    for (let i = 0; i < listeners.length; i++) {
      try { listeners[i](); } catch (_) { /* a listener's own problem */ }
    }
  }

  function begin(name, atMs) {
    const key = String(name);
    let slot = slotByName.get(key);
    if (slot === undefined) {
      if (count >= BOOT_LEDGER_CAPACITY) return false;
      slot = count++;
      slotByName.set(key, slot);
      names[slot] = key;
      const entry = BOOT_STEP_TABLE[key];
      values[slot * 3 + 2] = entry ? BOOT_STEP_KINDS.indexOf(entry.kind) : -1;
    } else if (values[slot * 3 + 1] === BOOT_LEDGER_OPEN) {
      return true; // already running: one span per name, never a duplicate
    }
    values[slot * 3] = Number.isFinite(atMs) ? atMs : now();
    values[slot * 3 + 1] = BOOT_LEDGER_OPEN;
    bootStepMark(`step-${key}-start`);
    notify();
    return true;
  }

  function end(name, atMs, ok) {
    const slot = slotByName.get(String(name));
    if (slot === undefined) return false;
    if (values[slot * 3 + 1] !== BOOT_LEDGER_OPEN) return false;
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
    for (let i = 0; i < count; i++) {
      if (values[i * 3 + 1] !== BOOT_LEDGER_OPEN) continue;
      const entry = BOOT_STEP_TABLE[names[i]];
      return entry ? entry.label : names[i];
    }
    return null;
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

export const bootLedger = createBootLedger(() => globalThis.performance?.now?.() ?? Date.now());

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

/** Watch the seven opening-admission promises once each; safe to call every frame. */
export function watchOpeningHandles(session, ledger = bootLedger) {
  const promises = session && session.promises;
  if (!promises) return;
  for (const key of OPENING_ADMISSION_HANDLES) {
    const handle = promises[key];
    if (!handle || typeof handle.then !== 'function' || watchedOpeningHandles.has(handle)) continue;
    watchedOpeningHandles.set(handle, true);
    ledger.begin(key);
    Promise.resolve(handle).then(
      () => { ledger.end(key); },
      () => { ledger.end(key); },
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
    preSubmitDrain: null, admissionWatch: null,
  };
}

function createPromises() {
  return {
    pipelinePrecompile: null, exactPipelineWarmup: null, openingSubmission: null,
    postOpeningPipelines: null, liveSceneCook: null, authoredGpuAdmission: null,
    openingGpuResidency: null, liveScenePresent: null, openingLiveSector: null,
  };
}

function createHolds() {
  return {
    deferMeshStreaming: false, firstFlightDeferred: true, firstFlightDeferredUntil: null,
    firstFlightResidencyUntil: undefined, graphPublicationGate: null, graphPublicationFrozen: false,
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
    stallWatch: null,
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

// ---- The loading step: one ordered list per door, one `load()` that runs it ----
//
// A door (Swarm run, Adventure opening, Continue) is a named list of steps. `load()` awaits each
// step's hook in order; a step with no hook yet is a resolved stub, so a render job fills its slot
// without touching the list. `bodies` is the resident-set slot: it resolves once every body the
// opening shows (ships, rocks, wrecks, pickups, vfx) is built, so frame one draws finished scenes.
// The veil waits on the whole list: there is no timer that fails it open. A hook that returns false
// or throws raises a retryable LoadStepError, which the start transition shows as the Retry pane.
export const LOAD_STEP_LISTS = Object.freeze({
  swarm: Object.freeze(['plan', 'bodies', 'programs']),
  'adventure-opening': Object.freeze(['sim', 'bodies', 'programs']),
  continue: Object.freeze(['save', 'bodies', 'programs']),
});

export class LoadStepError extends Error {
  constructor(stage, message, cause = null) {
    super(message);
    this.name = 'LoadStepError';
    this.code = 'LOAD_STEP_FAILED';
    this.stage = stage;
    this.retryable = true;
    if (cause) this.cause = cause;
  }
}

/**
 * Run the step list `listName` for `session`. `hooks` maps step name to `async (session) => ok`.
 * Resolves `{ ok: true, ran }`, or `{ aborted: true, ran }` when the session was dropped; throws
 * LoadStepError when a step fails.
 */
export async function load(session, listName, hooks = {}, options = {}) {
  const list = LOAD_STEP_LISTS[listName];
  if (!list) throw new LoadStepError('load', `Unknown load list "${listName}".`);
  const ledger = options && options.ledger ? options.ledger : bootLedger;
  const ran = [];
  for (const step of list) {
    if (!session || session.aborted) return { aborted: true, ran };
    const hook = hooks && hooks[step];
    ledger.begin(step);
    if (typeof hook === 'function') {
      let ok;
      try { ok = await hook(session); } catch (error) {
        ledger.end(step, undefined, false);
        if (session.aborted) return { aborted: true, ran };
        throw new LoadStepError(step, (error && error.message) || `Load step "${step}" failed.`, error);
      }
      if (session.aborted) {
        ledger.end(step, undefined, false);
        return { aborted: true, ran };
      }
      if (ok === false) {
        ledger.end(step, undefined, false);
        throw new LoadStepError(step, `Load step "${step}" did not finish.`);
      }
      ledger.end(step, undefined, true);
    } else {
      // A step with no hook still owns its slot in the table: a zero-length span keeps the door's
      // whole ordered list visible to the tuning pass.
      ledger.end(step, undefined, true);
    }
    ran.push(step);
  }
  return { ok: true, ran };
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
  // A fresh opening owns no residency hold until its sector:enter stamps one. An untouched
  // (never-swapped) session reads undefined, which holdFirstFlightStreaming treats as the default
  // 20 s hold; a swapped one reads null (no hold), as the old explicit reset did.
  next.holds.firstFlightResidencyUntil = null;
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
