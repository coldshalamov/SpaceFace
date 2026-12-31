// Reads the staged Foundry's two sheets of light ('Foundry inner wall spill', 'Foundry opening light') as the
// graphics card will: how much brighter the deck under a point gets. A sheet either adds its colour, scaled by its
// alpha, or adds its colour and multiplies what lies under it by its alpha.
import * as THREE from 'three';

/** The light of one vertex: 0 leaves the picture as it is, 1 doubles the deck, less than 0 is smoke. */
export function glowLevel(mesh, v) {
  const { color } = mesh.geometry.attributes;
  const own = Math.max(color.getX(v), color.getY(v), color.getZ(v));
  return mesh.material.blending === THREE.AdditiveBlending ? own * color.getW(v) : own + color.getW(v) - 1;
}

/** Every triangle that gives light: corners [x, y, z, level]. */
export function glowTriangles(mesh) {
  if (!mesh?.visible) return [];
  const { index, attributes: { position } } = mesh.geometry;
  const found = [];
  for (let i = 0; i < index.count; i += 3) {
    const corners = [0, 1, 2].map(k => index.getX(i + k))
      .map(v => [position.getX(v), position.getY(v), position.getZ(v), glowLevel(mesh, v)]);
    if (corners.some(corner => corner[3] !== 0)) found.push(corners);
  }
  return found;
}

/** The light at (x, z) out of the triangles that lie between the heights y0 and y1. */
export function glowAt(triangles, x, z, y0 = -30, y1 = -18) {
  let sum = 0;
  for (const [[ax, ay, az, a], [bx, by, bz, b], [cx, cy, cz, c]] of triangles) {
    if (Math.min(ay, by, cy) < y0 || Math.max(ay, by, cy) > y1) continue;
    const area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
    if (Math.abs(area) < 1e-6) continue;
    const v = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / area, w = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / area;
    if (v >= 0 && w >= 0 && v + w < 1) sum += a * (1 - v - w) + b * v + c * w;
  }
  return sum;
}

/** All the light a list of triangles gives: area times level. */
export function glowTotal(triangles) {
  const b = new THREE.Vector3(), c = new THREE.Vector3();
  return triangles.reduce((sum, [p, q, r]) => sum + (p[3] + q[3] + r[3]) / 6
    * b.set(q[0] - p[0], q[1] - p[1], q[2] - p[2]).cross(c.set(r[0] - p[0], r[1] - p[1], r[2] - p[2])).length(), 0);
}
