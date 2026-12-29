import { PASSAGE_STONE_HULLS } from '../../data/passageStoneHulls.js';

// Passage monoliths meet pilots at any altitude. Keep the map silhouette
// for planar tools, but fit native contact and fire to the same 3D facets.
// No hull or planes are built for unvisited places.
export function stoneCollider(R, row) {
  const { placeId, passageStoneScale: scale } = row.data;
  const { xyz } = PASSAGE_STONE_HULLS[placeId];
  return R.ColliderDesc.convexHull(Float32Array.from(xyz, v => v * scale / 1000));
}

// Local unit normals and signed supports. Three shared meshes, no per-bolt
// or per-instance geometry. Faces point out, so the interior is n·p <= d.
const planes = new WeakMap();
export function stonePlanes(mesh) {
  let out = planes.get(mesh);
  if (out) return out;
  const { xyz: v, tris } = mesh;
  out = new Float64Array(tris.length / 3 * 4);
  for (let j = 0, i = 0; i < tris.length; i += 3) {
    const a = tris[i] * 3, b = tris[i + 1] * 3, c = tris[i + 2] * 3;
    const ux = v[b] - v[a], uy = v[b+1] - v[a+1], uz = v[b+2] - v[a+2];
    const vx = v[c] - v[a], vy = v[c+1] - v[a+1], vz = v[c+2] - v[a+2];
    const x = uy*vz - uz*vy, y = uz*vx - ux*vz, z = ux*vy - uy*vx;
    const len = Math.hypot(x, y, z);
    out[j++] = x / len;
    out[j++] = y / len;
    out[j++] = z / len;
    out[j++] = (x*v[a] + y*v[a+1] + z*v[a+2]) / (1000 * len);
  }
  planes.set(mesh, out);
  return out;
}

export function stoneSweep(hit, row, start, dx, dy, dz, radius) {
  const { placeId, passageStoneScale: scale } = row.data;
  const faces = stonePlanes(PASSAGE_STONE_HULLS[placeId]);
  const c = Math.cos(row.rot), s = Math.sin(row.rot);
  const ox = start.x - row.pos.x, oz = start.z - row.pos.z;
  const x = ox*c + oz*s, y = (start.y || 0) - (row.pos.y || 0), z = oz*c - ox*s;
  const vx = dx*c + dz*s, vz = dz*c - dx*s;
  let lo = 0, hi = 1, face = 0, nearest = -Infinity;
  for (let i = 0; i < faces.length; i += 4) {
    const nx = faces[i], ny = faces[i+1], nz = faces[i+2];
    const dist = nx*x + ny*y + nz*z - faces[i+3] * scale - radius;
    const slope = nx*vx + ny*dy + nz*vz;
    if (dist > 0) {
      if (slope >= 0) return false;
      const enter = -dist / slope;
      if (enter > lo) { lo = enter; face = i; }
    } else {
      if (!lo && dist > nearest) { nearest = dist; face = i; }
      if (slope > 0) hi = Math.min(hi, -dist / slope);
    }
    if (lo > hi) return false;
  }
  hit.t = lo;
  hit.nx = faces[face]*c - faces[face+2]*s;
  hit.ny = faces[face+1];
  hit.nz = faces[face+2]*c + faces[face]*s;
  return true;
}
