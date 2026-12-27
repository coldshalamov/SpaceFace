import * as THREE from 'three';
import { custodyMark } from './custodyMark.js';
import { cloneMaterialPreservingShaderHooks } from './materialClone.js';

// The crew habitat has its own windows, solar wings, feet and nav light. Only
// its ivory pressure skin changes. Reuse one shell across all place instances.
const shells = new WeakMap();
const finishes = new WeakMap();
const SIZE = 128;
let cladding;

// Axial position, radius, distance in texels from the end, axial normal.
// The hatch face steps back into the knuckle, then the rolled retaining hoop
// seats the end on the barrel just outside the last pair of cabin windows.
const end = [
  [5.889, 0, 0.5, 1], [5.889, .87, 7, 1], [5.72, 1.12, 9, .84],
  [5.25, 1.78, 16, .70], [4.43, 2.28, 24, .38], [3.91, 2.36, 28, .15],
  [3.77, 2.50, 30, .38], [3.50, 2.50, 33, 0],
];

function pressureShell(source) {
  if (shells.has(source)) return shells.get(source);
  // The original package uses a complete sphere at each end, half buried in
  // the barrel. A continuous meridian gives us the hatch rims for fewer faces.
  const profile = [
    ...end.map(([x, r, u, n]) => [-x, r, u, -n]),
    ...end.map(([x, r, u, n]) => [x, r, SIZE - u, n]).reverse(),
  ];
  const sides = 16, count = profile.length * (sides + 1);
  const p = new THREE.Int16BufferAttribute(count * 3, 3, true);
  const n = new THREE.Int8BufferAttribute(count * 3, 3, true);
  const uv = new THREE.Float32BufferAttribute(count * 2, 2);
  const indices = [];
  if (!source.boundingBox) source.computeBoundingBox();
  const size = source.boundingBox.getSize(new THREE.Vector3());
  const center = source.boundingBox.getCenter(new THREE.Vector3());
  for (let i = 0; i < profile.length; i++) {
    const [x, r, u, nx] = profile[i], radial = Math.sqrt(1 - nx * nx);
    for (let j = 0; j <= sides; j++) {
      const a = Math.PI * (2 * j / sides - 1), c = Math.cos(a), s = Math.sin(a);
      const v = i * (sides + 1) + j, next = v + sides + 1;
      p.setXYZ(v, center.x + x * size.x / 11.778, center.y + r * c * size.y / 5, center.z + r * s * size.z / 5);
      n.setXYZ(v, nx, radial * c, radial * s);
      uv.setXY(v, u / SIZE, j / sides);
      if (i + 1 === profile.length || j === sides) continue;
      if (r) indices.push(v, v + 1, next);
      if (profile[i + 1][1]) indices.push(next, v + 1, next + 1);
    }
  }
  const geo = new THREE.BufferGeometry().setIndex(indices);
  geo.setAttribute('position', p).setAttribute('normal', n).setAttribute('uv', uv);
  geo.computeBoundingBox();
  geo.userData.spacefaceSharedAsset = true;
  geo.userData.spacefaceBatchKey = source.userData.spacefaceBatchKey + '|crew-pressure-shell';
  shells.set(source, geo);
  source.addEventListener('dispose', function retire() {
    source.removeEventListener('dispose', retire);
    shells.delete(source);
    geo.dispose();
  });
  return geo;
}

function skinMap(data, role) {
  const map = new THREE.DataTexture(data, SIZE, SIZE);
  map.name = 'SF_CrewHabitat_' + role;
  if (role === 'Paint') map.colorSpace = THREE.SRGBColorSpace;
  map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}

function paintCladding() {
  const pixels = SIZE * SIZE;
  const joint = 0x1a2731, iron = 0x475761, rim = 0xb6c2c0, bone = 0xe1dbcd, amber = 0xf4a13d;
  const hue = new Uint32Array(pixels).fill(iron);
  const relief = new Uint8Array(pixels).fill(12);
  function strip(x, y, w, h, color, z) {
    for (let i = y; i < y + h; i++) {
      const start = ((i + SIZE) % SIZE) * SIZE + x;
      hue.fill(color, start, start + w);
      relief.fill(z, start, start + w);
    }
  }
  // Split ceramic covers, blistered hoop paint and a dark, dogged circular
  // hatch on each dome. The angular seam sits underneath the service spine.
  for (const side of [-1, 1]) {
    const band = (x, y, w, h, color, z) => strip(side < 0 ? x : SIZE - x - w, y, w, h, color, z);
    band(0, 0, 9, SIZE, joint, 6);
    band(1, 0, 4, SIZE, iron, 11);
    band(6, 0, 2, SIZE, rim, 18);
    band(9, 0, 2, SIZE, side < 0 ? amber : rim, 17);
    band(25, 0, 10, SIZE, joint, 7);
    band(27, 0, 1, SIZE, rim, 16);
    band(29, 0, 4, SIZE, iron, 21);
    band(29, 0, 1, SIZE, rim, 23);
    for (let i = 0; i < SIZE; i += 16) {
      band(4, i + 3, 5, 4, iron, 22);
      band(7, i + 4, 2, 2, bone, 24);
      band(12, i + 1, 13, 15, i === 48 && side < 0 ? 0x899895 : bone, 17);
      band(15, i + 2, 7, 1, rim, 19);
      band(27, i + 5, 8, 5, iron, 21);
      band(28, i + 6, 6, 2, i % 32 ? rim : amber, 23);
    }
  }
  // A slightly mismatched replacement panel and one ochre rescue stripe.
  for (let i = 0; i < SIZE; i += 32) {
    strip(35, i, 58, 30, bone, 17);
    strip(37, i + 1, 2, 28, rim, 18);
    strip(52, i, 1, 30, iron, 12);
    strip(77, i, 1, 30, iron, 12);
    strip(79, i, 4, 30, amber, 17);
    for (const x of [40, 49, 55, 74, 85, 90]) strip(x, i + 3, 1, 2, iron, 13);
  }
  // Two tenants have made homes of the old cells. The barrel can be fitted
  // either way up. Register the five cabin recesses with the same lights on
  // either roll, with the opposite row serving as the unused window blanks.
  for (const y of [0, 64]) {
    const patched = y === 0;
    const panel = patched ? 0x23494f : bone;
    const frame = patched ? 0x80928b : rim;
    strip(35, y - 15, 28, 30, joint, 12);
    strip(36, y - 14, 26, 28, frame, 18);
    strip(37, y - 13, 24, 26, panel, 17);
    custodyMark((x, row, w, h, color) => strip(37 + x, y - 12 + row, w, h, color, 17),
      true, patched ? bone : joint, patched ? amber : 0xc54924, panel);
    // The second berth has a repaired corner, including one replaced fastener.
    if (patched) {
      strip(35, y + 9, 7, 4, iron, 20);
      strip(36, y + 10, 2, 2, rim, 22);
      strip(39, y + 10, 2, 2, amber, 22);
    }
    strip(64, y - 14, 9, 28, patched ? 0x9aafa9 : bone, 17);
    strip(73, y - 11, 17, 22, rim, 19);
    strip(74, y - 10, 15, 20, joint, 7);
    for (let j = 76; j < 88; j += 3) strip(j, y - 8, 1, 16, iron, 13);
    strip(33, y + 23, 62, 11, joint, 8);
    strip(33, y + 34, 62, 1, rim, 19);
    for (let i = 0; i < 5; i++) strip(34 + 13 * i, y + 24, 8, 9, iron, 13);
  }

  const paint = new Uint8Array(pixels * 4), normal = new Uint8Array(pixels * 4);
  const surface = new Uint8Array(pixels * 4);
  let seed = 5407;
  for (let i = 0; i < pixels; i++) {
    const x = i % SIZE, j = i * 4, h = relief[i], color = hue[i];
    const dx = relief[x ? i - 1 : i] - relief[x + 1 < SIZE ? i + 1 : i];
    const dy = relief[(i + pixels - SIZE) % pixels] - relief[(i + SIZE) % pixels];
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const wear = (seed >>> 28) - 8 + Math.min(16, Math.max(-21, -dx - dy));
    const slope = 127 / Math.sqrt(dx * dx + dy * dy + 144);
    for (let c = 0; c < 3; c++) {
      paint[j + c] = Math.min(255, Math.max(0, ((color >> (16 - 8 * c)) & 255) + wear));
    }
    normal[j] = 128 + dx * slope;
    normal[j + 1] = 128 + dy * slope;
    normal[j + 2] = 128 + 12 * slope;
    surface[j] = h < 10 ? 175 : 255;
    surface[j + 1] = h >= 19 ? 105 : 177 + (seed >>> 28);
    surface[j + 2] = color === iron || color === rim ? 204 : 32;
    paint[j + 3] = normal[j + 3] = surface[j + 3] = 255;
  }
  return { map: skinMap(paint, 'Paint'), normal: skinMap(normal, 'Relief'), orm: skinMap(surface, 'ORM') };
}

function crewFinish(base) {
  if (finishes.has(base)) return finishes.get(base);
  cladding ??= paintCladding();
  const mat = cloneMaterialPreservingShaderHooks(base);
  mat.userData.spacefaceBatchKey += '|crew-pressure-shell';
  mat.map = cladding.map;
  if (mat.normalMap) mat.normalMap = cladding.normal;
  if (mat.aoMap) mat.aoMap = cladding.orm;
  if (mat.roughnessMap) { mat.roughnessMap = cladding.orm; mat.roughness = 1; }
  if (mat.metalnessMap) { mat.metalnessMap = cladding.orm; mat.metalness = .8; }
  mat.color.setHex(0xd9d8d3);
  finishes.set(base, mat);
  return mat;
}

export function fitCrewHabitat(root, entity) {
  const berth = String(entity?.data?.lanternWardSceneryId ?? entity?.id ?? '');
  const inverted = berth.charCodeAt(berth.length - 1) & 1;
  let shell, lamp;
  root.traverse(mesh => {
    if (!mesh.isMesh) return;
    const mat = mesh.material;
    const name = mat?.userData?.spacefaceAuthoredMaterialName;
    if (name === 'esk_light_nav_green') lamp = mesh;
    if (name !== 'esk_paint_civic_bone' || !mat.map || mat.map === cladding?.map) return;
    mesh.geometry = pressureShell(mesh.geometry);
    mesh.material = crewFinish(mat);
    shell = mesh;
    // The meshopt collar frame is slightly off centre. Roll just its
    // symmetric ceramic insert, leaving the windows and solar mast fixed.
    if (inverted) {
      const { min, max } = mesh.geometry.boundingBox;
      mesh.rotation.x = Math.PI;
      mesh.position.y += min.y + max.y;
      mesh.position.z += min.z + max.z;
      mesh.updateMatrix();
    }
  });
  // The green dome shared the old, smaller barrel's seat, buried a metre
  // inside the hoop. Sink its lower third in the new rib, in collar space.
  if (lamp && shell && lamp.parent === shell.parent) {
    if (!lamp.geometry.boundingBox) lamp.geometry.computeBoundingBox();
    const { min, max } = lamp.geometry.boundingBox;
    lamp.position.y = shell.geometry.boundingBox.max.y - min.y - (max.y - min.y) / 3;
    lamp.updateMatrix();
  }
}
