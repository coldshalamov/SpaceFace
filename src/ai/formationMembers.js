// Shared formation mechanics. The squad and cohort directors own their tactics.
import { finite, saturate } from './contracts.js';

export function compareId(a, b) {
  const x = String(a), y = String(b);
  return x < y ? -1 : x > y ? 1 : 0;
}

export function formationPose(live, leader = null) {
  let x = 0, z = 0, vx = 0, vz = 0, cos = 0, sin = 0;
  if (!leader?.pos || !leader.vel || !Number.isFinite(leader.rot)) {
    for (const e of live) {
      x += finite(e.pos.x); z += finite(e.pos.z);
      vx += finite(e.vel?.x); vz += finite(e.vel?.z);
      cos += Math.cos(finite(e.rot)); sin += Math.sin(finite(e.rot));
    }
  }
  const n = live.length || 1;
  return {
    origin: leader?.pos ? { x: finite(leader.pos.x), z: finite(leader.pos.z) } : { x: x / n, z: z / n },
    vel: leader?.vel ? { x: finite(leader.vel.x), z: finite(leader.vel.z) } : { x: vx / n, z: vz / n },
    heading: Number.isFinite(leader?.rot) ? leader.rot : Math.hypot(cos, sin) < 1e-9 ? 0 : Math.atan2(sin, cos),
  };
}

export function liveHull(entity) {
  return entity.alive !== false && !entity.flags?.disabled && !(entity.hull != null && entity.hull <= 0);
}

export function copyHull(rec, entity) {
  rec.alive = liveHull(entity);
  const live = rec.live;
  live.pos.x = rec.pos.x = finite(entity.pos?.x);
  live.pos.z = rec.pos.z = finite(entity.pos?.z);
  live.vel.x = rec.vel.x = finite(entity.vel?.x);
  live.vel.z = rec.vel.z = finite(entity.vel?.z);
  live.rot = rec.rot = finite(entity.rot);
  live.radius = rec.radius = Math.max(4, finite(entity.radius, 8));
  const max = Number.isFinite(entity.hullMax) && entity.hullMax > 0 ? entity.hullMax : 1;
  live.hullFraction = rec.hullFraction = rec.alive ? saturate(finite(entity.hull, max) / max) : 0;
}

export function updateIntegrity(frame, penalty, command = 1) {
  let live = 0, disrupted = 0;
  for (const rec of frame.members.values()) {
    if (!rec.alive) continue;
    live++;
    if (rec.disrupted) disrupted++;
  }
  frame.integrity = live ? saturate(live / frame.members.size * (1 - penalty * (disrupted / live)) * command) : 0;
  if (frame.integrity < frame.integrityMin) frame.integrityMin = frame.integrity;
  return disrupted;
}

// Each member retains its order and velocity vector. Directors fill in role-specific fields.
export function memberPlan(frame, rec, tick, bound, targetId, reason) {
  const plan = rec.plan ??= {
    squadId: frame.id, recipeId: frame.recipeId, slotVel: {}, live: rec.live,
  };
  plan.tick = tick;
  plan.phase = frame.phase;
  plan.integrity = frame.integrity;
  plan.slot = rec.slot;
  plan.slotVel.x = rec.slot.vx;
  plan.slotVel.z = rec.slot.vz;
  plan.bound = bound;
  plan.speedFraction = rec.speedFraction;
  plan.faceTarget = rec.faceTarget;
  plan.coast = rec.coast;
  plan.disrupted = rec.disrupted;
  plan.breakFormation = rec.breakFormation;
  plan.targetId = targetId;
  plan.slotError = rec.slotError;
  plan.reason = reason;
  return plan;
}
