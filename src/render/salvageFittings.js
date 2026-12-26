// Mechanical details in the authored GLB frame, before the world fitting or
// arena merge. Both wrecks run down X. Reuse their original metal, paint and
// scorch surfaces so the fittings catch the same light and share the draw.
import * as THREE from 'three';

const TAU = 2 * Math.PI;
const tankParts = new WeakMap();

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

function tankStock() {
  const black = stock(), steel = stock(), edge = stock();
  // Recessed inspection port. The exposed silver lip is the forward limit
  // of the old flat cap. Keep the green paint between the two seal rings.
  lathe(steel, [[-8.39, 2.67], [-8.43, 3.42], [-8.22, 3.88], [-7.94, 4.04]], 24);
  lathe(black, [[-8.18, 2.43], [-8.39, 2.67], [-8.40, 2.91]], 24);
  lathe(edge, [[-8.44, 3.08], [-8.50, 3.18], [-8.50, 3.31], [-8.41, 3.41]], 24);
  lathe(black, [[-8.21, .04], [-8.21, 1.62], [-8.28, 1.75]], 12);
  lathe(edge, [[-8.26, 1.52], [-8.38, 1.64], [-8.38, 1.81], [-8.16, 1.94]], 12);
  for (let i = -2; i <= 2; i++) block(steel, -8.29, i * .49, 0, .12, .22, 2.83 - .25 * i * i);
  for (let i = 0; i < 8; i++) {
    const a = TAU * (i + .5) / 8;
    block(black, -8.39, 2.84, a, .20, 1.30, .43);
    block(edge, -8.45, 2.54, a, .10, .33, .28);
  }
  // Scored neck, straps with interrupted wear edges and two long tie rods.
  lathe(black, [[-6.99, 4.67], [-6.62, 4.86]], 24);
  for (const x of [-5.16, .98]) {
    lathe(steel, [[x - .39, 5.04], [x - .27, 5.41], [x + .31, 5.41], [x + .43, 5.04]], 24);
    for (let j = 0; j < 4; j++) {
      const a = j * TAU / 4;
      lathe(edge, [[x - .20, 5.46], [x - .04, 5.46]], 6, a + .12, TAU / 4 - .24);
      block(black, x, 5.39, a, 1.05, .38, .93);
      block(edge, x, 5.59, a, .43, .12, .66);
    }
  }
  for (let j = 0; j < 6; j++) {
    const a = (j + .5) * TAU / 6;
    block(steel, -2.08, 5.17, a, 5.68, .25, j % 3 ? .24 : .63);
    if (!(j % 3)) block(edge, -2.64, 5.32, a, 3.42, .09, .22);
  }
  block(black, -3.68, 5.24, 0, 1.89, .49, 1.82);
  block(edge, -3.68, 6.37, 0, 1.52, .18, 1.5);
  block(black, -3.68, 6.56, 0, .92, .27, .80);
  return { wk_scorch: black, gunmetal: steel, wk_torn: edge };
}

// Keep a single indexed, shareable geometry per original package lane. A
// released package takes its derived buffers with it. Never edit the leased
// source arrays, which are also used to restore detached package geometry.
function dressTankLane(mesh, part) {
  const source = mesh.geometry, attrs = source.attributes;
  const p = attrs.position, n = attrs.normal, uv = attrs.uv;
  const count = p.count, extra = part ? part.p.length / 3 : 0;
  const positions = new THREE.BufferAttribute(new Float32Array((count + extra) * 3), 3);
  const normals = new THREE.BufferAttribute(new Float32Array((count + extra) * 3), 3);
  const uvs = new THREE.BufferAttribute(new Float32Array((count + extra) * 2), 2);
  const local = mesh.matrixWorld.clone().invert(), v = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    v.fromBufferAttribute(p, i);
    if (!part) {
      // Draw the flat ceramic face inward a little to seat the port.
      v.applyMatrix4(mesh.matrixWorld);
      if (v.x < -5.65) v.x -= (v.x + 5.65) * .13;
      v.applyMatrix4(local);
    }
    positions.setXYZ(i, v.x, v.y, v.z);
    normals.setXYZ(i, n.getX(i), n.getY(i), n.getZ(i));
    uvs.setXY(i, uv.getX(i), uv.getY(i));
  }
  const normal = new THREE.Matrix3().getNormalMatrix(local);
  for (let i = 0; i < extra; i++) {
    // The cylinder is offset in the original model by the bent valve and torn end.
    v.fromArray(part.p, i * 3);
    v.y -= .68859; v.z += .0148;
    v.applyMatrix4(local);
    positions.setXYZ(count + i, v.x, v.y, v.z);
    v.fromArray(part.n, i * 3).applyNormalMatrix(normal);
    normals.setXYZ(count + i, v.x, v.y, v.z);
    uvs.setXY(count + i, part.uv[i * 2], part.uv[i * 2 + 1]);
  }
  const indices = new Uint16Array(source.index.count + (part?.idx.length || 0));
  indices.set(source.index.array);
  if (part) for (let i = 0; i < part.idx.length; i++) indices[source.index.count + i] = count + part.idx[i];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', positions).setAttribute('normal', normals).setAttribute('uv', uvs);
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.userData.spacefaceSharedAsset = true;
  tankParts.set(source, geometry);
  source.addEventListener('dispose', function retire() {
    source.removeEventListener('dispose', retire);
    tankParts.delete(source);
    geometry.dispose();
  });
  return geometry;
}

export function fitPressureTank(group) {
  const meshes = {};
  const prefix = 'Forge_massline_express_liner_';
  group.traverse(node => {
    const name = node.material?.name;
    if (node.isMesh && name?.startsWith(prefix)) meshes[name.slice(prefix.length)] = node;
  });
  const lanes = ['ceramic', 'wk_scorch', 'gunmetal', 'wk_torn'];
  for (const lane of lanes) {
    const g = meshes[lane]?.geometry;
    if (!g?.index || g.attributes.position.count > 10000 || !g.attributes.normal || !g.attributes.uv) return;
  }
  let parts;
  for (const lane of lanes) {
    const mesh = meshes[lane];
    let variant = tankParts.get(mesh.geometry);
    if (!variant) {
      if (!parts) {
        group.updateMatrixWorld(true);
        parts = tankStock();
      }
      variant = dressTankLane(mesh, parts[lane]);
    }
    mesh.geometry = variant;
  }
}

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
