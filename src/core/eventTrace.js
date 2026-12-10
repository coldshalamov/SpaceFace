// Deterministic event trace for slice evidence.
//
// This is not analytics and it does not use wall-clock time. It records selected gameplay,
// presentation, and narrative bus events with tick/simTime so replays and browser probes can compare
// current behavior against the 47-A golden tape/telemetry envelope.

export const DEFAULT_TRACE_EVENTS = Object.freeze([
  'flight:modeChanged',
  'ship:thrust',
  'ship:boostStart',
  'ship:boostStop',
  'combat:fire',
  'combat:damage',
  'combat:subsystemDisabled',
  'combat:beamStop',
  'projectile:hit',
  'entity:killed',
  'swarm:word',
  'player:death',
  'player:respawn',
  'ai:stateChange',
  'ai:counterTether',
  'ai:payloadContest',
  'economy:tick',
  'economy:tradeCompleted',
  'credits:changed',
  'scenario:loaded',
  'scenario:factsInitialized',
  'scenario:actorBindings',
  'scenario:beatEntered',
  'scenario:dialogueLine',
  'scenario:factChanged',
  'scenario:branchResolved',
  'tether:attached',
  'tether:latched',
  'tether:cut',
  'tether:released',
  'tether:reel',
  'tether:broken',
  'story:beatAdvanced',
  'comms:popup',
  'graffiti:show',
  'hud:phase',
  'hud:tagFlicker',
  'camera:shake',
  'presentation:cue',
  'presentation:cueSuppressed',
  'presentation:cueApplied',
  'presentation:cameraCue',
  'presentation:vfxCue',
  'presentation:audioCue',
  'presentation:uiCue',
  'presentation:caption',
  'audio:cue',
  'alert',
  'intervention:available',
  'mission:accepted',
  'mission:completed',
  'mission:failed',
  'jump:chargeStart',
  'jump:arrive',
]);

const DEFAULT_CAP = 5000;

export function createDeterministicEventTrace(bus, state, options = {}) {
  if (!bus || typeof bus.on !== 'function') throw new TypeError('event trace requires a bus');
  const events = Array.isArray(options.events) && options.events.length ? options.events : DEFAULT_TRACE_EVENTS;
  const cap = Math.max(1, Math.floor(options.cap || DEFAULT_CAP));
  const records = [];
  let oldest = 0;
  let seq = 0;
  const unsubs = events.map((type) => bus.on(type, (payload) => {
    const record = {
      seq: seq++,
      tick: state && Number.isFinite(state.tick) ? state.tick : 0,
      simTime: round6(state && state.simTime),
      type,
      // ship:thrust is every powered flight frame — sorted Object.keys walk dominated quiet
      // sanitizePayload self time. Typed fast path keeps identical JSON key order.
      payload: (type === 'ship:thrust' && THRUST_TRACE_SANITIZE_FAST)
        ? sanitizeThrustPayload(payload)
        : sanitizePayload(payload),
    };
    // A full trace receives new flight receipts every tick. Overwrite the
    // oldest row without moving the rest of the retained history.
    if (records.length === cap) {
      records[oldest] = record;
      oldest += 1;
      if (oldest === cap) oldest = 0;
    } else {
      records.push(record);
    }
  }));

  return {
    name: 'eventTrace',
    events: events.slice(),
    clear() { records.length = 0; oldest = 0; seq = 0; },
    snapshot() {
      const count = records.length;
      const snapshot = new Array(count);
      let cursor = oldest;
      for (let i = 0; i < count; i += 1) {
        snapshot[i] = sanitizePayload(records[cursor]);
        cursor += 1;
        if (cursor === count) cursor = 0;
      }
      return snapshot;
    },
    dispose() {
      while (unsubs.length) {
        const unsub = unsubs.pop();
        try { unsub(); } catch (_err) {}
      }
    },
  };
}

let THRUST_TRACE_SANITIZE_FAST = true;

/** Bench-only: restore sorted Object.keys sanitize for ship:thrust A/B. */
export function setThrustTraceSanitizeFastForBench(enabled) {
  THRUST_TRACE_SANITIZE_FAST = enabled !== false;
}

export function getThrustTraceSanitizeFastForBench() {
  return THRUST_TRACE_SANITIZE_FAST !== false;
}

/**
 * Typed sanitize for the every-frame ship:thrust envelope.
 * Key order matches Object.keys(payload).sort() for the flightV3 shape so golden
 * JSON.stringify tapes stay byte-identical.
 */
export function sanitizeThrustPayload(payload) {
  if (payload == null || typeof payload !== 'object') return sanitizePayload(payload);
  // Only the known flightV3 envelope takes the fast path. Any other shape falls
  // back so extra/missing keys keep legacy Object.keys().sort() semantics.
  if (!Object.prototype.hasOwnProperty.call(payload, 'boost')
    || !Object.prototype.hasOwnProperty.call(payload, 'id')
    || !Object.prototype.hasOwnProperty.call(payload, 'nozzles')
    || !Object.prototype.hasOwnProperty.call(payload, 'reverse')
    || !Object.prototype.hasOwnProperty.call(payload, 'shipId')
    || !Object.prototype.hasOwnProperty.call(payload, 'strafe')
    || !Object.prototype.hasOwnProperty.call(payload, 'throttle')
    || Object.keys(payload).length !== 7) {
    return sanitizePayload(payload);
  }
  const nozzlesIn = Array.isArray(payload.nozzles) ? payload.nozzles : null;
  if (!nozzlesIn) return sanitizePayload(payload);
  const n = nozzlesIn.length < 40 ? nozzlesIn.length : 40;
  const nozzles = new Array(n);
  for (let i = 0; i < n; i++) {
    const nozzle = nozzlesIn[i];
    if (nozzle == null || typeof nozzle !== 'object'
      || !Object.prototype.hasOwnProperty.call(nozzle, 'angle')
      || !Object.prototype.hasOwnProperty.call(nozzle, 'role')
      || !Object.prototype.hasOwnProperty.call(nozzle, 'strength')
      || Object.keys(nozzle).length !== 3) {
      nozzles[i] = sanitizePayload(nozzle, 1);
      continue;
    }
    // Alphabetical: angle, role, strength — same as sorted Object.keys on the nozzle.
    nozzles[i] = {
      angle: round6(nozzle.angle),
      role: typeof nozzle.role === 'string' ? nozzle.role : sanitizePayload(nozzle.role, 2),
      strength: round6(nozzle.strength),
    };
  }
  return {
    boost: payload.boost,
    id: payload.id,
    nozzles,
    reverse: round6(payload.reverse),
    shipId: payload.shipId,
    strafe: round6(payload.strafe),
    throttle: round6(payload.throttle),
  };
}

export function sanitizePayload(value, depth = 0) {
  if (value == null) return value;
  if (depth > 5) return '[depth]';
  const t = typeof value;
  if (t === 'number') return round6(value);
  if (t === 'string' || t === 'boolean') return value;
  if (Array.isArray(value)) return value.slice(0, 40).map((v) => sanitizePayload(v, depth + 1));
  if (t === 'object') {
    if (value.isVector3 || (typeof value.x === 'number' && typeof value.z === 'number' && Object.keys(value).length <= 4)) {
      return { x: round6(value.x), z: round6(value.z) };
    }
    if (value.isObject3D || value.isMesh || value instanceof Map || value instanceof Set) return undefined;
    const out = {};
    for (const key of Object.keys(value).sort()) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      const v = sanitizePayload(value[key], depth + 1);
      if (v !== undefined) out[key] = v;
    }
    return out;
  }
  return undefined;
}

function round6(value) {
  return Number.isFinite(value) ? Math.round(value * 1e6) / 1e6 : 0;
}
