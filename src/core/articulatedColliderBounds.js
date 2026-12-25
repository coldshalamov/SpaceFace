// Shared broad bound for physics-owned articulated compounds. The historical cache key is
// retained for collector diagnostics; both articulated owners invalidate it on accepted motion.
// Radius about the rigid body origin, not the entity's gameplay radius. Compound offsets,
// long capsules and authored convex hulls must all fit. Unknown shapes deliberately fail open
// to the exact intersection test. In-place changes to compound offsets or the keel
// must invalidate this bound even when the rigid body itself survives.
export function articulatedColliderRadius(rec) {
  return rec.collectorSweepRadius ?? measureColliderRadius(rec);
}

// Invalidate the parked broad phase at the same edge as the exact shape
// bound. Unbound construction records have no solver table yet.
export function invalidateColliderRadius(rec) {
  rec.collectorSweepRadius = null;
  rec.kinematics?.table?.invalidateRestingShape(rec);
}

// Keep native shape access and iterator setup off the cached read path.
function measureColliderRadius(rec) {
  let bound = 0;
  for (const collider of rec.colliders) {
    bound = Math.max(bound, colliderOuterReach(collider, collider.shape));
  }
  return (rec.collectorSweepRadius = bound + 1e-4);
}

// A destructive edit may change native dimensions before its JS shape cache
// refreshes. The clearance caller supplies a fresh shape in that case.
export function colliderOuterReach(collider, shape) {
  let radius = Infinity;
  if (shape.halfExtents) {
    const h = shape.halfExtents;
    radius = Math.hypot(h.x, h.y, h.z);
  } else if (Number.isFinite(shape.radius)) {
    radius = shape.radius + (Number.isFinite(shape.halfHeight) ? shape.halfHeight : 0);
  } else if (shape.vertices?.length >= 3) {
    radius = 0;
    for (let i = 0; i + 2 < shape.vertices.length; i += 3) {
      radius = Math.max(radius, Math.hypot(shape.vertices[i], shape.vertices[i + 1], shape.vertices[i + 2]));
    }
  }
  radius += Number.isFinite(shape.borderRadius) ? shape.borderRadius : 0;
  const offset = collider.translationWrtParent();
  return Math.hypot(offset.x, offset.y, offset.z) + radius;
}
