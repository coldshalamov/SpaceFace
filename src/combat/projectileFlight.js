// Ballistic flight budget, separate from the weapon's engagement range.
//
// Engagement range (data.maxDistance) is the authored combat number: AI, locks,
// hitscan, and the targeting computer keep using it. It is not how far a fired
// round is allowed to exist. A zoomed-out table is several hundred world units
// across, so a 240 WU engagement range expires the shot while it is still on
// the glass.
//
// Flight budget is a long, finite lifetime. The round keeps colliding after it
// leaves the frame, including a bounce that can re-enter the picture. It does
// not live forever: the clock runs out, and a live cap retires the oldest
// rounds so a firefight cannot fill the sector with projectiles.
//
// Drawing is a different question. The frame test (projectileOnReadableFrame) lives in
// src/render/tabletopPolicy.js — combat grammar forbids sim code importing presentation —
// and the render side imports this module's PROJECTILE_DRAW_PAD_WU. Off-frame rounds stay
// in the sim and are not submitted.

import { entityIndexMarked } from '../core/entityIndexRead.js';
import { POOL_CAPS, registerPool } from '../core/poolCaps.js';

/** Minimum time a fired round keeps its collision body, in seconds. */
export const PROJECTILE_FLIGHT_SECONDS = 16;

/**
 * Extra life a bounce may grant so the same body can travel back onto the
 * frame. Capped, and only a few times, so two mirrors cannot ping forever.
 */
export const PROJECTILE_BOUNCE_REFRESH_SECONDS = 12;
export const PROJECTILE_BOUNCE_REFRESH_CAP = 3;

/** Hard ceiling on simultaneous live projectiles. Oldest bodies retire first. */
export const PROJECTILE_LIVE_CAP = POOL_CAPS.bolts.cap;

/**
 * Pad outside the live draw envelope. A bolt's dash and a ribbon head sit
 * behind the body; without this they vanish while the tip is still on glass.
 */
export const PROJECTILE_DRAW_PAD_WU = 64;

function finiteSpeed(speed) {
  const value = Number(speed);
  return value > 1 ? value : 1;
}

/**
 * Clock and spatial limit for a newly fired round.
 * `engagementRange` is the authored weapon range and is a floor, not a cap:
 * the round always lives at least PROJECTILE_FLIGHT_SECONDS.
 */
export function projectileFlightPlan(engagementRange, worldSpeed) {
  const speed = finiteSpeed(worldSpeed);
  const range = Math.max(0, Number(engagementRange) || 0);
  const seconds = Math.max(PROJECTILE_FLIGHT_SECONDS, range / speed);
  return {
    seconds,
    flightDistance: speed * seconds,
    ttl: seconds,
  };
}

/**
 * Spatial limit the sweep enforces. A flight budget wins when the spawner
 * wrote one. Bodies that only carry maxDistance (optics, fixtures, old saves)
 * keep that shorter limit.
 */
export function projectileTravelLimit(data) {
  const flight = Number(data && data.flightDistance);
  if (flight > 0) return flight;
  const maxDistance = Number(data && data.maxDistance);
  return maxDistance > 0 ? maxDistance : 0;
}

function unspentTravel(data, x, z) {
  const limit = projectileTravelLimit(data);
  const origin = data?.spawnPos;
  return limit > 0 && Number.isFinite(origin?.x) && Number.isFinite(origin.z)
    ? Math.max(0, limit - Math.hypot(x - origin.x, z - origin.z)) : limit;
}

/**
 * Budget for a child body born from a parent that has already flown.
 * The child measures distance from its own birth point. It keeps whatever
 * the parent had left, and at least four seconds, so a split at the edge of
 * the frame can still cross it. It never receives more than a fresh flight.
 */
export function projectileContinuationPlan(parentData, pos, worldSpeed) {
  const speed = finiteSpeed(worldSpeed);
  const fresh = projectileFlightPlan(0, speed);
  const px = Number(pos && pos.x) || 0;
  const pz = Number(pos && pos.z) || 0;
  const remaining = unspentTravel(parentData, px, pz);
  const flightDistance = Math.min(fresh.flightDistance, Math.max(remaining, speed * 4));
  return {
    flightDistance,
    ttl: flightDistance / speed,
    spawnPos: { x: px, z: pz },
  };
}

/**
 * After a real bounce, give the same body enough remaining travel to come
 * back. Straight-line distance from the muzzle would otherwise expire a
 * returning shot, or a shot that had already spent its clock outbound.
 * Refusing further refreshes past the cap is what stops a mirror loop.
 */
export function refreshFlightAfterBounce(projectile, returnTo) {
  if (!projectile || !projectile.pos) return false;
  const data = projectile.data || (projectile.data = {});
  const refreshes = data.bounceRefreshes | 0;
  if (refreshes >= PROJECTILE_BOUNCE_REFRESH_CAP) return false;
  const speed = finiteSpeed(Math.hypot(
    Number(projectile.vel && projectile.vel.x) || 0,
    Number(projectile.vel && projectile.vel.z) || 0,
  ));
  const px = Number(projectile.pos.x) || 0;
  const pz = Number(projectile.pos.z) || 0;
  const back = returnTo && Number.isFinite(returnTo.x) && Number.isFinite(returnTo.z)
    ? Math.hypot(px - returnTo.x, pz - returnTo.z)
    : 0;
  const seconds = Math.min(
    PROJECTILE_BOUNCE_REFRESH_SECONDS,
    Math.max(4, back / speed + 1.5),
  );
  data.bounceRefreshes = refreshes + 1;
  data.flightDistance = Math.max(unspentTravel(data, px, pz), speed * seconds, back + speed * 1.5);
  data.spawnPos = { x: px, z: pz };
  projectile.ttl = Math.max(Number(projectile.ttl) || 0, seconds);
  return true;
}

// X05: one lane read per reserve. The lane array is live (never copied):
// retirement only flips `alive` in place, so the two aimed passes below walk
// the same array in the same order as before.
const poolStats = { laneReads: 0, hostileCounts: 0 };

/** Diagnostic counters for lane reads / hostile counts (never persisted). */
export function projectilePoolStats() {
  return { ...poolStats };
}

function liveProjectiles(state) {
  poolStats.laneReads += 1;
  const index = state && state.entityIndex;
  if (entityIndexMarked(index) && Array.isArray(index.projectiles)) {
    return index.projectiles;
  }
  return (state && state.entityList) || [];
}

function playerOf(state) {
  return state && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId)
    : null;
}

// A friendly projectile is never sacrificed to make room for hostile fire.
function isHostileProjectile(state, projectile, player) {
  if (!projectile || projectile.type !== 'projectile' || projectile.alive === false) return false;
  const holder = player === undefined ? playerOf(state) : player;
  if (state.playerId != null && (projectile.ownerId === state.playerId || projectile.data?.ownerId === state.playerId)) return false;
  return !holder || holder.team == null || projectile.team !== holder.team;
}

function countHostileProjectiles(state, list, player) {
  poolStats.hostileCounts += 1;
  let live = 0;
  for (const e of list) if (isHostileProjectile(state, e, player)) live++;
  return live;
}

const registeredStates = new WeakSet();
function registerProjectilePool(state) {
  if (registeredStates.has(state)) return;
  registerPool('bolts', {
    count: () => countHostileProjectiles(state, liveProjectiles(state), playerOf(state)),
    evictOldest: (n) => retireHostile(state, n),
  }, state);
  registeredStates.add(state);
}

function retireHostile(state, count, list = null, player = undefined) {
  const lane = list || liveProjectiles(state);
  const holder = player === undefined ? playerOf(state) : player;
  let retired = 0;
  // Unguided fire yields before shots with an explicit target; lane order is oldest first.
  for (const aimed of [false, true]) {
    for (const e of lane) {
      if (retired >= count) return retired;
      if (!isHostileProjectile(state, e, holder) || (e.data?.targetId != null) !== aimed) continue;
      e.alive = false;
      retired++;
    }
  }
  return retired;
}

/** Reserve hostile seats; friendly fire does not consume or evict hostile seats. */
export function reserveProjectileCapacity(state, incoming = 1, source = null) {
  const need = Math.max(0, incoming | 0);
  if (!state || !need) return 0;
  registerProjectilePool(state);
  const player = state.entities && state.entities.get(state.playerId);
  if (source && ((state.playerId != null && (source.id === state.playerId || source.ownerId === state.playerId
    || source.data?.ownerId === state.playerId))
    || (player && player.team != null && source.team === player.team))) return 0;
  const list = liveProjectiles(state);
  if (list.length + need <= PROJECTILE_LIVE_CAP) return 0;
  const holder = playerOf(state);
  const live = countHostileProjectiles(state, list, holder);
  return retireHostile(state, Math.max(0, live + need - PROJECTILE_LIVE_CAP), list, holder);
}
