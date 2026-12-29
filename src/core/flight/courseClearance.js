import { finite, positive } from '../math.js';
import { physicsBodyMaterial, physicsBodyNativeReady, shouldSyncPhysicsBodyEntity } from '../physicsAuthority.js';
import { PHYSICS_MATERIALS } from '../../data/physicsMaterials.js';
import { physicalBodyCollisionRadius, queryAsteroidFieldCorridor } from '../../world/asteroidField.js';

// Sector transfers cross sleeping asteroid belts as well as live traffic. The
// flight computer samples the field without waking it or admitting new bodies.
// Scratch holds only scalars and the field query is consumed synchronously.
const rocks = [];
const contacts = [];

// The Bourse carrier and similar passive hulls opt out of combat targeting
// with collides:false, but their authored wreck bodies still stop the ship.
export function passiveTransferHull(o) {
  return o?.type === 'wreck' && o.collides === false && o.pos && o.physicsBody
    && shouldSyncPhysicsBodyEntity(o) && physicsBodyNativeReady(o)
    && !PHYSICS_MATERIALS[physicsBodyMaterial(o)]?.ghost;
}

// A bounded fan of forward courses. Compare full and reduced thrust only
// when the burn is obstructed. A close sidestep must still advance the leg.
const speedFractions = [1, 0.55];
const turns = [0, 8, 16, 25, 36, 48, 62, 78].flatMap(deg => {
  const a = deg * Math.PI / 180;
  const c = Math.cos(a), s = Math.sin(a);
  return deg ? [[c, s], [c, -s]] : [[1, 0]];
});

function gather(state, player, live, dx, dz, half) {
  const { x, z } = player.pos;
  const hull = positive(player.radius, 0);
  queryAsteroidFieldCorridor(state, x + dx * half, z + dz * half, half + hull + 164, rocks);
  const sector = state.world?.currentSectorId;
  let n = 0;
  for (let i = 0; i < live.length + rocks.length; i++) {
    const dormant = i >= live.length;
    const o = dormant ? rocks[i - live.length] : live[i];
    const home = o.homeSectorId || o.data?.homeSectorId;
    if ((dormant && o.collides === false) || o.physicsBody === false || (home && sector && home !== sector)) continue;
    const t = dormant && Number.isFinite(o.lastExactT) ? Math.max(0, finite(state.simTime) - o.lastExactT) : 0;
    const c = contacts[n] || (contacts[n] = {});
    c.vx = finite(o.vel?.x);
    c.vz = finite(o.vel?.z);
    c.x = o.pos.x - x + c.vx * t;
    c.z = o.pos.z - z + c.vz * t;
    c.r = hull + (dormant ? physicalBodyCollisionRadius(o) : positive(o.radius, 0));
    n++;
  }
  rocks.length = 0;
  return n;
}

// Relative sweep over one chord of a candidate turn. A hull already inside the
// comfort margin can always depart on an opening course.
function danger(x, z, dx, dz, r) {
  const toward = -(x * dx + z * dz);
  if (toward <= 0) return 0;
  const at = Math.min(1, toward / (dx * dx + dz * dz));
  x += dx * at;
  z += dz * at;
  const d2 = x * x + z * z;
  if (d2 >= (r + 20) ** 2) return 0;
  const gap = Math.sqrt(d2) - r;
  return gap < 0 ? 10 - gap * 2 : (1 - gap / 20) ** 2 * 10;
}

// Approximate the bounded thrust servo's velocity change as a ramp. Sweeping
// from the current velocity matters: a clear ray off the nose can still put
// the moving hull into a neighboring rock before the turn takes effect.
function ramp(t, duration) {
  return t < duration ? t * t / (2 * duration) : t - duration * 0.5;
}

function risk(count, vx, vz, wantX, wantZ, accel, limit) {
  const ax = wantX - vx, az = wantZ - vz;
  const duration = Math.max(1, Math.hypot(ax, az) / accel + 0.25);
  const a = ramp(0.65, duration), b = ramp(1.5, duration), c = ramp(3, duration);
  let score = 0;
  for (let i = 0; i < count; i++) {
    const o = contacts[i];
    const rx = o.vx - vx, rz = o.vz - vz;
    const x1 = o.x + rx * 0.65 - ax * a, z1 = o.z + rz * 0.65 - az * a;
    const x2 = o.x + rx * 1.5 - ax * b, z2 = o.z + rz * 1.5 - az * b;
    const x3 = o.x + rx * 3 - ax * c, z3 = o.z + rz * 3 - az * c;
    score += Math.max(
      danger(o.x, o.z, x1 - o.x, z1 - o.z, o.r),
      0.8 * danger(x1, z1, x2 - x1, z2 - z1, o.r),
      0.5 * danger(x2, z2, x3 - x2, z3 - z2, o.r),
    );
    if (score >= limit) break;
  }
  return score;
}

export function transferClearance(state, player, live, dx, dz, half, profile, autopilot) {
  const count = gather(state, player, live, dx, dz, half);
  const vx = finite(player.vel?.x), vz = finite(player.vel?.z);
  const cruise = Math.min(210, positive(profile.combatSpeed, positive(profile.maxSpeed, 160)));
  const accel = positive(profile.strafeAccel, positive(profile.maxAccel, 75));
  // Keep normal cruise/boost when both the burn and the current drift are clear.
  if (!risk(count, vx, vz, dx * cruise, dz * cruise, accel, 1)
    && !risk(count, vx, vz, vx, vz, accel, 1)) {
    autopilot._avoidanceSide = 0;
    return { x: dx, z: dz, avoiding: false };
  }

  let best = Infinity, x = dx, z = dz, speed = cruise, side = 0;
  for (const scale of speedFractions) {
    for (const [cos, sin] of turns) {
      const tx = dx * cos - dz * sin, tz = dz * cos + dx * sin;
      const cost = 1 - cos * scale + (sin * autopilot._avoidanceSide < 0 ? 0.08 : 0);
      if (cost >= best) continue;
      const v = cruise * scale;
      const score = cost + risk(count, vx, vz, tx * v, tz * v, accel, best - cost);
      if (score < best) {
        best = score;
        x = tx; z = tz; speed = v;
        side = Math.sign(sin);
      }
    }
  }
  autopilot._avoidanceSide = side;
  return { x, z, avoiding: true, courseSpeed: speed };
}
