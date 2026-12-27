import { SMALL_PICKUP_MAGNET_RANGE_WU } from '../../core/pickupKind.js';
import { seed01, seedSigned } from './bodyHitRead.js';
import { readPresentedPose } from '../presentedFrameRecord.js';
import { lootMagnetFocusDelta, shouldDrawLootMagnetTrail } from '../tabletopPolicy.js';
import {
  autoPickupHoming, pickupAttractionLift, resolveFunnelMoteStream, spiralMoteWithinDraw,
} from '../pickupMotionPresentation.js';

const MIN_SPEED = 26;
const focus = { x: 0, z: 0 }, moteAt = { x: 0, z: 0 };
const drop = { x: 0, y: 0, z: 0, rot: 0 };
const mote = { cycle: 0, angle: 0 };

// Only a scoopable reward throws sparks into the intake. Flying industrial
// loads leave a coloured trace but never promise to pay or unload themselves.
export function drawLootWake(fx, e, player, bay, now, step, tableWu, flash, colorFor) {
  if (!e?.alive || (e.type !== 'pickup' && e.type !== 'payload') || !e.pos || e.data?.unlitDrop) return false;
  const vx = e.vel?.x || 0, vz = e.vel?.z || 0;
  let vy = e.vel?.y || 0;
  const speed2 = vx * vx + vz * vz + vy * vy;
  if (speed2 < MIN_SPEED * MIN_SPEED) return false;
  readPresentedPose(e, fx.state, drop);
  const dx = drop.x - bay.x, dz = drop.z - bay.z;
  lootMagnetFocusDelta(fx.state, bay, drop, focus);
  if (!shouldDrawLootMagnetTrail(dx, dz, focus.x, focus.z, tableWu)) return false;

  const taking = autoPickupHoming(e, now, fx.state) && (e.data?.combatLoot
    || dx * dx + dz * dz <= SMALL_PICKUP_MAGNET_RANGE_WU * SMALL_PICKUP_MAGNET_RANGE_WU);
  const trailStep = Math.max(.001, Math.min(.04, step || 1 / 60));
  const distance = taking ? Math.hypot(dx, dz) : 0;
  if (taking && bay.y !== drop.y) {
    // Reconstruct the last point on the same curve as the moving lens.
    // A wake extrapolated from the horizontal solver cuts through the turn.
    const lift = pickupAttractionLift(e, player, now, distance, drop.y, bay.y);
    if (lift) {
      const px = dx - (vx - (player.vel?.x || 0)) * trailStep;
      const pz = dz - (vz - (player.vel?.z || 0)) * trailStep;
      const previous = pickupAttractionLift(e, player, now, Math.hypot(px, pz),
        drop.y - vy * trailStep, bay.y - (player.vel?.y || 0) * trailStep);
      drop.y += lift;
      vy += (lift - previous) / trailStep;
    }
  }

  const color = colorFor(e);
  const rush = Math.min(1, Math.sqrt(speed2) / 260);
  const roll = Math.atan2(vz, vx);
  const stretch = 1.5 + rush * 2;
  const tail = trailStep * 1.4;
  fx._spawnSprite(flash, drop.x, drop.y + 1.2, drop.z,
    .16 + rush * .10, 1.5 + rush * 1.3, .5,
    .55 + rush * .35, 0, taking ? '#ffffff' : color, vx * .35, vz * .35, stretch, roll, undefined, vy * .35);
  fx._spawnSprite(flash, drop.x - vx * tail, drop.y + 1.1 - vy * tail, drop.z - vz * tail,
    .24 + rush * .16, 1.1 + rush * 1.9, .35,
    .30 + rush * .28, 0, color, vx * .18, vz * .18, Math.min(3.5, stretch * 1.25), roll, undefined, vy * .18);
  if ((fx._burst || 1) <= .7) return true;

  fx._c0.set('#ffffff'); fx._c1.set(color);
  const tick = Math.floor(now * 60);
  const jitter = seedSigned(e.id, tick, 41) * 4;
  fx._spawnParticle(drop.x - vx * trailStep, drop.z - vz * trailStep,
    vx * .22 - vz * .02 + jitter, vz * .22 + vx * .02 + jitter,
    .22 + seed01(e.id, tick, 42) * .16, .9 + rush * .7, 0, fx._c0, fx._c1,
    2.4, drop.y + 1.1 - vy * trailStep, vy * .22, roll, .7 + rush * .5);
  if (!taking) return true;

  resolveFunnelMoteStream(e.id, now, mote);
  const t = mote.cycle, radius = (1 - t) * 3.5;
  moteAt.x = drop.x - dx * t + Math.cos(mote.angle) * radius;
  moteAt.z = drop.z - dz * t + Math.sin(mote.angle) * radius;
  lootMagnetFocusDelta(fx.state, bay, moteAt, focus);
  if (spiralMoteWithinDraw(focus.x, focus.z, tableWu)) {
    const dy = drop.y - bay.y;
    const rate = 36 / (Math.hypot(distance, dy) || 1);
    fx._spawnSprite(flash, moteAt.x, drop.y + 1 - dy * t, moteAt.z,
      .22, .55, .18, .5, 0, color, -dx * rate, -dz * rate, 1.4, mote.angle, undefined, -dy * rate);
  }
  return true;
}
