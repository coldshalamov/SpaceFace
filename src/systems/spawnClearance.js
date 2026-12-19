// OVH-09a / R11 (design/overhaul/03_COMBAT.md §5): the calm world. One shared spawn-admission
// contract for every NPC and loose-rock spawner. A candidate point is clear only when:
//   1. no live body — and no dormant asteroid-field record — sits inside the clearance
//      radius `2 × body radius + 40 WU`, and
//   2. nothing's straight-line predicted path reaches the point within 2 s (the spawn's own
//      velocity counts too: a body that will be born moving must not be born on a course).
// A blocked request retries a bounded, deterministic candidate walk instead of spawning
// onto a body or a collision course. Swarm gate arrivals keep their own swept search in
// swarmSafety.js — gates are geometry, not a generic seat.
import { SIM_TIER, PRESENTATION_TIER } from '../world/activityClassification.js';
import { asteroidColliderRadius } from '../data/asteroidColliders.js';
import { queryStepColliders } from '../core/spatialQuery.js';
import { entityIndexFresh, queryTypes, queryVersion, typeVersionKey } from '../core/entityQuery.js';
import { collidesFlipEpoch, entityIndexVersion } from '../world/livingWorldViews.js';
import { sectorGlobalOrigin } from '../data/sectorCoordinates.js';

export const SPAWN_CLEAR_RADIUS_MULT = 2;
export const SPAWN_CLEAR_MARGIN_WU = 40;
export const SPAWN_PATH_PREDICT_S = 2;
export const SPAWN_CLEAR_MAX_ATTEMPTS = 12;

const TAU = Math.PI * 2;
const GOLDEN_ANGLE = 2.399963229728653;
const EPS = 1e-9;
const SOLIDS = new Set(['asteroid', 'wreck', 'station', 'ship', 'drone']);
const OBSTACLE_SOLID_TYPES = Object.freeze([...SOLIDS]);
const finite = (n, fallback = 0) => (Number.isFinite(n) ? n : fallback);
const placementObstacleScratch = [];

// One enumerated obstacle roster per state, reused only while live membership is
// proven unchanged. The latch is the index's own ownership record: the global
// membership version (any indexed spawn/remove or physics-lane change), the
// solid type-lane versions (type flips re-key a body between lanes), and the
// collides-flip epoch (post-spawn collides writes bump no lane). A body that
// spawns, dies out of the lanes, respawns under a recycled id, or flips type
// or collides through core therefore rebuilds the roster on the very next
// probe. The cached roster is membership-only — every solid type-lane member
// plus every non-solid physics-lane row — and isObstacle re-reads alive,
// physics-spec and collides live on every probe, so a spec mint or a revive
// that bumps no latch counter is still seen exactly as a fresh enumeration
// would see it. Pose and velocity reads likewise stay live per probe. When
// the index is not fresh there is no latch to trust and every probe
// enumerates as before.
const placementSnapshotCache = new WeakMap();
const PLACEMENT_LANE_KEYS = Object.freeze(OBSTACLE_SOLID_TYPES.map(typeVersionKey));

function placementSnapshotKey(state) {
  if (!entityIndexFresh(state)) return null;
  const version = entityIndexVersion(state);
  if (version == null) return null;
  const lanes = queryVersion(state, PLACEMENT_LANE_KEYS);
  if (lanes < 0) return null;
  return { version, lanes, collides: collidesFlipEpoch() };
}

// Clearance only asks whether any obstacle blocks the point. Lane order is
// sufficient and avoids scanning every projectile to reconstruct Map order.
// Keep dormant members here and check their current eligibility on each probe.
function placementMembership(state) {
  const index = state.entityIndex;
  const seen = new Set();
  const occupants = [];
  const byType = index && index.byType;
  if (byType instanceof Map) {
    for (let t = 0; t < OBSTACLE_SOLID_TYPES.length; t++) {
      const members = byType.get(OBSTACLE_SOLID_TYPES[t]);
      if (!members) continue;
      for (const entity of members) {
        if (!entity || typeof entity !== 'object' || seen.has(entity)) continue;
        seen.add(entity);
        occupants.push(entity);
      }
    }
  }
  const bodies = index && index.physicsBodies;
  if (Array.isArray(bodies)) {
    for (let i = 0; i < bodies.length; i++) {
      const entity = bodies[i];
      if (!entity || SOLIDS.has(entity.type) || seen.has(entity)) continue;
      seen.add(entity);
      occupants.push(entity);
    }
  }
  return occupants;
}

function placementOccupants(state, fallback) {
  const key = placementSnapshotKey(state);
  if (!key) return queryPlacementObstacles(state, placementObstacleScratch, 'map', fallback);
  const cached = placementSnapshotCache.get(state);
  if (cached && cached.version === key.version && cached.lanes === key.lanes
    && cached.collides === key.collides) return cached.occupants;
  const occupants = placementMembership(state);
  placementSnapshotCache.set(state, { ...key, occupants });
  return occupants;
}

/** The R11 clearance radius a spawn of `bodyRadius` owes every live body. */
export function spawnClearanceRadius(bodyRadius) {
  return SPAWN_CLEAR_RADIUS_MULT * Math.max(0, finite(bodyRadius)) + SPAWN_CLEAR_MARGIN_WU;
}

/**
 * The disc one obstacle occupies for admission: the LARGER of its authored radius and its
 * resolved native collider. Same rule as swarmSafety.clearanceFootprint — a dormant field
 * record or a reserved candidate measures like the body it is about to be.
 *
 * Reads the authored/native radius directly and never calls ensurePhysicsBodySpec: that
 * mutation mints a normalized body on every dormant shelf record it touches, and promotion
 * owns that work. Dormant field rocks measure with the same collider factor promotion uses.
 */
function obstacleFootprint(row) {
  const authored = Math.max(0, finite(row && row.radius, 0));
  const native = row && row.physicsBody && typeof row.physicsBody === 'object'
    ? finite(row.physicsBody.radius, NaN) : NaN;
  if (Number.isFinite(native) && native > 0) return Math.max(authored, native);
  if (row && row.fieldResident === true) {
    const data = row.data && typeof row.data === 'object' ? row.data : {};
    return Math.max(authored, asteroidColliderRadius(data.typeId, authored));
  }
  return authored;
}

function normalizeSkip(ignore) {
  if (!ignore) return null;
  if (typeof ignore === 'function') return ignore;
  if (ignore instanceof Set) {
    return (row) => ignore.has(row) || (row && row.id != null && ignore.has(row.id));
  }
  if (Array.isArray(ignore)) {
    const set = new Set();
    for (const row of ignore) {
      set.add(row);
      if (row && row.id != null) set.add(row.id);
    }
    return (row) => set.has(row) || (row && row.id != null && set.has(row.id));
  }
  const ref = ignore;
  return (row) => row === ref || (row && ref && row.id != null && row.id === ref.id);
}

/** Solid occupants only — any live body the solver would push apart is an obstacle. */
function isObstacle(row, skip) {
  return isPlacementObstacle(row) && row.collides !== false && !!row.pos && !(skip && skip(row));
}

/** The type/schema half of isObstacle, used for indexed candidate rows. */
function isPlacementObstacle(row) {
  if (!row || row.alive === false) return false;
  if (SOLIDS.has(row.type)) return true;
  const spec = row.physicsBody;
  return !!(spec && spec.schemaVersion === 1 && spec.material !== 'massline_sensor');
}

/**
 * Live solid candidates from the typed solid lanes plus the physics-body lane. When the index
 * is not fresh (or absent) the caller's original walk supplies the rows in its original order,
 * so minimal fixtures and mid-step foreign mutations keep the old answer. `order` is 'list' or
 * 'map' to match the iteration the replaced scan used.
 */
export function queryPlacementObstacles(state, out = placementObstacleScratch, order = 'list', fallback = null) {
  out.length = 0;
  if (entityIndexFresh(state)) {
    queryTypes(state, OBSTACLE_SOLID_TYPES, out, order);
    const bodies = state.entityIndex.physicsBodies;
    if (Array.isArray(bodies)) {
      for (let i = 0; i < bodies.length; i++) {
        const entity = bodies[i];
        if (!entity || SOLIDS.has(entity.type) || !isPlacementObstacle(entity)) continue;
        out.push(entity);
      }
    }
    return out;
  }
  const source = typeof fallback === 'function' ? fallback() : ((state && state.entityList) || []);
  for (const entity of source) if (isPlacementObstacle(entity)) out.push(entity);
  return out;
}

// First intersection along a relative step, in [0, 1]. This is an entry time,
// not closest approach: the near face wins even if the next body is larger.
export function discEntryFraction(x, z, dx, dz, reach) {
  const gap = x * x + z * z - reach * reach;
  if (gap <= 0) return 0;
  const toward = x * dx + z * dz;
  if (!(toward > 0)) return Infinity;
  const disc = toward * toward - (dx * dx + dz * dz) * gap;
  if (disc < 0) return Infinity;
  const t = gap / (toward + Math.sqrt(disc));
  return t <= 1 ? t : Infinity;
}

// Only a throw which would pass through the pilot needs a new origin. Slide
// that origin ALONG the aim, keeping the exact lateral lane. Never lift the
// body through a solid, even if the end of the short slide would be clear.
export function throwClearanceOffset(state, pilot, body, direction, lateral, scratch) {
  const radius = obstacleFootprint(body);
  const clearance = obstacleFootprint(pilot) + radius + 2;
  if (Math.abs(lateral) >= clearance) return 0;
  const along = (body.pos.x - pilot.pos.x) * direction.x + (body.pos.z - pilot.pos.z) * direction.z;
  const half = Math.sqrt(clearance * clearance - lateral * lateral);
  if (along >= half) return 0;
  const travel = half - along + 1;
  const dx = direction.x * travel, dz = direction.z * travel;
  const centre = { x: body.pos.x + dx / 2, z: body.pos.z + dz / 2 };
  const nearby = queryStepColliders(state, centre, travel / 2 + radius, scratch);
  let first = Infinity;
  for (const solid of nearby) {
    if (solid === pilot || solid === body || !isObstacle(solid, null)
      || solid.physicsBody?.material === 'projectile' || solid.physicsBody?.material === 'massline_sensor') continue;
    const entry = discEntryFraction(solid.pos.x - body.pos.x, solid.pos.z - body.pos.z,
      dx, dz, radius + obstacleFootprint(solid));
    if (entry < first) first = entry;
  }
  scratch.length = 0;
  if (first === Infinity) return travel;
  // If the obstacle is on the near side of the pilot, fire from the live
  // position and let the solver hit it. A blocked exit has no safe seat.
  return along + first * travel <= -half ? 0 : null;
}

/**
 * Closest-approach test of two discs over `horizon` seconds of straight-line relative
 * motion. The candidate is the point (x, z) carrying spawn velocity `vel`; the obstacle
 * moves by its own stored velocity. Relative speed ~0 collapses to the plain disc test —
 * a static body inside the clearance fails exactly like a crossing one.
 */
function clearsObstacle(x, z, vel, clearance, horizon, obstacle, obstacleVel = obstacle.vel) {
  const rx = finite(obstacle.pos.x) - x;
  const rz = finite(obstacle.pos.z) - z;
  const vx = finite(obstacleVel && obstacleVel.x) - finite(vel && vel.x);
  const vz = finite(obstacleVel && obstacleVel.z) - finite(vel && vel.z);
  const speed2 = vx * vx + vz * vz;
  const footprint = obstacleFootprint(obstacle);
  // Cheap broad phase before the closest-approach solve: the two discs cannot meet inside
  // the horizon when even closing at full relative speed they stay farther apart than
  // clearance + footprint + relative travel. Most resident-sector rows die here.
  const broadReach = clearance + footprint + Math.sqrt(speed2) * horizon;
  if (rx * rx + rz * rz > broadReach * broadReach + EPS) return true;
  const t = speed2 > 1e-12
    ? Math.max(0, Math.min(horizon, -(rx * vx + rz * vz) / speed2))
    : 0;
  const dx = rx + vx * t;
  const dz = rz + vz * t;
  const reach = clearance + footprint;
  return dx * dx + dz * dz >= reach * reach - EPS;
}

/**
 * True when a body of `request.radius` born at (x, z) with velocity `request.vel` would
 * neither overlap a live body inside `2r + 40` nor sit on a 2 s collision course with one.
 *
 * request: { x, z, radius, vel?, horizon?, clearance?, ignore?, reserved?,
 *            includeDormantFieldRocks? }
 *   ignore:    entity | id | predicate | Set | Array — rows skipped (e.g. the requester
 *              itself, or a durable row being relocated).
 *   reserved:  extra obstacle rows (same-batch accepted bodies that are not entities yet).
 *   includeDormantFieldRocks (default true): shelf records count as obstacles — a body
 *              born inside a dormant rock becomes a depenetration yeet on promote.
 */
function placementFallback(state) {
  const entities = state && state.entities;
  return () => (entities && typeof entities.values === 'function'
    ? entities.values()
    : ((state && state.entityList) || []));
}

// A seated pilot has zero velocity. Reserve the first straight burn too, so a
// moving courier cannot take a collision course across the mouth of the berth.
// This is a spawn reservation only, and ends as soon as the pilot departs.
function seatBlocks(state, x, z, vel, radius, skip) {
  const sectorId = state?.world?.currentSectorId;
  const seat = state?.world?.sectors?.[sectorId]?.openingSeat;
  if (!seat || state.world.swarmArenaOnly) return false;
  const pilot = state.entities?.get?.(state.playerId);
  if (!isObstacle(pilot, skip)) return false;
  const origin = sectorGlobalOrigin(sectorId);
  if (Math.abs(pilot.pos.x - origin.x - seat.x) >= 1 || Math.abs(pilot.pos.z - origin.z - seat.z) >= 1) return false;
  const heading = finite(seat.heading);
  const burn = { x: Math.cos(heading) * 125, z: Math.sin(heading) * 125 };
  return !clearsObstacle(x, z, vel, radius + 8, SPAWN_PATH_PREDICT_S, pilot, burn);
}

function clearAgainst(state, x, z, probe, occupants) {
  const { clearance, horizon, vel, skip } = probe;
  for (const entity of occupants) {
    if (!isObstacle(entity, skip)) continue;
    if (!clearsObstacle(x, z, vel, clearance, horizon, entity)) return false;
  }
  if (probe.includeDormant) {
    const rocks = state && state.world && state.world.asteroidField
      && state.world.asteroidField.rocks;
    if (Array.isArray(rocks)) {
      for (const rec of rocks) {
        if (!rec || rec.alive === false || rec.liveEntityId != null || !rec.pos) continue;
        if (skip && skip(rec)) continue;
        if (!clearsObstacle(x, z, vel, clearance, horizon, rec)) return false;
      }
    }
  }
  for (const row of probe.reserved || []) {
    if (!row || !row.pos) continue;
    if (!clearsObstacle(x, z, vel, clearance, horizon, row)) return false;
  }
  return true;
}

export function spawnPointIsClear(state, request = {}) {
  if (!Number.isFinite(request.x) || !Number.isFinite(request.z)) return false;
  const radius = finite(request.radius);
  const clearance = Number.isFinite(request.clearance)
    ? Math.max(0, request.clearance)
    : spawnClearanceRadius(radius);
  const horizon = Number.isFinite(request.horizon)
    ? Math.max(0, request.horizon)
    : SPAWN_PATH_PREDICT_S;
  const vel = request.vel || null;
  const skip = normalizeSkip(request.ignore);
  if (seatBlocks(state, request.x, request.z, vel, radius, skip)) return false;
  const occupants = placementOccupants(state, placementFallback(state));
  return clearAgainst(state, request.x, request.z, {
    clearance, horizon, vel, skip,
    includeDormant: request.includeDormantFieldRocks !== false,
    reserved: request.reserved,
  }, occupants);
}

/**
 * Bounded deterministic retry around a blocked spawn point. Attempt 0 is always the
 * requested point — an already-clear request keeps its exact spot and consumes no rng.
 * Later attempts come from `request.candidateAt(attempt, rng)` when the caller owns the
 * geometry (a ring, a lane, a frozen seam), or from the shared expanding-ring walk which
 * draws one rng() per candidate from `request.rng` (default `state.rng`). Exhausted walks
 * return null; the caller decides between a legacy fallback and not spawning.
 *
 * Returns { x, z, attempt } or null.
 */
export function findClearSpawnPoint(state, request = {}) {
  const base = { x: request.x, z: request.z };
  if (!Number.isFinite(base.x) || !Number.isFinite(base.z)) return null;
  const attempts = Math.max(1, Math.floor(finite(request.attempts, SPAWN_CLEAR_MAX_ATTEMPTS)));
  const candidateAt = typeof request.candidateAt === 'function' ? request.candidateAt : null;
  const rng = typeof request.rng === 'function' ? request.rng
    : (state && typeof state.rng === 'function' ? state.rng : null);
  const clearance = Number.isFinite(request.clearance)
    ? Math.max(0, request.clearance)
    : spawnClearanceRadius(finite(request.radius));
  const fallback = placementFallback(state);
  // The ignore predicate is rebuilt only when the caller swaps the ignore
  // value itself; the roster comes from the version-gated snapshot above, so
  // a batch pays one enumeration while membership is unchanged and re-reads
  // live ownership the moment a spawn, removal, respawn or type/collides
  // flip lands between probes (candidateAt may do any of these).
  let skipFor = null;
  let skip = null;
  for (let attempt = 0; attempt < attempts; attempt++) {
    let pos;
    if (attempt === 0) {
      pos = base;
    } else if (candidateAt) {
      const proposed = candidateAt(attempt, rng);
      if (!proposed || !Number.isFinite(proposed.x) || !Number.isFinite(proposed.z)) break;
      pos = proposed;
    } else {
      // Shared expanding-ring walk: rings grow by one clearance per six candidates; the
      // bearing comes from the caller's deterministic stream (or a golden-angle fallback
      // when no stream exists — pure geometry, still deterministic).
      const angle = rng ? rng() * TAU : attempt * GOLDEN_ANGLE;
      const band = 1 + Math.floor((attempt - 1) / 6);
      const step = clearance * band + ((attempt - 1) % 6) * 4;
      pos = { x: base.x + Math.cos(angle) * step, z: base.z + Math.sin(angle) * step };
    }
    if (request.ignore !== skipFor) { skipFor = request.ignore; skip = normalizeSkip(skipFor); }
    const radius = finite(request.radius);
    const horizon = Number.isFinite(request.horizon)
      ? Math.max(0, request.horizon)
      : SPAWN_PATH_PREDICT_S;
    const vel = request.vel || null;
    if (seatBlocks(state, pos.x, pos.z, vel, radius, skip)) continue;
    const occupants = placementOccupants(state, fallback);
    if (clearAgainst(state, pos.x, pos.z, {
      clearance, horizon, vel, skip,
      includeDormant: request.includeDormantFieldRocks !== false,
      reserved: request.reserved,
    }, occupants)) {
      return { x: pos.x, z: pos.z, attempt };
    }
  }
  return null;
}

/**
 * Spec-level admission: run the shared contract on an already-built spawn spec and move
 * spec.pos to the admitted candidate. Returns true when a seat exists (the requested point
 * counts — an unchanged spec is still admitted) and false on an exhausted walk, leaving the
 * spec untouched so the caller decides between its own fallback and not spawning.
 *
 * request: any spawnPointIsClear field to override (rng, attempts, reserved, ignore, ...).
 */
export function resolveClearSpawnPos(state, spec, request = {}) {
  const pos = spec && spec.pos;
  if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return false;
  const clear = findClearSpawnPoint(state, {
    ...request,
    x: pos.x,
    z: pos.z,
    radius: Number.isFinite(request.radius)
      ? request.radius
      : (Number.isFinite(spec.radius) ? spec.radius : 10),
    vel: request.vel !== undefined ? request.vel : (spec.vel || null),
  });
  if (!clear) return false;
  // A caller may hand over a shared or frozen point (a reserved law arrival slot): move a
  // frozen one by replacing spec.pos, and keep the in-place write every other caller reads.
  if (Object.isFrozen(pos)) spec.pos = { ...pos, x: clear.x, z: clear.z };
  else { pos.x = clear.x; pos.z = clear.z; }
  return true;
}

/**
 * The rest stamp of ruling R11 item 1 on a live loose-rock entity: zero linear velocity
 * (angular velocity stays — presentation spin) and the dormant activity record that makes
 * the native body owner create its Rapier body already asleep. Rocks on the dormant
 * shelf carry no body at all — this mark is for bodies born live (keep-live anchors,
 * regrowth seams, debris, promotion). The next classify pass restamps tier from truth:
 * a rock born beside the pilot is near-tier and honest awake physics; a rock born far
 * stays dormant and does not integrate until something touches it.
 */
export function markFieldRockAtRest(entity, options = {}) {
  if (!entity || entity.alive === false) return entity;
  if (entity.vel && typeof entity.vel === 'object') {
    entity.vel.x = 0;
    entity.vel.z = 0;
    if (Number.isFinite(entity.vel.y)) entity.vel.y = 0;
  }
  entity.physicsSleeping = true;
  if (entity.activity == null) {
    const simTime = Number.isFinite(options.simTime) ? options.simTime : 0;
    const rec = {
      simTier: SIM_TIER.S3_DORMANT,
      presentationTier: PRESENTATION_TIER.R3_UNLOADED,
      nextEventAtT: -1,
      pins: [],
      pinnedExact: false,
      lastExactT: -1,
      lastObservedT: simTime,
      graceUntilT: -1,
    };
    // A predeclared non-enumerable slot (fastLiveEntities) must be stored, not redefined.
    // Redefining activity on one body deprecates the shared entity map; the next property
    // read then migrates every station and rock into dictionary mode.
    const desc = Object.getOwnPropertyDescriptor(entity, 'activity');
    if (desc && desc.enumerable === false && desc.writable && 'value' in desc) {
      entity.activity = rec;
    } else {
      Object.defineProperty(entity, 'activity', {
        value: rec,
        enumerable: false,
        writable: true,
        configurable: true,
      });
    }
  }
  return entity;
}
