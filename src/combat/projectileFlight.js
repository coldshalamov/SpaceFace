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

/**
 * Budget for a child body born from a parent that has already flown.
 * The child measures distance from its own birth point. It keeps whatever
 * the parent had left, and at least four seconds, so a split at the edge of
 * the frame can still cross it. It never receives more than a fresh flight.
 */
export function projectileContinuationPlan(parentData, pos, worldSpeed) {
  const speed = finiteSpeed(worldSpeed);
  const fresh = projectileFlightPlan(0, speed);
  const limit = projectileTravelLimit(parentData);
  const origin = parentData && parentData.spawnPos;
  const px = Number(pos && pos.x) || 0;
  const pz = Number(pos && pos.z) || 0;
  let remaining = limit;
  if (origin && Number.isFinite(origin.x) && Number.isFinite(origin.z) && limit > 0) {
    remaining = Math.max(0, limit - Math.hypot(px - origin.x, pz - origin.z));
  }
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
  data.spawnPos = { x: px, z: pz };
  data.flightDistance = Math.max(speed * seconds, back + speed * 1.5);
  projectile.ttl = Math.max(Number(projectile.ttl) || 0, seconds);
  return true;
}

function liveProjectiles(state) {
  const index = state && state.entityIndex;
  if (entityIndexMarked(index) && Array.isArray(index.projectiles)) {
    return index.projectiles;
  }
  return (state && state.entityList) || [];
}

// Per-state memo of a provable live-count UPPER bound. laneVersions.projectiles bumps on
// every structural lane mutation (spawn push, removal, corpse sweep), so laneVersion+length
// equality proves the row multiset is unchanged; silent alive=false deaths can only LOWER
// the true live count, keeping the cached bound conservative. When bound + need still
// overflows the cap the caller pays the scan — which re-establishes an exact bound.
const RESERVE_CAPACITY_MEMO = new WeakMap();
const registeredStates = new WeakSet();

function registerProjectilePool(state) {
  if (registeredStates.has(state)) return;
  registerPool('bolts', {
    count: () => liveProjectiles(state).reduce((n, e) => n + (e && e.alive !== false && e.type === 'projectile' ? 1 : 0), 0),
    evictOldest: (n) => {
      let remaining = n;
      for (const e of liveProjectiles(state)) {
        if (remaining <= 0) break;
        if (e && e.alive !== false && e.type === 'projectile') { e.alive = false; remaining--; }
      }
      RESERVE_CAPACITY_MEMO.delete(state);
      return n - remaining;
    },
  }, state);
  registeredStates.add(state);
}

function projectileLaneVersion(state) {
  const index = state && state.entityIndex;
  return entityIndexMarked(index) && index.laneVersions
    ? (index.laneVersions.projectiles | 0)
    : null;
}

/**
 * Make room for `incoming` new projectiles. Retires the oldest live rounds
 * first. Returns how many were retired.
 */
export function reserveProjectileCapacity(state, incoming = 1) {
  const need = Math.max(0, incoming | 0);
  if (!state || need === 0) return 0;
  registerProjectilePool(state);
  const list = liveProjectiles(state);
  // The lane length is an upper bound, since spent rounds can await removal.
  // No individual row can affect admission while even that bound fits.
  if (list.length + need <= PROJECTILE_LIVE_CAP) return 0;
  const laneVersion = projectileLaneVersion(state);
  const memo = laneVersion != null ? RESERVE_CAPACITY_MEMO.get(state) : null;
  if (memo && memo.list === list && memo.laneVersion === laneVersion
    && memo.length === list.length
    && memo.liveBound + need <= PROJECTILE_LIVE_CAP) return 0;
  // Single backward pass: lane order is oldest-first, so keeping the newest (CAP - need)
  // live rows and retiring every older one kills exactly the `live + need - CAP` oldest
  // the former count-then-retire pair produced — same retired set in one traversal, and
  // the survivors (`keep` headroom left) give the memo its exact bound.
  let keep = PROJECTILE_LIVE_CAP - need;
  let retired = 0;
  for (let i = list.length - 1; i >= 0; i--) {
    const entity = list[i];
    if (!entity || entity.alive === false || entity.type !== 'projectile') continue;
    if (keep > 0) { keep -= 1; continue; }
    entity.alive = false;
    retired += 1;
  }
  if (laneVersion != null) {
    RESERVE_CAPACITY_MEMO.set(state, {
      list,
      laneVersion,
      length: list.length,
      liveBound: Math.max(0, PROJECTILE_LIVE_CAP - need - keep),
    });
  }
  return retired;
}
