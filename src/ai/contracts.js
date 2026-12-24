// SG-06 tactical AI contracts. This module contains no game-state access and no side effects.
import { normalizeFactionBehaviorProfile } from './factionBehavior.js';

export const AI_CONTRACT_VERSION = 1;
export const NORMALIZED_SENSOR_FRAME_FLAG = '__spacefaceNormalizedSensorFrame';
export const NORMALIZED_THRUSTER_REQUEST_FLAG = '__spacefaceNormalizedThrusterRequest';
const EMPTY_TRAJECTORY = Object.freeze([]);

export const DirectorPhase = Object.freeze({
  RESPITE: 'respite',
  BUILD: 'build',
  PEAK: 'peak',
  RETREAT: 'retreat',
});

export const SquadRole = Object.freeze({
  LEADER: 'leader',
  STRIKER: 'striker',
  SCREEN: 'screen',
  TUG: 'tug',
  THIEF: 'thief',
  SUPPORT: 'support',
});

export const ObjectiveKind = Object.freeze({
  HOLD: 'hold',
  ENGAGE: 'engage',
  FOCUS: 'focus',
  SCREEN: 'screen',
  TUG: 'tug',
  STEAL: 'steal',
  COUNTER_TETHER_CUT: 'counter_tether_cut',
  COUNTER_TETHER_OVERLOAD: 'counter_tether_overload',
  RETREAT: 'retreat',
  REFORM: 'reform',
});

export const ManeuverKind = Object.freeze({
  HOLD: 'hold',
  INTERCEPT: 'intercept',
  ORBIT: 'orbit',
  SCREEN: 'screen',
  FORMATION: 'formation',
  APPROACH_SOCKET: 'approach_socket',
  ESCAPE_TETHER: 'escape_tether',
  CUT_TETHER: 'cut_tether',
  RETREAT: 'retreat',
  CLEAR_DEADLOCK: 'clear_deadlock',
});

export const ContactKind = Object.freeze({
  SHIP: 'ship',
  PROJECTILE: 'projectile',
  TETHER: 'tether',
  OBJECTIVE: 'objective',
  HAZARD: 'hazard',
  WAYPOINT: 'waypoint',
});

export const ActivityKind = Object.freeze({
  LOITER: 'loiter',
  PATROL_ROUTE: 'patrol_route',
  TRANSIT: 'transit',
  SCAN_APPROACH: 'scan_approach',
  HAIL_HOLD: 'hail_hold',
  ATTACK_RUN: 'attack_run',
  REPOSITION: 'reposition',
  SCREEN: 'screen',
  DISENGAGE: 'disengage',
  RETURN_TO_ANCHOR: 'return_to_anchor',
  FLEE: 'flee',
});

export const RulesOfEngagement = Object.freeze({
  HOLD_FIRE: 'hold_fire',
  DEFENSIVE: 'defensive',
  LAWFUL_WANTED_ONLY: 'lawful_wanted_only',
  WEAPONS_FREE: 'weapons_free',
});

const ACTIVITY_VALUES = new Set(Object.values(ActivityKind));
const ROE_VALUES = new Set(Object.values(RulesOfEngagement));

export function normalizeRoe(value, fallback = RulesOfEngagement.WEAPONS_FREE) {
  const text = String(value || fallback);
  return ROE_VALUES.has(text) ? text : fallback;
}

export function normalizeActivityKind(kind) {
  const text = String(kind);
  return ACTIVITY_VALUES.has(text) ? text : ActivityKind.LOITER;
}

export const TraceLayer = Object.freeze({
  DIRECTOR: 'director',
  SQUAD: 'squad',
  UTILITY: 'utility',
  BEHAVIOR: 'behavior',
  MANEUVER: 'maneuver',
  PERCEPTION: 'perception',
});

export function assertAIPorts(ports) {
  if (!ports || typeof ports !== 'object') throw new TypeError('SG-06 requires an AI ports object');
  requireMethod(ports.sensors, 'frameFor', 'ports.sensors');
  requireMethod(ports.actions, 'list', 'ports.actions');
  requireMethod(ports.actions, 'canStart', 'ports.actions');
  requireMethod(ports.actions, 'start', 'ports.actions');
  requireMethod(ports.actions, 'status', 'ports.actions');
  requireMethod(ports.actions, 'interrupt', 'ports.actions');
  requireMethod(ports.maneuver, 'request', 'ports.maneuver');
  requireMethod(ports.roster, 'listSquads', 'ports.roster');
  if (ports.encounter != null) requireMethod(ports.encounter, 'issue', 'ports.encounter');
  return ports;
}

export function normalizeSensorFrame(frame, entityId, tick) {
  if (frame && typeof frame === 'object' && frame[NORMALIZED_SENSOR_FRAME_FLAG] === true) return frame;
  if (!frame || typeof frame !== 'object') {
    return freezeWithFlag({
      tick,
      self: neutralSelf(entityId),
      contacts: Object.freeze([]),
      events: Object.freeze([]),
    }, NORMALIZED_SENSOR_FRAME_FLAG);
  }
  const self = normalizeSelf(frame.self, entityId);
  const contacts = Array.isArray(frame.contacts)
    ? frame.contacts.map(normalizeContact).filter(Boolean).sort(contactOrder)
    : [];
  const events = Array.isArray(frame.events)
    ? frame.events.map(normalizeEvent).filter(Boolean)
    : [];
  return freezeWithFlag({
    tick: finiteInt(frame.tick, tick),
    self: Object.freeze(self),
    contacts: Object.freeze(contacts),
    events: Object.freeze(events),
  }, NORMALIZED_SENSOR_FRAME_FLAG);
}

export function makeTrustedSensorFrame(frame, entityId, tick, options = {}) {
  if (!frame || typeof frame !== 'object') return normalizeSensorFrame(frame, entityId, tick);
  if (frame[NORMALIZED_SENSOR_FRAME_FLAG] === true) return frame;
  const freeze = resultFreezer(options.freezeResults);
  return freezeWithFlag({
    tick: finiteInt(frame.tick, tick),
    self: frame.self || neutralSelf(entityId),
    contacts: freeze(Array.isArray(frame.contacts) ? frame.contacts : []),
    events: freeze(Array.isArray(frame.events) ? frame.events : []),
  }, NORMALIZED_SENSOR_FRAME_FLAG, freeze);
}

export function normalizeActionDef(def) {
  if (!def || typeof def !== 'object' || typeof def.id !== 'string' || !def.id) return null;
  if (def.__spacefaceTacticalActionDef === true) return def;
  const tags = Array.isArray(def.tags) ? [...new Set(def.tags.filter((v) => typeof v === 'string'))].sort() : [];
  return Object.freeze({
    id: def.id,
    tags: Object.freeze(tags),
    minCommitTicks: finiteInt(def.minCommitTicks, 12),
    switchMargin: finite(def.switchMargin, 0.08),
    range: finite(def.range, 0),
    preferredRange: finite(def.preferredRange, finite(def.range, 0) * 0.75),
    targetKinds: Object.freeze(Array.isArray(def.targetKinds) ? def.targetKinds.slice().sort() : []),
    metadata: Object.freeze(isPlainObject(def.metadata) ? { ...def.metadata } : {}),
  });
}

export function makeThrusterRequest(entityId, tick, values = {}, options = {}) {
  const freeze = typeof options.freeze === 'function' ? options.freeze : Object.freeze;
  const forceLocal = values.forceLocal || {};
  const trajectory = Array.isArray(values.trajectory) && values.trajectory.length
    ? values.trajectory.slice(0, 8).map((point) => freeze({
        x: finite(point && point.x, 0),
        z: finite(point && point.z, 0),
        tick: finiteInt(point && point.tick, tick),
      }))
    : EMPTY_TRAJECTORY;
  const request = {
    version: AI_CONTRACT_VERSION,
    entityId,
    tick,
    kind: values.kind || ManeuverKind.HOLD,
    forceLocal: freeze({
      forward: clamp(finite(forceLocal.forward, 0), -1, 1),
      right: clamp(finite(forceLocal.right, 0), -1, 1),
    }),
    torqueYaw: clamp(finite(values.torqueYaw, 0), -1, 1),
    boost: !!values.boost,
    brake: !!values.brake,
    targetHeading: wrapAngle(finite(values.targetHeading, 0)),
    horizonTicks: clamp(finiteInt(values.horizonTicks, 30), 1, 240),
    trajectory: freeze(trajectory),
    reason: String(values.reason || 'no_reason'),
  };
  // A plan's frozen steering goal rides its request (and every retick of it) to the maneuver
  // port, where the steering motor flies it between plans.
  if (values.goal != null && typeof values.goal === 'object') request.goal = values.goal;
  return freezeWithFlag(request, NORMALIZED_THRUSTER_REQUEST_FLAG, freeze);
}

export function stableId(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return `n:${value}`;
  return `s:${String(value)}`;
}

// Squad and action ties order typed keys. Engagement and predation prefer
// numeric entity order, using the same typed keys to break numeric ties.
export function compareIdKeys(a, b) {
  return stableId(a).localeCompare(stableId(b));
}

export function compareEntityIds(a, b) {
  const an = Number(a), bn = Number(b);
  if (Number.isFinite(an) && Number.isFinite(bn) && an !== bn) return an - bn;
  return compareIdKeys(a, b);
}

/**
 * SF-057 member-level sighting check, for directive overrides that re-point an objective at a
 * target the squad's merged record does not describe (a dispatched mark, an ambush's prey, a
 * doctrine-selected kill). The member's own contact row is the only honest evidence available
 * at that seam. Returns true when the member's contact is a live sighting, false when a
 * visibility-tracking producer reports it stale or not at all, and undefined when the producer
 * never publishes `visible` — legacy fixtures keep their pre-gate shape.
 */
export function memberObservedTarget(perception, targetId) {
  if (!perception || !Array.isArray(perception.contacts) || targetId == null) return undefined;
  const key = stableId(targetId);
  let tracked = false;
  let contact = null;
  for (const row of perception.contacts) {
    if (!row) continue;
    if (row.visible !== undefined && row.visible !== null) tracked = true;
    if (row.id != null && stableId(row.id) === key) contact = row;
  }
  if (!tracked) return undefined;
  if (!contact) return false;
  return contact.visible === true;
}

export function hashUnit(seed, ...parts) {
  let h = (Number(seed) >>> 0) || 0x9e3779b9;
  const text = parts.map(stableId).join('|');
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
    h ^= h >>> 13;
  }
  return (h >>> 0) / 0x100000000;
}

export function clamp(value, min, max) {
  return value < min ? min : (value > max ? max : value);
}

export function saturate(value) {
  return clamp(value, 0, 1);
}

export function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

export function finiteInt(value, fallback = 0) {
  return Number.isInteger(value) ? value : fallback;
}

export function wrapAngle(angle) {
  let value = Number.isFinite(angle) ? angle : 0;
  if (Math.abs(value) > Math.PI * 3) value %= Math.PI * 2;
  while (value > Math.PI) value -= Math.PI * 2;
  while (value < -Math.PI) value += Math.PI * 2;
  return value;
}

export function length2(x, z) {
  return Math.hypot(x, z);
}

export function distance2(a, b) {
  return Math.hypot(finite(a && a.x) - finite(b && b.x), finite(a && a.z) - finite(b && b.z));
}

export function unit2(x, z, fallbackX = 1, fallbackZ = 0) {
  const len = Math.hypot(x, z);
  return len > 1e-9 ? { x: x / len, z: z / len } : { x: fallbackX, z: fallbackZ };
}

function requireMethod(target, name, label) {
  if (!target || typeof target[name] !== 'function') throw new TypeError(`${label}.${name}() is required`);
}

function neutralSelf(entityId) {
  return Object.freeze({
    id: entityId,
    team: null,
    pos: Object.freeze({ x: 0, z: 0 }),
    vel: Object.freeze({ x: 0, z: 0 }),
    rot: 0,
    radius: 1,
    hullFraction: 1,
    moraleImmune: false,
    arenaPursuit: false,
    bodyDodge: true,
    bodyDodgeTier: 'medium',
    swarmSpecialistKind: null,
    swarmWardTargetId: null,
    energyFraction: 1,
    heatFraction: 0,
    disabled: false,
    tumbling: false,
    recovering: false,
    tethered: false,
    capabilities: Object.freeze([]),
    subsystemFractions: Object.freeze({}),
    activity: null,
    roe: 'weapons_free',
    combatDoctrineId: null,
    factionBehavior: null,
    ramAuthorized: false,
    woundedFallbackSpent: false,
    turretPhaseEdges: Object.freeze([]),
    turretsLost: 0,
    operationalMassBand: 'medium',
    mobilityBand: 'medium',
    cargoBand: 'empty',
    tetherabilityBand: 'good',
  });
}

function normalizeSelf(value, entityId) {
  if (!value || typeof value !== 'object') return neutralSelf(entityId);
  const operationalMassBand = normalizeBand(value.operationalMassBand, ['light', 'medium', 'heavy', 'capital'], 'medium');
  const dodgeTier = ['fodder', 'light', 'medium', 'heavy', 'capital'].includes(value.bodyDodgeTier)
    ? value.bodyDodgeTier : operationalMassBand;
  const self = {
    id: value.id == null ? entityId : value.id,
    team: value.team == null ? null : value.team,
    pos: freezeVec(value.pos),
    vel: freezeVec(value.vel),
    rot: wrapAngle(finite(value.rot, 0)),
    radius: Math.max(0.1, finite(value.radius, 1)),
    hullFraction: saturate(finite(value.hullFraction, 1)),
    moraleImmune: value.moraleImmune === true,
    arenaPursuit: value.arenaPursuit === true,
    bodyDodge: value.bodyDodge !== false,
    bodyDodgeTier: dodgeTier,
    swarmSpecialistKind: ['warden', 'jackal', 'anchor'].includes(value.swarmSpecialistKind)
      ? value.swarmSpecialistKind : null,
    swarmWardTargetId: value.swarmSpecialistKind === 'warden'
      && Number.isSafeInteger(value.swarmWardTargetId) && value.swarmWardTargetId >= 0
      ? value.swarmWardTargetId : null,
    energyFraction: saturate(finite(value.energyFraction, 1)),
    heatFraction: saturate(finite(value.heatFraction, 0)),
    disabled: !!value.disabled,
    tumbling: value.tumbling === true,
    recovering: value.recovering === true,
    tethered: !!value.tethered,
    capabilities: Object.freeze(Array.isArray(value.capabilities) ? [...new Set(value.capabilities)].sort() : []),
    subsystemFractions: Object.freeze(isPlainObject(value.subsystemFractions) ? { ...value.subsystemFractions } : {}),
    activity: normalizeActivityView(value.activity),
    roe: normalizeRoe(value.roe),
    combatDoctrineId: normalizeDoctrineIdView(value.combatDoctrineId),
    factionBehavior: normalizeFactionBehaviorProfile(value.factionBehavior),
    // The doctrine corridor forecasts with the battery's true bolt speed when the frame carries it.
    aimProjectileSpeed: Number.isFinite(value.aimProjectileSpeed) && value.aimProjectileSpeed > 0
      ? value.aimProjectileSpeed
      : null,
    ramAuthorized: value.ramAuthorized === true,
    woundedFallbackSpent: value.woundedFallbackSpent === true,
    turretPhaseEdges: Object.freeze(
      (Array.isArray(value.turretPhaseEdges) ? value.turretPhaseEdges : [])
        .filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b)),
    turretsLost: Math.max(0, Math.floor(finite(value.turretsLost, 0))),
    operationalMassBand,
    mobilityBand: normalizeBand(value.mobilityBand, ['low', 'medium', 'high'], 'medium'),
    cargoBand: normalizeBand(value.cargoBand, ['empty', 'light', 'valuable', 'rich'], 'empty'),
    tetherabilityBand: normalizeBand(value.tetherabilityBand, ['poor', 'fair', 'good', 'excellent'], 'good'),
  };
  // Keep a carried occupant token and an explicit alive flag. A missing flag stays missing
  // so an id-only sensor self is still the same body; inventing either field would retarget the wing.
  // This frozen owner-issued sample carries runtime-only provenance. Copying it would lose
  // that attestation; arbitrary frame/entity metadata remains untrusted at doctrine validation.
  if (value.mothlightGunCadence) self.mothlightGunCadence = value.mothlightGunCadence;
  const generation = value.occupantGeneration;
  if (generation != null && generation !== '') self.occupantGeneration = generation;
  if (Object.prototype.hasOwnProperty.call(value, 'alive')) self.alive = value.alive;
  return self;
}

function normalizeContact(value) {
  if (!value || typeof value !== 'object' || value.id == null || typeof value.kind !== 'string') return null;
  return Object.freeze({
    id: value.id,
    kind: value.kind,
    team: value.team == null ? null : value.team,
    classification: typeof value.classification === 'string' ? value.classification : 'unknown',
    pos: freezeVec(value.pos),
    vel: freezeVec(value.vel),
    radius: Math.max(0, finite(value.radius, 0)),
    planarRadius: Math.max(0, finite(value.planarRadius, 0)),
    alive: value.alive !== false,
    valid: value.valid !== false,
    visible: value.visible !== false,
    confidence: saturate(finite(value.confidence, 1)),
    threat: saturate(finite(value.threat, 0)),
    hostile: value.hostile === true ? true : (value.hostile === false ? false : null),
    targetId: value.targetId == null ? null : value.targetId,
    ownerId: value.ownerId == null ? null : value.ownerId,
    attachmentId: value.attachmentId == null ? null : value.attachmentId,
    sourceSocketId: value.sourceSocketId == null ? null : String(value.sourceSocketId),
    targetSocketId: value.targetSocketId == null ? null : String(value.targetSocketId),
    ownedBySelf: !!value.ownedBySelf,
    exposed: !!value.exposed,
    tethered: !!value.tethered,
    disabled: !!value.disabled,
    tumbling: value.tumbling === true,
    objectiveValue: Math.max(0, finite(value.objectiveValue, 0)),
    massClass: Math.max(0, finite(value.massClass, 1)),
    operationalMassBand: normalizeBand(value.operationalMassBand, ['light', 'medium', 'heavy', 'capital'], 'medium'),
    mobilityBand: normalizeBand(value.mobilityBand, ['low', 'medium', 'high'], 'medium'),
    cargoBand: normalizeBand(value.cargoBand, ['empty', 'light', 'valuable', 'rich'], 'empty'),
    tetherabilityBand: normalizeBand(value.tetherabilityBand, ['poor', 'fair', 'good', 'excellent'], 'good'),
    tags: Object.freeze(Array.isArray(value.tags) ? [...new Set(value.tags)].sort() : []),
  });
}

function normalizeEvent(value) {
  if (!value || typeof value !== 'object' || typeof value.type !== 'string') return null;
  return Object.freeze({
    type: value.type,
    sourceId: value.sourceId == null ? null : value.sourceId,
    targetId: value.targetId == null ? null : value.targetId,
    magnitude: finite(value.magnitude, 0),
    tags: Object.freeze(Array.isArray(value.tags) ? value.tags.slice().sort() : []),
  });
}

function freezeVec(value) {
  return Object.freeze({ x: finite(value && value.x, 0), z: finite(value && value.z, 0) });
}

function normalizeActivityView(value) {
  if (!value || typeof value !== 'object') return null;
  const kind = normalizeActivityKind(value.kind);
  return Object.freeze({
    kind,
    reason: String(value.reason || kind),
    anchor: value.anchor ? freezeVec(value.anchor) : null,
    leashRadius: Math.max(1, finite(value.leashRadius, 2600)),
    preferredRange: Math.max(0, finite(value.preferredRange, 0)),
    startedTick: finiteInt(value.startedTick, 0),
    deadlineTick: Number.isInteger(value.deadlineTick) ? value.deadlineTick : null,
    targetId: value.targetId == null ? null : value.targetId,
    routeId: value.routeId == null ? null : String(value.routeId),
    encounterId: value.encounterId == null ? null : String(value.encounterId),
  });
}

function normalizeDoctrineIdView(value) {
  const id = String(value || '');
  return ['interceptor_flyby', 'brawler_commit', 'tether_control_raider', 'ranged_disengager',
    'field_anchor_controller', 'capital_broadside', 'escort_screen', 'pack_pursuit'].includes(id)
    ? id
    : null;
}

function normalizeBand(value, values, fallback) {
  const text = String(value || '');
  return values.includes(text) ? text : fallback;
}

function freezeWithFlag(value, flag, freeze = Object.freeze) {
  Object.defineProperty(value, flag, { value: true });
  return freeze(value);
}

// Inspection and replay own frozen records. The live path borrows mutable
// results until the next decision and needs the same writer without a copy.
export function resultFreezer(freezeResults) {
  return freezeResults === false ? identity : Object.freeze;
}

function identity(value) {
  return value;
}

export function contactOrder(a, b) {
  const ak = `${a.kind}|${stableId(a.id)}`;
  const bk = `${b.kind}|${stableId(b.id)}`;
  return ak < bk ? -1 : (ak > bk ? 1 : 0);
}

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
