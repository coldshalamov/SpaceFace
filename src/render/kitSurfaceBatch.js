import * as THREE from 'three';

// Four corners per face, with XYZ selecting the high halves of the box.
const BOX = [0, 2, 3, 1, 4, 5, 7, 6, 0, 4, 6, 2, 1, 3, 7, 5, 0, 1, 5, 4, 2, 6, 7, 3];
const AXIS = [2, 2, 0, 0, 1, 1];

// Static place parts, authored in fractions of the dressing radius. The local
// grid keeps decimal plate dimensions exact in Float32. Mount at radius/units.
// Keep named index ranges for inspection without creating GL material groups.
export function createKitSurfaceBatch({ units = 7500, painted = true } = {}) {
  const positions = [], normals = [], colors = [], indices = [], parts = [];
  const ink = new THREE.Color(), p = new THREE.Vector3(), n = new THREE.Vector3();
  const ab = new THREE.Vector3(), ac = new THREE.Vector3(), normalMatrix = new THREE.Matrix3();
  const read = (v, a) => a.isVector3 ? v.copy(a) : v.fromArray(a);
  const channel = value => Math.round(255 * Math.min(1, Math.max(0, value)));
  let lastHex;
  function write(x, y, z, nx, ny, nz, hex = 0xffffff, gain = 1) {
    const i = positions.length / 3;
    positions.push(x * units, y * units, z * units);
    normals.push(Math.round(nx * 127), Math.round(ny * 127), Math.round(nz * 127));
    if (painted) {
      if (!hex.isColor && hex !== lastHex) {
        ink.set(hex);
        lastHex = hex;
      }
      const c = hex.isColor ? hex : ink;
      colors.push(channel(c.r * gain), channel(c.g * gain), channel(c.b * gain));
    }
    return i;
  }
  function vertex(point, normal, hex, gain) {
    const pos = point.isVector3 ? point : p.fromArray(point);
    const dir = normal.isVector3 ? normal : n.fromArray(normal);
    return write(pos.x, pos.y, pos.z, dir.x, dir.y, dir.z, hex, gain);
  }
  function triangle(a, b, c) { indices.push(a, b, c); }
  function quad(a, b, c, d) { indices.push(a, b, c, a, c, d); }
  function face(points, hex, gain = 1) {
    const start = positions.length / 3;
    read(p, points[0]);
    read(ab, points[1]).sub(p);
    read(ac, points[2]).sub(p);
    n.crossVectors(ab, ac).normalize();
    const shaded = Array.isArray(gain);
    for (let i = 0; i < points.length; i++) {
      vertex(points[i], n, hex, shaded ? gain[i] : gain);
      if (i >= 2) triangle(start, start + i - 1, start + i);
    }
  }
  function box(center, size, hex, gain = 1) {
    read(p, center);
    read(n, size).multiplyScalar(.5);
    const shaded = Array.isArray(gain);
    for (let i = 0; i < 6; i++) {
      const side = AXIS[i], sign = i & 1 ? 1 : -1, start = positions.length / 3;
      for (let j = 0; j < 4; j++) {
        const k = BOX[i * 4 + j];
        write(p.x + (k & 1 ? n.x : -n.x), p.y + (k & 2 ? n.y : -n.y), p.z + (k & 4 ? n.z : -n.z),
          side === 0 ? sign : 0, side === 1 ? sign : 0, side === 2 ? sign : 0, hex, shaded ? gain[j] : gain);
      }
      quad(start, start + 1, start + 2, start + 3);
    }
  }
  function copy(mesh, hex = mesh.material.color, gain = 1) {
    const { attributes, index } = mesh.geometry;
    const start = positions.length / 3;
    normalMatrix.getNormalMatrix(mesh.matrix);
    for (let i = 0; i < attributes.position.count; i++) {
      p.fromBufferAttribute(attributes.position, i).applyMatrix4(mesh.matrix);
      n.fromBufferAttribute(attributes.normal, i).applyNormalMatrix(normalMatrix);
      vertex(p, n, hex, gain);
    }
    for (let i = 0; i < (index?.count ?? attributes.position.count); i++) {
      indices.push(start + (index ? index.getX(i) : i));
    }
  }
  function closePart() {
    const last = parts[parts.length - 1];
    if (last) last.count = indices.length - last.start;
  }
  function part(name) {
    closePart();
    parts.push({ name, start: indices.length, count: 0 });
  }
  function finish() {
    closePart();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Int8BufferAttribute(normals, 3, true));
    if (painted) geo.setAttribute('color', new THREE.Uint8BufferAttribute(colors, 3, true));
    geo.setIndex(indices);
    geo.userData = { spacefaceSharedAsset: true, units, parts };
    // One scan for the box, then measure the exact radius from packed
    // coordinates. The generic sphere path would compute the same box again.
    geo.computeBoundingBox();
    const xyz = geo.attributes.position.array, center = geo.boundingBox.getCenter(p);
    let r2 = 0;
    for (let i = 0; i < xyz.length; i += 3) {
      const x = xyz[i] - center.x, y = xyz[i + 1] - center.y, z = xyz[i + 2] - center.z;
      r2 = Math.max(r2, x * x + y * y + z * z);
    }
    geo.boundingSphere = new THREE.Sphere(center.clone(), Math.sqrt(r2));
    return geo;
  }
  return { vertex, triangle, quad, face, box, copy, part, finish };
}
