// One planar datum for the Foundry bank's visible slab and native contact faces.
// The former radius26 ball did not cover the authored 96-WU bank segment.
export function foundryPlateShape(source = {}) {
  const stored = source.data?.foundryPlate || source;
  const positive = (value, fallback) => Number.isFinite(value) && value > 0 ? value : fallback;
  const referenceRadius = positive(stored.referenceRadius, 26);
  const halfWidth = positive(stored.halfWidth, 48);
  const halfDepth = positive(stored.halfDepth, referenceRadius * 0.65);
  const halfHeight = positive(stored.halfHeight, referenceRadius * 0.08);
  const normal = source.normal;
  const rot = normal && Math.hypot(normal.x, normal.z) > 0
    ? Math.atan2(-normal.x, normal.z) : (Number.isFinite(source.rot) ? source.rot : 0);
  return { referenceRadius, halfWidth, halfDepth, halfHeight,
    radius: Math.hypot(halfWidth, halfDepth), rot };
}

export function foundryPlateProxy(shape) {
  return {
    schemaVersion: 1, id: 'foundry:bank-plate', referenceRadius: 'radius',
    flags: { collides: true, renderable: false, targetable: false, radarVisible: false },
    primitives: [{ kind: 'obb', x: 0, z: 0, angleDeg: 0,
      hx: shape.halfWidth / shape.radius, hz: shape.halfDepth / shape.radius }],
  };
}

/** A room's fixed piece as the box it is, for primitiveEntry. Null when its disc is the right shape. */
export function fixedSlabInto(out, e) {
  const data = e.data;
  const plate = data?.foundryPlate;
  const box = data?.roomDynamic === false ? data.foundryHallBox || data.levelSolidBox : null;
  if (!plate && !box) return null;
  out.kind = 'obb';
  out.x = e.pos.x; out.z = e.pos.z;
  out.rot = plate && Number.isFinite(e.rot) ? e.rot : 0; // the other two are footprints along the world's axes
  out.hx = plate ? plate.halfWidth : box.hx;
  out.hz = plate ? plate.halfDepth : box.hz;
  return out;
}

const SIDE_SIGNS = [-1, 1];

/** Sweep the pilot's radius along its current velocity against the plate's actual planar faces. */
export function predictFoundryPlateContact(plate, pilot, horizonS) {
  const shape = plate?.data?.foundryPlate;
  const radius = pilot?.radius;
  if (!shape || !plate.pos || !pilot.pos || !pilot.vel || !(radius > 0) || !(horizonS > 0)) return null;
  const { halfWidth, halfDepth } = shape;
  const cos = Math.cos(plate.rot || 0);
  const sin = Math.sin(plate.rot || 0);
  const dx = pilot.pos.x - plate.pos.x;
  const dz = pilot.pos.z - plate.pos.z;
  const x = dx * cos + dz * sin;
  const z = -dx * sin + dz * cos;
  const vx = pilot.vel.x * cos + pilot.vel.z * sin;
  const vz = -pilot.vel.x * sin + pilot.vel.z * cos;
  if (Math.abs(x) > halfWidth + radius + Math.abs(vx) * horizonS
    || Math.abs(z) > halfDepth + radius + Math.abs(vz) * horizonS) return null;
  const gapX = Math.max(0, Math.abs(x) - halfWidth);
  const gapZ = Math.max(0, Math.abs(z) - halfDepth);
  const radiusSq = radius * radius;
  if (gapX * gapX + gapZ * gapZ <= radiusSq) return null;

  let time = Infinity;
  let normalX = 0;
  let normalZ = 0;
  for (const sign of SIDE_SIGNS) {
    if (sign * vx < 0) {
      const t = (sign * (halfWidth + radius) - x) / vx;
      if (t > 0 && t <= horizonS && t < time && Math.abs(z + vz * t) <= halfDepth) {
        time = t;
        normalX = sign;
        normalZ = 0;
      }
    }
    if (sign * vz < 0) {
      const t = (sign * (halfDepth + radius) - z) / vz;
      if (t > 0 && t <= horizonS && t < time && Math.abs(x + vx * t) <= halfWidth) {
        time = t;
        normalX = 0;
        normalZ = sign;
      }
    }
  }

  // The expanded corners are round: the bounding square would warn on a pass through empty air.
  const speedSq = vx * vx + vz * vz;
  for (const sx of SIDE_SIGNS) for (const sz of SIDE_SIGNS) {
    const rx = x - sx * halfWidth;
    const rz = z - sz * halfDepth;
    const approach = rx * vx + rz * vz;
    if (approach >= 0) continue;
    const disc = approach * approach - speedSq * (rx * rx + rz * rz - radiusSq);
    if (disc <= 0) continue;
    const t = (-approach - Math.sqrt(disc)) / speedSq;
    if (!(t > 0 && t <= horizonS && t < time)) continue;
    const cx = rx + vx * t;
    const cz = rz + vz * t;
    if (sx * cx < 0 || sz * cz < 0) continue;
    time = t;
    normalX = cx / radius;
    normalZ = cz / radius;
  }

  if (!Number.isFinite(time)) return null;
  return {
    timeToContactS: time,
    closingSpeed: -(vx * normalX + vz * normalZ),
    normal: { x: normalX * cos - normalZ * sin, z: normalX * sin + normalZ * cos },
  };
}
