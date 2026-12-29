import { finite, clampNumber } from '../core/math.js';
import { ninthMouthRecordHasCustody } from './ceresNinthMouthBodies.js';
import { ceresWorkfleetRecordHasCustody } from '../data/ceresWorkfleetHardware.js';
import { lanternWardRecordHasCustody } from '../data/lanternWardHardware.js';
// Pure catch-up kernels. No renderer, bus, or live-entity mutation.

import { SIM_TIER } from './activityClassification.js';

export const INTENT_KIND = Object.freeze({
  PATROL: 'patrol',
  TRAVEL: 'travel',
  DOCK: 'dock',
  MINE: 'mine',
  ESCORT: 'escort',
  FLEE: 'flee',
  LOITER: 'loiter',
});

const INTENT_KINDS = new Set(Object.values(INTENT_KIND));

function wrapAngle(a) {
  let r = finite(a);
  // Catch-up may span a long absence or restore an unwrapped finite rotation. Reduce
  // first: subtraction is proportional to elapsed turns and stops making progress at
  // large magnitudes, which would freeze Continue/the far-record sweep forever.
  if (Math.abs(r) > Math.PI * 3) r %= Math.PI * 2;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

export function normalizeIntent(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const kind = INTENT_KINDS.has(raw.kind) ? raw.kind : null;
  if (!kind) return null;
  return {
    kind,
    routeId: raw.routeId != null ? String(raw.routeId) : null,
    segmentIndex: Number.isFinite(raw.segmentIndex) ? Math.max(0, Math.floor(raw.segmentIndex)) : 0,
    targetRecordId: raw.targetRecordId != null ? String(raw.targetRecordId) : null,
    startT: finite(raw.startT),
    endT: finite(raw.endT),
    parameters: raw.parameters && typeof raw.parameters === 'object' && !Array.isArray(raw.parameters)
      ? { ...raw.parameters }
      : {},
    resultSeed: Number.isFinite(raw.resultSeed) ? (raw.resultSeed >>> 0) : 0,
  };
}

export function ballisticDrift(pos, vel, rot, angVel, dt) {
  const t = Math.max(0, finite(dt));
  const px = finite(pos && pos.x);
  const pz = finite(pos && pos.z);
  const vx = finite(vel && vel.x);
  const vz = finite(vel && vel.z);
  return {
    pos: { x: px + vx * t, z: pz + vz * t },
    vel: { x: vx, z: vz },
    rot: wrapAngle(finite(rot) + finite(angVel) * t),
    angVel: finite(angVel),
  };
}

export function itineraryProgressFromSpec(spec, simTime) {
  if (!spec) return 0;
  const start = finite(spec.startT), end = finite(spec.endT);
  if (end <= start) return simTime >= end ? 1 : 0;
  return clampNumber((finite(simTime) - start) / (end - start), 0, 1);
}

function validIntent(intent) {
  return intent && typeof intent === 'object' && !Array.isArray(intent) && INTENT_KINDS.has(intent.kind);
}

export function itineraryProgress(intent, simTime) {
  return validIntent(intent) ? itineraryProgressFromSpec(intent, simTime) : 0;
}

// Read the current endpoints and clocks directly. Normalizing a durable copy here
// would either allocate on every probe or hide a course correction behind a cache.
export function itinerarySegment(spec) {
  if (!validIntent(spec)) return null;
  const p = spec.parameters;
  if (!p || Array.isArray(p)) return null;
  const from = p.from, to = p.to;
  if (!from || !to || !Number.isFinite(from.x) || !Number.isFinite(from.z)
      || !Number.isFinite(to.x) || !Number.isFinite(to.z)) return null;
  return p;
}

function sampleRoute(spec, simTime, out, velocity) {
  const route = itinerarySegment(spec);
  if (!route || !out) return null;
  const { from, to } = route;
  if (velocity) {
    // Before departure, predictors still need cruise velocity. After arrival the ship stops.
    const end = finite(spec.endT), span = end - finite(spec.startT);
    const moving = span > 0 && finite(simTime) < end;
    out.x = moving ? (to.x - from.x) / span : 0;
    out.z = moving ? (to.z - from.z) / span : 0;
  } else {
    const u = itineraryProgressFromSpec(spec, simTime);
    out.x = from.x + (to.x - from.x) * u;
    out.z = from.z + (to.z - from.z) * u;
  }
  return out;
}

export function itineraryPositionInto(intent, simTime, out) {
  return sampleRoute(intent, simTime, out, false);
}

export function itineraryVelocityInto(intent, simTime, out) {
  return sampleRoute(intent, simTime, out, true);
}

export function regenerateVital(current, max, rate, dt) {
  if (!Number.isFinite(current) || !Number.isFinite(max)) return current;
  const t = Math.max(0, finite(dt));
  const r = finite(rate);
  return clampNumber(current + r * t, 0, max);
}

// A hardware owner can hold a pose only through its saved itinerary.
// Ordinary traffic uses intent and has no custody record to validate.
function heldByItinerary(record) {
  return record.itinerary && (ceresWorkfleetRecordHasCustody(record)
    || ninthMouthRecordHasCustody(record) || lanternWardRecordHasCustody(record));
}

// The allocating API detaches the vectors, including for a moving route.
// Shelf and catch-up callers can instead advance a record's own vectors.
export function advanceWorldRecord(record, fromT, toT, context = {}) {
  return advanceRecord(record, fromT, toT, context, true);
}

export function advanceWorldRecordInto(record, fromT, toT, context = {}, projectedRoute = undefined) {
  return advanceRecord(record, fromT, toT, context, false, projectedRoute);
}

function advanceRecord(record, fromT, toT, context, copy, projectedRoute) {
  if (!record || typeof record !== 'object') return null;
  const result = copy ? { ...record } : record;
  // The allocating API detaches vectors on EVERY return path (including the
  // frozen early returns below) — a caller mutating the copy's pos/vel must
  // never alias the source record's vectors.
  if (copy) {
    if (record.pos && typeof record.pos === 'object') result.pos = { ...record.pos };
    if (record.vel && typeof record.vel === 'object') result.vel = { ...record.vel };
  }
  const b = finite(toT), dt = b - finite(fromT);
  if (!(dt > 0) || record.alive === false || record.outcome === 'destroyed' || record.outcome === 'defeated') return result;
  if (context.unresolvedPlayerCombat === true) {
    result.abstractTier = SIM_TIER.S0_EXACT;
    return result;
  }
  if (heldByItinerary(record)) {
    result.lastExactT = b;
    result.lastObservedT = b;
    return result;
  }
  if (copy) {
    result.pos = { x: finite(record.pos?.x), z: finite(record.pos?.z) };
    result.vel = { x: finite(record.vel?.x), z: finite(record.vel?.z) };
    result.rot = finite(record.rot);
    result.angVel = finite(record.angVel);
  }
  return advanceMotion(result, b, dt, projectedRoute);
}

const _itineraryScratch = { x: 0, z: 0 };
const _driftScratch = { x: 0, z: 0, vx: 0, vz: 0 };

function projectDrift(x, z, vel, dt) {
  const next = _driftScratch;
  next.vx = finite(vel?.x);
  next.vz = finite(vel?.z);
  next.x = x + next.vx * dt;
  next.z = z + next.vz * dt;
  return next;
}

// A range probe never changes an out-of-range record. A non-travel intent
// can still name a survey position, but its hull drifts when admitted.
export function advanceWorldRecordInDisc(record, toT, dt, x, z, radius2) {
  const along = record.intent && itineraryPositionInto(record.intent, toT, _itineraryScratch);
  const drift = along ? null : projectDrift(record.pos.x, record.pos.z, record.vel, dt);
  const dx = (along ? finite(along.x) : drift.x) - x;
  const dz = (along ? finite(along.z) : drift.z) - z;
  if (!(dx * dx + dz * dz <= radius2)) return false;
  if (record.alive !== false && record.outcome !== 'destroyed' && record.outcome !== 'defeated' && !heldByItinerary(record)) {
    advanceMotion(record, toT, dt, along, drift);
  }
  return true;
}

function advanceMotion(record, b, dt, projectedRoute, drift) {
  const intent = record.intent;
  const moving = intent && !Array.isArray(intent) && (intent.kind === INTENT_KIND.TRAVEL
    || intent.kind === INTENT_KIND.ESCORT || intent.kind === INTENT_KIND.PATROL);
  const along = moving && (projectedRoute === undefined
    ? itineraryPositionInto(intent, b, _itineraryScratch) : projectedRoute);
  const pos = record.pos && typeof record.pos === 'object'
    ? record.pos
    : (record.pos = { x: 0, z: 0 });
  const vel = record.vel && typeof record.vel === 'object'
    ? record.vel
    : (record.vel = { x: 0, z: 0 });
  if (along) {
    pos.x = along.x; pos.z = along.z;
    vel.x = 0; vel.z = 0;
  } else {
    if (!drift || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) {
      drift = projectDrift(finite(pos.x), finite(pos.z), vel, finite(dt));
    }
    pos.x = drift.x; pos.z = drift.z;
    vel.x = drift.vx; vel.z = drift.vz;
    const spin = finite(record.angVel);
    record.rot = wrapAngle(finite(record.rot) + spin * finite(dt));
    record.angVel = spin;
  }
  const regen = typeof record.regeneration === 'object' ? record.regeneration : null;
  record.shield = regenerateVital(record.shield, record.shieldMax, regen?.shieldRate, dt);
  record.hull = regenerateVital(record.hull, record.hullMax, regen?.hullRate, dt);
  record.lastExactT = b;
  record.lastObservedT = b;
  record.abstractTier = record.abstractTier || SIM_TIER.S2_ABSTRACT;
  return record;
}

export function advanceResourceBody(record, fromT, toT, context = {}) {
  if (!record || typeof record !== 'object') return null;
  const a = finite(fromT);
  const b = finite(toT);
  const dt = b - a;
  if (!(dt > 0)) return { ...record };
  if (record.outcome === 'destroyed') {
    return { ...record, lastObservedT: b };
  }
  const drifted = ballisticDrift(record.pos, record.vel, record.rot, record.angVel, dt);
  const policy = record.recoveryPolicy && typeof record.recoveryPolicy === 'object' ? record.recoveryPolicy : {};
  if (record.outcome === 'depleted' && policy.recoverDepleted !== true && context.allowRecovery !== true) {
    return { ...record, lastObservedT: b };
  }
  const oreMax = Number.isFinite(record.oreHpMax) ? record.oreHpMax : record.oreHp;
  const yieldMax = Number.isFinite(record.yieldMaxU) ? record.yieldMaxU : record.yieldRemainingU;
  // Rock regrowth (WORLD slice 3): a worked rock rests `quietS` after its last cut, then refills
  // linearly to its stock body over `recoverS`. Linear ⇒ incremental advances equal the closed form,
  // so any read cadence (materialize, Continue, a later read) lands on the same value.
  let oreRate = policy.oreRate;
  let yieldRate = policy.yieldRate;
  let healDt = dt;
  const regrowth = context.regrowth;
  if (regrowth && record.outcome === 'active' && Number(regrowth.recoverS) > 0) {
    const healFrom = Math.max(a, finite(record.lastMinedT) + finite(regrowth.quietS));
    healDt = Math.max(0, b - healFrom);
    oreRate = Number.isFinite(oreMax) ? oreMax / regrowth.recoverS : 0;
    yieldRate = Number.isFinite(yieldMax) ? yieldMax / regrowth.recoverS : 0;
  }
  const oreHp = regenerateVital(record.oreHp, oreMax, oreRate, healDt);
  const yieldRemainingU = regenerateVital(record.yieldRemainingU, yieldMax, yieldRate, healDt);
  const recovered = record.outcome === 'depleted'
    && Number.isFinite(oreHp) && oreHp > 0
    && (!Number.isFinite(record.yieldRemainingU) || yieldRemainingU > 0);
  return {
    ...record,
    pos: drifted.pos,
    vel: drifted.vel,
    rot: drifted.rot,
    angVel: drifted.angVel,
    oreHp,
    yieldRemainingU,
    pctEjected: Number.isFinite(oreMax) && oreMax > 0
      ? clampNumber(1 - oreHp / oreMax, 0, 1)
      : record.pctEjected,
    // A healed rock has no fractional ore owed from the cut that worked it.
    _oreCarry: regrowth && Number.isFinite(oreMax) && oreHp >= oreMax ? 0
      : (Number.isFinite(record._oreCarry) ? record._oreCarry : 0),
    outcome: recovered ? 'active' : record.outcome,
    depletedAtT: recovered ? null : record.depletedAtT,
    lastObservedT: b,
    recoveryContext: context && context.fieldId ? String(context.fieldId) : record.recoveryContext || null,
  };
}

export function resolveScheduledWorldEvent(event, state) {
  if (!event || typeof event !== 'object') return { resolved: false, reason: 'missing' };
  const due = finite(event.atT, finite(event.nextEventAtT, -1));
  const now = finite(state && state.simTime);
  if (!(due >= 0) || now < due) return { resolved: false, reason: 'not-due' };
  return {
    resolved: true,
    eventId: event.id != null ? String(event.id) : null,
    kind: event.kind != null ? String(event.kind) : 'unknown',
    resultSeed: Number.isFinite(event.resultSeed) ? (event.resultSeed >>> 0) : 0,
    atT: due,
  };
}

/**
 * Consume a durable scheduled wake exactly once.  A due wake is an edge, not a level: callers
 * must store the returned record (or use `acknowledgeScheduledWorldWake`) before classifying the
 * next fixed step.  The operation is pure so save/reload and an uninterrupted catch-up take the
 * same branch for the same record, timestamp, and seed.
 */
export function consumeScheduledWorldWake(record, simTime, options = {}) {
  if (!record || typeof record !== 'object') {
    return { consumed: false, record: record || null, event: null };
  }
  const due = Number.isFinite(record.nextEventAtT) ? record.nextEventAtT : -1;
  const now = finite(simTime, -1);
  if (!(due >= 0) || now < due) {
    return { consumed: false, record: { ...record }, event: null };
  }

  const scheduled = Array.isArray(record.scheduledEventIds)
    ? record.scheduledEventIds.map((id) => String(id)).filter(Boolean)
    : [];
  const supplied = options.event && typeof options.event === 'object' ? options.event : null;
  const event = resolveScheduledWorldEvent({
    ...(supplied || {}),
    atT: Number.isFinite(supplied && supplied.atT) ? supplied.atT : due,
    id: supplied && supplied.id != null
      ? supplied.id
      : (scheduled.length === 1 ? scheduled[0] : null),
    resultSeed: Number.isFinite(supplied && supplied.resultSeed)
      ? supplied.resultSeed
      : (Number.isFinite(record.resultSeed) ? record.resultSeed : 0),
  }, { simTime: now });
  if (!event.resolved) return { consumed: false, record: { ...record }, event: null };

  // If an event id identifies the due wake, acknowledge only that id.  A list with no
  // corresponding due event is retained: it may contain future event identities not represented
  // by this legacy scalar wake timestamp.
  const eventId = event.eventId;
  let scheduledEventIds = scheduled;
  if (eventId) scheduledEventIds = scheduled.filter((id) => id !== eventId);
  const requestedNext = Number.isFinite(options.nextEventAtT)
    ? options.nextEventAtT
    : (Number.isFinite(supplied && supplied.nextEventAtT) ? supplied.nextEventAtT : -1);
  const nextEventAtT = requestedNext > now ? requestedNext : null;
  if (Array.isArray(options.nextScheduledEventIds)) {
    scheduledEventIds = options.nextScheduledEventIds.map((id) => String(id)).filter(Boolean);
  } else if (Array.isArray(supplied && supplied.nextScheduledEventIds)) {
    scheduledEventIds = supplied.nextScheduledEventIds.map((id) => String(id)).filter(Boolean);
  }
  return {
    consumed: true,
    event,
    record: {
      ...record,
      nextEventAtT,
      scheduledEventIds,
      lastObservedT: Math.max(Number.isFinite(record.lastObservedT) ? record.lastObservedT : 0, now),
    },
  };
}
