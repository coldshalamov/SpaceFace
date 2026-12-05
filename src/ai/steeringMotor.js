// LEAN-SIM A2 steering motor (SF_SIM_LEAN, default off).
//
// A hull decides on its own slot (every 6th tick under lean) and steers on every step. The plan
// leaves a frozen goal on its thruster request (src/ai/maneuver.js, STEERING_GOAL_FLAG); on each
// later step the maneuver port hands that request here and the motor re-runs the planner's own
// control law (steerGoalControls: desiredAxes, yawRateTorqueFor, smoothControls) from the hull's
// live pose and, when the plan saw it, the target's live position. No stale controls are replayed
// and no new store exists: the motor state is the planner's per-entity runtime, found through the
// planner the goal is bound to and checked against the hull's id. A recycled id cannot reach it:
// entity:spawned / entity:destroyed make the tactical stack forget the hull's runtime and cached
// decision, so no old goal outlives its occupant.
//
// The motor stands down (returns null, the caller writes the request as is) whenever it cannot
// prove the request is still the plan's own: a different hull, a downstream shaper that rewrote
// the controls (heavy carry, adventure senses, nemesis, capital boss, level transit), no bound
// planner or runtime, or a runtime already stepped this tick. Shapers whose firing depends on the
// controls themselves (the heavy turn-carry rule) also run on the motor's live output, through
// the maneuver port's post-steer hook (aiPorts setSteeringShaper, registered by tacticalAI).

import { clamp, finite, wrapAngle } from './contracts.js';
import {
  STEERING_GOAL_FLAG,
  emptyGoalControls,
  measureYawRate,
  steerGoalControls,
  steeringPlannerFor,
} from './maneuver.js';

const SELF = { pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0 };
const TARGET = { pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };
const CONTROLS = emptyGoalControls();
// A reused, mutable request view: { kind, entityId, forceLocal, torqueYaw, boost, brake,
// targetHeading }. The live heading rides it so a post-steer shaper sees the live turn error.
const STEERED = {
  forceLocal: { forward: 0, right: 0 }, torqueYaw: 0, boost: false, brake: false, kind: null, entityId: null,
  targetHeading: 0,
};

/** True while the request still carries exactly the controls its plan emitted. */
export function goalMatchesRequest(goal, request) {
  if (!goal || !request || !request.forceLocal) return false;
  const flags = goal.flags | 0;
  return request.kind === goal.kind
    && request.forceLocal.forward === goal.forward
    && request.forceLocal.right === goal.right
    && request.torqueYaw === goal.torqueYaw
    && request.boost === ((flags & STEERING_GOAL_FLAG.PLANNED_BOOST) !== 0)
    && request.brake === ((flags & STEERING_GOAL_FLAG.PLANNED_BRAKE) !== 0)
    && request.targetHeading === wrapAngle(finite(goal.heading, 0));
}

/**
 * Steer one hull from its live pose. `runtime` is the planner's per-entity runtime and `config`
 * the planner's config. Returns the reused request view (STEERED) or null when the motor must
 * stand down.
 */
export function steer(state, entity, request, runtime, config) {
  const goal = request && request.goal;
  if (!goal || !entity || !runtime || !config || !state) return null;
  const tick = state.tick;
  if (!Number.isInteger(tick) || !(goal.planTick < tick)) return null;
  // One step per hull per tick: the law advances smoothing and the differentiators.
  if (Number.isInteger(runtime.lastTick) && runtime.lastTick >= tick) return null;
  if (goal.entityId !== entity.id || request.entityId !== entity.id) return null;
  if (!goalMatchesRequest(goal, request)) return null;
  const pos = entity.pos;
  const vel = entity.vel;
  SELF.pos.x = finite(pos && pos.x);
  SELF.pos.z = finite(pos && pos.z);
  SELF.vel.x = finite(vel && vel.x);
  SELF.vel.z = finite(vel && vel.z);
  // The sensor frame's own rotation convention, so the yaw differentiator stays continuous
  // across the plan tick.
  SELF.rot = wrapAngle(finite(entity.rot));
  let target = null;
  if ((goal.flags & STEERING_GOAL_FLAG.TARGET_LIVE) && goal.targetId != null) {
    const entities = state.entities;
    const live = entities && typeof entities.get === 'function' ? entities.get(goal.targetId) : null;
    if (live && live.alive !== false && live.pos
      && Number.isFinite(live.pos.x) && Number.isFinite(live.pos.z)) {
      TARGET.pos.x = live.pos.x;
      TARGET.pos.z = live.pos.z;
      TARGET.vel.x = finite(live.vel && live.vel.x);
      TARGET.vel.z = finite(live.vel && live.vel.z);
      target = TARGET;
    }
  }
  // The port updates after the tactical slot and before physics: this is the pose physics is
  // about to integrate from, on the same tick clock the plan's differentiators use.
  const measuredWy = measureYawRate(runtime, SELF.rot, tick);
  steerGoalControls(goal, request.kind, runtime, config, SELF, target, tick, measuredWy, CONTROLS);
  STEERED.forceLocal.forward = clamp(finite(CONTROLS.forward, 0), -1, 1);
  STEERED.forceLocal.right = clamp(finite(CONTROLS.right, 0), -1, 1);
  STEERED.torqueYaw = clamp(finite(CONTROLS.torqueYaw, 0), -1, 1);
  STEERED.boost = !!CONTROLS.boost;
  STEERED.brake = !!CONTROLS.brake;
  STEERED.targetHeading = wrapAngle(finite(CONTROLS.heading, 0));
  STEERED.kind = request.kind;
  STEERED.entityId = request.entityId;
  return STEERED;
}

/**
 * The maneuver port's entry: resolve the goal's planner and the hull's runtime, then steer.
 * Returns null (write the request as is) when there is no goal, it is the plan tick, or the motor
 * stands down.
 */
export function steerManeuverRequest(state, entity, request) {
  const goal = request && request.goal;
  if (!goal || !state || !(goal.planTick < state.tick)) return null;
  const planner = steeringPlannerFor(goal);
  const runtime = planner && planner.byEntity ? planner.byEntity.get(request.entityId) : null;
  if (!runtime) return null;
  return steer(state, entity, request, runtime, planner.config);
}
