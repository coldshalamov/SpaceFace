// Travel lanes — physical, segmented lane infrastructure on an atlas edge (ADR D8, Wave 3 W3-C).
//
// WHAT THIS IS: a MODIFIER, and a small one. Inside a lane segment volume, with the pilot's own
// travel drive Engaged, this system multiplies that drive's ceiling and ramp rate. That is the
// entire mechanic. THE LANE BOOSTS YOUR OWN DRIVE; IT NEVER TELEPORTS.
//
// WHAT THIS IS NOT — and D9.8 is binding here: not a warp, not a tunnel, not a disguised loading
// screen, not an instanced system. SpaceFace is ONE CONTINUOUS PLANE. A lane segment is a real route
// edge in the same world the player is already flying. Search this file for a position assignment on
// the player and you will find none: it never writes `player.pos`. The Helios–Tethys LANE never
// writes `player.vel` or any impulse. The Ceres sling ring is a local catapult toy: aligned bodies
// inside the cylinder get along-axis acceleration through the physics-authority membrane and a
// drive-ceiling lift. It does not teleport.
//
// ─── ZERO NEW PHYSICS. This is the point of the packet ────────────────────────────────────────────
//
// Every physical effect below is produced by machinery that already shipped. This system supplies
// INPUTS to it and nothing else:
//
//   • The boost. `propulsionKernel.normalizeTravelDrive` already reads optional `ceiling` /
//     `rampRate` / `rampMult` overrides off the drive block, and its comment says why they exist:
//     "so a lane volume (D8) can multiply the drive's own numbers without the kernel knowing
//     anything about lanes". We write those three numbers. The kernel's D5 governor ramp does the
//     rest — the governor is SHAPED, never bypassed.
//
//   • The slowdown. We do NOT decelerate anybody. Entering a disrupted segment sets ONE boolean,
//     `state.player.travelDrive.disrupted`, which `input.js:116-122` already reads. That forces the
//     latch to Cooldown and — because the cooldown branch resets `cooldownT` every tick while the
//     flag is held — pins it there. A non-engaged drive makes `advanceTravelDrive` take its DECAY
//     branch, which reports `physicsEarnedMomentum` and lets the existing exponential SPEND the
//     excess velocity. That is the confiscation-free slowdown D8 asks for, and it is zero lines of
//     new deceleration logic. The kernel's own philosophy — "momentum earned through play is spent,
//     not confiscated" — carries the whole feature.
//
//   • The ambush. `encounterDirector.requestAuthoredEncounter` places the pirates. We choose a shape
//     (`ambush_snare`, whose authored `zoneTypes` literally include `ambush_lane`) and an anchor.
//
//   • The sling ring. `queuePhysicsImpulse` is the same membrane dockingCorridor / fields already
//     use (a·mass·dt, never a velocity write). Aligned bodies get along-axis accel and a ceiling
//     lift so the governor can hold 2× cruise; on that exit we seed `travelDrive.cap` while the
//     latch is not Engaged so the kernel's decay branch reports `physicsEarnedMomentum` and the
//     speed is kept, not confiscated. Off-axis bodies get a perpendicular kick (PQ-028.01) that
//     turns a thrown light into a long-range projectile — still an impulse, never a pos write.
//     An operational claim Throughline (`from`/`to`) becomes this same cylinder (PQ-028.02).
//
// ─── Why this system remains a read model, not a save writer ─────────────────────────────────────
//
// The authored Helios–Tethys lane is DERIVED from frozen global origins. Manufactured Throughlines
// are persisted by their owning claim as stable construction records. This system only derives
// geometry and a live readout from those owners; it never serializes a second copy. Restore a save
// and both route families recompute from their authoritative inputs. `state.travelLanes` remains a
// PUBLISHED READOUT plus spawn bookkeeping. The bookkeeping is rebuilt from the live bodies at a
// load boundary. The chain's own beacons and haulers are saved as entity rows
// (`isLaneInfrastructureBody`): this owner runs on the calendar clock, so a lane that had to
// re-materialize from nothing would stay empty for up to a period and regain one beacon per run.
//
// This matters beyond convenience: `src/save/saveSystem.js` is an explicit per-system whitelist, and
// adding another travel-owned save key would create competing route truth. Deriving instead of
// storing is both cheaper and the same "derived read model, not a registry" posture ADR D2 chose
// for the Atlas.
//
// Determinism: no `Math.random`, no `Date.now`. Traffic position is a closed-form function of
// `state.simTime`, so it is reproducible from the clock alone and holds no integrated state.

import { finite } from '../core/math.js';
import { resolveTravelCeiling } from '../core/flight/propulsionKernel.js';
import { resolvePropulsionProfile } from '../core/flight/propulsionCatalog.js';
import { queuePhysicsImpulse } from '../core/physicsAuthority.js';
import { entityNeedsPhysics } from '../world/activityAdmission.js';
import { occupantGenerationOf } from '../core/entity.js';
import { sectorLocalToGlobalForSector, sectorMembershipAtGlobal } from '../data/sectorCoordinates.js';
import { SECTOR_ANCHORS } from '../data/sectorAnchors.js';
import { LANE_HELIOS_TETHYS, LANE_HELIOS_CERES, buildLaneGeometry, laneDisruptionHeadline } from '../data/travelLaneRoutes.js';
import { indexedShipLikeScan } from '../world/livingWorldViews.js';
import { queryLane, queryTypes } from '../core/entityQuery.js';
import { FREIGHT_SPINE } from '../data/travelChoices.js';

export const TRAVEL_LANE_SCHEMA = 'travel_lane_v1';

/** Beacons materialize only within this range of the player (the "47a recipe": lazily spawning a
 *  chain protects the golden and costs nothing when nobody is near it). */
const BEACON_SPAWN_RANGE_WU = 3200;

/**
 * Hard cap on lane entities. The Helios–Tethys chain is 14 beacons, so this is not a tight budget —
 * it is a guarantee that a future longer lane can never spawn an unbounded chain.
 */
const BEACON_MAX_ACTIVE = 20;

/** Lane traffic roster size. Fixed, small, and spawned once — see `_updateTraffic`. */
const TRAFFIC_COUNT = 6;

/** Traffic cruise speed along the chord, WU/s. Lane haulers move at a boosted-drive pace because
 *  they are using the same infrastructure the player is. */
const TRAFFIC_SPEED_WU_S = 420;

/** Traffic materializes a little further out than beacons so convoys are seen approaching. */
const TRAFFIC_SPAWN_RANGE_WU = 4200;

/**
 * Arm radius for the ambush decode warm: the player's first tell that a segment is dead is
 * the moment they enter it, so 'lane:ambushArmed' publishes while they close inside the
 * corridor — boosted lane travel is fast, so the radius carries several seconds of runway.
 */
const LANE_AMBUSH_ARM_RADIUS_WU = 2400;
/** Re-arm cadence: decode leases expire on the residency sweep, so a long approach re-arms. */
const LANE_AMBUSH_REARM_S = 20;

// ─── PQ-028.00 first slice: one authored Ceres sling ring (geometry only) ─────────────────────────
//
// A short finite cylinder on the station_ceres Helios-approach corridor. Inside means the tube,
// not a sphere around the ring. Aligned means forward along the axis. Geometry is authored
// here; the catapult applies along-axis impulse and a drive-ceiling lift to aligned bodies
// inside the cylinder. Off-axis bodies are flung on a perpendicular throw. It does not write
// player.pos and does not multiply the Helios–Tethys lane.

const STATION_CERES_LOCAL = Object.freeze({ x: -1100, z: 620 });
const CERES_HELIOS_GATE_LOCAL = SECTOR_ANCHORS.sector_ceres_belt.gates.find((gate) => gate.to === 'sector_helios_prime').pos;
const SLING_RING_STANDOFF_WU = 320;
const SLING_RING_LENGTH_WU = 96;
const SLING_RING_RADIUS_WU = 48;
/** Forward alignment required before the catapult spends impulse. Off-axis is PQ-028.01. */
const SLING_ALIGN_DOT_MIN = 0.85;
/** Exit bar: at least twice the hull's governed combat cruise. */
const SLING_EXIT_MULT = 2;
/** Aim point above the bar so residual losses still land the ride at ≥ the bar. */
const SLING_EXIT_OVERSHOOT = 1.1;
/** Along-axis catapult acceleration inside the tube (WU/s²). Impulse is a·mass·dt.
 *  This is the FLOOR of the boost: the tube's contract is the exit speed, and the
 *  accel that lands it is solved per body in `_boostSlingBody`. A flat 240 adds
 *  2·a·L ≈ 46 080 (WU/s)² over the 96 WU tube, which reaches 2× cruise only while
 *  3·cruise² ≤ that — true when governed cruises topped out near ~120 WU/s, not
 *  for the current 170–195 hulls. */
const SLING_ACCEL_WU_S2 = 240;
/** Bound on the solved accel so a body entering a metre from the exit face cannot
 *  take an unbounded kick. Well under the one-tick delta the fling already grants. */
const SLING_ACCEL_MAX_WU_S2 = 4800;
/** Off-axis throw: exit at least 3× the hull's governed combat cruise. */
const SLING_THROW_EXIT_MULT = 3;
/** Sustain accel while an off-axis body is still below the throw bar. */
const SLING_THROW_ACCEL_WU_S2 = 720;
/** Ramp override so a 96 WU tube can unlock the 2× ceiling before the ship exits. */
const SLING_RAMP_MULT = 24;
const SLING_HAULER_SPAWN_RANGE_WU = 4200;
const SLING_HAULER_RECYCLE_ALONG_WU = 280;
const SLING_HAULER_CRUISE_WU_S = 85;
const SLING_HAULER_MASS = 55;
const SLING_HAULER_RADIUS = 18;
/**
 * Scheduled freight rides a marked side lane, not the approach centreline. The catapult's
 * contract is a ≥2× exit for a rider on the through-line — it cannot honour that while its
 * own parked traffic sits on the axis (a boosted rider rear-ends the slower hauler and both
 * leave at the collision's momentum average, under the bar). 40 keeps the hull inside the
 * 48-radius boost volume (its edge may kiss the soft cylinder — there is no wall) while
 * clearing rider+hull contact for any hull up to ~22 radius on the centreline.
 */
const SLING_HAULER_LANE_OFFSET_WU = 40;
/** Solid manufactured ring at infrastructure.from. The claim catapult sits just past it. */
const MANUFACTURED_RING_RADIUS_WU = 32;
/**
 * Claim-ring center along from→to, measured from `from`. Near face clears the 32 WU ring
 * body plus a Mule-sized rider; length/radius stay the Ceres 96×48 cylinder.
 */
const CLAIM_SLING_ORIGIN_ALONG_WU = MANUFACTURED_RING_RADIUS_WU
  + SLING_RING_LENGTH_WU * 0.5
  + SLING_HAULER_RADIUS
  + 6;

function unitXZ(dx, dz) {
  const length = Math.hypot(dx, dz);
  if (!(length > 0)) return { x: 1, z: 0 };
  return { x: dx / length, z: dz / length };
}

const CERES_SLING_AXIS = Object.freeze(unitXZ(
  CERES_HELIOS_GATE_LOCAL.x - STATION_CERES_LOCAL.x,
  CERES_HELIOS_GATE_LOCAL.z - STATION_CERES_LOCAL.z,
));

const CERES_SLING_THROW_PERP = Object.freeze({
  x: -CERES_SLING_AXIS.z,
  z: CERES_SLING_AXIS.x,
});

const CERES_SLING_LOCAL_POS = Object.freeze({
  x: STATION_CERES_LOCAL.x + CERES_SLING_AXIS.x * SLING_RING_STANDOFF_WU,
  z: STATION_CERES_LOCAL.z + CERES_SLING_AXIS.z * SLING_RING_STANDOFF_WU,
});

export const CERES_SLING_RING = Object.freeze({
  id: 'sling_ring_ceres_approach',
  sectorId: 'sector_ceres_belt',
  localPos: CERES_SLING_LOCAL_POS,
  globalPos: Object.freeze(sectorLocalToGlobalForSector(CERES_SLING_LOCAL_POS, 'sector_ceres_belt')),
  axis: CERES_SLING_AXIS,
  throwPerp: CERES_SLING_THROW_PERP,
  length: SLING_RING_LENGTH_WU,
  radius: SLING_RING_RADIUS_WU,
});

/** Signed distance of a global point along a ring axis, from that ring's center. */
export function ringAlong(point, ring = CERES_SLING_RING) {
  const origin = ring.globalPos;
  const axis = ring.axis;
  const dx = finite(point && point.x) - origin.x;
  const dz = finite(point && point.z) - origin.z;
  return dx * axis.x + dz * axis.z;
}

/** True when the global point is inside the finite cylinder, not a sphere around the ring. */
export function pointInsideSlingRing(point, ring = CERES_SLING_RING) {
  const along = ringAlong(point, ring);
  const half = ring.length * 0.5;
  if (along < -half || along > half) return false;
  const origin = ring.globalPos;
  const axis = ring.axis;
  const dx = finite(point && point.x) - origin.x;
  const dz = finite(point && point.z) - origin.z;
  const ox = dx - axis.x * along;
  const oz = dz - axis.z * along;
  return (ox * ox + oz * oz) <= ring.radius * ring.radius;
}

/** Calendar owners can sample after the whole tube has been crossed. Test both faces. */
export function sweptSlingRingPass(from, to, ring) {
  if (!from || !to) return false;
  const a = ringAlong(from, ring), b = ringAlong(to, ring), half = ring.length / 2;
  if (!(a < half && b >= half && b > a)) return false;
  for (const along of [Math.max(a, -half), half]) {
    const t = (along - a) / (b - a);
    const x = from.x + (to.x - from.x) * t - ring.globalPos.x - ring.axis.x * along;
    const z = from.z + (to.z - from.z) * t - ring.globalPos.z - ring.axis.z * along;
    if (x * x + z * z > ring.radius * ring.radius) return false;
  }
  return true;
}

/**
 * Same 96×48 impulse cylinder as the authored Ceres ring, seated on an operational
 * Throughline's saved from→to axis just past the solid manufactured ring body.
 */
export function buildClaimSlingRing(infrastructure) {
  const from = infrastructure && infrastructure.from;
  const to = infrastructure && infrastructure.to;
  if (!from || !to) return null;
  const dx = finite(to.x) - finite(from.x);
  const dz = finite(to.z) - finite(from.z);
  if (!(Math.hypot(dx, dz) > 0)) return null;
  const axis = unitXZ(dx, dz);
  return {
    id: typeof infrastructure.id === 'string' && infrastructure.id
      ? infrastructure.id
      : 'claim_sling',
    sectorId: infrastructure.sectorId || null,
    globalPos: {
      x: finite(from.x) + axis.x * CLAIM_SLING_ORIGIN_ALONG_WU,
      z: finite(from.z) + axis.z * CLAIM_SLING_ORIGIN_ALONG_WU,
    },
    axis,
    throwPerp: { x: -axis.z, z: axis.x },
    length: SLING_RING_LENGTH_WU,
    radius: SLING_RING_RADIUS_WU,
  };
}

function isClaimRouteRider(entity, ringId) {
  const data = entity && entity.data;
  if (!data || !ringId) return false;
  return data.claimTravelTrafficHookId === ringId
    || data.claimTravelInfrastructureId === ringId
    || (data.parentType === 'claim_sling_traffic' && data.slingRingId === ringId);
}

/** Unit-velocity · unit-axis. Forward along the axis is +1; a nearby sphere is irrelevant. */
export function alignmentDot(vel, axis) {
  const vx = finite(vel && vel.x);
  const vz = finite(vel && vel.z);
  const speed = Math.hypot(vx, vz);
  if (!(speed > 0)) return 0;
  const ax = finite(axis && axis.x);
  const az = finite(axis && axis.z);
  const axisLen = Math.hypot(ax, az);
  if (!(axisLen > 0)) return 0;
  return (vx * ax + vz * az) / (speed * axisLen);
}

function bodyPlanarSpeed(entity) {
  return Math.hypot(finite(entity && entity.vel && entity.vel.x), finite(entity && entity.vel && entity.vel.z));
}

function bodyAlongSpeed(entity, ring = CERES_SLING_RING) {
  const axis = ring.axis;
  return finite(entity && entity.vel && entity.vel.x) * axis.x
    + finite(entity && entity.vel && entity.vel.z) * axis.z;
}

function bodyMass(entity) {
  const authored = finite(entity && entity.physicsBody && entity.physicsBody.mass, 0);
  if (authored > 0) return authored;
  const mass = finite(entity && entity.mass, 0);
  return mass > 0 ? mass : 1;
}

function resolveCombatCruise(entity, state) {
  try {
    const profile = resolvePropulsionProfile(entity, state);
    const cruise = finite(profile && profile.combatSpeed, 0);
    if (cruise > 0) return cruise;
  } catch {
    // Catalogue miss: fall through to the Hitch teaching-hull number.
  }
  return 95;
}

function playerEntity(state) {
  return state && state.entities && state.playerId != null
    ? state.entities.get(state.playerId) || null
    : null;
}

/**
 * Project a global position onto the lane chord.
 * Pure. `along` is distance from the origin end; `off` is perpendicular distance from the axis.
 */
export function projectOntoLane(geometry, pos) {
  const px = finite(pos && pos.x) - geometry.from.x;
  const pz = finite(pos && pos.z) - geometry.from.z;
  const along = px * geometry.axis.x + pz * geometry.axis.z;
  // Perpendicular component: subtract the axial projection from the full offset.
  const ox = px - geometry.axis.x * along;
  const oz = pz - geometry.axis.z * along;
  return { alongWU: along, offAxisWU: Math.sqrt(ox * ox + oz * oz) };
}

/**
 * Resolve which segment (if any) contains a projected position, and whether it is inside the tube.
 * Pure — this is the whole "am I in the lane" predicate, and it is deliberately a function of
 * position only so a test can drive it without a simulation.
 */
export function resolveLaneSegment(geometry, pos) {
  return resolveLaneSegmentInto(geometry, pos, {});
}

/** Allocation-free form used by the fixed-step runtime; the public pure helper above stays intact. */
export function resolveLaneSegmentInto(geometry, pos, out = {}) {
  const px = finite(pos && pos.x) - geometry.from.x;
  const pz = finite(pos && pos.z) - geometry.from.z;
  const alongWU = px * geometry.axis.x + pz * geometry.axis.z;
  const ox = px - geometry.axis.x * alongWU;
  const oz = pz - geometry.axis.z * alongWU;
  const offAxisWU = Math.sqrt(ox * ox + oz * oz);
  const segments = geometry.segments;
  const inTube = offAxisWU <= geometry.radiusWU;
  let index = -1;
  if (segments.length) {
    for (let i = 0; i < segments.length; i++) {
      if (alongWU >= segments[i].a.alongWU && alongWU < segments[i].b.alongWU) { index = i; break; }
    }
  }
  const segment = index >= 0 ? segments[index] : null;
  out.alongWU = alongWU;
  out.offAxisWU = offAxisWU;
  out.inLane = inTube && !!segment;
  out.segmentIndex = index;
  out.segment = segment;
  out.progress = geometry.lengthWU > 0 ? Math.max(0, Math.min(1, alongWU / geometry.lengthWU)) : 0;
  return out;
}

/**
 * The next INTACT beacon ahead of a position — the physical recovery target after a dropout
 * (D8: "recovery means physically reaching the next intact segment"). Pure.
 */
export function nextIntactBeacon(geometry, alongWU) {
  for (let i = 0; i < geometry.segments.length; i++) {
    const segment = geometry.segments[i];
    if (segment.disrupted) continue;
    if (segment.a.alongWU >= alongWU) return segment.a;
  }
  // Past the last intact segment: the far end of the chain is the remaining anchor.
  const last = geometry.beacons[geometry.beacons.length - 1];
  return last || null;
}

/** Build the one-segment physical corridor persisted by an owned claim. */
export function buildManufacturedLaneGeometry(infrastructure) {
  const from = infrastructure && infrastructure.from;
  const to = infrastructure && infrastructure.to;
  if (!from || !to) return null;
  const dx = finite(to.x) - finite(from.x);
  const dz = finite(to.z) - finite(from.z);
  const lengthWU = Math.hypot(dx, dz);
  if (!(lengthWU > 0)) return null;
  const axis = { x: dx / lengthWU, z: dz / lengthWU };
  const a = { index: 0, alongWU: 0, pos: { x: finite(from.x), z: finite(from.z) } };
  const b = { index: 1, alongWU: lengthWU, pos: { x: finite(to.x), z: finite(to.z) } };
  return {
    id: infrastructure.id,
    name: infrastructure.name,
    from: a.pos,
    to: b.pos,
    axis,
    lengthWU,
    radiusWU: Math.max(1, finite(infrastructure.corridorRadiusWU, 240)),
    beacons: [a, b],
    segments: [{
      index: 0,
      disrupted: false,
      a,
      b,
      midpoint: { x: (a.pos.x + b.pos.x) / 2, z: (a.pos.z + b.pos.z) / 2 },
      lengthWU,
    }],
  };
}

// Ephemeral ownership follows the exact object and its occupant life, never a recycled ID.
function bindLaneEntity(entity) {
  return { entity, life: occupantGenerationOf(entity) };
}

function currentLaneEntity(binding, entity) {
  return !!entity && entity.alive !== false && binding?.entity === entity
    && binding.life === occupantGenerationOf(entity);
}

function isLaneTraffic(entity, laneId, index) {
  return entity?.alive !== false && entity?.type === 'freighter'
    && entity.collides === false && entity.physicsBody === false
    && entity.data?.parentType === 'lane_traffic' && entity.data.laneId === laneId
    && entity.data.laneTrafficIndex === index;
}

// This lane's own live bodies: a chain beacon or a closed-form hauler. Both carry their lane
// identity in data, so the save can write them as rows and Continue can hand them back under
// the same ids. Without a row they vanish on load and only trickle back one beacon per calendar
// run. Type and identity alone decide it, so a saved row passes through the same predicate.
export function isLaneInfrastructureBody(entity) {
  if (!entity || entity.alive === false) return false;
  const data = entity.data;
  if (!data || typeof data !== 'object') return false;
  if (entity.type === 'beacon') {
    return data.parentType === 'story_prop' && data.laneId === LANE_HELIOS_TETHYS.id
      && Number.isInteger(data.laneBeaconIndex);
  }
  return entity.type === 'freighter' && data.parentType === 'lane_traffic'
    && data.laneId === LANE_HELIOS_TETHYS.id && Number.isInteger(data.laneTrafficIndex);
}

export const travelLanes = {
  name: 'travelLanes',

  init(ctx) {
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers || null;
    this.registry = ctx.registry || null;
    // Derived once from frozen authored data. Not runtime state, so it never needs rebuilding.
    this.lane = LANE_HELIOS_TETHYS;
    this.geometry = buildLaneGeometry(LANE_HELIOS_TETHYS);
    // The first freight run uses the same lane volume contract, but it is not the primary
    // Textile Run string whose beacons/traffic this system materializes. Resolve it beside the
    // primary geometry so its boost, dead segment, and authored ambush are live on the ordinary
    // Helios -> Ceres gate approach without duplicating the lane owner.
    this.firstHaulLane = LANE_HELIOS_CERES;
    this.firstHaulGeometry = buildLaneGeometry(LANE_HELIOS_CERES);
    this._firstHaulFixScratch = {};
    // Spawn bookkeeping. Deliberately NOT on `state`: it names entity ids, which the save owner
    // restores for this lane's own bodies and which a load boundary re-resolves here.
    this._beaconIds = new Map();   // beacon index -> entity id
    this._trafficIds = [];         // entity ids, index-aligned with the deterministic roster
    this._trafficBindings = [];    // exact object/life custody for each roster slot
    this._trafficNeedsRebind = false;
    this._trafficAmbiguous = new Set();
    this._beaconAmbiguous = new Set(); // chain indices with more than one live restored carrier
    this._slingHaulerId = null;
    this._slingHaulerBinding = null;
    this._slingPlayerActive = false;
    this._spineEntities = new Map();
    this._spineEntries = new Set();
    this._spineNext = 0;
    this._spinePrevious = null;
    this._claimSlingPlayerActive = false;
    this._slingThrownIds = new Set();
    this._throwDirScratch = { x: 0, z: 0 };
    this._slingHaulerHeading = Math.atan2(CERES_SLING_AXIS.z, CERES_SLING_AXIS.x);
    this._lastPublishedStatus = {  // scalar change detection; avoids a signature string each tick
      laneId: null,
      inLane: null,
      segmentIndex: null,
      segmentState: undefined,
      boosted: null,
      disrupted: null,
      driveState: null,
    };
    // `state.travelLanes` is a live read model. Retain its stable shape rather than replacing a
    // 27-field object every fixed step; change events receive their own snapshots below.
    this._statusScratch = {
      schema: TRAVEL_LANE_SCHEMA,
      laneId: null,
      name: null,
      fromSectorId: null,
      toSectorId: null,
      manufactured: false,
      infrastructureStage: null,
      infrastructureOperational: null,
      inLane: false,
      alongWU: 0,
      offAxisWU: 0,
      progress: 0,
      segmentIndex: -1,
      segmentCount: 0,
      beaconCount: 0,
      segmentState: null,
      disrupted: false,
      boosted: false,
      ceilingMult: 1,
      rampMult: 1,
      driveState: 'off',
      recoveryBeaconIndex: null,
      recoveryBeaconPos: null,
      beaconsActive: 0,
      trafficActive: 0,
      slingBoosted: false,
      slingHaulerActive: 0,
    };
    this._recoveryPosScratch = { x: 0, z: 0 };
    this._driveProfileRef = null;
    this._driveBaseCeiling = 0;
    this._ambushRequested = new Set();
    this._manufacturedRoutes = [];
    this._manufacturedCache = new Map();
    this._manufacturedEntityIds = new Map();
    this._manufacturedEntityBindings = new Map();
    this._authoredFixScratch = {};
    this._collectManufactured = (infrastructure, body) => {
      let cached = this._manufacturedCache.get(infrastructure.id);
      // Claims replaces the whole record on build/load and owns its placement thereafter. Object
      // identity therefore invalidates geometry without constructing a signature string each tick.
      if (!cached || cached.infrastructureRef !== infrastructure) {
        const geometry = buildManufacturedLaneGeometry(infrastructure);
        if (!geometry) return;
        cached = {
          infrastructureRef: infrastructure,
          geometry,
          slingRing: buildClaimSlingRing(infrastructure),
          fixScratch: {},
          ringKey: `${infrastructure.id}:ring`,
          relayKey: `${infrastructure.id}:relay`,
          lane: {
            id: infrastructure.id,
            name: infrastructure.name,
            fromSectorId: body.sectorId,
            toSectorId: body.sectorId,
            ceilingMult: Math.max(1, finite(infrastructure.ceilingMult, 1)),
            rampMult: Math.max(1, finite(infrastructure.rampMult, 1)),
            manufactured: true,
          },
        };
        this._manufacturedCache.set(infrastructure.id, cached);
      }
      cached.infrastructure = infrastructure;
      cached.body = body;
      this._manufacturedRoutes.push(cached);
    };

    const bus = this.bus;
    if (bus && typeof bus.on === 'function') {
      // A restored save hands the saved chain back under its own ids: re-publish the readout so
      // UI that missed the transition is not blank, and re-resolve bookkeeping onto those bodies.
      bus.on('save:loaded', () => this._resetRunBindings(true));
      bus.on('sector:enter', () => { this._trafficNeedsRebind = true; });
      bus.on('run:started', (payload) => {
        if (payload?.kind === 'survival') this._retireTrafficForRun();
      });
    }
  },

  newGame() {
    this._resetRunBindings(false);
  },

  _resetRunBindings(rebindOwned) {
    this._beaconIds.clear();
    this._trafficIds.length = 0;
    this._trafficBindings.length = 0;
    this._trafficNeedsRebind = rebindOwned;
    this._trafficAmbiguous.clear();
    this._beaconAmbiguous.clear();
    this._slingHaulerId = null;
    this._slingHaulerBinding = null;
    this._slingPlayerActive = false;
    this._claimSlingPlayerActive = false;
    this._slingThrownIds.clear();
    this._ambushRequested.clear();
    this._lastPublishedStatus.laneId = null;
    this._lastPublishedStatus.inLane = null;
    this._lastPublishedStatus.segmentIndex = null;
    this._lastPublishedStatus.segmentState = undefined;
    this._lastPublishedStatus.boosted = null;
    this._lastPublishedStatus.disrupted = null;
    this._lastPublishedStatus.driveState = null;
    this._driveProfileRef = null;
    this._driveBaseCeiling = 0;
    this._manufacturedRoutes.length = 0;
    this._manufacturedCache.clear();
    this._manufacturedEntityIds.clear();
    this._manufacturedEntityBindings.clear();
  },

  // Save/sector rematerialization may replace owned carrier objects. Re-resolve only
  // unambiguous authored lane identities at those boundaries; ordinary ID reuse cannot
  // acquire custody merely by retaining a type or some copied metadata.
  _rebindOwnedTraffic(state) {
    this._trafficNeedsRebind = false;
    this._trafficAmbiguous.clear();
    this._rebindRestoredBeacons(state);
    const entities = state.entities;
    if (!entities?.values) return;
    const candidates = new Map();
    let hauler = null, haulerCount = 0;
    const freighters = queryTypes(state, 'freighter', this._rebindFreighterScratch || (this._rebindFreighterScratch = []), 'map');
    for (let i = 0; i < freighters.length; i++) {
      const entity = freighters[i];
      const index = entity?.data?.laneTrafficIndex;
      if (Number.isInteger(index) && index >= 0 && index < TRAFFIC_COUNT
        && isLaneTraffic(entity, this.lane.id, index)) {
        candidates.set(index, candidates.has(index) ? null : entity);
      }
    }
    this._rebindFreighterScratch.length = 0;
    const ships = queryLane(state, 'ships', this._rebindShipScratch || (this._rebindShipScratch = []), 'map');
    for (let i = 0; i < ships.length; i++) {
      const entity = ships[i];
      if (entity?.alive !== false && entity?.type === 'ship'
        && entity.data?.parentType === 'sling_ring_traffic' && entity.data.slingRingId === CERES_SLING_RING.id) {
        hauler = entity; haulerCount++;
      }
    }
    this._rebindShipScratch.length = 0;
    for (const [index, entity] of candidates) {
      if (!entity) { this._trafficAmbiguous.add(index); continue; }
      if (currentLaneEntity(this._trafficBindings[index], entities.get(this._trafficIds[index]))) continue;
      this._trafficIds[index] = entity.id;
      this._trafficBindings[index] = bindLaneEntity(entity);
    }
    if (haulerCount === 1 && !currentLaneEntity(this._slingHaulerBinding, entities.get(this._slingHaulerId))) {
      this._slingHaulerId = hauler.id;
      this._slingHaulerBinding = bindLaneEntity(hauler);
    }
  },

  // A Continue hands the saved chain back under its own ids. Adopt each index that has exactly
  // one live carrier so the next pass does not spawn a twin; two carriers for one index cannot
  // be told apart, so that index fails closed: neither moves, none is added.
  _rebindRestoredBeacons(state) {
    this._beaconAmbiguous.clear();
    if (!state?.entities?.values) return;
    const carriers = new Map();
    const beacons = queryTypes(state, 'beacon', this._rebindBeaconScratch || (this._rebindBeaconScratch = []), 'map');
    for (let i = 0; i < beacons.length; i++) {
      const entity = beacons[i];
      if (entity?.alive === false || !isLaneInfrastructureBody(entity)) continue;
      const index = entity.data.laneBeaconIndex;
      if (!this.geometry.beacons.some((beacon) => beacon.index === index)) continue;
      carriers.set(index, carriers.has(index) ? null : entity);
    }
    this._rebindBeaconScratch.length = 0;
    for (const [index, entity] of carriers) {
      if (!entity) { this._beaconAmbiguous.add(index); continue; }
      this._beaconIds.set(index, entity.id);
    }
  },

  _retireTrafficForRun() {
    const state = this.state;
    if (this._trafficNeedsRebind) this._rebindOwnedTraffic(state);
    const remove = this.helpers?.removeEntity;
    if (typeof remove !== 'function') return;
    for (let i = 0; i < this._trafficIds.length; i++) {
      const entity = state.entities?.get(this._trafficIds[i]);
      if (currentLaneEntity(this._trafficBindings[i], entity) && isLaneTraffic(entity, this.lane.id, i)) {
        remove(entity.id);
      }
    }
    this._trafficIds.length = 0;
    this._trafficBindings.length = 0;
  },

  /**
   * The tick.
   *
   * STRICT NO-OP CONTRACT, in this order: no geometry or no player ⇒ return before
   * touching anything at all. No lazy subtree creation, no field writes, no events, no spawns.
   */
  update(dt, state) {
    const geometry = this.geometry;
    if (!geometry || !geometry.segments.length) return;
    const player = playerEntity(state);
    if (!player || !player.pos) return;
    // ── everything past this line runs only in live play, on a real player ──
    if (this._trafficNeedsRebind) this._rebindOwnedTraffic(state);

    const authoredFix = resolveLaneSegmentInto(geometry, player.pos, this._authoredFixScratch);
    const authoredDisrupted = !!(authoredFix.inLane && authoredFix.segment && authoredFix.segment.disrupted);
    let disrupted = authoredDisrupted;
    let statusLane = this.lane;
    let statusGeometry = geometry;
    let statusFix = authoredFix;
    let statusInfrastructure = null;
    let boostLane = authoredFix.inLane && !disrupted ? this.lane : null;

    this._manufacturedRoutes.length = 0;
    const claims = this.registry && typeof this.registry.get === 'function'
      ? this.registry.get('claims')
      : null;
    if (claims && typeof claims.visitTravelInfrastructure === 'function') {
      claims.visitTravelInfrastructure(
        state.world && state.world.currentSectorId,
        this._collectManufactured,
      );
    }
    for (let i = 0; i < this._manufacturedRoutes.length; i++) {
      const route = this._manufacturedRoutes[i];
      const fix = resolveLaneSegmentInto(route.geometry, player.pos, route.fixScratch);
      if (!fix.inLane) continue;
      if (!statusFix.inLane || route.lane.ceilingMult > finite(statusLane.ceilingMult, 1)) {
        statusLane = route.lane;
        statusGeometry = route.geometry;
        statusFix = fix;
        statusInfrastructure = route.infrastructure;
      }
      if (route.infrastructure.operational === true
        && (!boostLane || route.lane.ceilingMult > finite(boostLane.ceilingMult, 1))) {
        boostLane = route.lane;
      }
    }
    // FB-033's Helios-Ceres string was data-authored but never resolved by the runtime owner.
    // Evaluate it after the primary lane and before the drive write: when it is the strongest
    // volume under the player it supplies the same drive multiplier/status, and its dead segment
    // requests the small first-haul ambush through the ordinary encounter-director seam. No beacons
    // or traffic are materialized here; those remain owned by the primary string until multi-lane
    // furniture is designed.
    const firstHaulFix = resolveLaneSegmentInto(this.firstHaulGeometry, player.pos, this._firstHaulFixScratch);
    const firstHaulDisrupted = !!(firstHaulFix.inLane && firstHaulFix.segment && firstHaulFix.segment.disrupted);
    if (firstHaulFix.inLane) {
      if (!statusFix.inLane || this.firstHaulLane.ceilingMult > finite(statusLane.ceilingMult, 1)) {
        statusLane = this.firstHaulLane;
        statusGeometry = this.firstHaulGeometry;
        statusFix = firstHaulFix;
        statusInfrastructure = null;
      }
      if (!firstHaulDisrupted
        && (!boostLane || this.firstHaulLane.ceilingMult > finite(boostLane.ceilingMult, 1))) {
        boostLane = this.firstHaulLane;
      }
      if (firstHaulDisrupted) disrupted = true;
    }
    const boosting = !!boostLane && !disrupted;

    this._applyDriveModifier(state, player, boosting ? boostLane : null);
    this._applySlingRing(dt, state, player);
    this._updateFreightSpine(dt, state, player);
    this._applyClaimSlingRings(dt, state, player);
    this._applyDisruption(state, disrupted);
    this._armAmbushApproach(state, player, authoredFix);
    // The first-haul lane is a second authored string; it owes the same approach tell. Without
    // this the teaching trap springs with no warning and its squad gets no decode runway.
    if (firstHaulFix.inLane) {
      this._armAmbushApproach(state, player, firstHaulFix, this.firstHaulLane, this.firstHaulGeometry);
    }
    if (authoredDisrupted) this._requestAmbush(state, authoredFix.segment);
    if (firstHaulDisrupted) {
      this._requestAmbush(state, firstHaulFix.segment, this.firstHaulLane, this.firstHaulGeometry);
    }
    this._updateBeacons(state, player);
    this._updateTraffic(state, player);
    this._updateManufacturedStructures(state, player);
    this._publish(
      state, statusLane, statusGeometry, statusFix, disrupted, boosting,
      statusInfrastructure, boosting ? boostLane : null,
    );
  },

  // ─────────────────────────────────────────────────────────────────────────────────────────────
  // the boost — three numbers on a block the kernel already reads
  // ─────────────────────────────────────────────────────────────────────────────────────────────

  /**
   * Write the lane multiplier onto the travel-drive block the input latch publishes.
   *
   * ORDERING IS LOAD-BEARING. `input` is UPDATE_ORDER index 0 (pinned by
   * `scripts/check-input-modalities.mjs:46`) and `flightSlot` is ~20th; this system sits between
   * them, so the value we write here is the value `stepPropulsion` consumes THIS tick.
   *
   * IDEMPOTENCE IS ALSO LOAD-BEARING, and it is the one subtle trap in this file. `input.js:163`
   * feeds the kernel's *published* ceiling back onto the same block every tick. If we multiplied
   * the value we found there, the ceiling would compound tick over tick and run away to the
   * absolute bound. So the multiplier is ALWAYS applied to a freshly resolved base
   * (`resolveTravelCeiling(profile)`), never to the current field.
   *
   * For the same reason we must write on EVERY tick the block exists, including with mult = 1
   * outside a lane: writing nothing would leave the last boosted ceiling sticky forever through
   * that same feedback path. Writing base×1 outside a lane is indistinguishable from the drive's
   * natural behaviour, so this is safe as well as necessary.
   *
   * We never touch `cap` — that is the carried ramp state, owned by the input↔kernel round trip.
   */
  _applyDriveModifier(state, player, boostLane) {
    const drive = state.input && state.input.travelDrive;
    // No block means the travel-drive axis is off (flag or latch); there is nothing to modify, and
    // fabricating one here would make this system a second owner of an axis it does not own.
    if (!drive || typeof drive !== 'object') return;

    let profile = null;
    try {
      profile = resolvePropulsionProfile(player, state);
    } catch {
      profile = null;
    }
    // Catalogue and refit-derived profiles are immutable and keep identity until the fitting or
    // lab override changes. `resolveTravelCeiling` defensively normalizes its input, which allocates;
    // cache that result by the authoritative profile identity instead of cloning it every tick.
    if (profile !== this._driveProfileRef) {
      this._driveProfileRef = profile;
      try {
        this._driveBaseCeiling = profile ? resolveTravelCeiling(profile) : 0;
      } catch {
        this._driveBaseCeiling = 0;
      }
    }
    const base = this._driveBaseCeiling;
    if (!(base > 0)) return;

    const ceilingMult = boostLane ? Math.max(1, finite(boostLane.ceilingMult, 1)) : 1;
    const rampMult = boostLane ? Math.max(1, finite(boostLane.rampMult, 1)) : 1;
    drive.ceiling = base * ceilingMult;
    drive.rampMult = rampMult;
  },

  // ─────────────────────────────────────────────────────────────────────────────────────────────
  // the sling ring — local catapult, impulse + ceiling, never a teleport
  // ─────────────────────────────────────────────────────────────────────────────────────────────

  /**
   * Accelerate aligned bodies inside the Ceres tube and keep the exit speed as earned momentum.
   * Off-axis bodies get a perpendicular kick instead — a thrown light becomes a projectile.
   *
   * The Helios–Tethys lane stays a drive-ceiling modifier. This toy is the exception named in
   * the file header: `queuePhysicsImpulse` (never a velocity or pos write). Aligned: along-axis
   * a·mass·dt plus a ceiling lift so the governor can hold 2× cruise; on that exit we seed `cap`
   * so the kernel reports `physicsEarnedMomentum`. Off-axis: a one-sojourn kick to 3× cruise
   * along the authored throw perp.
   */
  _applySlingRing(dt, state, player) {
    const inside = pointInsideSlingRing(player.pos);
    const aligned = alignmentDot(player.vel, CERES_SLING_RING.axis) >= SLING_ALIGN_DOT_MIN;
    const active = inside && aligned;
    if (active) {
      const cruise = resolveCombatCruise(player, state);
      this._boostSlingBody(player, dt, cruise);
      this._applySlingDriveCeiling(state, cruise);
    } else if (inside) {
      const thrownBefore = player.id != null && this._slingThrownIds.has(player.id);
      this._flingSlingBody(player, dt, resolveCombatCruise(player, state));
      if (player.id != null && !thrownBefore && this._slingThrownIds.has(player.id)) {
        this._emitSlingPass(player, false);
      }
    } else {
      // A hull thrown during this presence already announced its pass — the exit
      // emit is only for a traversal the throw never claimed (one pass, one event).
      const wasThrown = player.id != null && this._slingThrownIds.has(player.id);
      if (player.id != null) this._slingThrownIds.delete(player.id);
      if (this._slingPlayerActive) {
        this._seedSlingEarnedCap(state, player);
        if (!wasThrown) this._emitSlingPass(player, true);
      }
    }
    this._slingPlayerActive = active;
    this._updateSlingThrows(dt, state, player);
    this._updateSlingHauler(dt, state, player);
  },

  /** One ring traversal = one event. Aligned riders get it on exit (the boost just
   *  committed to momentum); off-axis bodies get it the tick the throw catches them. */
  _emitSlingPass(player, aligned) {
    this._emit('travelLanes:slingRingPass', {
      ringId: CERES_SLING_RING.id,
      sectorId: CERES_SLING_RING.sectorId,
      aligned,
      exitSpeedWuS: bodyPlanarSpeed(player),
    });
  },

  _updateFreightSpine(dt, state, player) {
    if (state.mode && state.mode !== 'flight') return;
    if (state.world?.currentSectorId !== 'sector_ceres_belt') {
      this._spineEntries.clear(); this._spineNext = 0; this._spinePrevious = null; return;
    }
    const previous = this._spinePrevious;
    const generation = occupantGenerationOf(player);
    const speed = bodyPlanarSpeed(player);
    const canSweep = previous && previous.player === player && previous.generation === generation
      && Math.hypot(player.pos.x - previous.x, player.pos.z - previous.z)
        <= Math.max(previous.speed, speed) * Math.max(dt, 1 / 60) * 1.5 + SLING_RING_LENGTH_WU;
    const start = FREIGHT_SPINE[0];
    const px = player.pos.x - start.globalPos.x, pz = player.pos.z - start.globalPos.z;
    if (Math.abs(px * start.axis.z - pz * start.axis.x) > start.radius) this._spineNext = 0;
    for (const ring of FREIGHT_SPINE) {
      const along = ringAlong(player.pos, ring);
      const inside = pointInsideSlingRing(player.pos, ring);
      const aligned = alignmentDot(player.vel, ring.axis) >= SLING_ALIGN_DOT_MIN;
      if (inside) {
        if (aligned) {
          this._spineEntries.add(ring.id);
          if (ring.index > 0) {
            const cruise = resolveCombatCruise(player, state);
            this._boostSlingBody(player, dt, cruise, ring);
            this._applySlingDriveCeiling(state, cruise);
          }
        } else { this._spineEntries.delete(ring.id); this._spineNext = 0; }
      } else if (this._spineEntries.delete(ring.id) || (canSweep && sweptSlingRingPass(previous, player.pos, ring))) {
        if (along > ring.length / 2 && aligned) {
          // The calendar can miss the entire 96 WU tube at earned speed. Geometry proved
          // the transit; deliver its bounded impulse without moving the hull back into it.
          const cruise = resolveCombatCruise(player, state);
          this._boostSlingBody(player, dt, cruise, ring, true);
          this._applySlingDriveCeiling(state, cruise);
          this._spineNext = ring.index === this._spineNext ? this._spineNext + 1 : (ring.index === 0 ? 1 : 0);
          this._seedSlingEarnedCap(state, player);
          this._emit('lane:slingPass', { ringId: ring.id, ringIndex: ring.index,
            sectorId: ring.sectorId, aligned: true, chain: this._spineNext, exitSpeedWuS: bodyPlanarSpeed(player) });
          if (this._spineNext === 3) {
            this._emit('toast', { text: 'Freight Spine · three clean rings — momentum carried', kind: 'success', ttl: 3 });
            this._emit('lane:spineComplete', { sectorId: ring.sectorId, rings: 3, exitSpeedWuS: bodyPlanarSpeed(player) });
            this._spineNext = 0;
          }
        } else this._spineNext = 0;
      }
      const existing = state.entities.get(this._spineEntities.get(ring.id));
      if (existing?.alive !== false && existing) continue;
      if (!this.helpers?.spawnEntity || Math.hypot(player.pos.x - ring.globalPos.x, player.pos.z - ring.globalPos.z) > 3200) continue;
      const entity = this.helpers.spawnEntity({ type: 'fx', pos: { ...ring.globalPos },
        rot: Math.atan2(ring.axis.z, ring.axis.x), radius: 48, mass: 1e6,
        collides: false, hull: 1e6, hullMax: 1e6, ttl: Infinity, flags: { invuln: true },
        data: { placeId: 'place_gate_jump_ring', placeScale: 1.05, visualRadius: 48, placeRadius: 48,
          homeSectorId: ring.sectorId, sectorId: ring.sectorId, travelSpineRingId: ring.id,
          name: `Freight Spine · ring ${ring.index + 1} of 3`, scanLabel: `Freight Spine · ring ${ring.index + 1} of 3`, tetherable: false } });
      if (entity?.id != null) this._spineEntities.set(ring.id, entity.id);
    }
    const sample = this._spinePrevious || (this._spinePrevious = {});
    sample.player = player; sample.generation = generation; sample.speed = speed;
    sample.x = player.pos.x; sample.z = player.pos.z;
  },

  _applySlingDriveCeiling(state, cruise) {
    const drive = state.input && state.input.travelDrive;
    if (!drive || typeof drive !== 'object') return;
    const target = Math.max(0, finite(cruise, 0)) * SLING_EXIT_MULT;
    if (target > finite(drive.ceiling, 0)) drive.ceiling = target;
    if (finite(drive.rampMult, 1) < SLING_RAMP_MULT) drive.rampMult = SLING_RAMP_MULT;
  },

  _seedSlingEarnedCap(state, player) {
    const drive = state.input && state.input.travelDrive;
    if (!drive || typeof drive !== 'object') return;
    if (drive.state === 'engaged') return;
    const speed = bodyPlanarSpeed(player);
    if (!(speed > 0)) return;
    drive.cap = Math.max(finite(drive.cap, 0), speed);
  },

  _boostSlingBody(entity, dt, cruise, ring = CERES_SLING_RING, crossed = false) {
    if (!entity || !entity.pos || !(dt > 0)) return false;
    // An unstepped ship is not on the ride. Its one catch-up is as big as a throw, and it would still be
    // waiting when the ship woke somewhere else.
    if (!entityNeedsPhysics(entity)) return false;
    if (!crossed && !pointInsideSlingRing(entity.pos, ring)) return false;
    if (alignmentDot(entity.vel, ring.axis) < SLING_ALIGN_DOT_MIN) return false;
    const target = Math.max(0, finite(cruise, 0)) * SLING_EXIT_MULT;
    if (!(target > 0)) return false;
    const alongSpeed = bodyAlongSpeed(entity, ring);
    const aim = target * SLING_EXIT_OVERSHOOT;
    if (alongSpeed >= aim) return true;
    // The tube's contract is the exit speed, not a fixed shove — and this system
    // runs on the 2 Hz calendar clock in production, so `dt` is the ELAPSED window
    // since the last firing, not a frame. A ~0.4 s transit gets ~one firing: a flat
    // a·dt grant delivers `accel × arbitrary elapsed`, which is how the corridor
    // under-threw its own traffic (measured +77 WU/s on a +170 bar). Two regimes:
    //   • At a sparse firing the honest grant is the fling's own idiom — a catch-up
    //     impulse sized to land the aim, capped at `aim − alongSpeed`. A body caught
    //     inside leaves at the bar no matter how long the window was.
    //   • At a per-tick cadence the grant is the authored ride: an accel solved to
    //     land the aim AT the exit face (v² + 2·a·rem = aim²), floored at the base
    //     rate so slow hulls keep the same feel and capped against edge spikes.
    // The catch-up cap binds whichever regime is larger, so fast hulls get the
    // lift they need and no body is ever granted more than the ride owes it.
    const remaining = Math.max(1, ring.length * 0.5 - ringAlong(entity.pos, ring));
    const need = (aim * aim - alongSpeed * alongSpeed) / (2 * remaining);
    const accel = Math.min(SLING_ACCEL_MAX_WU_S2, Math.max(SLING_ACCEL_WU_S2, need));
    const deltaV = Math.min(accel * dt, aim - alongSpeed);
    if (!(deltaV > 0)) return true;
    const mass = bodyMass(entity);
    const impulse = deltaV * mass;
    const axis = ring.axis;
    queuePhysicsImpulse(entity, { x: axis.x * impulse, y: 0, z: axis.z * impulse });
    return true;
  },

  /**
   * Perpendicular throw direction: the ring perp, signed so the kick continues the
   * body's existing off-axis motion instead of bouncing it back into the approach.
   */
  _slingThrowDirInto(entity, out, ring = CERES_SLING_RING) {
    const perp = ring.throwPerp;
    const alongPerp = finite(entity && entity.vel && entity.vel.x) * perp.x
      + finite(entity && entity.vel && entity.vel.z) * perp.z;
    if (alongPerp < 0) {
      out.x = -perp.x;
      out.z = -perp.z;
    } else {
      out.x = perp.x;
      out.z = perp.z;
    }
    return out;
  },

  /**
   * Fling an off-axis body. First tick inside this sojourn: a catch-up impulse that brings the
   * throw-axis speed to 3× cruise. Later ticks only sustain with a·mass·dt if still below the bar.
   */
  _flingSlingBody(entity, dt, cruise, ring = CERES_SLING_RING) {
    if (!entity || !entity.pos || !(dt > 0)) return false;
    // Same as the boost, and the ship's one throw of this sojourn is not spent on a hull that cannot take it.
    if (!entityNeedsPhysics(entity)) return false;
    if (!pointInsideSlingRing(entity.pos, ring)) return false;
    if (alignmentDot(entity.vel, ring.axis) >= SLING_ALIGN_DOT_MIN) return false;
    const target = Math.max(0, finite(cruise, 0)) * SLING_THROW_EXIT_MULT;
    if (!(target > 0)) return false;
    const dir = this._slingThrowDirInto(entity, this._throwDirScratch, ring);
    const along = finite(entity.vel && entity.vel.x) * dir.x
      + finite(entity.vel && entity.vel.z) * dir.z;
    const mass = bodyMass(entity);
    const id = entity.id;
    if (id != null && !this._slingThrownIds.has(id)) {
      this._slingThrownIds.add(id);
      const need = target - along;
      if (need > 0) {
        const impulse = need * mass;
        queuePhysicsImpulse(entity, { x: dir.x * impulse, y: 0, z: dir.z * impulse });
      }
      return true;
    }
    if (along >= target) return true;
    const impulse = SLING_THROW_ACCEL_WU_S2 * mass * dt;
    queuePhysicsImpulse(entity, { x: dir.x * impulse, y: 0, z: dir.z * impulse });
    return true;
  },

  /**
   * Operational player-built Throughlines become the same impulse cylinder as Ceres.
   * Claim-route haulers are boosted when aligned and never flung inbound.
   */
  _applyClaimSlingRings(dt, state, player) {
    const routes = this._manufacturedRoutes;
    if (!routes.length) {
      if (this._claimSlingPlayerActive) this._seedSlingEarnedCap(state, player);
      this._claimSlingPlayerActive = false;
      return;
    }
    const playerId = state.playerId;
    let playerActive = false;
    for (let r = 0; r < routes.length; r++) {
      const route = routes[r];
      const ring = route.slingRing;
      const infrastructure = route.infrastructure;
      if (!ring || infrastructure.operational !== true) continue;

      const origin = ring.globalPos;
      const pdx = origin.x - finite(player.pos.x);
      const pdz = origin.z - finite(player.pos.z);
      const near = pdx * pdx + pdz * pdz
        <= SLING_HAULER_SPAWN_RANGE_WU * SLING_HAULER_SPAWN_RANGE_WU;

      if (pointInsideSlingRing(player.pos, ring)) {
        const aligned = alignmentDot(player.vel, ring.axis) >= SLING_ALIGN_DOT_MIN;
        const cruise = resolveCombatCruise(player, state);
        if (aligned) {
          this._boostSlingBody(player, dt, cruise, ring);
          this._applySlingDriveCeiling(state, cruise);
        } else {
          this._flingSlingBody(player, dt, cruise, ring);
        }
        playerActive = true;
      }

      if (!near) continue;
      const list = indexedShipLikeScan(state);
      if (!list || !list.length) continue;
      for (let i = 0; i < list.length; i++) {
        const entity = list[i];
        if (!entity || entity.alive === false) continue;
        if (entity.type !== 'ship') continue;
        if (entity.id === playerId) continue;
        if (!pointInsideSlingRing(entity.pos, ring)) continue;
        const aligned = alignmentDot(entity.vel, ring.axis) >= SLING_ALIGN_DOT_MIN;
        const cruise = resolveCombatCruise(entity, state);
        if (aligned) {
          this._boostSlingBody(entity, dt, cruise, ring);
        } else if (!isClaimRouteRider(entity, ring.id)) {
          this._flingSlingBody(entity, dt, cruise, ring);
        }
      }
    }
    if (!playerActive && this._claimSlingPlayerActive) this._seedSlingEarnedCap(state, player);
    this._claimSlingPlayerActive = playerActive;
  },

  /**
   * Off-axis ships near the Ceres tube (not the player, not the scheduled hauler). Walks the
   * existing entityList; no per-tick allocation.
   */
  _updateSlingThrows(dt, state, player) {
    const origin = CERES_SLING_RING.globalPos;
    const dx = origin.x - finite(player.pos.x);
    const dz = origin.z - finite(player.pos.z);
    if (dx * dx + dz * dz > SLING_HAULER_SPAWN_RANGE_WU * SLING_HAULER_SPAWN_RANGE_WU) return;
    const list = indexedShipLikeScan(state);
    if (!list || !list.length) return;
    const playerId = state.playerId;
    const haulerId = this._slingHaulerId;
    const thrown = this._slingThrownIds;
    for (let i = 0; i < list.length; i++) {
      const entity = list[i];
      if (!entity || entity.alive === false) continue;
      if (entity.type !== 'ship') continue;
      if (entity.id === playerId || entity.id === haulerId) continue;
      if (!pointInsideSlingRing(entity.pos)) {
        if (entity.id != null) thrown.delete(entity.id);
        continue;
      }
      if (alignmentDot(entity.vel, CERES_SLING_RING.axis) >= SLING_ALIGN_DOT_MIN) continue;
      this._flingSlingBody(entity, dt, resolveCombatCruise(entity, state));
    }
  },

  /**
   * One real collides:true hauler on the Ceres tube. Spawned at the ring, steered by ordinary
   * V3 intent, accelerated by the same impulse as the player. Position is never written after
   * spawn — closed-form lane ghosts stay on the Helios–Tethys chord.
   */
  _updateSlingHauler(dt, state, player) {
    const spawnEntity = this.helpers && this.helpers.spawnEntity;
    if (typeof spawnEntity !== 'function') return;
    const entities = state.entities;
    if (!entities || !entities.get) return;

    const origin = CERES_SLING_RING.globalPos;
    const dx = origin.x - finite(player.pos.x);
    const dz = origin.z - finite(player.pos.z);
    const near = dx * dx + dz * dz <= SLING_HAULER_SPAWN_RANGE_WU * SLING_HAULER_SPAWN_RANGE_WU;

    const existingId = this._slingHaulerId;
    const existing = existingId != null ? entities.get(existingId) : null;
    if (currentLaneEntity(this._slingHaulerBinding, existing)) {
      if (ringAlong(existing.pos) > SLING_HAULER_RECYCLE_ALONG_WU) {
        existing.alive = false;
        this._slingHaulerId = null;
        this._slingHaulerBinding = null;
      } else {
        const data = existing.data || (existing.data = {});
        const intent = data.intent || (data.intent = {});
        intent.moveZ = 1;
        intent.aimAngle = this._slingHaulerHeading;
        this._boostSlingBody(existing, dt, SLING_HAULER_CRUISE_WU_S);
        return;
      }
    } else if (existingId != null) {
      this._slingHaulerId = null;
      this._slingHaulerBinding = null;
    }

    if (!near || this._slingHaulerId != null) return;

    const axis = CERES_SLING_RING.axis;
    const perp = CERES_SLING_RING.throwPerp;
    const cruise = SLING_HAULER_CRUISE_WU_S;
    const spawnAlong = 12;
    const entity = spawnEntity({
      type: 'ship',
      pos: {
        x: origin.x + axis.x * spawnAlong + perp.x * SLING_HAULER_LANE_OFFSET_WU,
        z: origin.z + axis.z * spawnAlong + perp.z * SLING_HAULER_LANE_OFFSET_WU,
      },
      vel: { x: axis.x * cruise, z: axis.z * cruise },
      rot: this._slingHaulerHeading,
      radius: SLING_HAULER_RADIUS,
      mass: SLING_HAULER_MASS,
      collides: true,
      hull: 200,
      hullMax: 200,
      propulsion: { id: 'drive_reaction_l' },
      data: {
        defId: 'ship_mule',
        role: 'hauler',
        parentType: 'sling_ring_traffic',
        slingRingId: CERES_SLING_RING.id,
        homeSectorId: CERES_SLING_RING.sectorId, sectorId: CERES_SLING_RING.sectorId,   // leaves with Ceres
        scanLabel: 'Ceres sling hauler',
        intent: { moveZ: 1, aimAngle: this._slingHaulerHeading },
      },
    });
    if (entity && entity.id != null) {
      this._slingHaulerId = entity.id;
      this._slingHaulerBinding = bindLaneEntity(entity);
    }
  },

  // ─────────────────────────────────────────────────────────────────────────────────────────────
  // the dropout — one boolean, and the shipped machinery does the rest
  // ─────────────────────────────────────────────────────────────────────────────────────────────

  /**
   * Hold or release the LEVEL disruption flag `input.js` already reads.
   *
   * The level flag is the correct one of the two seams input.js exposes. `disruptRequest` is a
   * one-shot that input.js clears each tick — it would knock the drive out once and then let the
   * cooldown timer expire underneath the player while they are still sitting inside the dead
   * segment. `disrupted` is held, and input.js's cooldown branch resets `cooldownT = 0` for as long
   * as it is held, so the drive genuinely cannot re-engage until the ship physically leaves. That is
   * precisely D8's "recovery means physically reaching the next intact segment" — enforced by a
   * boolean rather than by new logic.
   *
   * Hung off `state.player`, lazily. That is where input.js looks, and it follows the shipped
   * `state.player.masslineTelemetry` idiom rather than widening the gameState initial literal.
   */
  _applyDisruption(state, disrupted) {
    const p = state.player;
    if (!p) return;
    if (!disrupted) {
      // Only clear what we set. Never invent the subtree just to write false into it.
      if (p.travelDrive && p.travelDrive.disrupted === true) p.travelDrive.disrupted = false;
      return;
    }
    const drive = p.travelDrive || (p.travelDrive = {});
    drive.disrupted = true;
  },

  /**
   * Publish the ambush arm while the player approaches a disrupted segment inside the
   * corridor — the squad's hulls only need the same deterministic plan the fire replays,
   * and this is the only positional lead that exists ahead of the segment boundary.
   * `_ambushArmAt` caps one emit per LANE_AMBUSH_REARM_S per (lane, segment).
   */
  _armAmbushApproach(state, player, fix, lane = this.lane, geometry = this.geometry) {
    if (!fix || !fix.inLane || !player || !player.pos) return;
    if (!geometry || !lane || !lane.ambushShapeId) return;
    const now = Math.max(0, finite(state && state.simTime, 0));
    const armedAt = this._ambushArmAt || (this._ambushArmAt = new Map());
    const radiusSq = LANE_AMBUSH_ARM_RADIUS_WU * LANE_AMBUSH_ARM_RADIUS_WU;
    for (let i = 0; i < geometry.segments.length; i++) {
      const segment = geometry.segments[i];
      if (!segment || !segment.disrupted) continue;
      const key = `${lane.id}:${segment.index}`;
      // Already fired (or requested) this runtime — the encounter is live or resolved.
      if (this._ambushRequested.has(key)) continue;
      const mid = segment.midpoint;
      if (!mid) continue;
      const dx = finite(player.pos.x) - finite(mid.x);
      const dz = finite(player.pos.z) - finite(mid.z);
      if (dx * dx + dz * dz > radiusSq) continue;
      const last = armedAt.get(key);
      if (last != null && now - last < LANE_AMBUSH_REARM_S) continue;
      const sectorId = sectorMembershipAtGlobal(mid);
      if (!sectorId) continue;
      armedAt.set(key, now);
      this._emit('lane:ambushArmed', {
        laneId: lane.id,
        segmentIndex: segment.index,
        encounterId: `lane_ambush_${lane.id}_${segment.index}`,
        sectorId,
        shapeId: lane.ambushShapeId,
        anchor: { x: mid.x, z: mid.z },
        zoneId: `${lane.id}_seg${segment.index}`,
        zoneName: `${lane.name} — dead segment ${segment.index}`,
        zoneType: 'ambush_lane',
        zoneRadius: geometry.radiusWU,
        data: { laneId: lane.id, laneSegmentIndex: segment.index },
      });
    }
  },

  /**
   * Place the pirates at the dead beacon through the existing director.
   *
   * THE SECTOR IS THE TRAP HERE. `requestAuthoredEncounter` hard-returns `wrong_sector` unless the
   * sector it is handed is the one the player currently occupies. Mid-chord the player is not "in
   * Helios" in any authored sense — they are in a Voronoi cell — so the sector is computed from the
   * dead beacon's own global position via `sectorMembershipAtGlobal`, the same function the
   * residency planner uses. Passing the lane's origin sector blindly would silently produce no
   * pirates at all on any segment past the bisector.
   *
   * The encounter id is stable and derived from the lane and segment, so a re-request after a
   * reload is idempotent — the director returns `{ ok: true, reused: true }` rather than
   * double-spawning. Live encounters are deliberately not saved, so an ambush the player fled and
   * returned to is correctly re-placed: the dead beacon is still dead.
   */
  _requestAmbush(state, segment, lane = this.lane, geometry = this.geometry) {
    const key = `${lane.id}:${segment.index}`;
    if (this._ambushRequested.has(key)) return;
    const director = this.registry && typeof this.registry.get === 'function'
      ? this.registry.get('encounterDirector')
      : null;
    if (!director || typeof director.requestAuthoredEncounter !== 'function') return;

    const anchor = segment.midpoint;
    const sectorId = sectorMembershipAtGlobal(anchor);
    if (!sectorId) return;

    const result = director.requestAuthoredEncounter({
      shapeId: lane.ambushShapeId,
      encounterId: `lane_ambush_${lane.id}_${segment.index}`,
      sectorId,
      anchor: { x: anchor.x, z: anchor.z },
      zoneId: `${lane.id}_seg${segment.index}`,
      zoneName: `${lane.name} — dead segment ${segment.index}`,
      zoneType: 'ambush_lane',
      zoneRadius: geometry.radiusWU,
      threat: Number.isFinite(lane.ambushThreat) ? lane.ambushThreat : undefined,
      force: true,
      data: { laneId: lane.id, laneSegmentIndex: segment.index },
    });
    // Only latch on success. A `wrong_sector` rejection while the player is still crossing into the
    // cell must be retried on a later tick, not silently swallowed forever.
    if (result && result.ok) {
      this._ambushRequested.add(key);
      const headline = laneDisruptionHeadline({ id: lane.id, name: lane.name });
      this._emit('lane:disrupted', {
        laneId: lane.id,
        laneName: lane.name,
        segmentIndex: segment.index,
        encounterId: result.encounterId || null,
        anchor: { x: anchor.x, z: anchor.z },
        sectorId,
        sourceRef: headline.sourceRef,
      });
      this._emit('news:publish', headline);
    }
  },

  // ─────────────────────────────────────────────────────────────────────────────────────────────
  // physical infrastructure — lazily spawned, hard-capped, never churning
  // ─────────────────────────────────────────────────────────────────────────────────────────────

  /**
   * Materialize beacons near the player, one chain link at a time.
   *
   * Lazy by range (the 47a recipe) so a long chain never spawns eagerly. Once materialized a beacon
   * is LEFT IN PLACE rather than despawned: the chain is 14 entities, and despawning would mean
   * reproducing world.js's `entityList` / `freeIds` / `entity:destroyed` bookkeeping in a system
   * that does not own it. A bounded roster that never churns is both cheaper at runtime and a
   * smaller ownership footprint than a spawn/despawn cycle — no allocation after warm-up, and no
   * second writer on world's entity table.
   *
   * Entity ids are re-checked against `state.entities` every pass, so if world's residency manager
   * removes one during a sector transition it is simply re-materialized when the player returns.
   */
  _updateBeacons(state, player) {
    const spawnEntity = this.helpers && this.helpers.spawnEntity;
    if (typeof spawnEntity !== 'function') return;
    const entities = state.entities;
    if (!entities) return;

    // Drop bookkeeping for anything that no longer exists (residency sweep, sector change).
    for (let i = 0; i < this.geometry.beacons.length; i++) {
      const index = this.geometry.beacons[i].index;
      const id = this._beaconIds.get(index);
      if (id != null && (!entities.get || !entities.get(id))) this._beaconIds.delete(index);
    }
    if (this._beaconIds.size >= BEACON_MAX_ACTIVE) return;

    const px = finite(player.pos.x);
    const pz = finite(player.pos.z);
    for (let i = 0; i < this.geometry.beacons.length; i++) {
      const beacon = this.geometry.beacons[i];
      if (this._beaconIds.has(beacon.index) || this._beaconAmbiguous.has(beacon.index)) continue;
      const dx = beacon.pos.x - px;
      const dz = beacon.pos.z - pz;
      if (dx * dx + dz * dz > BEACON_SPAWN_RANGE_WU * BEACON_SPAWN_RANGE_WU) continue;

      // A beacon is dead if EITHER adjoining segment is disrupted — the physical tell that the
      // pilot reads before the drive drops, so the dropout is foreshadowed rather than arbitrary.
      const dead = this.geometry.segments.some(
        (s) => s.disrupted && (s.a.index === beacon.index || s.b.index === beacon.index),
      );
      const ent = spawnEntity({
        type: 'beacon',
        pos: { x: beacon.pos.x, z: beacon.pos.z },
        vel: { x: 0, z: 0 },
        radius: 14,
        mass: 1e6,
        hull: 1,
        hullMax: 1,
        data: {
          parentType: 'story_prop',
          scanLabel: dead
            ? `${this.lane.name} beacon ${beacon.index} — OFFLINE`
            : `${this.lane.name} beacon ${beacon.index}`,
          laneId: this.lane.id,
          laneBeaconIndex: beacon.index,
          laneBeaconDead: dead,
          tetherable: false,
        },
      });
      if (ent && ent.id != null) this._beaconIds.set(beacon.index, ent.id);
      if (this._beaconIds.size >= BEACON_MAX_ACTIVE) break;
      // One spawn per tick keeps the materialization cost flat instead of bursting a whole chain
      // into one frame as the player arrives.
      break;
    }
  },

  /**
   * Lane traffic — other ships using the same route (D8 acceptance item 3).
   *
   * CLOSED-FORM, NOT INTEGRATED. Each hauler's distance along the chord is a pure function of
   * `state.simTime` and its own index, wrapped modulo the chord length. That buys three things at
   * once: it is exactly reproducible after a save/load with no persisted traffic state, it holds no
   * per-entity accumulator that could drift, and it costs one multiply and one modulo per hauler
   * per tick regardless of density (acceptance item 9). No steering math, no AI, no spawn-budget
   * contention — these are the lane's own infrastructure traffic, and this system writes only its
   * own entities' positions.
   */
  _updateTraffic(state, player) {
    if (state.run?.kind === 'survival' && state.run.phase !== 'inactive') return;
    const spawnEntity = this.helpers && this.helpers.spawnEntity;
    if (typeof spawnEntity !== 'function') return;
    const entities = state.entities;
    if (!entities || !entities.get) return;
    const geometry = this.geometry;
    const length = geometry.lengthWU;
    if (!(length > 0)) return;

    const simTime = finite(state.simTime, 0);
    const px = finite(player.pos.x);
    const pz = finite(player.pos.z);

    for (let i = 0; i < TRAFFIC_COUNT; i++) {
      if (this._trafficAmbiguous.has(i)) continue;
      // Deterministic stagger: evenly spaced phases, alternating direction so the lane reads as
      // two-way infrastructure rather than a conveyor.
      const outbound = i % 2 === 0;
      const phase = (i / TRAFFIC_COUNT) * length;
      const travelled = (phase + simTime * TRAFFIC_SPEED_WU_S) % length;
      const along = outbound ? travelled : length - travelled;
      const x = geometry.from.x + geometry.axis.x * along;
      const z = geometry.from.z + geometry.axis.z * along;

      const dx = x - px;
      const dz = z - pz;
      const near = dx * dx + dz * dz <= TRAFFIC_SPAWN_RANGE_WU * TRAFFIC_SPAWN_RANGE_WU;

      const existingId = this._trafficIds[i];
      const existing = existingId != null ? entities.get(existingId) : null;
      if (existingId != null) {
        if (!currentLaneEntity(this._trafficBindings[i], existing)
          || !isLaneTraffic(existing, this.lane.id, i)) {
          this._trafficIds[i] = null;
          this._trafficBindings[i] = null;
        } else {
          // Reposition in place. Entities are never destroyed, so density is constant by construction.
          existing.pos.x = x;
          existing.pos.z = z;
          if (existing.rot != null) {
            existing.rot = Math.atan2(
              outbound ? geometry.axis.z : -geometry.axis.z,
              outbound ? geometry.axis.x : -geometry.axis.x,
            );
          }
          continue;
        }
      }
      if (!near) continue;
      const ent = spawnEntity({
        type: 'freighter',
        pos: { x, z },
        vel: { x: 0, z: 0 },
        radius: 12,
        mass: 1e5,
        // These are closed-form route visuals, not solver-driven NPCs. A fixed body would remain at
        // the spawn pose while this system advances the visual every tick, creating invisible walls.
        collides: false,
        physicsBody: false,
        data: {
          parentType: 'lane_traffic',
          scanLabel: `${this.lane.name} lane traffic`,
          laneId: this.lane.id,
          laneTrafficIndex: i,
        },
      });
      if (ent && ent.id != null) {
        this._trafficIds[i] = ent.id;
        this._trafficBindings[i] = bindLaneEntity(ent);
      }
    }
  },

  /**
   * Materialize each manufactured route's two saved structures. They are ordinary authored-place
   * entities on static physics bodies: visible, scannable and solid, but neither one moves a ship.
   * One spawn per tick keeps a newly loaded sector from admitting every structure in one burst.
   */
  _updateManufacturedStructures(state, player) {
    const spawnEntity = this.helpers && this.helpers.spawnEntity;
    const entities = state.entities;
    if (typeof spawnEntity !== 'function' || !entities || !entities.get) return;
    let spawned = false;
    for (let i = 0; i < this._manufacturedRoutes.length; i++) {
      const route = this._manufacturedRoutes[i];
      const infrastructure = route.infrastructure;
      const body = route.body;
      const operational = infrastructure.operational === true;
      if (route.presentationStage !== infrastructure.stage
        || route.presentationOperational !== operational) {
        const stageLabel = operational
          ? 'ONLINE'
          : infrastructure.stage === 'aligning' ? 'ALIGNING' : 'OFFLINE';
        route.presentationStage = infrastructure.stage;
        route.presentationOperational = operational;
        route.ringLabel = `${infrastructure.name} ring — ${stageLabel}`;
        route.relayLabel = `${infrastructure.name} nav relay — ${stageLabel}`;
      }
      spawned = this._ensureManufacturedStructure(
        state, player, spawnEntity, entities, route, body,
        route.ringKey, 'ring', infrastructure.from, 'place_gate_jump_ring', 0.72, MANUFACTURED_RING_RADIUS_WU, route.ringLabel, spawned,
      );
      spawned = this._ensureManufacturedStructure(
        state, player, spawnEntity, entities, route, body,
        route.relayKey, 'relay', infrastructure.support, 'place_nav_buoy', 1, 12, route.relayLabel, spawned,
      );
    }
  },

  _ensureManufacturedStructure(
    state, player, spawnEntity, entities, route, body,
    key, part, pos, placeId, placeScale, radius, label, spawned,
  ) {
    const infrastructure = route.infrastructure;
    const existingId = this._manufacturedEntityIds.get(key);
    const existing = existingId != null ? entities.get(existingId) : null;
    if (currentLaneEntity(this._manufacturedEntityBindings.get(key), existing)
      && existing.data?.claimTravelInfrastructureId === infrastructure.id
      && existing.data?.claimTravelPart === part) {
      const data = existing.data || (existing.data = {});
      if (data.claimTravelStage !== infrastructure.stage
        || data.claimTravelOperational !== (infrastructure.operational === true)) {
        data.name = label;
        data.scanLabel = label;
        data.claimTravelOperational = infrastructure.operational === true;
        data.claimTravelStage = infrastructure.stage;
      }
      return spawned;
    }
    if (existingId != null) {
      this._manufacturedEntityIds.delete(key);
      this._manufacturedEntityBindings.delete(key);
    }
    if (spawned) return spawned;
    const dx = finite(pos && pos.x) - finite(player.pos.x);
    const dz = finite(pos && pos.z) - finite(player.pos.z);
    if (dx * dx + dz * dz > BEACON_SPAWN_RANGE_WU * BEACON_SPAWN_RANGE_WU) return spawned;
    const entity = spawnEntity({
      type: 'fx',
      factionId: 'faction_player',
      pos: { x: finite(pos.x), z: finite(pos.z) },
      rot: Math.atan2(route.geometry.axis.z, route.geometry.axis.x),
      radius,
      mass: 1e6,
      collides: true,
      hull: 1e6,
      hullMax: 1e6,
      ttl: Infinity,
      flags: { invuln: true },
      data: {
        placeId,
        placeScale,
        visualRadius: radius,
        placeRadius: radius,
        name: label,
        scanLabel: label,
        homeSectorId: body.sectorId,
        sectorId: body.sectorId,
        claimId: body.id,
        claimTravelInfrastructureId: infrastructure.id,
        claimTravelPart: part,
        claimTravelOperational: infrastructure.operational === true,
        claimTravelStage: infrastructure.stage,
        tetherable: false,
      },
    });
    if (entity && entity.id != null) {
      this._manufacturedEntityIds.set(key, entity.id);
      this._manufacturedEntityBindings.set(key, bindLaneEntity(entity));
      return true;
    }
    return spawned;
  },

  // ─────────────────────────────────────────────────────────────────────────────────────────────
  // the published contract (D8 acceptance item 7)
  // ─────────────────────────────────────────────────────────────────────────────────────────────

  /**
   * Publish the lane readout for the Atlas and Navigation contracts.
   *
   * This is a PRODUCER. It emits `nav:laneStatus` and maintains a queryable `state.travelLanes`
   * subtree in one stable shape, so a map or HUD consumer reads one address instead of reaching
   * into lane internals. Drawing the segment chain on the chart belongs to a map-owning packet —
   * `src/ui/chart/chartScreen.js` is neither owned by this packet nor safe to widen (D9.2), so this lands
   * the producer and says so plainly rather than claiming the consumer.
   *
   * Emitted on CHANGE, not per tick: a per-tick nav event would be noise on the bus and would make
   * the event trace unreadable at exactly the moment travel is interesting.
   */
  _publish(state, lane, geometry, fix, disrupted, boosting, infrastructure = null, appliedLane = null) {
    const driveBlock = state.input && state.input.travelDrive;
    // THE RECOVERY TARGET MUST OUTLIVE THE DEAD SEGMENT. `disrupted` is purely positional — it goes
    // false the instant the player leaves the segment — but the knocked-out drive is not: it stays
    // in cooldown while they coast out the far side. Publishing the recovery beacon only while
    // standing inside the dead segment meant the answer to "where do I go now" disappeared at
    // exactly the moment the player needed it, a few hundred ticks after the knockout.
    const driveKnockedOut = !!driveBlock && driveBlock.state === 'cooldown';
    const recovery = (disrupted || driveKnockedOut) && !lane.manufactured
      ? nextIntactBeacon(geometry, fix.alongWU)
      : null;
    const status = this._statusScratch;
    status.laneId = lane.id;
    status.name = lane.name;
    status.fromSectorId = lane.fromSectorId;
    status.toSectorId = lane.toSectorId;
    status.manufactured = lane.manufactured === true;
    status.infrastructureStage = infrastructure ? infrastructure.stage : null;
    status.infrastructureOperational = infrastructure ? infrastructure.operational === true : null;
    status.inLane = fix.inLane;
    status.alongWU = fix.alongWU;
    status.offAxisWU = fix.offAxisWU;
    status.progress = fix.progress;
    status.segmentIndex = fix.segmentIndex;
    status.segmentCount = geometry.segments.length;
    status.beaconCount = geometry.beacons.length;
    status.segmentState = fix.segment
      ? fix.segment.disrupted
        ? 'disrupted'
        : infrastructure && !infrastructure.operational
          ? infrastructure.stage === 'aligning' ? 'aligning' : 'offline'
          : 'intact'
      : null;
    status.disrupted = disrupted;
    status.boosted = boosting;
    status.ceilingMult = boosting && appliedLane ? appliedLane.ceilingMult : 1;
    status.rampMult = boosting && appliedLane ? appliedLane.rampMult : 1;
    status.driveState = driveBlock && typeof driveBlock.state === 'string' ? driveBlock.state : 'off';
    status.recoveryBeaconIndex = recovery ? recovery.index : null;
    if (recovery) {
      this._recoveryPosScratch.x = recovery.pos.x;
      this._recoveryPosScratch.z = recovery.pos.z;
      status.recoveryBeaconPos = this._recoveryPosScratch;
    } else {
      status.recoveryBeaconPos = null;
    }
    status.beaconsActive = this._beaconIds.size;
    let trafficActive = 0;
    for (let i = 0; i < this._trafficIds.length; i++) {
      if (this._trafficIds[i] != null) trafficActive += 1;
    }
    status.trafficActive = trafficActive;
    status.slingBoosted = this._slingPlayerActive === true;
    status.slingHaulerActive = this._slingHaulerId != null ? 1 : 0;
    state.travelLanes = status;

    const last = this._lastPublishedStatus;
    if (status.laneId === last.laneId
      && status.inLane === last.inLane
      && status.segmentIndex === last.segmentIndex
      && status.segmentState === last.segmentState
      && status.boosted === last.boosted
      && status.disrupted === last.disrupted
      && status.driveState === last.driveState) return;
    last.laneId = status.laneId;
    last.inLane = status.inLane;
    last.segmentIndex = status.segmentIndex;
    last.segmentState = status.segmentState;
    last.boosted = status.boosted;
    last.disrupted = status.disrupted;
    last.driveState = status.driveState;

    // Events are durable transition facts, not live views. Allocate only on a transition so a bus
    // consumer that retains the payload cannot observe later ticks mutating its historical event.
    this._emit('nav:laneStatus', {
      ...status,
      recoveryBeaconPos: status.recoveryBeaconPos
        ? { x: status.recoveryBeaconPos.x, z: status.recoveryBeaconPos.z }
        : null,
    });
  },

  _emit(event, payload) {
    const bus = this.bus;
    if (bus && typeof bus.emit === 'function') bus.emit(event, payload);
  },
};

export default travelLanes;
