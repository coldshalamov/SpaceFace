// SIM-SWITCHES-1: the steering motor is the only motor.
//
// A hull decides on its own slot (every 6th tick) and steers on every step. The plan
// leaves a frozen goal on its thruster request (src/ai/maneuver.js, STEERING_GOAL_FLAG); on each
// later step the maneuver port hands that request here and the motor re-runs the planner's own
// control law (steerGoalControls: desiredAxes, yawRateTorqueFor, smoothControls) from the hull's
// live pose and, when the plan saw it, the target's live position. No stale controls are replayed
// and no new store exists: the motor state is the planner's per-entity runtime, found through the
// planner the goal is bound to and checked against the hull's id. A recycled id cannot reach it:
// entity:spawned / entity:destroyed make the brain forget the hull's runtime and cached
// decision, so no old goal outlives its occupant.
//
// The motor stands down (returns null, the caller writes the request as is) whenever it cannot
// prove the request is still the plan's own: a different hull, a downstream shaper that rewrote
// the controls (heavy carry, adventure senses, nemesis, capital boss, level transit), no bound
// planner or runtime, or a runtime already stepped this tick. Shapers whose firing depends on the
// controls themselves (the heavy turn-carry rule) also run on the motor's live output, through
// the maneuver port's post-steer hook (aiPorts setSteeringShaper, registered by tacticalAI).

import { clamp, finite, wrapAngle, ManeuverKind, saturate } from './contracts.js';
import { ENEMY_MOTION_IDENTITY_SCALE } from '../data/flightFeelEnvelopes.js';

const ZERO_VEL = Object.freeze({ x: 0, z: 0 });
export const REVERSAL_DOT = -0.5;

// LEAN-SIM A2 steering goal: the plan's decisions as flat scalars, and the one control law that
// turns a goal plus a pose into thruster controls. plan() runs it on the plan pose (so the plan
// tick's controls are exactly the shipped tail's); the steering motor runs it on the live pose on
// every step after, until the next plan replaces the goal.
// ---------------------------------------------------------------------------------------------

export const STEERING_GOAL_FLAG = Object.freeze({
  TRACKED: 1,               // tracked desired: PD on the track point + desired velocity
  POINT_UNIT: 1 << 1,       // the desired direction is the live bearing to the track point
  FACE_ANGLE: 1 << 2,       // nose held on the frozen heading
  FACE_TARGET: 1 << 3,      // nose on the target's bearing
  FOLLOW_TARGET: 1 << 4,    // track point = live target + the plan's offset from it
  TARGET_LIVE: 1 << 5,      // the target was a live sighting at plan time: the motor may read it
  HAS_TARGET: 1 << 6,       // closing-speed limit applies
  ALLOW_REVERSE: 1 << 7,    // HOLD/FORMATION may reverse (speedLimited adds it live)
  CHOREO_DODGE: 1 << 8,
  LATERAL_BURST: 1 << 9,
  CROSSING: 1 << 10,
  INTENTIONAL_HOLD: 1 << 11,
  COAST_NO_DRIVE: 1 << 12,
  COAST_NO_TORQUE: 1 << 13,
  COAST: 1 << 14,
  EMERGENCY: 1 << 15,
  BOOST_ESCAPE: 1 << 16,
  BOOST_HUNT: 1 << 17,
  BOOST_REFLEX: 1 << 18,
  BOOST_ALLOWED: 1 << 19,
  OBSTACLE_BRAKE: 1 << 20,
  REFLEX_BRAKE: 1 << 21,
  ARRIVAL_BRAKE: 1 << 22,
  EXEMPT_REVERSAL: 1 << 23,
  ARRIVAL_LIVE: 1 << 24,    // arrival distance is the live distance to the track point
  PLANNED_BOOST: 1 << 25,   // what the plan's request carried (shaper detection)
  PLANNED_BRAKE: 1 << 26,
});
const GOAL = STEERING_GOAL_FLAG;

// goal -> the planner whose runtime and config fly it. Set by plan(); a goal restored from a save
// is re-bound by the brain between decisions (bindSteeringGoal), so the save never carries it.
const STEERING_GOAL_PLANNER = new WeakMap();

/** Bind a request's goal to the planner that owns its runtime (no-op when already bound). */
export function bindSteeringGoal(request, planner) {
  const goal = request && request.goal;
  if (goal && typeof goal === 'object' && planner && !STEERING_GOAL_PLANNER.has(goal)) {
    STEERING_GOAL_PLANNER.set(goal, planner);
  }
}

/** The planner a goal belongs to, or null. */
export function steeringPlannerFor(goal) {
  return goal && typeof goal === 'object' ? STEERING_GOAL_PLANNER.get(goal) || null : null;
}

/**
 * The planner's yaw-rate differentiator, exactly as plan() runs it: the measured rate from the
 * last seen heading, then the runtime remembers this one. The maneuver port (where the steering
 * motor runs) updates after the tactical slot and before physics, so the motor samples the same
 * pose the think saw on its tick and both share one tick clock.
 */
export function measureYawRate(runtime, rot, tick) {
  const rotGapTicks = Number.isInteger(runtime.lastRotTick) ? Math.max(1, tick - runtime.lastRotTick) : 1;
  const measuredWy = Number.isFinite(runtime.lastRot)
    ? wrapAngle(rot - runtime.lastRot) / (rotGapTicks / 60)
    : 0;
  runtime.lastRot = rot;
  runtime.lastRotTick = tick;
  return measuredWy;
}

export function emptyGoalControls() {
  return {
    forward: 0, right: 0, torqueYaw: 0, boost: false, brake: false, heading: 0,
    angleError: 0, closing: 0, speedLimited: false, closingLimited: false,
    rawForward: 0, rawRight: 0, rawTorqueYaw: 0, unitX: 1, unitZ: 0,
  };
}

const GOAL_HULL = { track: 1, damp: 1, accel: 1, strafe: 1, yaw: 1 };
const GOAL_DESIRED = { desiredPos: { x: 0, z: 0 }, desiredVel: { x: 0, z: 0 } };
const GOAL_UNIT = { x: 1, z: 0 };
const GOAL_TARGET = { pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };
const GOAL_RAW = { forward: 0, right: 0, torqueYaw: 0 };
const GOAL_SMOOTH_OPTIONS = { emergency: false, dodge: false, slew: 1 };

/**
 * The goal law. `self` is { pos, vel, rot }; `target` is the live target ({ pos, vel }) or null;
 * `measuredWy` is the measured yaw rate (measureYawRate). Mutates the planner runtime exactly as
 * the plan tail does (heading differentiator, reversal memory, control smoothing) and writes the
 * controls into `out`. On the plan pose (and an unmoved target) every input equals the plan's
 * own, so the output is bit-for-bit the shipped tail's.
 */
export function steerGoalControls(goal, kind, runtime, config, self, target, tick, measuredWy, out = emptyGoalControls()) {
  const f = goal.flags;
  const x = self.pos.x;
  const z = self.pos.z;
  const liveTarget = (f & GOAL.TARGET_LIVE) && target && target.pos ? target : null;
  const targetMoved = !!liveTarget && (liveTarget.pos.x !== goal.targetX || liveTarget.pos.z !== goal.targetZ);
  const same = x === goal.selfX && z === goal.selfZ && !targetMoved;
  let px = goal.pointX;
  let pz = goal.pointZ;
  if ((f & GOAL.FOLLOW_TARGET) && targetMoved) {
    px = liveTarget.pos.x + (goal.pointX - goal.targetX);
    pz = liveTarget.pos.z + (goal.pointZ - goal.targetZ);
  }
  let ux = goal.unitX;
  let uz = goal.unitZ;
  let arrival = goal.arrival;
  let heading = goal.heading;
  if (!same) {
    if (f & GOAL.ARRIVAL_LIVE) arrival = Math.hypot(px - x, pz - z);
    if (f & GOAL.POINT_UNIT) {
      const dx = px - x;
      const dz = pz - z;
      const len = Math.hypot(dx, dz);
      if (len > 1e-9) {
        const lx = dx / len;
        const lz = dz / len;
        // Passing through the point flips the bearing: like the plan's reversal governor, the
        // pilot finishes the committed line instead of snap-reversing between plans.
        if ((f & GOAL.EXEMPT_REVERSAL) || lx * goal.unitX + lz * goal.unitZ >= REVERSAL_DOT) {
          ux = lx;
          uz = lz;
        }
      }
    }
    if (f & GOAL.FACE_TARGET) {
      const tx = liveTarget ? liveTarget.pos.x : goal.targetX;
      const tz = liveTarget ? liveTarget.pos.z : goal.targetZ;
      // unit2's arithmetic inline (no per-step allocation): same length test, same fallback.
      const fdx = tx - x;
      const fdz = tz - z;
      const flen = Math.hypot(fdx, fdz);
      heading = flen > 1e-9 ? Math.atan2(fdz / flen, fdx / flen) : Math.atan2(uz, ux);
    } else if (!(f & GOAL.FACE_ANGLE) && (ux !== goal.unitX || uz !== goal.unitZ)) {
      heading = Math.atan2(uz, ux);
    }
  }
  runtime.lastDesiredUnitX = ux;
  runtime.lastDesiredUnitZ = uz;
  const rot = self.rot;
  const angleError = wrapAngle(heading - rot);
  const headingGapTicks = Number.isInteger(runtime.lastHeadingTick) ? Math.max(1, tick - runtime.lastHeadingTick) : 1;
  const headingRate = Number.isFinite(runtime.lastHeading)
    ? wrapAngle(heading - runtime.lastHeading) / (headingGapTicks / 60)
    : 0;
  runtime.lastHeading = heading;
  runtime.lastHeadingTick = tick;
  const forwardDot = Math.cos(rot) * ux + Math.sin(rot) * uz;
  const rightDot = -Math.sin(rot) * ux + Math.cos(rot) * uz;
  const vel = self.vel;
  const speed = Math.hypot(vel.x, vel.z);
  const maxSpeed = goal.maxSpeed;
  let closingTarget = null;
  if (f & GOAL.HAS_TARGET) {
    if (liveTarget) {
      closingTarget = liveTarget;
    } else {
      GOAL_TARGET.pos.x = goal.targetX;
      GOAL_TARGET.pos.z = goal.targetZ;
      GOAL_TARGET.vel.x = goal.targetVX;
      GOAL_TARGET.vel.z = goal.targetVZ;
      closingTarget = GOAL_TARGET;
    }
  }
  const closing = closingTarget ? closingSpeed(self, closingTarget) : 0;
  const velocityAlongDesired = vel.x * ux + vel.z * uz;
  const speedLimited = speed > maxSpeed + config.speedBrakeSlack;
  const closingLimited = !!closingTarget && closing > goal.closingLimit + config.closingBrakeSlack;
  let throttle = arrival < goal.slowRadius ? saturate(arrival / goal.slowRadius) : 1;
  if (maxSpeed > 0 && speed > maxSpeed) {
    const over = speed - maxSpeed;
    throttle *= clamp(1 - over / Math.max(maxSpeed, 1), 0, 1);
  }
  const turnGate = goal.turnGate;
  if (Math.abs(angleError) > turnGate) throttle *= 0.35;
  if (velocityAlongDesired > maxSpeed) throttle *= 0.25;

  const allowReverse = (f & GOAL.ALLOW_REVERSE) !== 0 || speedLimited;
  const lateralBurst = (f & GOAL.LATERAL_BURST) !== 0;
  const crossing = (f & GOAL.CROSSING) !== 0;
  const strafeAuthority = goal.strafe;
  GOAL_HULL.track = goal.hullTrack;
  GOAL_HULL.damp = goal.hullDamp;
  GOAL_HULL.accel = goal.hullAccel;
  GOAL_HULL.strafe = goal.hullStrafe;
  GOAL_HULL.yaw = goal.hullYaw;
  let rawForward;
  let rawRight;
  if (f & GOAL.TRACKED) {
    GOAL_DESIRED.desiredPos.x = px;
    GOAL_DESIRED.desiredPos.z = pz;
    GOAL_DESIRED.desiredVel.x = goal.velX;
    GOAL_DESIRED.desiredVel.z = goal.velZ;
    GOAL_UNIT.x = ux;
    GOAL_UNIT.z = uz;
    const axes = desiredAxes(self, GOAL_DESIRED, GOAL_UNIT, GOAL_HULL, config);
    rawForward = allowReverse ? axes.forward : Math.max(0, axes.forward);
    rawRight = axes.right * strafeAuthority;
    if (f & GOAL.CHOREO_DODGE) {
      rawForward = clamp(rawForward * config.dodgeChannelGain, -1, 1);
      rawRight = clamp(rawRight * config.dodgeChannelGain, -1, 1);
    } else if (Math.abs(angleError) > turnGate) {
      rawForward *= 0.35;
    }
    if (maxSpeed > 0 && speed > maxSpeed) rawForward *= throttle;
  } else {
    rawForward = (allowReverse ? forwardDot : Math.max(0, forwardDot)) * throttle;
    rawRight = rightDot * (lateralBurst ? Math.max(throttle, config.reflexStrafeAuthority) : throttle) * strafeAuthority;
  }
  if (speedLimited || (!crossing && closingLimited)) {
    rawForward = Math.min(rawForward, speedLimited ? 0.04 : 0.18);
    if (!crossing && !lateralBurst) {
      rawRight *= 0.35;
    }
  }
  if (f & GOAL.INTENTIONAL_HOLD) {
    rawForward = 0;
    rawRight = 0;
  }
  if (f & GOAL.COAST_NO_DRIVE) {
    rawForward = 0;
    rawRight = 0;
  }
  const rawTorqueYaw = (f & GOAL.COAST_NO_TORQUE)
    ? 0
    : yawRateTorqueFor(angleError, measuredWy, headingRate, kind, config, GOAL_HULL, goal.turnScale);
  GOAL_RAW.forward = rawForward;
  GOAL_RAW.right = rawRight;
  GOAL_RAW.torqueYaw = rawTorqueYaw;
  GOAL_SMOOTH_OPTIONS.emergency = (f & GOAL.EMERGENCY) !== 0;
  GOAL_SMOOTH_OPTIONS.dodge = (f & GOAL.CHOREO_DODGE) !== 0;
  GOAL_SMOOTH_OPTIONS.slew = goal.slew;
  const smooth = smoothControls(runtime, tick, GOAL_RAW, config, GOAL_SMOOTH_OPTIONS, out);

  const absError = Math.abs(angleError);
  const boostWanted = ((f & GOAL.BOOST_ESCAPE) !== 0 && speed < maxSpeed * 0.85 && absError < 0.78)
    || ((f & GOAL.BOOST_HUNT) !== 0 && speed < maxSpeed * 0.95 && absError < 0.62)
    || ((f & GOAL.BOOST_REFLEX) !== 0 && absError < 0.9);
  const boost = boostWanted && (f & GOAL.BOOST_ALLOWED) !== 0;
  const brake = (f & GOAL.OBSTACLE_BRAKE) !== 0 || ((f & GOAL.COAST)
    ? false
    : (crossing ? speedLimited : (speedLimited || closingLimited)) || (f & GOAL.REFLEX_BRAKE) !== 0
      || ((f & GOAL.ARRIVAL_BRAKE) !== 0 && arrival < goal.slowRadius && speed > Math.max(4, arrival / 2)));

  out.forward = smooth.forward;
  out.right = smooth.right;
  out.torqueYaw = smooth.torqueYaw;
  out.boost = boost;
  out.brake = brake;
  out.heading = heading;
  out.angleError = angleError;
  out.closing = closing;
  out.speedLimited = speedLimited;
  out.closingLimited = closingLimited;
  out.rawForward = rawForward;
  out.rawRight = rawRight;
  out.rawTorqueYaw = rawTorqueYaw;
  out.unitX = ux;
  out.unitZ = uz;
  return out;
}

export function yawRateTorqueFor(angleError, measuredWy, headingRate, kind, config, hullScale = ENEMY_MOTION_IDENTITY_SCALE, turnScale = 1) {
  if (Math.abs(angleError) < config.yawDeadband && Math.abs(measuredWy) < 0.08) return 0;
  const yaw = hullScale && hullScale.yaw > 0 ? hullScale.yaw : 1;
  const limit = (config.yawLimit ?? yawLimitForKind(kind)) * yaw;
  // turnScale < 1 is the row-491 wind-up tell: the whole rate budget settles by that fraction,
  // so the nose eases onto the attack bearing instead of snapping onto it.
  const rateTarget = config.yawRateTarget * (turnScale > 0 ? turnScale : 1);
  // Feedforward is capped at the same slew bound as the proportional channel: tracking a racing
  // bearing may spend the full rate budget, but it cannot re-pump a whirlpool — the commanded
  // rate still collapses to the proportional term the moment the heading stops moving.
  const track = clamp(Number.isFinite(headingRate) ? headingRate : 0, -rateTarget, rateTarget);
  const desiredWy = track + clamp(angleError / config.yawSoftAngle, -1, 1) * rateTarget;
  return clamp((desiredWy - measuredWy) * config.yawRateGain, -limit, limit);
}

function yawLimitForKind(kind) {
  switch (kind) {
    case ManeuverKind.HOLD: return 0.32;
    case ManeuverKind.FORMATION: return 0.42;
    case ManeuverKind.ORBIT: return 0.52;
    case ManeuverKind.SCREEN: return 0.46;
    case ManeuverKind.APPROACH_SOCKET:
    case ManeuverKind.CUT_TETHER: return 0.5;
    case ManeuverKind.INTERCEPT: return 0.56;
    case ManeuverKind.RETREAT:
    case ManeuverKind.ESCAPE_TETHER:
    case ManeuverKind.CLEAR_DEADLOCK: return 0.82;
    default: return 0.5;
  }
}

export function smoothControls(runtime, tick, raw, config, options = {}, out = {}) {
  const ticks = Math.max(1, Number.isInteger(runtime.lastTick) ? tick - runtime.lastTick : 1);
  const slew = options.slew > 0 ? options.slew : 1;
  const inputStep = (options.dodge ? config.dodgeInputSlewPerTick
    : options.emergency ? config.emergencyInputSlewPerTick
      : config.inputSlewPerTick) * ticks * slew;
  const torqueStep = (options.emergency ? config.emergencyTorqueSlewPerTick : config.torqueSlewPerTick) * ticks * slew;
  const forward = approach(runtime.smoothedForward || 0, raw.forward, inputStep);
  const right = approach(runtime.smoothedRight || 0, raw.right, inputStep);
  const torqueYaw = approach(runtime.smoothedTorqueYaw || 0, raw.torqueYaw, torqueStep);
  runtime.lastTick = tick;
  runtime.smoothedForward = forward;
  runtime.smoothedRight = right;
  runtime.smoothedTorqueYaw = torqueYaw;
  out.forward = forward;
  out.right = right;
  out.torqueYaw = torqueYaw;
  return out;
}

function closingSpeed(self, target) {
  if (!target || !target.pos || !self || !self.pos) return 0;
  const dx = target.pos.x - self.pos.x;
  const dz = target.pos.z - self.pos.z;
  const dist = Math.hypot(dx, dz) || 1;
  const svx = self.vel && Number.isFinite(self.vel.x) ? self.vel.x : 0;
  const svz = self.vel && Number.isFinite(self.vel.z) ? self.vel.z : 0;
  const tvx = target.vel && Number.isFinite(target.vel.x) ? target.vel.x : 0;
  const tvz = target.vel && Number.isFinite(target.vel.z) ? target.vel.z : 0;
  return ((svx - tvx) * dx + (svz - tvz) * dz) / dist;
}


function approach(current, target, maxDelta) {
  const delta = target - current;
  if (Math.abs(delta) <= maxDelta) return target;
  return current + Math.sign(delta) * maxDelta;
}

export function desiredAxes(self, desired, desiredUnit, hullScale, config) {
  const pos = desired.desiredPos;
  const vel = desired.desiredVel || ZERO_VEL;
  const kp = config.desiredKp * (hullScale && hullScale.track > 0 ? hullScale.track : 1);
  const kv = config.desiredKv * (hullScale && hullScale.damp > 0 ? hullScale.damp : 1);
  const rightX = -desiredUnit.z;
  const rightZ = desiredUnit.x;
  const epx = pos.x - self.pos.x;
  const epz = pos.z - self.pos.z;
  const evx = (vel.x || 0) - (self.vel.x || 0);
  const evz = (vel.z || 0) - (self.vel.z || 0);
  const alongA = kp * (epx * desiredUnit.x + epz * desiredUnit.z) + kv * (evx * desiredUnit.x + evz * desiredUnit.z);
  const latA = kp * (epx * rightX + epz * rightZ) + kv * (evx * rightX + evz * rightZ);
  const wx = desiredUnit.x * alongA + rightX * latA;
  const wz = desiredUnit.z * alongA + rightZ * latA;
  const c = Math.cos(self.rot || 0);
  const s = Math.sin(self.rot || 0);
  const maxFwd = Math.max(1, config.desiredMaxForwardAccel * (hullScale && hullScale.accel > 0 ? hullScale.accel : 1));
  const maxLat = Math.max(1, config.desiredMaxLateralAccel * (hullScale && hullScale.strafe > 0 ? hullScale.strafe : 1));
  return {
    forward: clamp((wx * c + wz * s) / maxFwd, -1, 1),
    right: clamp((-wx * s + wz * c) / maxLat, -1, 1),
  };
}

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
