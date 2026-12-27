// Pure shape maths for bodies: a collider's spine and the box a loose body settles on. Kept apart
// from the live body records so previews and drawing can use it without loading the physics engine.
import { positive } from '../math.js';

function finite(value) {
  return Number.isFinite(value) ? value + 0 : 0;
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
