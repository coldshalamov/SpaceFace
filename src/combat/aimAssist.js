// The one owner for player gun-aim help. Device policy lives here, not in input
// handlers or the combat-stick mode: mouse is unassisted unless a target lock exists,
// pad gets cone magnetism plus inside-cone friction, and touch uses the strongest pull.
import { solveLeadAngle, solveLeadSolution } from './leadAngle.js';
import { aimTrueProjectileVelocity, effectiveProjectileSpeed } from './tetherFireControl.js';
import { isHostileToPlayer } from '../systems/scannerReadModel.js';
import { wrapAngle } from '../core/rng.js';
import { bodyOf, lightGrabOf } from '../core/battle/lightGrab.js';

export const AIM_ASSIST_CONE = 0.16;
export const AIM_ASSIST_RANGE = 700;
/** A rival must sit this share of the cone closer to the stick before a swarm pick changes. Chosen. */
export const AIM_ASSIST_KEEP = 0.25;
export const AIM_ASSIST_PROFILES = Object.freeze({
  mouse: Object.freeze({ magnetism: 1, friction: 0, angular: true }),
  pad: Object.freeze({ magnetism: 0.35, friction: 0.4 }),
  touch: Object.freeze({ magnetism: 0.55, friction: 0.4 }),
});

export function aimAssistProfile(device, targetLockOn = false) {
  if (device === 'mouse' && !targetLockOn) return null;
  return AIM_ASSIST_PROFILES[device] || null;
}

export function primaryProjectileMount(state) {
  const player = state && state.entities && state.entities.get ? state.entities.get(state.playerId) : null;
  const weapons = player && player.data && player.data.weapons;
  if (weapons && weapons.length) {
    for (const weapon of weapons) {
      const speed = weapon.projSpeed != null ? weapon.projSpeed : 0;
      if (speed > 0) return weapon;
    }
  }
  return null;
}

export function playerAimLeadSpeed(state) {
  const mount = primaryProjectileMount(state);
  if (!mount) return 360;
  const player = state && state.entities && state.entities.get ? state.entities.get(state.playerId) : null;
  // The spawned speed, not the authored mount speed: fitted Accelerator is already folded
  // into mount.projSpeed by ships.js, and the temporary player Overclock dividend applies
  // here exactly as it does at spawn (NPC mounts are never this primary player mount).
  return effectiveProjectileSpeed(state, player, mount, null, { fallback: 360 });
}

// A boosted ship can outrun lateral launch compensation. Refine against
// the speed the round actually gets, from the same socket for pip and gun.
// Only the pip needs the full intercept record.
export function solveMountLead(origin, shooterVel, target, speed, withPoint = false, spatial = false) {
  if (spatial || target?._chaseFlight) {
    // Relative intercept gives the exact flight time for aim-true launch.
    // If boost outruns the mount's compensation, launch falls back to world speed.
    let solution = solveLeadSolution({ pos: origin, vel: shooterVel }, target, speed, { spatial: true });
    if (!solution.valid && shooterVel) {
      solution = solveLeadSolution({ pos: origin }, target, speed, { spatial: true });
    }
    return withPoint ? solution : solution.angle;
  }
  let angle = solveLeadAngle({ pos: origin, vel: shooterVel }, target, speed);
  const world = { pos: origin, vel: { x: 0, z: 0 } };
  for (let i = 0; i < 4; i++) {
    const u = aimTrueProjectileVelocity(angle, speed, shooterVel);
    const worldSpeed = Math.hypot(u.x, u.z);
    if (withPoint && i === 3) return solveLeadSolution(world, target, worldSpeed);
    const offset = wrapAngle(Math.atan2(u.z, u.x) - angle);
    angle = solveLeadAngle(world, target, worldSpeed) - offset;
  }
  return angle;
}

// Model mounts arrive already yawed, with y relative to the hull. Rotate
// the socket about the hull centre before applying world altitude.
export function flightSocket(ship, socket) {
  if (!socket) return { x: ship.pos.x, y: ship.pos.y || 0, z: ship.pos.z };
  if (!ship._chaseFlight && !ship.pos.y) return socket;
  const c = Math.cos(ship.rot || 0), s = Math.sin(ship.rot || 0);
  const x = socket.x - ship.pos.x, z = socket.z - ship.pos.z;
  const forward = x * c + z * s, right = z * c - x * s;
  const cb = Math.cos(ship.bank || 0), sb = Math.sin(ship.bank || 0);
  const cp = Math.cos(ship.pitch || 0), sp = Math.sin(ship.pitch || 0);
  const up = (socket.y || 0) * cb - right * sb;
  const rolled = right * cb + (socket.y || 0) * sb;
  const ahead = forward * cp - up * sp;
  return {
    x: ship.pos.x + c * ahead - s * rolled,
    y: (ship.pos.y || 0) + forward * sp + up * cp,
    z: ship.pos.z + s * ahead + c * rolled,
  };
}

export function isAirborne(ship) {
  return !!(ship?._chaseFlight || ship?.pos?.y);
}

// Sample a bullet's elevation exactly once. A dodge after discharge must
// leave the incoming segment unaltered. Yaw still belongs to the mount
// (including its stops, spread and the fan of a multi-shot volley).
export function launchPitch(ship, muzzle, target, pointer, speed, missile) {
  if (!isAirborne(ship) && !isAirborne(target)) return null;
  const aim = target?.pos
    ? missile ? target.pos : solveMountLead(muzzle, ship.vel, target, speed, true, true).aimPoint
    : Number.isFinite(pointer?.y) ? pointer : null;
  return sightPitch(ship, muzzle, aim);
}

// Hitscan meets the current point. Keep a fixed forward battery parallel
// to the nose even when the pointer is looking over a wing.
export function beamPitch(ship, muzzle, target, pointer) {
  if (!isAirborne(ship) && !isAirborne(target)) return null;
  return sightPitch(ship, muzzle, target?.pos || (Number.isFinite(pointer?.y) ? pointer : null));
}

export function beamTip(from, dir, range, pitch) {
  const run = pitch == null ? range : range * Math.cos(pitch);
  const to = { x: from.x + Math.cos(dir) * run, z: from.z + Math.sin(dir) * run };
  if (pitch != null) to.y = (from.y || 0) + Math.sin(pitch) * range;
  return to;
}

function sightPitch(ship, muzzle, aim) {
  if (!aim) return ship.pitch || 0;
  return Math.atan2((aim.y || 0) - (muzzle.y || 0), Math.hypot(aim.x - muzzle.x, aim.z - muzzle.z));
}

export function solveAimLeadPoint(player, target, projSpeed) {
  if (!player || !player.pos || !target || !target.pos) return null;
  if (player._chaseFlight || target._chaseFlight || player.pos.y || target.pos.y) {
    const lead = solveMountLead(player.pos, player.vel, target, projSpeed, true, true);
    return { ...lead.aimPoint, angle: lead.angle };
  }
  const angle = solveLeadAngle(
    { pos: player.pos, vel: player.vel || { x: 0, z: 0 }, mass: player.mass },
    { pos: target.pos, vel: target.vel || { x: 0, z: 0 }, mass: target.mass },
    projSpeed,
  );
  const distance = Math.hypot(target.pos.x - player.pos.x, target.pos.z - player.pos.z) || 180;
  return {
    x: player.pos.x + Math.cos(angle) * distance,
    z: player.pos.z + Math.sin(angle) * distance,
    angle,
  };
}

export function coneAimAssistTarget(state, player, stickAngle, {
  cone = AIM_ASSIST_CONE,
  range = AIM_ASSIST_RANGE,
} = {}) {
  const ents = state && state.entities;
  if (!ents || typeof ents.values !== 'function' || !player || !player.pos) return null;
  let best = null;
  let bestErr = cone;
  let bestDist = Infinity;
  for (const entity of ents.values()) {
    if (!entity || entity.id === state.playerId || !entity.pos) continue;
    const dx = entity.pos.x - player.pos.x;
    const dz = entity.pos.z - player.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist > range) continue;
    const err = Math.abs(wrapAngle(Math.atan2(dz, dx) - stickAngle));
    if (err > bestErr && !(err === bestErr && dist < bestDist)) continue;
    if (!isHostileToPlayer(entity, player.team, state)) continue;
    bestErr = err;
    bestDist = dist;
    best = entity;
  }
  const rows = lightGrabOf(state);
  if (!rows) return best;
  const bearing = (e) => Math.abs(wrapAngle(Math.atan2(e.pos.z - player.pos.z, e.pos.x - player.pos.x) - stickAngle));
  const row = rows.inCone(player.pos.x, player.pos.z, stickAngle, cone, range);
  if (row && (!best || bearing(row) < bestErr) && isHostileToPlayer(row, player.team, state)) best = row;
  // In a crowd the closest to the stick changes every step: hold the last one until another is clearly better.
  const held = bodyOf(state, state.input?.aimAssistTargetId);
  if (held && best && held !== best && held.alive !== false && (held.lightRow || best.lightRow)
    && Math.hypot(held.pos.x - player.pos.x, held.pos.z - player.pos.z) <= range
    && bearing(held) <= cone && bearing(best) > bearing(held) - cone * AIM_ASSIST_KEEP) return held;
  return best;
}

/**
 * Blend a proposed aim point toward the target's intercept point, then damp the
 * angular motion inside the cone. `previousAngle` is the prior frame's published
 * reticle bearing; without it friction is inert. Returns null when no assist applies.
 */
export function applyAimAssist({
  state,
  player,
  target,
  device,
  targetLockOn = false,
  aimWorld,
  previousAngle = null,
  strengthScale = 1,
  projSpeed = null,
  leadPoint = null,
  currentAngle = null,
}) {
  const profile = aimAssistProfile(device, targetLockOn);
  if (!profile || !player || !player.pos || !target) return null;
  const speed = projSpeed || playerAimLeadSpeed(state);
  const lead = leadPoint || solveAimLeadPoint(player, target, speed);
  if (!lead) return null;
  const magnetism = Math.max(0, Math.min(1, profile.magnetism * strengthScale));
  const base = aimWorld || (Number.isFinite(currentAngle)
    ? {
      x: player.pos.x + Math.cos(currentAngle) * 180,
      z: player.pos.z + Math.sin(currentAngle) * 180,
    }
    : null);
  if (!base) return null;
  let x = base.x + (lead.x - base.x) * magnetism;
  let z = base.z + (lead.z - base.z) * magnetism;
  let angle = Math.atan2(z - player.pos.z, x - player.pos.x);
  if (profile.angular === true) {
    const leadAngle = Math.atan2(lead.z - player.pos.z, lead.x - player.pos.x);
    const current = Number.isFinite(currentAngle) ? currentAngle : Math.atan2(base.z - player.pos.z, base.x - player.pos.x);
    angle = magnetism >= 1 ? leadAngle : current + wrapAngle(leadAngle - current) * magnetism;
    const dist = Math.hypot(base.x - player.pos.x, base.z - player.pos.z) || 180;
    x = player.pos.x + Math.cos(angle) * dist;
    z = player.pos.z + Math.sin(angle) * dist;
  }
  if (profile.friction > 0 && Number.isFinite(previousAngle)) {
    const rateScale = Math.max(0, 1 - profile.friction);
    const damped = previousAngle + wrapAngle(angle - previousAngle) * rateScale;
    const dist = Math.hypot(x - player.pos.x, z - player.pos.z);
    angle = damped;
    x = player.pos.x + Math.cos(angle) * dist;
    z = player.pos.z + Math.sin(angle) * dist;
  }
  return { x, z, angle, leadX: lead.x, leadZ: lead.z, targetId: target.id };
}
