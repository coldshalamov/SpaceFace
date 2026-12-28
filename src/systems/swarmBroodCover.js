// A beam, charge or blade meets the same live steel the player sees.
import { queryProxySweepCandidates, sweepCollisionProxyInto } from '../core/collisionProxySweep.js';
import { activeFoundryHall } from './foundryHallRuntime.js';
import { physicsBodyNativeReady, resolvePhysicsBodySpec } from '../core/physicsAuthority.js';
import { PHYSICS_MATERIALS } from '../data/physicsMaterials.js';
import { indexedTypeScan } from '../world/livingWorldViews.js';

export function segmentCircleT(from, to, x, z, radius, targetY = 0) {
  const dx = to.x - from.x, dz = to.z - from.z;
  const fromY = from.y || 0, dy = (to.y || 0) - fromY;
  const my = fromY - targetY;
  const lengthSq = dx * dx + dz * dz + dy * dy;
  const mx = from.x - x, mz = from.z - z;
  const radiusSq = Math.max(0, radius) ** 2;
  const c = mx * mx + mz * mz + my * my - radiusSq;
  if (c <= 0) return 0;
  if (lengthSq <= 1e-10) return null;
  const b = mx * dx + mz * dz + my * dy;
  const discriminant = b * b - lengthSq * c;
  if (discriminant < 0) return null;
  const t = (-b - Math.sqrt(discriminant)) / lengthSq;
  return t >= 0 && t <= 1 ? t : null;
}

export function createBroodCover(px, pz, segA, segB) {
  const steelCandidates = [];
  const steelHit = {};
  const steelNormal = { x: 0, z: 0 };
  // beam cover stones — refilled once per beam tick, grown in place, never newed per tick
  const coverX = [];
  const coverZ = [];
  const coverR = [];
  let coverCount = 0;

  // Cover is a live native solid, not the flock's padded collision disc. Inspect the
  // asteroid index directly: the 64-entry movement cache must not make later stones
  // transparent. Gathered once per tick into retained columns every live sweep shares.
  // No damage, custody or movement is written here.
  function cacheBeamCover(state) {
    const stones = indexedTypeScan(state, 'asteroids');
    coverCount = 0;
    for (let r = 0; r < stones.length; r++) {
      const stone = stones[r];
      if (stone?.type !== 'asteroid' || stone.alive === false || stone.collides === false
        || stone.physicsBody === false || state.entities?.get?.(stone.id) !== stone
        || !physicsBodyNativeReady(stone)
        || !Number.isFinite(stone.pos?.x) || !Number.isFinite(stone.pos?.z)) continue;
      const body = resolvePhysicsBodySpec(stone);
      if (!body || body.material === 'sensor' || body.material === 'massline_sensor'
        || PHYSICS_MATERIALS[body.material]?.ghost
        || !(Number.isFinite(body.radius) && body.radius > 0)) continue;
      coverX[coverCount] = stone.pos.x; coverZ[coverCount] = stone.pos.z; coverR[coverCount] = body.radius;
      coverCount++;
    }
  }

  function beamCoverFraction(state, width) {
    let nearest = Math.min(1, steelEntry(state, width));
    for (let r = 0; r < coverCount; r++) {
      const contact = segmentCircleT(segA, segB, coverX[r], coverZ[r], coverR[r] + width);
      if (contact != null && contact < nearest) nearest = contact;
    }
    return nearest;
  }

  // Foundry walls are station bodies, absent from the flock's rock cache.
  // Only a live beam, dive or blade pays for a local sweep. Use the current
  // collision skins so the mouth stays open and a broken patch stops blocking.
  function steelEntry(state, radius, moving = false) {
    if (!activeFoundryHall(state)) return Infinity;
    let nearest = Infinity;
    queryProxySweepCandidates(state, segA, segB, radius, 0, steelCandidates);
    for (let j = 0; j < steelCandidates.length; j++) {
      const wall = steelCandidates[j];
      if (!wall.data?.foundryHallBox || !physicsBodyNativeReady(wall)) continue;
      const skin = wall.physicsBody?.collisionProxyManifest;
      if (!skin || !sweepCollisionProxyInto(steelHit, wall, skin, segA, segB, radius)
          || steelHit.t >= nearest) continue;
      if (moving && steelHit.t === 0 && (segB.x - segA.x) * steelHit.nx + (segB.z - segA.z) * steelHit.nz >= 0) continue;
      nearest = steelHit.t;
      steelNormal.x = steelHit.nx;
      steelNormal.z = steelHit.nz;
    }
    return nearest;
  }

  function meetSteel(state, i, x, z, radius) {
    segA.x = x; segA.z = z;
    segB.x = px[i]; segB.z = pz[i];
    const t = steelEntry(state, radius, true);
    if (t > 1) return false;
    px[i] = x + (segB.x - x) * t;
    pz[i] = z + (segB.z - z) * t;
    return true;
  }

  return { cacheBeamCover, beamCoverFraction, meetSteel, steelNormal };
}
