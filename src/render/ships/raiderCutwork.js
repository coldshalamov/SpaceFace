// Reavers cut the Rig's missing salvage bins into a pair of long shears.
// Dimensions are in the released Rig's metre frame, +X towards the jaws.
// Each repair is folded into an existing primitive before LOD and instancing.
import * as THREE from 'three';
import { mergeCompatibleGeometries } from '../geometryMerge.js';

const TAR = 0x10121b, IRON = 0x1c202a, PLATE = 0x303542, BRIGHT = 0x858b91;
const OXIDE = 0x641521, CRIMSON = 0xb71621, CLOT = 0x370910, BONE = 0xe6d8b7;
const palette = new Map();
function pigment(hex) {
  if (!palette.has(hex)) palette.set(hex, new THREE.Color(hex));
  return palette.get(hex);
}

class Sheet {
  positions = [];
  colors = [];
  uv = [];
  index = [];
  constructor(lod, light) {
    this.lod = lod;
    this.light = light;
  }
  // Independent face normals keep the rolled edges sharp. Use the original
  // panel texture at one scale across cuts; lamps sample the lit palette cell.
  face(points, hex, triangles = null) {
    const offset = this.positions.length / 3;
    const c = pigment(hex);
    for (const [x, y, z] of points) {
      this.positions.push(x, y, z);
      this.colors.push(c.r, c.g, c.b);
      if (this.light) this.uv.push(0.125, 0.5);
      else this.uv.push(0.13 + x * 0.196 + y * 0.109, 0.39 + z * 0.218 - y * 0.175);
    }
    if (triangles) {
      for (const [i, j, k] of triangles) this.index.push(offset + i, offset + k, offset + j);
    } else {
      for (let i = 2; i < points.length; i++) this.index.push(offset, offset + i - 1, offset + i);
    }
  }
  // A flush stencil, or a thick cut plate with a separate freshly ground edge.
  plate(path, y, color, depth = 0, rim = BRIGHT) {
    const contour = path.map(([x, z]) => new THREE.Vector2(x, z));
    if (!THREE.ShapeUtils.isClockWise(contour)) contour.reverse();
    const tris = THREE.ShapeUtils.triangulateShape(contour, []);
    const p = contour.map(({ x, y: z }) => [x, typeof y === 'number' ? y : y(x, z), z]);
    this.face(p, color, tris);
    if (!depth) return;
    // At under a pixel thick the little cutters only need the two faces.
    if (this.lod === 2 && depth < 0.25) {
      this.face(p, IRON, tris.map(([a, b, c]) => [a, c, b]));
      return;
    }
    const edge = this.lod === 0 ? Math.min(depth * 0.32, 0.055) : 0;
    const cx = p.reduce((s, v) => s + v[0], 0) / p.length;
    const cz = p.reduce((s, v) => s + v[2], 0) / p.length;
    const outer = p.map(([x, h, z]) => {
      const scale = edge / Math.max(0.3, Math.hypot(x - cx, z - cz));
      return [x + (x - cx) * scale, h - edge, z + (z - cz) * scale];
    });
    const back = outer.map(([x, h, z]) => [x, h - depth + edge, z]);
    for (let i = 0; i < p.length; i++) {
      const j = (i + 1) % p.length;
      if (edge) this.face([p[i], outer[i], outer[j], p[j]], i % 3 ? rim : PLATE);
      this.face([outer[i], back[i], back[j], outer[j]], i % 2 ? TAR : IRON);
    }
    this.face(back, IRON, tris.map(([a, b, c]) => [a, c, b]));
  }
  // Retain the package ABI, including its signed normalized positions and
  // tangents. No new render key, scene child, texture or per-frame work.
  pack(matrix, attributes) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    g.setIndex(this.index);
    g.applyMatrix4(new THREE.Matrix4().fromArray(matrix).invert());
    g.computeVertexNormals();
    if (attributes.tangent) g.computeTangents();
    for (const [name, source] of Object.entries(attributes)) {
      const a = g.attributes[name];
      if (!a || a.itemSize !== source.itemSize) return null;
      if (a.array.constructor === source.array.constructor && a.normalized === source.normalized) continue;
      const packed = new THREE.BufferAttribute(new source.array.constructor(a.array.length), a.itemSize, source.normalized);
      packed.gpuType = source.gpuType;
      for (let i = 0; i < a.count; i++) {
        for (let j = 0; j < a.itemSize; j++) packed.setComponent(i, j, a.getComponent(i, j));
      }
      g.setAttribute(name, packed);
    }
    return g;
  }
}

function wing(sheet, sign) {
  // The leading spar climbs out of the rail. A low second blade leaves a
  // through-cut wedge of sky between the two even on the last flight tier.
  const port = sign < 0;
  const yz = (x, z) => 0.45 + (Math.abs(z) - 1) * (port ? 0.353 : 0.229);
  const blade = (p, y, c, h = 0, rim) =>
    sheet.plate(p.map(([x, z]) => [x, z * sign]), y, c, h, rim);
  const high = v => (x, z) => yz(x, z) + v;
  const d = port ? 0 : 0.686;
  blade([[0.28, 1.06], [-0.61, 2.67], [-2.57, 4.12 - d], [-4.55, 4.87 - d],
    [-6.64 + d, 5.09 - d], [-4.36, 4.07 - d], [-3.64, 3.38 - d],
    [-3.6, 3.69 - d], [-2.09, 1.03]], yz, port ? OXIDE : IRON, 0.255);
  blade([[-2.31, 1.05], [-3.64, 2.97], [-5.01, 3.81 - d], [-6.23, 3.94 - d],
    [-4.98, 3.13 - d], [-5.33, 3.13 - d], [-4.08, 1.06]],
  (x, z) => 0.36 - 0.13 * (Math.abs(z) - 1), port ? IRON : OXIDE, 0.212);
  blade([[-0.14, 1.61], [-0.68, 2.65], [-2.58, 4.073 - d], [-4.51, 4.82 - d],
    [-6.31 + d, 5.014 - d], [-4.21, 4.46 - d], [-2.74, 3.68 - d], [-1.28, 2.31]], high(0.014), port ? BONE : CRIMSON);
  if (sheet.lod > 1) return;
  blade([[0.11, 1.06], [-0.68, 2.34], [-1.43, 2.68], [-2.56, 2.87 - d],
    [-1.83, 1.16]], high(0.1), PLATE, 0.128, IRON);
  blade([[-0.75, 1.19], [-2.31, 2.66 - d], [-1.63, 1.2]], high(0.115), TAR);
  blade([[-1.81, 1.06], [-2.64, 1.92], [-4.85, 2.89], [-3.39, 1.79], [-3.4, 1.1]],
    (x, z) => 0.64 + 0.38 * (Math.abs(z) - 1), IRON, 0.223);
  if (sheet.lod) return;
  for (let i = 0; i < 3; i++) {
    const x = -1.15 - i * 0.341, z = 2.79 + i * 0.252 - d * 0.51;
    blade([[x, z], [x - 0.056, z + 0.107], [x - 0.56, z - 0.15]], high(0.041), TAR);
  }
  for (let i = 0; i < 4; i++) {
    const x = -2.74 - 0.28 * i;
    blade([[x, 1.17], [x - 0.135, 1.17], [x - 1.63, 2.52], [x - 0.481, 1.63]],
      (a, z) => 0.52 + 0.278 * i * (Math.abs(z) - 1), i === 2 ? OXIDE : PLATE, 0.095);
  }
  for (let i = 0; i < 18; i++) {
    const x = -1.75 - i * 0.157, z = 3.345 - 0.413 * (x + 1.75) - d;
    const w = 0.028 + 0.064 * Math.abs(Math.sin(i * 19));
    blade([[x, z], [x - w, z + 0.064], [x - w * 3.7, z - 0.071]],
      high(0.027 + i * 0.0005), i % 4 === 0 ? OXIDE : TAR);
  }
}

function cutters(sheet, s) {
  const plate = (p, y, c, h, edge) => sheet.plate(p.map(([x, z]) => [x, z * s]), y, c, h, edge);
  const large = s < 0;
  // Keep the original actuator and fork ends visible under the cutters.
  plate([[5.79, 1.18], [6.87, 1.72], [7.61, 2.63], [8.16, 2.93], [8.01, 2.54],
    [9.13, 2.09], [9.54, 1.28], [9.04, 1.59], [7.89, 1.67], [7.22, 1.79]],
  0.51, large ? CLOT : IRON, 0.275);
  plate([[7.74, 2.31], [8.74, 2.34], [9.55, 1.39], [9.43, 0.86],
    [large ? 8.66 : 9.06, 0.43], [9.11, 1.27], [8.57, 1.85]], 0.59, BONE, 0.22, PLATE);
  plate([[9.23, 1.81], [9.54, 1.37], [9.42, 0.86], [large ? 8.74 : 9.11, 0.51],
    [9.3, 1.13], [9.16, 1.04]], 0.606, CLOT);
  const teeth = sheet.lod === 2 ? 1 : large ? 3 : 2;
  for (let i = 0; i < teeth; i++) {
    const x = 7.01 + (large ? 0.517 : 0.778) * i;
    plate([[x, 1.84], [x + 0.47, 1.98], [x + 0.443, 1.39], [x - 0.086, 0.91 + 0.13 * i]],
      0.358, i === 0 ? PLATE : BONE, 0.141, TAR);
  }
  if (sheet.lod > 1) return;
  plate([[6.4, 1.71], [7.15, 2.57], [8.63, 2.27], [7.56, 1.88]], 0.707, IRON, 0.214);
  plate([[6.7, 1.91], [7.16, 2.5], [8.07, 2.34], [7.34, 2.28]], 0.722, CRIMSON);
  if (sheet.lod) return;
  // Stagger the retaining dogs and leave one torn out on starboard.
  for (let i = 0; i < (large ? 4 : 3); i++) {
    const x = 7.19 + 0.22 * i;
    plate([[x, 2.058], [x + 0.13, 2.096], [x + 0.38, 2.569], [x + 0.01, 2.371]],
      0.789 - 0.019 * i, i === 2 ? OXIDE : PLATE, 0.137);
    plate([[8.63 + i * 0.167, 1.98 - i * 0.17], [8.72 + i * 0.16, 1.98 - i * 0.174],
      [8.347 + i * 0.144, 1.97 - i * 0.099]], 0.62, i % 2 ? OXIDE : CLOT);
  }
  // Pulled along the hook, the dried stain breaks into finer drags and
  // flecks. Its deep claret stays unlit next to the red optical system.
  for (let i = 0; i < 20; i++) {
    const x = 8.55 + i * 0.042, z = 2.045 - 0.029 * i + 0.134 * Math.sin(i * 14);
    const w = i % 3 ? 0.021 : 0.055;
    plate([[x, z - w], [x + w, z], [x + 0.033, z + w], [x - 2.6 * w, z + 1.8 * w]],
      0.638 + i * 0.00055, i % 3 ? OXIDE : CLOT);
  }
}

function eclipse(sheet) {
  // A blackened service door welded across the open cargo truss. Leave
  // daylight at the front, as well as the cab, whip and winch exposed.
  sheet.plate([[0.28, -1.06], [0.61, -1.34], [2.7, -1.31], [3.57, -0.52],
    [3.4, 0.36], [2.92, 1.36], [0.83, 1.35], [0.38, 0.96]], 0.915, IRON, 0.367);
  sheet.plate([[0.41, -0.82], [2.69, -1.178], [3.39, -0.47], [2.78, 1.2],
    [1.06, 1.12], [0.49, 0.713]], 0.933, TAR);
  // Negative space bitten through the port flank of a chalk-white sun.
  const n = sheet.lod === 2 ? 10 : 22;
  const at = (i, r) => {
    const a = -0.946 + i * 5.24 / n;
    return [1.823 + Math.sin(a) * r, Math.cos(a) * r];
  };
  for (let i = 0; i < n; i++) {
    if (i === n - 3) continue;
    const r = j => 1.052 - 0.426 * Math.sin(Math.PI * j / n) - (j % 3 === 0 ? 0.093 : 0);
    sheet.plate([at(i, 1.098), at(i + 1, 1.098), at(i + 1, r(i + 1)), at(i, r(i))],
      0.947, i === 1 ? CRIMSON : BONE);
  }
  sheet.plate([[0.63, -1.01], [2.18, 0.107], [1.91, 0.076], [3.31, 0.55],
    [1.642, 0.268], [1.785, 0.183]], 0.965, CRIMSON);
  if (sheet.lod) return;
  // Dried splashes have a dark rim, a vermilion drag and scattered flecks.
  for (let i = 0; i < 25; i++) {
    const x = 1.11 + Math.sin(i * 37) * 0.427, z = -0.317 + Math.sin(i * 13.3) * 0.721;
    const h = i % 7 === 0 ? 0.133 : 0.016 + 0.014 * (i % 4);
    sheet.plate([[x, z - h], [x + h * 1.34, z - 0.04], [x + h, z + h],
      [x - 3.1 * h, z - 0.55 * h]], 0.97 + i * 0.00063, i % 4 ? CLOT : OXIDE);
  }
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) {
    const x = 0.81 + i * 0.334, z = s * 1.218;
    sheet.plate([[x, z], [x + 0.049, z - 0.035], [x + 0.106, z], [x + 0.048, z + 0.039]],
      0.942, BRIGHT, 0.027, TAR);
  }
}

function mask(sheet) {
  sheet.plate([[4.58, -0.85], [5.28, -1.31], [5.99, -1.24], [6.474, -0.43],
    [6.701, 0], [6.474, 0.43], [5.99, 1.24], [5.28, 1.31], [4.58, 0.85]],
  0.981, TAR, 0.385);
  for (const s of [-1, 1]) {
    sheet.plate([[4.24, 0.98 * s], [5.31, 1.39 * s], [5.849, 1.14 * s],
      [5.707, 0.111 * s], [5.278, 0.071 * s]], (x, z) => 1.23 + 0.266 * Math.abs(z), CLOT, 0.582);
    sheet.plate([[5.035, 1.18 * s], [5.313, 1.22 * s], [5.785, 0.962 * s],
      [5.69, 0.856 * s]], (x, z) => 1.253 + 0.266 * Math.abs(z), BONE);
    if (sheet.lod === 2) continue;
    // Remnants of the arc-welder's face cage. The starboard jaw has lost
    // two of its bars, so the longer eye catches first as it turns.
    for (let i = 0; i < (s < 0 ? 5 : 3); i++) {
      const u = 0.183 + i * 0.181;
      const z = s * u;
      const p = [[6.106, 0.94, z], [6.106, 0.94, z + s * 0.068],
        [5.69, 1.211 + u * 0.282, z + 0.141 * s], [5.69, 1.211 + u * 0.282, z + 0.069 * s]];
      sheet.face(s > 0 ? p.reverse() : p, i === 1 ? PLATE : TAR);
    }
    if (sheet.lod === 0) {
      for (let i = 0; i < 4; i++) {
        const z = (0.294 + 0.154 * i) * s;
        sheet.plate([[5.52, z], [5.579, z + s * 0.076], [5.032, z + s * 0.353]],
          (x, a) => 1.243 + 0.266 * Math.abs(a), i % 3 ? TAR : CLOT);
      }
    }
  }
}

function furnace(sheet) {
  // The palette-backed warm lamp lane stays emissive and keeps its original
  // UV format. This pitched slit is visible from the nose and from overhead.
  for (const s of [-1, 1]) {
    const p = [[6.06, 1.017, 0.032 * s], [6.033, 1.133, 1.02 * s],
      [5.799, 1.423, 1.142 * s], [5.689, 1.152, 0.031 * s]];
    sheet.face(s > 0 ? p.reverse() : p, CRIMSON);
  }
}

export function fitRaiderPlates(mesh, row, level, lamp) {
  // The middle tier flies at fight distance, where the flecks, scratches and bevelled cuts still
  // cover pixels: it wears the full set. Only the far tier drops them.
  const sheet = new Sheet(level === 2 ? 2 : 0, lamp);
  if (lamp) furnace(sheet);
  else {
    for (const s of [-1, 1]) { wing(sheet, s); cutters(sheet, s); }
    eclipse(sheet);
    mask(sheet);
  }
  const original = mesh.geometry;
  const patches = sheet.pack(row.matrix, original.attributes);
  const merged = patches && mergeCompatibleGeometries([original, patches]);
  if (!merged) return;
  if (lamp) mesh.material.emissive.setRGB(1, 0.054, 0.106);
  else {
    // Forge painted three factories into the shared ochre paint factor.
    // Regrade just this Rig in vertex colour, retaining the authored PBR.
    const paint = merged.attributes.color;
    const position = merged.attributes.position;
    for (let i = 0; i < original.attributes.position.count; i++) {
      const r = paint.getX(i);
      // The pilot leaves the face of the cab red. Its rear shell is tarred
      // steel, picked out by the original bone-white saw mark behind the glass.
      const nose = position.getX(i) * row.matrix[0] + row.matrix[12] > 3.53;
      const c = pigment(r > 0.95 ? IRON : r > 0.56 ? BONE : r > 0.05 ? (nose ? OXIDE : IRON) : TAR);
      paint.setXYZ(i, c.r, c.g, c.b);
    }
    mesh.material.color.setRGB(1, 1, 1);
  }
  mesh.geometry = merged;
}
