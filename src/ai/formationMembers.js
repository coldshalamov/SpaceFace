// Shared formation mechanics. The squad and cohort directors own their tactics.
import { finite, saturate } from './contracts.js';
import { playerFixFor } from './playerAwareness.js';

// The tactical owner supplies the groups in stable order. Both directors keep
// vacancies for formation geometry, but only live members publish controls.
export class FormationDirector {
  constructor(seed, snapshot, groupKey) {
    this.seed = seed >>> 0;
    this.frames = new Map();
    this.byEntity = new Map();
    this.lastTick = -1;
    this.activeGroups = new Set();
    this.scratchMembers = [];
    this.seenMembers = new Set();
    this.snapshot = snapshot;
    this.groupKey = groupKey;
  }

  has(id) { return this.byEntity.has(id); }
  planFor(id) { return this.byEntity.get(id)?.plan ?? null; }

  inspect(id = null) {
    if (id != null) {
      const frame = this.frames.get(id);
      return frame ? this.snapshot(frame) : null;
    }
    const out = {};
    for (const [key, frame] of this.frames) out[String(key)] = this.snapshot(frame);
    return out;
  }

  forget(id) {
    const link = this.byEntity.get(id);
    if (!link) return;
    this.byEntity.delete(id);
    const rec = this.frames.get(link.plan.squadId)?.members.get(id);
    if (rec) rec.alive = false;
  }

  stepAll(tick, dt, groups, targetLookup, context) {
    this.lastTick = tick | 0;
    const live = this.activeGroups;
    live.clear();
    if (groups) for (const group of groups) {
      if (group?.id == null) continue;
      live.add(group.id);
      this.stepGroup(this.lastTick, dt, group, targetLookup, context);
    }
    for (const [key, frame] of this.frames) {
      if (live.has(key)) continue;
      // A survivor may have moved to another flight earlier in this tick.
      for (const id of frame.members.keys()) {
        if (this.byEntity.get(id)?.plan.squadId === key) this.byEntity.delete(id);
      }
      this.frames.delete(key);
    }
  }

  orderedMembers(members) {
    const ordered = this.scratchMembers;
    ordered.length = 0;
    this.seenMembers.clear();
    let sorted = true;
    for (const member of members) {
      if (sorted && ordered.length && byMemberId(ordered[ordered.length - 1], member) > 0) sorted = false;
      ordered.push(member);
    }
    return sorted ? ordered : ordered.sort(byMemberId);
  }
}

function byMemberId(a, b) {
  return compareId(a && a.id, b && b.id);
}

const leadFix = {};

// Only cohorts supply state to apply the lead hull's cloak visibility.
// Squads take their target directly from their tactical lookup.
export function formationTarget(group, members, lookup, frame, state = null) {
  let id = group.targetId;
  if (id == null && typeof lookup === 'function') {
    for (const member of members) {
      id = member?.data?.combat?.targetId;
      if (id != null) break;
    }
  }
  const entity = id != null && typeof lookup === 'function' ? lookup(id) : null;
  const target = frame.lastTarget;
  if (!entity?.pos) return target.id == null ? null : target;
  const fix = state && entity.id === state.playerId && members[0]
    ? playerFixFor(state, members[0], leadFix) : null;
  const hidden = fix && !fix.seen;
  target.id = entity.id;
  target.x = hidden ? fix.x : finite(entity.pos.x);
  target.z = hidden ? fix.z : finite(entity.pos.z);
  target.vx = hidden ? 0 : finite(entity.vel?.x);
  target.vz = hidden ? 0 : finite(entity.vel?.z);
  target.radius = Math.max(4, finite(entity.radius, 8));
  return target;
}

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

// Take the live census before disruption changes. Phase transitions can
// resize the formation this turn, but the largest hull stays the same.
export function measureFormation(frame, penalty, command = 1) {
  let live = 0, disrupted = 0, radius = 8;
  for (const rec of frame.members.values()) {
    if (!rec.alive) continue;
    live++;
    if (rec.radius > radius) radius = rec.radius;
    if (rec.disrupted) disrupted++;
  }
  frame.integrity = live ? saturate(live / frame.members.size * (1 - penalty * (disrupted / live)) * command) : 0;
  if (frame.integrity < frame.integrityMin) frame.integrityMin = frame.integrity;
  if (frame.disruption) frame.disruption.count = disrupted;
  return radius;
}

export function formationSettled(frame, tolerance) {
  let settled = 0, outside = 0;
  for (const rec of frame.members.values()) {
    if (!rec.alive || rec.coast) continue;
    if (rec.slotError <= tolerance) settled++;
    else if (++outside > 1) return false;
  }
  return settled >= 2;
}

// Each member retains its order and velocity vector. Directors fill in role-specific fields.
export function memberPlan(director, frame, rec, tick, bound, reason) {
  const previous = director.byEntity.get(rec.id)?.plan;
  if (!rec.alive) {
    if (previous?.squadId === frame.id) director.byEntity.delete(rec.id);
    return null;
  }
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
  plan.targetId = frame.lastTarget.id;
  plan.slotError = rec.slotError;
  plan.reason = reason;
  if (previous !== plan) director.byEntity.set(rec.id, { [director.groupKey]: frame.id, plan });
  return plan;
}
