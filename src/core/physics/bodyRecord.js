// Body record layout and native operations shared by the owner, springs and sleep policy.
import { bodyTranslation, bodyLinvel } from '../rapierBodyIO.js';
import { occupantGenerationOf } from '../entity.js';
import { LATCH_BODY_ID } from '../../data/latchNineBody.js';

export const SG02_DYNAMIC_BODY_OWNER_SCHEMA_VERSION = 1;
export const SG02_DYNAMIC_BODY_OWNER_DT = 1 / 60;

export const STEP_PLAYER = 1;
export const STEP_FLOOR = 2;
export const STEP_PREDICTED = 4;
export const STEP_TUMBLING = 8;
export const STEP_HELM_LOCKED = 16;
export const STEP_SAUCER = 32;
export const STEP_DEFER_TELEMETRY = 128;
export const SNAPSHOT_SCALARS = Symbol('snapshotScalars');

// isLatchBody(entity) requires this exact manifest id, so a body without it can never bind a
// latch motor: stepLatchNative would return false without touching anything.
export function mayBeLatchBody(entity) {
  const body = entity && entity.physicsBody;
  const manifest = body && body.collisionProxyManifest;
  return !!manifest && manifest.id === LATCH_BODY_ID;
}

export function recordBelongsToPriorLife(rec, entity) {
  if (!rec) return false;
  const currentLife = occupantGenerationOf(entity);
  const recordedLife = rec._poseLife ?? occupantGenerationOf(rec.entity);
  return currentLife != null && recordedLife != null && currentLife !== recordedLife;
}

export function resetBodyForces(body) {
  if (!body) return;
  // Clearing the user-force accumulators is bookkeeping, not work — the writes that fill
  // those channels already carry their own wake=true, so the clear never needs to wake a body.
  if (typeof body.resetForces === 'function') body.resetForces(false);
  if (typeof body.resetTorques === 'function') body.resetTorques(false);
}

export function effectiveMass(rec) {
  if (!rec || !rec.spec || !rec.spec.dynamic) return Infinity;
  if (rec.body && typeof rec.body.mass === 'function') return positive(rec.body.mass(), positive(rec.spec.mass, 1));
  return positive(rec.spec.mass, 1);
}

export function velocityAtPointInto(out, rec, point) {
  if (rec.body && typeof rec.body.velocityAtPoint === 'function') {
    const v = rec.body.velocityAtPoint(point);
    out.x = finite(v.x);
    out.y = rec.floorBody ? finite(v.y) : 0;
    out.z = finite(v.z);
    return out;
  }
  const v = bodyLinvel(rec.body);
  out.x = finite(v.x);
  out.y = rec.floorBody ? finite(v.y) : 0;
  out.z = finite(v.z);
  return out;
}

export function writeEntityVelFromBody(rec) {
  if (!rec || !rec.body || !rec.entity) return;
  const v = bodyLinvel(rec.body);
  const vel = rec.entity.vel || (rec.entity.vel = { x: 0, z: 0 });
  vel.x = finite(v.x);
  vel.z = finite(v.z);
  if (rec.kinematics) {
    rec.kinematics.vx = finite(v.x);
    rec.kinematics.vz = finite(v.z);
  }
}

// PQ-137.11 C. The player's hull never takes an off-centre impulse, from any source: a weapon hit
// at a hardpoint, a charge, a rope anchor. Every other body still does, so a rock still tumbles and
// a hostile still spins when it is hit off-centre.
export function recordTakesOffCentreImpulse(rec) {
  return !(rec && rec.entity && rec.entity.isPlayer === true);
}

// FLOOR-GRAVITY-1: hit points and line anchors are planar (the flight plane, y 0). On a free body
// lying below the plane that makes the lever arm vertical, so a sideways hit became a hard tumble
// about a horizontal axis that threw small debris off the deck at 200-600 WU/s (seen live in the
// Foundry: wrecks climbing to y 1270). Take the point at the body's own height: a hit spins it
// about the vertical exactly as it does in open space; the bounded floor lift is its up-kick.
const _floorPointScratch = { x: 0, y: 0, z: 0 };
export function floorBodyPointAtHeight(rec, point) {
  if (!point || !rec || rec.floorBody !== true || !rec.body) return point;
  _floorPointScratch.x = finite(point.x);
  _floorPointScratch.y = finite(bodyTranslation(rec.body).y);
  _floorPointScratch.z = finite(point.z);
  return _floorPointScratch;
}

export function yawFromQuat(q) {
  return -Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.z * q.z));
}

export function zero3() {
  return { x: 0, y: 0, z: 0 };
}

export function positive(value, fallback) {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export function clamp(value, lo, hi) {
  return Math.max(lo, Math.min(hi, value));
}

export function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value + 0 : fallback;
}
