// Cryo freighter fittings in the original mesh frame. Reuse the ship's
// metal and paint so the fittings follow its light and share its draw.
import * as THREE from 'three';

const TAU = 2 * Math.PI;

// A station is [distance along the hull, radius]. Split the normals at
// changes in profile, keep the rolled faces smooth around the circumference.
function lathe(part, stations, segments, from = 0, sweep = TAU) {
  for (let i = 1; i < stations.length; i++) {
    const [x0, r0] = stations[i - 1], [x1, r1] = stations[i];
    const length = Math.hypot(x1 - x0, r1 - r0);
    const nx = (r0 - r1) / length, nr = (x1 - x0) / length;
    for (let k = 0; k <= segments; k++) {
      const a = from + sweep * k / segments, c = Math.cos(a), s = Math.sin(a);
      const j = part.p.length / 3;
      part.p.push(x0, r0 * c, r0 * s, x1, r1 * c, r1 * s);
      part.n.push(nx, nr * c, nr * s, nx, nr * c, nr * s);
      part.uv.push(x0 * .21, a * .88, (x0 + length) * .21, a * .88);
      if (k < segments) part.idx.push(j, j + 2, j + 1, j + 1, j + 2, j + 3);
    }
  }
}

// Axial ribs, radial dogs and the valve saddle use the same rolled stock.
function block(part, x, radius, angle, length, height, width) {
  const c = Math.cos(angle), s = Math.sin(angle);
  const unit = part.stock ||= new THREE.BoxGeometry();
  const { position: p, normal: n, uv } = unit.attributes;
  const offset = part.p.length / 3;
  for (let i = 0; i < p.count; i++) {
    const r = radius + p.getY(i) * height, z = p.getZ(i) * width;
    part.p.push(x + p.getX(i) * length, r * c - z * s, r * s + z * c);
    part.n.push(n.getX(i), n.getY(i) * c - n.getZ(i) * s, n.getY(i) * s + n.getZ(i) * c);
    part.uv.push(uv.getX(i) * .22, uv.getY(i) * .35);
  }
  for (const index of unit.index.array) part.idx.push(offset + index);
}

function stock() { return { p: [], n: [], uv: [], idx: [] }; }

// Cryo repeats the freighter around the whole rim. Keep just the features
// that break up its smooth bow at a distance. These 204 triangles go into
// the two existing static material batches using the already fitted poses.
export function addCryoHulkFittings(model, poses, chunks, own) {
  const metal = model.children.find(m => m.material?.name === 'Material_BrushedMetal');
  const recess = model.children.find(m => m.material?.name === 'Material_MechanicalDark');
  if (!metal || !recess || !poses.length) return;
  const pale = stock(), dark = stock();
  lathe(dark, [[-26.7, 4.04], [-24.9, 4.60]], 14);
  lathe(dark, [[-17.9, 5.84], [-15.2, 5.84]], 14);
  lathe(pale, [[-17.6, 5.93], [-16.98, 5.93]], 14);
  // Rail ends disappear at the torn frame. The black openings sit below
  // the surviving strip of gutter metal on each shoulder of the cabin.
  for (const side of [-1, 1]) {
    block(pale, -14, 5.65, side * .91, 13.2, .76, .96);
    block(dark, -11.8, 5.54, side * 1.26, 7.7, .52, 1.95);
    block(pale, -12.5, 5.87, side * 1.26, .56, .55, 2.05);
    block(dark, 13.4, 5.30, side * .84, 7.4, .88, 1.45);
  }
  block(dark, -10.3, 5.69, 0, 7.5, 1.6, 2.1);
  block(pale, -11.6, 6.55, 0, 4.5, .38, 2.26);
  for (const [part, mesh] of [[pale, metal], [dark, recess]]) {
    const geometry = own(new THREE.BufferGeometry());
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(part.p, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(part.n, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(part.uv, 2));
    geometry.setIndex(part.idx);
    if (mesh.geometry.hasAttribute('tangent')) geometry.computeTangents();
    for (const matrix of poses) chunks.push({ name: model.name, geometry, material: mesh.material, matrix });
  }
}
