// The one motor: desired velocity plus facing in, normalized control out. Every core row —
// pack or doctrine — drives its hull through this single writer, so there is exactly one place
// where slew, turn-before-burn and brake limits live.
import { AI_CONTRACT_VERSION, ManeuverKind, wrapAngle } from '../contracts.js';
import { clearAITrigger } from '../../systems/aiFireIntent.js';

import { measureYawRate, smoothControls, yawRateTorqueFor } from '../steeringMotor.js';

// Context steering supplies a velocity rather than a waypoint. Its hull tuning
// uses the same yaw differentiator, torque law and input limits as held goals.
const PACK = {
  yawSoftAngle: 0.55, yawRateTarget: 2.4, yawRateGain: 0.7, yawLimit: 0.62, yawDeadband: 0.03,
  inputSlewPerTick: 0.1, torqueSlewPerTick: 0.1,
  emergencyInputSlewPerTick: 0.32, emergencyTorqueSlewPerTick: 0.32,
};
const raw = { forward: 0, right: 0, torqueYaw: 0 };
const mode = { emergency: false };
const ACCEL_GAIN = 2.6;
const REF_FWD_ACCEL = 96;
const REF_LAT_ACCEL = 52;
const TURN_FIRST_ANGLE = 1.3;

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
/** Persistent mutable control request: one allocation per row, rewritten in place each tick. */
export function writeControlRequest(rec, entityId, tick, kind, heading, reason,
  forward = 0, right = 0, yaw = 0, boost = false, brake = false) {
  let r = rec.req;
  if (!r) {
    r = rec.req = {
      version: AI_CONTRACT_VERSION,
      entityId,
      tick,
      kind: ManeuverKind.HOLD,
      forceLocal: { forward: 0, right: 0 },
      torqueYaw: 0,
      boost: false,
      brake: false,
      targetHeading: 0,
      horizonTicks: 30,
      reason: 'pack_context_steering',
    };
  }
  r.entityId = entityId;
  r.tick = tick;
  r.kind = kind;
  r.forceLocal.forward = clamp(Number.isFinite(forward) ? forward : 0, -1, 1);
  r.forceLocal.right = clamp(Number.isFinite(right) ? right : 0, -1, 1);
  r.torqueYaw = clamp(Number.isFinite(yaw) ? yaw : 0, -1, 1);
  r.boost = boost;
  r.brake = brake;
  r.targetHeading = wrapAngle(Number.isFinite(heading) ? heading : 0);
  r.reason = reason;
  return r;
}

/** A resolved pilot with no live helm command: level the motor and keep the hull's momentum. */
export function holdControlRequest(rec, entityId, tick, heading, reason, brake = false) {
  rec.smoothedForward = 0;
  rec.smoothedRight = 0;
  rec.smoothedTorqueYaw = 0;
  rec.lastRot = heading;
  rec.lastRotTick = tick;
  const req = writeControlRequest(rec, entityId, tick, ManeuverKind.HOLD, heading, reason);
  req.brake = brake;
  return req;
}

/** Drive one row toward desired velocity (vdx, vdz) with its nose on `face`. */
export function writeCoreMotor(rec, tick, e, rot, evx, evz, vdx, vdz, face, fast, cruise, boost = false) {
  const wy = measureYawRate(rec, rot, tick);
  raw.torqueYaw = yawRateTorqueFor(wrapAngle(face - rot), wy, 0, null, PACK);
  const c = Math.cos(rot); const s = Math.sin(rot);
  const ax = (vdx - evx) * ACCEL_GAIN; const az = (vdz - evz) * ACCEL_GAIN;
  let fwd = clamp((ax * c + az * s) / REF_FWD_ACCEL, -1, 1);
  const right = clamp((-ax * s + az * c) / REF_LAT_ACCEL, -1, 1);
  // Turn before burning: a hull pointed the wrong way does not floor it sideways.
  const velHeading = Math.atan2(vdz, vdx);
  if (!fast && Math.abs(wrapAngle(velHeading - rot)) > TURN_FIRST_ANGLE && fwd > 0.25) fwd = 0.25;
  raw.forward = fwd;
  raw.right = right;
  mode.emergency = fast;
  smoothControls(rec, tick, raw, PACK, mode, raw);
  const speed = Math.sqrt(evx * evx + evz * evz);
  writeControlRequest(rec, e.id, tick, fast ? ManeuverKind.INTERCEPT : ManeuverKind.ORBIT,
    face, boost ? 'pack_hunt' : 'pack_context_steering', raw.forward, raw.right, raw.torqueYaw, boost,
    speed > cruise * 1.45 || rec.brakeForSurface === true);
}

// Traffic and job directors retain their own route, interruption and resume
// clocks. Flight V3 reads one local-axis command regardless of who has the leg.
export function writeRouteIntent(entity, moveX, moveZ, boost, _fire, _fireGroup, aimAngle, brake) {
  const data = entity.data ??= {};
  let intent = data.intent ??= {};
  if (Object.isFrozen(intent)) intent = data.intent = { ...intent };
  intent.moveX = moveX;
  intent.moveZ = moveZ;
  intent.boost = boost;
  // Traffic and job legs only disarm. They cannot grant firing authority.
  clearAITrigger(intent);
  intent.aimAngle = aimAngle;
  if (brake !== undefined) {
    intent.brake = brake;
    intent.rendezvous = undefined;
  }
  return intent;
}
