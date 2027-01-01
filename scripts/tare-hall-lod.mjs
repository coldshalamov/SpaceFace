// Run after a Cabinet recast. Weld for the collapse only, then recover the
// original trim coordinates at each corner on the same side of the casting.
import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptSimplifier as opt } from 'meshoptimizer';

await opt.ready;
const dir = 'assets/opening/cabinet/';
const out = [], table = {};
function reduce(name, data, target) {
  for (let i = 0; i < data.length; i++) if (i % 8 < 3) data[i] = Math.round(data[i] * 5000) / 5000;
  const remap = opt.generatePositionRemap(data, 8);
  const count = Math.min(remap.length, target * 3);
  let [indices] = opt.simplify(remap, data, 8, count, .12, ['Prune']);
  if (indices.length > count * 1.65) {
    const [coarse] = opt.simplifySloppy(remap, data, 8, null, count, .24);
    if (coarse.length >= count * .22) indices = coarse;
  }
  if (!indices.length) throw new Error(name);
  const corners = new Map();
  remap.forEach((v, i) => {
    if (!corners.has(v)) corners.set(v, []);
    corners.get(v).push(i * 8);
  });
  table[name] = [out.length, indices.length * 8];
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 8, b = indices[i + 1] * 8, c = indices[i + 2] * 8;
    const cross = (x, y) => (data[b+x]-data[a+x])*(data[c+y]-data[a+y]) - (data[c+x]-data[a+x])*(data[b+y]-data[a+y]);
    const x = cross(1, 2), y = cross(2, 0), z = cross(0, 1);
    const facing = k => data[k+3]*x + data[k+4]*y + data[k+5]*z;
    const tri = Array.from(indices.slice(i, i+3), v => corners.get(v).reduce((best, k) => facing(k) > facing(best) ? k : best));
    const tile = Math.floor(data[tri[0]+6] / 128) * 128;
    for (const k of tri) out.push(...data.subarray(k, k+6), tile + data[k+6] % 128, data[k+7]);
  }
  console.log(name, indices.length / 3);
}
const morning = process.argv.includes('--morning');
const read = key => new Float32Array(Uint8Array.from(readFileSync(dir + key + '.bin')).buffer);
// The larger castings need a fourth level on a tin at the far end.
const glb = readFileSync('assets/ships/parts/places/place_mining_drone.glb');
const end = 20 + glb.readUInt32LE(12);
const gltf = JSON.parse(glb.subarray(20, end));
function stream(id) {
  const a = gltf.accessors[id], v = gltf.bufferViews[a.bufferView];
  const ArrayType = { 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }[a.componentType];
  const size = { SCALAR: 1, VEC3: 3, VEC2: 2 }[a.type];
  return new ArrayType(glb.buffer, glb.byteOffset + end + 8 + v.byteOffset + (a.byteOffset || 0), a.count * size);
}
function casting(node) {
  const { attributes: a, indices } = gltf.meshes[node.mesh].primitives[0];
  const pos = stream(a.POSITION), norm = stream(a.NORMAL), uv = stream(a.TEXCOORD_0);
  const data = [];
  for (const i of stream(indices)) {
    data.push(...pos.subarray(i*3, i*3+3), ...norm.subarray(i*3, i*3+3), uv[i*2], uv[i*2+1]);
  }
  return new Float32Array(data);
}
if (morning) {
  const { skyline } = await import('../tools/art/cabinet/skyline.mjs');
  for (const [level, divisor] of [['mid', 10], ['far', 30]]) {
    for (const [name, data] of Object.entries(skyline(level === 'far'))) {
      table[level + name] = [out.length, data.length];
      out.push(...data);
    }
    const start = out.length;
    for (const name of ['crossing', 'cabin']) {
      const data = read(name);
      reduce(level + 'crossing', data, Math.round(data.length / (24 * divisor)));
    }
    table[level + 'crossing'] = [start, out.length - start];
  }
  reduce('gate', read('gate'), 1050);
  reduce('drawerFar', read('drawerFar'), 44);
} else {
  for (const [file, n] of Object.entries({ rail: 56, jawL: 88, jawR: 88, hose: 42, rack: 106, cage: 56,
    cellFar0: 32, drawerFar: 38, gate: 1250, cabin: 150 })) {
    reduce(file, new Float32Array(Uint8Array.from(readFileSync(dir + file + '.bin')).buffer), n);
  }
  for (const file of ['crossing']) {
    const data = new Float32Array(Uint8Array.from(readFileSync(dir + file + '.bin')).buffer);
    for (const [name, [start, count, x, y, z]] of Object.entries(JSON.parse(readFileSync(dir + file + '.json')))) {
      const part = data.slice(start * 8, (start + count) * 8);
      for (let i = 0; i < part.length; i += 8) {
        part[i] -= x;
        part[i+1] -= y;
        part[i+2] -= z;
      }
      reduce(name, part, name.startsWith('length') ? 460 : 96);
    }
  }
  for (const name of ['Armor', 'Mechanical', 'Hull', 'MechanicalDark', 'MOTION_DRONE_DRUM_BrushedMetal']) {
    const node = gltf.nodes.find(n => n.name === 'LOD2_' + name);
    reduce(node.name, casting(node), name === 'Armor' ? 128 : 60);
  }
}
const base = dir + (morning ? 'morningLod' : 'hallLod');
writeFileSync(base + '.bin', new Uint8Array(new Float32Array(out).buffer));
writeFileSync(base + '.json', JSON.stringify(table, null, 2) + '\n');
