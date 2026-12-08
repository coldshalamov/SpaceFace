// Sole owner of the runtime time-scale scalar. Independent systems request an upper bound and the
// lowest active request wins, so clearing one effect can never erase another system's pause or
// slow-time. Requests are transient runtime state and are intentionally absent from save data.
//
// Two channels:
//   { scale }    — [0, 1], the original slow/pause bound. Adventure and every existing caller use
//                  this. assertScale still throws outside [0, 1].
//   { labSpeed } — [1, LAB_SPEED_MAX], extra speed only while a Lab run is live. The simulation
//                  always steps LOOP_FIXED_DT; a multiplier above 1 is more 60 Hz steps per frame,
//                  never a larger dt (see advanceFixedTimestep in src/core/simulationRunner.js).
//                  LAB_SPEED_MAX equals MAX_CATCHUP_STEPS in that file so a 4x request cannot ask
//                  for more steps than the runner will admit.
// Effective scale is min(scale requests, default 1) * min(labSpeed requests, default 1). A pause
// (0) still beats any speed-up because 0 * 4 === 0. labSpeed above 1 is clamped to 1 when no live
// Lab session is present (state.run.kind === 'lab' && phase !== 'inactive'); the gate is re-read
// on every applyMinimum recompute, not only at request time.

import { laneTimeEffectsSnapshot } from './simLaneSharedCommands.js';
import { PacingRamp } from './clock.js';
import { perfNow } from './perfRuntime.js';

const SERVICE_BY_STATE = new WeakMap();
const BRIDGE_BY_STATE = new WeakMap();

// Ceiling matches MAX_CATCHUP_STEPS in src/core/simulationRunner.js: the runner never takes more
// than four fixed 60 Hz steps in one presentation frame, so a Lab speed above 4 cannot produce
// extra work and would only shed backlog.
export const LAB_SPEED_MAX = 4;

// AL-PR-16: the game-speed assist is an ordinary time-effects request on its own source, so it
// min-wins against bullet time / hit-stop / pause without stacking and never clears them.
export const GAME_SPEED_STEPS = Object.freeze([1, 0.9, 0.8, 0.7]);
export function normalizeGameSpeed(value) {
  return GAME_SPEED_STEPS.includes(value) ? value : 1;
}
export const GAME_SPEED_TIME_SOURCE = 'settings:game-speed';

// Wall-clock milliseconds the clock hosts take to ease pacing into the CURRENT effective scale
// (src/core/clock.js PacingRamp). The simulation never reads this: ticks stay fixed 60 Hz and only
// how fast wall time feeds them eases. 0 = snap (every existing caller). Requests may carry
// `easeMs` (used when they pull the scale down) and `releaseEaseMs` (used when they are the
// request holding the scale down and it lifts); `clear(source, { easeMs })` overrides the latter.
export function readTimeEaseMs(state) {
  return BRIDGE_BY_STATE.get(state)?.readEaseMs() ?? 0;
}

// The presentation realm's eased pacing scale. state.timeScale is the TARGET the time effects ask
// for; this is the live wall-time rate easing toward it (telekinesis: 200 ms in, 120 ms out).
// Render reads easedPacingScale() for the grey-out; the main-lane fallback clock feeds
// pacingScaleForFrame() (the exact mean over the frame) to the fixed-step runner. Presentation
// only: nothing in the simulation reads either.
const PACING_BY_STATE = new WeakMap();
function pacingEntry(state, nowMs) {
  expireHolds(state, nowMs);
  expireHitStop(state, nowMs);
  let entry = PACING_BY_STATE.get(state);
  if (!entry) {
    entry = { ramp: new PacingRamp(Number.isFinite(state.timeScale) ? state.timeScale : 1), lastMs: nowMs };
    PACING_BY_STATE.set(state, entry);
  }
  const target = Number.isFinite(state.timeScale) ? state.timeScale : 0;
  if (target !== entry.ramp.target) entry.ramp.retarget(target, readTimeEaseMs(state), nowMs);
  return entry;
}
export function easedPacingScale(state, nowMs = perfNow()) {
  return pacingEntry(state, nowMs).ramp.value(nowMs);
}
export function pacingScaleForFrame(state, nowMs = perfNow()) {
  const entry = pacingEntry(state, nowMs);
  const mean = entry.ramp.average(entry.lastMs, nowMs);
  entry.lastMs = nowMs;
  return mean;
}

// One entry point stops the world for a hit. A stop is a scale-0 request on HIT_STOP_TIME_SOURCE
// that lasts `ticks` fixed 60 Hz steps of wall time. Requests never add: a second request while a
// stop is live (same tick or overlapping) only lengthens it to the longest, measured from now.
// Nothing else in this file writes that source. Expiry is polled by the presentation pacing read
// and by getEffectiveScale, so the stop releases without a timer.
export const HIT_STOP_TIME_SOURCE = 'feel:hit-stop';
export const HIT_STOP_MAX_TICKS = 12;
const HIT_STOP_TICK_MS = 1000 / 60;
const HIT_STOP_UNTIL = new WeakMap();

function expireHitStop(state, nowMs) {
  const until = HIT_STOP_UNTIL.get(state);
  if (until !== undefined && nowMs >= until) {
    HIT_STOP_UNTIL.delete(state);
    SERVICE_BY_STATE.get(state)?.clear(HIT_STOP_TIME_SOURCE);
  }
}

export function requestHitStop(state, ticks, source = 'hit', nowMs = perfNow()) {
  assertSource(source);
  if (typeof ticks !== 'number' || !Number.isFinite(ticks) || ticks <= 0) return false;
  const service = createTimeEffects(state);
  expireHitStop(state, nowMs);
  const until = nowMs + Math.min(ticks, HIT_STOP_MAX_TICKS) * HIT_STOP_TICK_MS;
  const live = HIT_STOP_UNTIL.get(state);
  if (live !== undefined && live >= until) return false;
  HIT_STOP_UNTIL.set(state, until);
  service.set(HIT_STOP_TIME_SOURCE, { scale: 0 });
  return true;
}

export function releaseExpiredHitStop(state, nowMs = perfNow()) {
  expireHitStop(state, nowMs);
}

// Wall-time holds. A named beat may stop or slow the world for a bounded slice of WALL time: a
// world stop must expire even while the scale it asks for has nearly stopped the simulation
// clock, so the deadline is perfNow() and the presentation pacing readers release it. The sim
// never calls this. Each source is its own time-effects request, so the existing minimum rule
// composes a hold against telekinesis and against every other hold (the lowest scale wins).
// Re-requesting a live source only stretches it to the longer deadline; it never shortens one and
// never raises the scale another request is holding down.
//
// `holdMs` is the flat hold and `easeOutMs` becomes the request's release ease when the hold
// expires, so a hero stop of 45 + 15 reads as 60 ms of near-zero time. The reader that notices
// expiry is whichever presentation call ran first for this state
// (`easedPacingScale` / `pacingScaleForFrame`), or getEffectiveScale.
const HOLD_UNTIL_BY_STATE = new WeakMap();

function holdEntry(state) {
  let holds = HOLD_UNTIL_BY_STATE.get(state);
  if (!holds) { holds = new Map(); HOLD_UNTIL_BY_STATE.set(state, holds); }
  return holds;
}

function expireHolds(state, nowMs) {
  const holds = HOLD_UNTIL_BY_STATE.get(state);
  if (!holds || holds.size === 0) return;
  const service = SERVICE_BY_STATE.get(state);
  for (const [source, hold] of holds) {
    if (nowMs < hold.untilMs) continue;
    holds.delete(source);
    service?.clear(source, { easeMs: hold.easeOutMs });
  }
  if (holds.size === 0) HOLD_UNTIL_BY_STATE.delete(state);
}

/**
 * Request a wall-clock hold for one presentation source.
 * @returns {boolean} true when a hold is live after the call.
 */
export function holdFor(state, source, options = {}, nowMs = perfNow()) {
  assertState(state);
  assertSource(source);
  assertScale(options.scale);
  assertEase(options.easeOutMs);
  const holdMs = Number(options.holdMs);
  if (!Number.isFinite(holdMs) || holdMs < 0 || holdMs > 5000) {
    throw new RangeError('time-effects holdMs must be a finite number in [0, 5000]');
  }
  const easeOutMs = options.easeOutMs || 0;
  expireHolds(state, nowMs);
  if (holdMs <= 0) return false;
  const holds = holdEntry(state);
  const live = holds.get(source);
  const scale = live ? Math.min(live.scale, options.scale) : options.scale;
  const liveEase = live ? Math.max(live.easeOutMs, easeOutMs) : easeOutMs;
  const untilMs = Math.max(live ? live.untilMs : -Infinity, nowMs + holdMs);
  holds.set(source, { untilMs, scale, easeOutMs: liveEase });
  createTimeEffects(state).set(source, { scale, releaseEaseMs: liveEase });
  return true;
}

export function readTimeEffectScale(state, source) {
  return BRIDGE_BY_STATE.get(state)?.readScale(source) ?? 1;
}

export function readTimeEffectsRequests(state) {
  return SERVICE_BY_STATE.get(state)?.describeRequests() || {};
}

// Only requests authored in this realm cross the boundary. Mirrored requests participate in
// composition but are never exported again, so a released effect cannot feed back into itself.
export function readLocalTimeEffectsSnapshot(state) {
  return BRIDGE_BY_STATE.get(state)?.snapshot() || null;
}

export function applyRemoteTimeEffectsSnapshot(state, origin, snapshot) {
  createTimeEffects(state);
  return BRIDGE_BY_STATE.get(state).receive(origin, snapshot);
}

export function setTimeEffectsGeneration(state, generation) {
  return BRIDGE_BY_STATE.get(state)?.setGeneration(generation) || false;
}

function assertState(state) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) {
    throw new TypeError('time-effects state must be an object');
  }
}

function assertSource(source) {
  if (typeof source !== 'string' || source.trim().length === 0) {
    throw new TypeError('time-effects source must be a nonempty string');
  }
}

function assertScale(scale) {
  if (typeof scale !== 'number' || !Number.isFinite(scale) || scale < 0 || scale > 1) {
    throw new RangeError('time-effects scale must be a finite number in [0, 1]');
  }
}

function assertLabSpeed(labSpeed) {
  if (typeof labSpeed !== 'number' || !Number.isFinite(labSpeed) || labSpeed < 1 || labSpeed > LAB_SPEED_MAX) {
    throw new RangeError('time-effects labSpeed must be a finite number in [1, 4]');
  }
}

function assertEase(easeMs) {
  if (easeMs === undefined) return;
  if (typeof easeMs !== 'number' || !Number.isFinite(easeMs) || easeMs < 0 || easeMs > 5000) {
    throw new RangeError('time-effects easeMs must be a finite number in [0, 5000]');
  }
}

function hasOwn(object, key) {
  return !!object && Object.prototype.hasOwnProperty.call(object, key);
}

function isLiveLabRun(state) {
  const run = state && state.run;
  return !!(run && run.kind === 'lab' && run.phase !== 'inactive');
}

export function createTimeEffects(state) {
  assertState(state);
  const existing = SERVICE_BY_STATE.get(state);
  if (existing) return existing;

  const requests = new Map();
  const remoteRequests = new Map();
  let generation = 0;
  let revision = 0;
  let snapshot = Object.freeze({ generation, revision, requests: Object.freeze({}) });
  let effectiveScale = 1;
  // Ease for the most recent change of the effective scale, and the release ease of whichever
  // request currently holds the scale down (what a later lift will ease over).
  let easeMs = 0;
  let holderReleaseMs = 0;
  let pendingReleaseEaseMs = null;
  if (state.timeScale !== effectiveScale) state.timeScale = effectiveScale;

  function applyMinimum() {
    let minScale = 1;
    let minLabSpeed = 1;
    let sawLabSpeed = false;
    let holderIn = 0;
    let holderOut = 0;
    const labLive = isLiveLabRun(state);
    const visit = (request) => {
      if (typeof request.scale === 'number') {
        if (request.scale < minScale) {
          minScale = request.scale;
          holderIn = request.easeMs || 0;
          holderOut = request.releaseEaseMs || 0;
        } else if (request.scale === minScale && minScale < 1) {
          holderIn = Math.max(holderIn, request.easeMs || 0);
          holderOut = Math.max(holderOut, request.releaseEaseMs || 0);
        }
      }
      // labSpeed lives in [1, 4], so the empty-set default of 1 cannot be a running min —
      // the first live request must seed it, then later requests may only lower it.
      if (labLive && typeof request.labSpeed === 'number') {
        if (!sawLabSpeed || request.labSpeed < minLabSpeed) minLabSpeed = request.labSpeed;
        sawLabSpeed = true;
      }
    };
    requests.forEach(visit);
    remoteRequests.forEach((remote) => remote.requests.forEach(visit));
    const next = minScale * minLabSpeed;
    if (next !== effectiveScale) {
      easeMs = next < effectiveScale ? holderIn : (pendingReleaseEaseMs ?? holderReleaseMs);
    }
    pendingReleaseEaseMs = null;
    holderReleaseMs = holderOut;
    effectiveScale = next;
    if (state.timeScale !== next) state.timeScale = next;
    return next;
  }

  function publishLocal() {
    const local = {};
    requests.forEach((request, source) => { local[source] = Object.freeze({ ...request }); });
    snapshot = Object.freeze({ generation, revision: ++revision, requests: Object.freeze(local) });
    laneTimeEffectsSnapshot(snapshot);
  }

  BRIDGE_BY_STATE.set(state, {
    snapshot: () => snapshot,
    readEaseMs: () => easeMs,
    readScale(source) {
      let scale = requests.get(source)?.scale ?? 1;
      for (const remote of remoteRequests.values()) {
        scale = Math.min(scale, remote.requests.get(source)?.scale ?? 1);
      }
      return scale;
    },
    setGeneration(next) {
      if (!Number.isSafeInteger(next) || next <= generation) return false;
      generation = next;
      // A fresh snapshot from the other realm re-establishes its still-live requests. Old
      // lifecycle replies cannot resurrect an effect after a resume or a new route boundary.
      remoteRequests.clear();
      publishLocal();
      applyMinimum();
      return true;
    },
    receive(origin, incoming) {
      assertSource(origin);
      if (!incoming || !Number.isSafeInteger(incoming.generation)
        || !Number.isSafeInteger(incoming.revision) || incoming.revision < 0 || incoming.generation < generation
        || !incoming.requests || typeof incoming.requests !== 'object'
        || Array.isArray(incoming.requests)) return false;
      const previous = remoteRequests.get(origin);
      if (previous && (incoming.generation < previous.generation
        || (incoming.generation === previous.generation && incoming.revision <= previous.revision))) {
        // Run membership may have changed independently of the request revision (Lab speed).
        applyMinimum();
        return false;
      }
      const received = new Map();
      for (const [source, request] of Object.entries(incoming.requests)) {
        assertSource(source);
        if (!request || (!hasOwn(request, 'scale') && !hasOwn(request, 'labSpeed'))) return false;
        if (hasOwn(request, 'scale')) assertScale(request.scale);
        if (hasOwn(request, 'labSpeed')) assertLabSpeed(request.labSpeed);
        assertEase(request.easeMs); assertEase(request.releaseEaseMs);
        received.set(source, { ...request });
      }
      remoteRequests.set(origin, { generation: incoming.generation, revision: incoming.revision, requests: received });
      applyMinimum();
      return true;
    },
  });

  const service = {
    set(source, request) {
      assertSource(source);
      const hasScale = hasOwn(request, 'scale');
      const hasLabSpeed = hasOwn(request, 'labSpeed');
      if (!hasScale && !hasLabSpeed) {
        throw new RangeError('time-effects scale must be a finite number in [0, 1]');
      }
      if (hasScale) assertScale(request.scale);
      if (hasLabSpeed) assertLabSpeed(request.labSpeed);
      assertEase(request.easeMs); assertEase(request.releaseEaseMs);
      const stored = {};
      if (hasScale) stored.scale = request.scale;
      if (hasLabSpeed) stored.labSpeed = request.labSpeed;
      if (request.easeMs > 0) stored.easeMs = request.easeMs;
      if (request.releaseEaseMs > 0) stored.releaseEaseMs = request.releaseEaseMs;
      const previous = requests.get(source);
      requests.set(source, stored);
      if (!previous || previous.scale !== stored.scale || previous.labSpeed !== stored.labSpeed
        || previous.easeMs !== stored.easeMs || previous.releaseEaseMs !== stored.releaseEaseMs) publishLocal();
      return applyMinimum();
    },

    // `options.easeMs` overrides the released request's own `releaseEaseMs` for this release.
    clear(source, options) {
      assertSource(source);
      const removed = requests.get(source);
      if (requests.delete(source)) {
        if (options && options.easeMs !== undefined) {
          assertEase(options.easeMs);
          pendingReleaseEaseMs = options.easeMs;
        } else if (removed && removed.releaseEaseMs > 0) pendingReleaseEaseMs = removed.releaseEaseMs;
        publishLocal();
      }
      return applyMinimum();
    },

    reset() {
      if (requests.size > 0) {
        requests.clear();
        publishLocal();
      }
      // The other realm still owns its holds. A sim run reset must not release the loading
      // veil or a modal which presentation has not closed yet.
      return applyMinimum();
    },

    getEffectiveScale() {
      expireHolds(state, perfNow());
      expireHitStop(state, perfNow());
      return applyMinimum();
    },

    // Diagnostic surface for the runtime witness / soak probes: a scale-0 freeze is only
    // actionable if the caller can see which source still holds its request.
    describeRequests() {
      const out = {};
      requests.forEach((request, source) => { out[source] = { ...request }; });
      remoteRequests.forEach((remote, origin) => remote.requests.forEach((request, source) => {
        out[Object.prototype.hasOwnProperty.call(out, source) ? `${origin}:${source}` : source] = { ...request };
      }));
      return out;
    },
  };

  SERVICE_BY_STATE.set(state, service);
  return service;
}
