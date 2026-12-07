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

/** Own-property view of a session group: `render.<key>` forwards to `session[group][field]`. */
const BRIDGE = Object.freeze({
  firstPlayableFrameAt: ['paint', 'firstPlayableFrameAt'],
  openingFirstPicturePhase: ['picture', 'phase'],
  sectorShellAdmission: ['holds', 'sectorShellAdmission'],
  sectorShellAdmissionSerial: ['holds', 'sectorShellAdmissionSerial'],
  flightVeilHoldsSim: ['veil', 'holdsSim'],
  pipelinePrecompileReady: ['promises', 'pipelinePrecompile'],
  openingCookLedger: ['census', 'cookLedger'],
  requiredPackageAdmission: ['census', 'requiredPackageAdmission'],
  // Read by modules outside the render owners' files (partsLibrary, visualOverrides,
  // authoredUpgradePolicy, vfx, the diagnostics report): views until those readers move.
  openingGraphPublicationFrozen: ['holds', 'graphPublicationFrozen'],
  waitForOpeningGraphPublicationRelease: ['holds', 'waitForGraphPublicationRelease'],
  deferNoncriticalMeshStreaming: ['holds', 'deferMeshStreaming'],
  openingVfxFrozen: ['holds', 'vfxFrozen'],
});

export const LOAD_SESSION_BRIDGE_KEYS = Object.freeze(Object.keys(BRIDGE));

/** Promise handles the pre-submit gate counts: it holds the first draw behind every unsettled one. */
export const OPENING_ADMISSION_HANDLES = Object.freeze([
  'pipelinePrecompile', 'exactPipelineWarmup', 'openingSubmission', 'liveSceneCook',
  'authoredGpuAdmission', 'openingGpuResidency', 'liveScenePresent',
]);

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

export function createLoadSession(options = {}) {
  return new LoadSession(options);
}

const bridgedRenders = new WeakSet();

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
    bindLoadSessionBridge(src);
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
    bindLoadSessionBridge(render);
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

/**
 * Forwarding views for the keys that code outside the render owners still reads or writes on
 * `state.render`. They hold no value of their own: each read and write goes to the live session, so
 * a session swap resets them atomically. A value already present on the object is adopted once.
 */
export function bindLoadSessionBridge(render) {
  if (!render || typeof render !== 'object' || bridgedRenders.has(render)) return render;
  bridgedRenders.add(render);
  for (const key of LOAD_SESSION_BRIDGE_KEYS) {
    const [group, field] = BRIDGE[key];
    const adopted = Object.prototype.hasOwnProperty.call(render, key) ? render[key] : undefined;
    Object.defineProperty(render, key, {
      configurable: true,
      enumerable: true,
      get() { return render.loadSession[group][field]; },
      set(value) { render.loadSession[group][field] = value; },
    });
    if (adopted !== undefined && render.loadSession) render.loadSession[group][field] = adopted;
  }
  return render;
}
