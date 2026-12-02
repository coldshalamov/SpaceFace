// Measure authored place GLBs for the zero-g space-arena setpiece catalog.
//
// Reads only the GLB JSON chunk (accessor min/max), walks the node hierarchy, and reports the
// exact world-space bounds of the LOD1_* subtree (`assetLoader` presents authored LOD1 bodies;
// `stageDeckUtils.loadArenaAuthoredProps` mounts that level). Pure read; prints JSON.
//
// Usage: node scripts/measure-space-setpieces.mjs [id ...]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const SOURCES = [
  'assets/ships/parts/places',
  'assets/ships/release/parts/places',
];

export const REQUESTED = [
  'place_ceres_second_measure_keel',
  'place_ceres_second_measure_long_plate',
  'place_ceres_second_measure_crossbeam',
  'place_sedna_ringworld_arc',
  'place_phoebe_shard_sphere',
  'place_gate_jump_ring',
  'place_interdiction_buoy',
  'place_sensor_mast',
  'place_radiator_bank',
  'place_landmark_wreck_cathedral',
  'place_aftermath_wreck_liner_bow_authored_down',
  'place_dead_hulk',
  'place_io_reach_wreck',
  'place_quiessence_freighter_c',
  'place_rock_ice_monolith',
  'place_drill_platform_cold',
  'place_anvil_condensate_pod',
  'place_slurry_tank',
  'place_worklight_tower',
];

function identity() {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

function mul(a, b) {
  const out = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += a[k * 4 + r] * b[c * 4 + k];
      out[c * 4 + r] = sum;
    }
  }
  return out;
}

function trs(node) {
  if (Array.isArray(node.matrix) && node.matrix.length === 16) return node.matrix.slice();
  const t = node.translation || [0, 0, 0];
  const q = node.rotation || [0, 0, 0, 1];
  const s = node.scale || [1, 1, 1];
  const [x, y, z, w] = q;
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2;
  const yy = y * y2, yz = y * z2, zz = z * z2;
  const wx = w * x2, wy = w * y2, wz = w * z2;
  return [
    (1 - (yy + zz)) * s[0], (xy + wz) * s[0], (xz - wy) * s[0], 0,
    (xy - wz) * s[1], (1 - (xx + zz)) * s[1], (yz + wx) * s[1], 0,
    (xz + wy) * s[2], (yz - wx) * s[2], (1 - (xx + yy)) * s[2], 0,
    t[0], t[1], t[2], 1,
  ];
}

function apply(m, v) {
  return [
    m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12],
    m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13],
    m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14],
  ];
}

function readGlb(path) {
  const bytes = readFileSync(path);
  if (bytes.toString('utf8', 0, 4) !== 'glTF') throw new Error('not a GLB');
  const jsonLength = bytes.readUInt32LE(12);
  if (bytes.readUInt32LE(16) !== 0x4e4f534a) throw new Error('first chunk is not JSON');
  return JSON.parse(bytes.toString('utf8', 20, 20 + jsonLength));
}

function normalizedComponent(accessor, value) {
  if (!accessor?.normalized) return value;
  switch (accessor.componentType) {
    case 5120: return value / 127;   // int8
    case 5121: return value / 255;   // uint8
    case 5122: return value / 32767; // int16
    case 5123: return value / 65535; // uint16
    default: return value;
  }
}

function boundsFor(gltf, lodPrefix = 'LOD1_') {
  const nodes = gltf.nodes || [];
  const meshes = gltf.meshes || [];
  const accessors = gltf.accessors || [];
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  let matched = 0;
  const seen = new Set();
  const visit = (index, parent, inLod) => {
    if (index == null || seen.has(index)) return;
    seen.add(index);
    const node = nodes[index];
    if (!node) return;
    const world = mul(parent, trs(node));
    const isLod = inLod || String(node.name || '').startsWith(lodPrefix);
    if (isLod && node.mesh != null) {
      const mesh = meshes[node.mesh];
      for (const prim of mesh?.primitives || []) {
        const accessor = prim.attributes?.POSITION != null ? accessors[prim.attributes.POSITION] : null;
        if (!accessor?.min || !accessor?.max) continue;
        matched++;
        for (let corner = 0; corner < 8; corner++) {
          const local = [
            normalizedComponent(accessor, corner & 1 ? accessor.max[0] : accessor.min[0]),
            normalizedComponent(accessor, corner & 2 ? accessor.max[1] : accessor.min[1]),
            normalizedComponent(accessor, corner & 4 ? accessor.max[2] : accessor.min[2]),
          ];
          const p = apply(world, local);
          for (let axis = 0; axis < 3; axis++) {
            if (p[axis] < min[axis]) min[axis] = p[axis];
            if (p[axis] > max[axis]) max[axis] = p[axis];
          }
        }
      }
    }
    for (const child of node.children || []) visit(child, world, isLod);
  };
  const scenes = gltf.scenes || [{ nodes: gltf.nodes ? [] : undefined }];
  for (const scene of scenes) for (const node of scene.nodes || []) visit(node, identity(), false);
  if (!matched) return null;
  const size = max.map((value, axis) => value - min[axis]);
  const horizontal = size[0] >= size[2] ? 'x' : 'z';
  return {
    min: min.map((v) => round(v)),
    max: max.map((v) => round(v)),
    size: size.map((v) => round(v)),
    forwardAxis: horizontal,
    lod: lodPrefix.replace(/_$/, '').toLowerCase(),
  };
}

function round(v) {
  return Math.round(v * 1000) / 1000;
}

function findAsset(id) {
  for (const dir of SOURCES) {
    const path = join(ROOT, dir, `${id}.glb`);
    try {
      readFileSync(path);
      return path;
    } catch { /* try next source */ }
  }
  return null;
}

const ids = process.argv.slice(2).length ? process.argv.slice(2) : REQUESTED;
const out = {};
for (const id of ids) {
  const path = findAsset(id);
  if (!path) {
    out[id] = { error: 'missing' };
    continue;
  }
  try {
    const gltf = readGlb(path);
    const bounds = boundsFor(gltf, 'LOD1_') || boundsFor(gltf, 'LOD0_') || boundsFor(gltf, '');
    out[id] = {
      file: path.endsWith(`release\\${id}.glb`) || path.includes('release') ? 'release' : 'dev',
      ...(bounds || { error: 'no bounds' }),
    };
  } catch (error) {
    out[id] = { error: String(error?.message || error) };
  }
}
console.log(JSON.stringify(out, null, 2));
