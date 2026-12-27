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

import { queueProjectileContinuation } from '../core/physicsAuthority.js';
import { entityIndexMarked } from '../core/entityIndexRead.js';
import { POOL_CAPS, registerPool } from '../core/poolCaps.js';
import { noteBoltRetirement } from './projectileRetirements.js';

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

// One angular budget for the whole turn, including steep dives. A seeker
// outside its capture cone returns null and remains on its ballistic line.
export function turnProjectileToward(velocity, from, to, cone, maxTurn, range = Infinity) {
  const dx = to.x - from.x, dy = (to.y || 0) - (from.y || 0), dz = to.z - from.z;
  const distance = Math.hypot(dx, dy, dz);
  if (!(distance > 0 && distance <= range)) return null;
  const speed = Math.hypot(velocity.x, velocity.y || 0, velocity.z);
  const tx = dx / distance, ty = dy / distance, tz = dz / distance;
  if (!speed) return { x: tx, y: ty, z: tz };
  const vx = velocity.x / speed, vy = (velocity.y || 0) / speed, vz = velocity.z / speed;
  const dot = Math.max(-1, Math.min(1, vx * tx + vy * ty + vz * tz));
  const angle = Math.acos(dot);
  if (angle > cone) return null;
  if (angle <= maxTurn) return { x: tx, y: ty, z: tz };
  const sin = Math.sin(angle);
  if (sin < 1e-9) return { x: vx, y: vy, z: vz };
  const a = Math.sin(angle - maxTurn) / sin, b = Math.sin(maxTurn) / sin;
  return { x: a * vx + b * tx, y: a * vy + b * ty, z: a * vz + b * tz };
}

export function projectileDisplacement(pos, origin) {
  return Math.hypot(pos.x - origin.x, pos.z - origin.z,
    origin.y == null ? 0 : (pos.y || 0) - origin.y);
}

// Redirect once through the owner's sampled position. The bolt cannot
// steer to follow a dodging owner after it starts the return leg.
export function stepReturnArc(p, arc, owner, tick) {
  if (arc.phase === 'out') {
    const spawnPos = p.data.spawnPos;
    const leg = Number(arc.legRange) || 0;
    const flown = spawnPos ? projectileDisplacement(p.pos, spawnPos) : 0;
    if (flown >= leg) {
      const dx = owner.pos.x - p.pos.x, dz = owner.pos.z - p.pos.z;
      const spatial = spawnPos?.y != null || p.vel.y || owner._chaseFlight || owner.pos.y;
      const dy = spatial ? (owner.pos.y || 0) - (p.pos.y || 0) : 0;
      const dist = Math.hypot(dx, dz, dy) || 1;
      const speed = Math.hypot(p.vel.x, p.vel.z, p.vel.y || 0) || 1;
      // Bounce and return redirects use the same physics command.
      const velocity = { x: dx / dist * speed, z: dz / dist * speed };
      if (spatial) velocity.y = dy / dist * speed;
      queueProjectileContinuation(p, {
        velocity,
        yaw: Math.atan2(dz, dx),
        tick: Number.isInteger(tick) ? tick : 0,
      });
      arc.phase = 'return';
      arc.passX = owner.pos.x;
      arc.passZ = owner.pos.z;
      arc.dirX = dx / dist;
      arc.dirZ = dz / dist;
      if (spatial) {
        arc.passY = owner.pos.y || 0;
        arc.dirY = dy / dist;
      }
    }
  } else if (arc.phase === 'return') {
    const along = (p.pos.x - arc.passX) * arc.dirX + (p.pos.z - arc.passZ) * arc.dirZ
      + (arc.dirY ? ((p.pos.y || 0) - arc.passY) * arc.dirY : 0);
    if (along > (owner.radius || 0) + (p.radius || 0) + 1) {
      // The arc is spent exactly once it has crossed back through the thrower: the bolt
      // expires there — no lingering shot outlives its return.
      arc.phase = 'done';
      p.alive = false;
    }
  }
}

function unspentTravel(data, pos) {
  const limit = projectileTravelLimit(data);
  const origin = data?.spawnPos;
  return limit > 0 && Number.isFinite(origin?.x) && Number.isFinite(origin.z)
    ? Math.max(0, limit - projectileDisplacement(pos, origin)) : limit;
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
  const spawnPos = { x: px, z: pz };
  if (parentData?.spawnPos?.y != null || pos?.y) spawnPos.y = pos?.y || 0;
  const remaining = unspentTravel(parentData, spawnPos);
  const flightDistance = Math.min(fresh.flightDistance, Math.max(remaining, speed * 4));
  return {
    flightDistance,
    ttl: flightDistance / speed,
    spawnPos,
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
    Number(projectile.vel && projectile.vel.y) || 0,
  ));
  const px = Number(projectile.pos.x) || 0;
  const pz = Number(projectile.pos.z) || 0;
  const spawnPos = { x: px, z: pz };
  if (data.spawnPos?.y != null || projectile.vel?.y) spawnPos.y = projectile.pos.y || 0;
  const back = returnTo && Number.isFinite(returnTo.x) && Number.isFinite(returnTo.z)
    ? projectileDisplacement(returnTo, spawnPos)
    : 0;
  const seconds = Math.min(
    PROJECTILE_BOUNCE_REFRESH_SECONDS,
    Math.max(4, back / speed + 1.5),
  );
  data.bounceRefreshes = refreshes + 1;
  data.flightDistance = Math.max(unspentTravel(data, spawnPos), speed * seconds, back + speed * 1.5);
  data.spawnPos = spawnPos;
  projectile.ttl = Math.max(Number(projectile.ttl) || 0, seconds);
  return true;
}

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
  if (state.playerId != null && (projectile.ownerId === state.playerId || projectile.data?.ownerId === state.playerId)) return false;
  return player?.team == null || projectile.team !== player.team;
}

// Start with the largest possible overflow. Each friendly or spent row
// lowers it by one. With zero seats this gives the pool's exact count.
function hostileOverflow(state, list, player, seats = 0) {
  let excess = list.length - seats;
  if (excess <= 0) return 0;
  poolStats.hostileCounts += 1;
  for (const e of list) {
    if (!isHostileProjectile(state, e, player) && --excess === 0) return 0;
  }
  return excess;
}

const registeredStates = new WeakSet();
function registerProjectilePool(state) {
  if (registeredStates.has(state)) return;
  registerPool('bolts', {
    count: () => hostileOverflow(state, liveProjectiles(state), playerOf(state)),
    evictOldest: (n) => retireHostile(state, n),
  }, state);
  registeredStates.add(state);
}

function retireHostile(state, count, lane = liveProjectiles(state), player = playerOf(state)) {
  let retired = 0;
  // Unguided fire yields before shots with an explicit target; lane order is oldest first.
  for (const aimed of [false, true]) {
    for (const e of lane) {
      if (retired >= count) return retired;
      if (!isHostileProjectile(state, e, player) || (e.data?.targetId != null) !== aimed) continue;
      noteBoltRetirement(state, e);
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
  const player = playerOf(state);
  if (source && ((state.playerId != null && (source.id === state.playerId || source.ownerId === state.playerId
    || source.data?.ownerId === state.playerId))
    || (player && player.team != null && source.team === player.team))) return 0;
  const list = liveProjectiles(state);
  const excess = hostileOverflow(state, list, player, PROJECTILE_LIVE_CAP - need);
  return excess ? retireHostile(state, excess, list, player) : 0;
}
