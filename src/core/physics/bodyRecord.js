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

export const SANE_MAX_YAW_RATE = 6.0;   // absolute yaw-rate ceiling, above every legit tether clamp

export const _vecWriteScratch = { x: 0, y: 0, z: 0 };
export const _quatWriteScratch = { x: 0, y: 0, z: 0, w: 1 };
export const _quatReadScratch = { x: 0, y: 0, z: 0, w: 1 };

export function quatFromYawInto(yaw, out) {
  out.x = 0;
  out.y = -Math.sin(yaw / 2);
  out.z = 0;
  out.w = Math.cos(yaw / 2);
  return out;
}

export function cachePreStepAngular(rec, x, y, z) {
  if (!rec || rec._preStepAngularCaptureOpen !== true) return;
  // setAngvel crosses Rapier's f32 boundary. Keep the retained scalar at the same precision as
  // the subsequent native getter; otherwise a second fractional impulse can predict from a JS
  // double that the body never actually held. Preserve non-finite sentinels for the safety clamp.
  rec._preStepAngvelX = Number.isFinite(x) ? Math.fround(x) : x;
  rec._preStepAngvelY = Number.isFinite(y) ? Math.fround(y) : y;
  rec._preStepAngvelZ = Number.isFinite(z) ? Math.fround(z) : z;
  rec._preStepAngularValid = true;
}

export function closePreStepAngular(rec) {
  if (!rec) return;
  rec._preStepAngularCaptureOpen = false;
  rec._preStepAngularValid = false;
}

export function openPreStepYaw(rec, publishedYaw) {
  if (!rec) return;
  rec._preStepYawCaptureOpen = true;
  rec._preStepYawValid = false;
  // A sleeping body can be written by a native caller between owner turns. Its mirrored yaw is
  // therefore never a safe source when the previous turn skipped kinematics or the record was
  // explicitly marked dirty by an owner-side setRotation/rebind.
  if (rec._preStepYawDirty === true
      || rec._preStepYawTrusted !== true
      || rec._postStepSleepSkip === true
      || rec._skippedSleepKinematics === true
      || rec.entity?.physicsSleeping === true) return;
  const yaw = publishedYaw;
  if (Number.isFinite(yaw)) {
    rec._preStepYaw = yaw;
    rec._preStepYawValid = true;
  } else {
    rec._preStepYawDirty = true;
  }
}

export function cachePreStepYaw(rec, yaw) {
  if (!rec || rec._preStepYawCaptureOpen !== true || !Number.isFinite(yaw)) return;
  // yawFromQuat() has already crossed Rapier's f32 quaternion boundary. Keep its JS value as-is;
  // Math.fround here would introduce a second quantization and could move fractional headings.
  rec._preStepYaw = yaw;
  rec._preStepYawValid = true;
  rec._preStepYawDirty = false;
}

export function closePreStepYaw(rec) {
  if (!rec) return;
  rec._preStepYawCaptureOpen = false;
  rec._preStepYawValid = false;
}

export function invalidatePreStepYaw(rec) {
  if (!rec) return;
  rec._preStepYawValid = false;
  rec._preStepYawTrusted = false;
  rec._preStepYawDirty = true;
}

export function markPreStepYawAuthoritative(rec, yaw) {
  if (!rec || !Number.isFinite(yaw)) return;
  rec._preStepYaw = yaw;
  rec._preStepYawTrusted = true;
  rec._preStepYawDirty = false;
  rec._preStepYawValid = false;
}

export function vector3(source) {
  return {
    x: finite(source && source.x),
    y: finite(source && source.y),
    z: finite(source && source.z),
  };
}

export function quatFromYaw(yaw) {
  return { x: 0, y: -Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
}

export function compareIds(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b));
}

export function wrapAngle(value) {
  let out = finite(value);
  if (Math.abs(out) > Math.PI * 3) out %= Math.PI * 2;
  while (out <= -Math.PI) out += Math.PI * 2;
  while (out > Math.PI) out -= Math.PI * 2;
  return out;
}

export function coincidentSpineForCollider(collider) {
  const off = collider && typeof collider.translationWrtParent === 'function'
    ? collider.translationWrtParent()
    : { x: 0, y: 0, z: 0 };
  const q = collider && typeof collider.rotationWrtParent === 'function'
    ? collider.rotationWrtParent()
    : { x: 0, y: 0, z: 0, w: 1 };
  // Collider-local +Y (the capsule axis) rotated by the collider's own local rotation, then
  // projected onto the plane. For a yaw-only world this composes exactly with the body yaw.
  return spineFromShape(collider?.shape, off, q);
}

export function spineFromShape(shape, off, q) {
  const halfLen = shape && Number.isFinite(shape.halfHeight) ? Math.max(0, shape.halfHeight) : 0;
  const ux = 2 * (finite(q.x) * finite(q.y) - finite(q.w) * finite(q.z));
  const uz = 2 * (finite(q.w) * finite(q.x) + finite(q.y) * finite(q.z));
  const len = Math.hypot(ux, uz);
  return {
    ox: finite(off && off.x),
    oz: finite(off && off.z),
    ux: len > 1e-9 ? ux / len : 1,
    uz: len > 1e-9 ? uz / len : 0,
    halfLen,
  };
}

// Rounded-box extents as a fraction of the body radius. A box settles flat on its face (a ball
// rolls forever on a plane); rocks are near-cubic, hull wreckage and debris flat plates.
const FLOOR_BOX_ROCK = Object.freeze({ hx: 0.78, hy: 0.8, hz: 0.86, border: 0.12 });
const FLOOR_BOX_PLATE = Object.freeze({ hx: 0.82, hy: 0.34, hz: 0.56, border: 0.08 });

function floorBoxFor(entity) {
  // Sheared machine ends are deep blocks. Thin hull plates still use the flat box.
  if (entity?.data?.shearedSteel) return FLOOR_BOX_ROCK;
  const type = entity && entity.type;
  return type === 'wreck' || type === 'debris' ? FLOOR_BOX_PLATE : FLOOR_BOX_ROCK;
}

export function floorBodyHalfExtents(entity, spec) {
  const r = positive(spec && spec.radius, 1);
  const box = floorBoxFor(entity);
  return { hx: box.hx * r, hy: box.hy * r, hz: box.hz * r, border: box.border * r };
}

/** Principal inertia of the body's box, keeping the authored yaw inertia (gameplay-tuned spin). */
export function floorBodyInertia(entity, spec, inertiaScale = 1) {
  const e = floorBodyHalfExtents(entity, spec);
  const iy = positive(spec && spec.inertiaY, 1) * positive(inertiaScale, 1);
  const boxY = e.hx * e.hx + e.hz * e.hz;
  return {
    x: iy * (e.hy * e.hy + e.hz * e.hz) / boxY,
    y: iy,
    z: iy * (e.hx * e.hx + e.hy * e.hy) / boxY,
  };
}
