// The one motor: desired velocity plus facing in, normalized control out. Every core row —
// pack or doctrine — drives its hull through this single writer, so there is exactly one place
// where slew, turn-before-burn and brake limits live.
import { AI_CONTRACT_VERSION, ManeuverKind, wrapAngle } from '../contracts.js';

const YAW_SOFT = 0.55;
const YAW_RATE = 2.4;
const YAW_GAIN = 0.7;
const YAW_LIMIT = 0.62;
const ACCEL_GAIN = 2.6;
const REF_FWD_ACCEL = 96;
const REF_LAT_ACCEL = 52;
const SLEW = 0.1;
const SLEW_FAST = 0.32;
const TURN_FIRST_ANGLE = 1.3;

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
function approach(cur, target, step) {
  if (cur < target) return Math.min(target, cur + step);
  if (cur > target) return Math.max(target, cur - step);
  return cur;
}

/** Persistent mutable control request: one allocation per row, rewritten in place each tick. */
export function writeControlRequest(rec, entityId, tick, values) {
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
  const force = values.forceLocal || {};
  r.entityId = entityId;
  r.tick = tick;
  r.kind = values.kind || ManeuverKind.HOLD;
  r.forceLocal.forward = clamp(Number.isFinite(force.forward) ? force.forward : 0, -1, 1);
  r.forceLocal.right = clamp(Number.isFinite(force.right) ? force.right : 0, -1, 1);
  r.torqueYaw = clamp(Number.isFinite(values.torqueYaw) ? values.torqueYaw : 0, -1, 1);
  r.boost = values.boost === true;
  r.brake = values.brake === true;
  r.targetHeading = wrapAngle(Number.isFinite(values.targetHeading) ? values.targetHeading : 0);
  r.horizonTicks = Number.isInteger(values.horizonTicks) ? values.horizonTicks : 30;
  r.reason = String(values.reason || 'pack_context_steering');
  return r;
}

/** Drive one row toward desired velocity (vdx, vdz) with its nose on `face`. */
export function writeCoreMotor(rec, tick, e, rot, evx, evz, vdx, vdz, face, fast, cruise, boost = false) {
  const gap = Math.max(1, tick - rec.lastRotTick);
  const wy = wrapAngle(rot - rec.lastRot) / (gap / 60);
  rec.lastRot = rot; rec.lastRotTick = tick;
  const err = wrapAngle(face - rot);
  const desiredWy = clamp(err / YAW_SOFT, -1, 1) * YAW_RATE;
  const torque = Math.abs(err) < 0.03 && Math.abs(wy) < 0.08 ? 0
    : clamp((desiredWy - wy) * YAW_GAIN, -YAW_LIMIT, YAW_LIMIT);
  const c = Math.cos(rot); const s = Math.sin(rot);
  const ax = (vdx - evx) * ACCEL_GAIN; const az = (vdz - evz) * ACCEL_GAIN;
  let fwd = clamp((ax * c + az * s) / REF_FWD_ACCEL, -1, 1);
  const right = clamp((-ax * s + az * c) / REF_LAT_ACCEL, -1, 1);
  // Turn before burning: a hull pointed the wrong way does not floor it sideways.
  const velHeading = Math.atan2(vdz, vdx);
  if (!fast && Math.abs(wrapAngle(velHeading - rot)) > TURN_FIRST_ANGLE && fwd > 0.25) fwd = 0.25;
  const slew = (fast ? SLEW_FAST : SLEW) * gap;
  rec.smF = approach(rec.smF, fwd, slew);
  rec.smR = approach(rec.smR, right, slew);
  rec.smT = approach(rec.smT, torque, slew);
  const speed = Math.sqrt(evx * evx + evz * evz);
  writeControlRequest(rec, e.id, tick, {
    kind: fast ? ManeuverKind.INTERCEPT : ManeuverKind.ORBIT,
    forceLocal: { forward: rec.smF, right: rec.smR },
    torqueYaw: rec.smT,
    boost,
    brake: speed > cruise * 1.45 || rec.brakeForSurface === true,
    targetHeading: face,
    horizonTicks: 30,
    reason: boost ? 'pack_hunt' : 'pack_context_steering',
  });
}
