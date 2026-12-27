// A tool is private to a single Ward batch. Repeated bolts and panels use the
// same untransformed die. Only the finished material runs become GPU resources.
import * as THREE from 'three';

export function wardStamping() {
  const dies = new Map(), bins = new Map();
  function die(key, make) {
    let g = dies.get(key);
    if (!g) dies.set(key, g = make());
    return g;
  }
  function take(finish, g, matrix) {
    let bin = bins.get(finish);
    if (!bin) bins.set(finish, bin = { count: 0, vertices: 0, parts: [] });
    bin.parts.push({ g, matrix: matrix.elements.slice() });
    bin.count += g.index?.count ?? g.attributes.position.count;
    bin.vertices += g.attributes.position.count;
  }
  return { die, take, bins };
}

// Preserve the die's vertex sharing on rings and cylinders. A mixed run
// references the flat plates in their original order, keeping hard edges
// and UV seams. A handful of bolts on a large flat run wouldn't save
// enough vertex data to pay for indexing every face in that run. Count
// just the 8 floats stamped here, before the extra hull position copy.
export function stampWardBatch({ count, vertices: unique, parts }) {
  const Index = unique <= 65535 ? Uint16Array : Uint32Array;
  const saved = (count - unique) * 8 * Float32Array.BYTES_PER_ELEMENT;
  const index = saved > count * Index.BYTES_PER_ELEMENT ? new Index(count) : null;
  const vertices = index ? unique : count;
  const position = new Float32Array(3 * vertices);
  const normal = new Float32Array(3 * vertices);
  const uv = new Float32Array(2 * vertices);
  let dst = 0, tex = 0, cursor = 0;
  for (const { g, matrix: m } of parts) {
    const src = g.attributes;
    const p = src.position.array, n = src.normal.array, t = src.uv.array;
    const elements = g.index?.array;
    const length = elements?.length ?? src.position.count;
    if (index) {
      const base = dst / 3;
      for (let j = 0; j < length; ++j) index[cursor++] = base + (elements ? elements[j] : j);
    }
    const size = index ? src.position.count : length;
    for (let j = 0; j < size; ++j) {
      const v = !index && elements ? elements[j] : j;
      const k = v * 3;
      const x = p[k], y = p[k + 1], z = p[k + 2];
      position[dst] = m[0] * x + m[4] * y + m[8] * z + m[12];
      position[dst + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
      position[dst + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
      const nx = n[k], ny = n[k + 1], nz = n[k + 2];
      const a = m[0] * nx + m[4] * ny + m[8] * nz;
      const b = m[1] * nx + m[5] * ny + m[9] * nz;
      const c = m[2] * nx + m[6] * ny + m[10] * nz;
      const scale = 1 / (Math.sqrt(a * a + b * b + c * c) || 1);
      normal[dst++] = a * scale;
      normal[dst++] = b * scale;
      normal[dst++] = c * scale;
      uv[tex++] = t[v * 2];
      uv[tex++] = t[v * 2 + 1];
    }
  }
  const geometry = new THREE.BufferGeometry();
  if (index) geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geometry;
}

// The eight chamfer cuts are the same on every plate. Two identical lids,
// two bevels and eight straight walls can be stamped without a shape parser,
// triangulation, or separate passes to rotate and translate 180 vertices.
const CAP = [0, 7, 6, 2, 1, 0, 4, 3, 2, 6, 5, 4, 2, 0, 6, 6, 4, 2];
function octagon(x, z, a, b) {
  return [-x, -b, -a, -z, a, -z, x, -b, x, b, a, z, -a, z, -x, b];
}

// Intersect the offset edges in contour order. Retaining the original
// direction of the cut matters on 45 degree corners, where the old
// extrusion picks the UV axis from the longer projected edge.
function bevelRim(loop, r) {
  const rim = [];
  for (let i = 0; i < 16; i += 2) {
    const prev = (i + 2) % 16, next = (i + 14) % 16;
    const x = loop[i], z = loop[i + 1];
    const dx = x - loop[prev], dz = z - loop[prev + 1];
    const ex = loop[next] - x, ez = loop[next + 1] - z;
    const left = Math.sqrt(dx * dx + dz * dz), right = Math.sqrt(ex * ex + ez * ez);
    const ax = loop[prev] - dz / left, az = loop[prev + 1] + dx / left;
    const bx = loop[next] - ez / right, bz = loop[next + 1] + ex / right;
    const t = ((bx - ax) * ez - (bz - az) * ex) / (dx * ez - dz * ex);
    rim.push(x + (ax + dx * t - x) * r, z + (az + dz * t - z) * r);
  }
  return rim;
}

export function plate(length, height, width, bevel = 0.16) {
  const r = Math.min(bevel, height * 0.24, width * 0.15, length * 0.15);
  const x = length / 2 - r, z = width / 2 - r;
  const inset = octagon(x, z, x - r, z - r);
  const rim = bevelRim(inset, r);
  const deep = height - 2 * r;
  const levels = [-r, 0, deep, deep + r];
  const pos = new Float32Array(180 * 3);
  const uv = new Float32Array(180 * 2);
  let i = 0, j = 0;
  function point(side, level, axis) {
    const contour = level === 0 || level === 3 ? inset : rim;
    const u = contour[side * 2], v = contour[side * 2 + 1];
    pos[i++] = u;
    pos[i++] = levels[level];
    pos[i++] = -v;
    uv[j++] = axis === 1 ? v : u;
    uv[j++] = axis === undefined ? v : 1 - levels[level];
  }
  for (const vertex of CAP) point(vertex, 0);
  for (let k = 0; k < CAP.length; k += 3) {
    point(CAP[k + 2], 3); point(CAP[k + 1], 3); point(CAP[k], 3);
  }
  for (let a = 0; a < 8; ++a) {
    const b = (a + 1) % 8;
    for (let layer = 0; layer < 3; ++layer) {
      const c = layer ? rim : inset;
      const axis = Math.abs(c[a * 2 + 1] - c[b * 2 + 1]) < Math.abs(c[a * 2] - c[b * 2]) ? 0 : 1;
      point(a, layer, axis); point(b, layer, axis); point(a, layer + 1, axis);
      point(b, layer, axis); point(b, layer + 1, axis); point(a, layer + 1, axis);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  for (let k = 1; k < pos.length; k += 3) pos[k] -= deep / 2;
  return g;
}
