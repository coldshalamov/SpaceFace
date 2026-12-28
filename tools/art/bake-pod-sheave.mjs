// Rebuild the pilot's small dorsal winch with Sculta and the existing
// flight material channels. Retain the four original leaves and all sockets.
// node tools/art/bake-pod-sheave.mjs <staging-output.glb>
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, rmdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { NodeIO, getBounds } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { BoxGeometry, Color, CylinderGeometry, Vector3 } from 'three';

const root = fileURLToPath(new URL('../../', import.meta.url));
const path = join(root, 'assets/ships/parts/pods/pod_utility.glb');
const destination = process.argv[2];
if (!destination || resolve(destination) === resolve(path)) throw Error('Choose a separate GLB output for review.');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(path);
const scene = doc.getRoot().listScenes()[0];
const bounds = getBounds(scene);
const castings = new Map();
const dir = mkdtempSync(join(tmpdir(), 'sf-sheave-'));
const metal = join(dir, 'sheave.glb');
try {
  execFileSync(process.env.SCULTA || 'sculta', ['eval', '--scene', '--strict', '--out', metal,
    join(root, 'tools/art/pod-sheave.sculta')]);
  const result = await io.read(metal);
  for (const mesh of result.getRoot().listMeshes()) {
    const primitive = mesh.listPrimitives()[0];
    castings.set(mesh.getName(), [primitive.getAttribute('POSITION').getArray(),
      primitive.getAttribute('NORMAL').getArray(), primitive.getIndices().getArray()]);
  }
} finally {
  rmSync(metal, { force: true });
  rmdirSync(dir);
}

function leaf(name) {
  const node = doc.getRoot().listNodes().find(node => node.getName() === name);
  const prim = node.getMesh().listPrimitives()[0];
  return { prim, origin: node.getWorldTranslation(), ix: [], pos: [], norm: [], tan: [], uv: [], color: [] };
}
const body = leaf('Utility_Shell');
const works = leaf('pod_utility_Material_Mechanical_Merged');
const lamp = leaf('pod_utility_Material_Accent_Merged');
const gate = leaf('Utility_Band');
const steel = 0x596875, grey = 0x788790, zinc = 0xcbd0c6, brass = 0xcb8032;
const rubber = 0x27313b, paint = 0xeec061, cable = 0x984225, light = 0xe7ffff;
const v = new Vector3(), n = new Vector3(), u = new Vector3(), normal = new Vector3();
const c = new Color();

// Each hard-split wall gets its own coherent UV basis. Keep stamped vents
// on the rolled strip and machined edges clear of the old square grid.
function add(group, [p, normals, ix], tint, x = 0, y = 0, z = 0, mirror = 1) {
  const base = group.pos.length / 3;
  c.setHex(tint);
  for (let i = 0; i < p.length; i += 3) {
    v.fromArray(p, i);
    v.set(v.x + x, v.y + y, v.z * mirror + z);
    n.fromArray(normals, i);
    n.z *= mirror;
    group.pos.push(v.x / 100 - group.origin[0], v.y / 100 - group.origin[1], v.z / 100 - group.origin[2]);
    group.norm.push(n.x, n.y, n.z);
    const top = Math.abs(n.y) > .65;
    const side = !top && Math.abs(n.z) > Math.abs(n.x);
    const end = !top && !side;
    const a = end ? v.z : v.x, b = top ? v.z : v.y;
    const cut = group === works;
    group.uv.push(.075 + (a + (end ? 134 : 45)) / 515,
      cut ? .43 + b / 385 : .647 + (b - (top ? 0 : 80)) / 1510);
    u.set(end ? 0 : 1, 0, end ? 1 : 0);
    u.addScaledVector(n, -u.dot(n)).normalize();
    normal.crossVectors(n, u);
    group.tan.push(u.x, u.y, u.z, (top ? normal.z : normal.y) < 0 ? -1 : 1);
    // Cast-in shade on the bed and surfaces facing the cable slot.
    const cavity = v.x > 118 && v.x < 245 && v.z * n.z < -60;
    const gain = (.68 + .32 * Math.max(0, Math.min(1, v.y / 105))) * (cavity ? .6 : 1);
    group.color.push(c.r * gain, c.g * gain, c.b * gain);
  }
  for (let i = 0; i < ix.length; i += 3) group.ix.push(base + ix[i],
    base + ix[i + (mirror > 0 ? 1 : 2)], base + ix[i + (mirror > 0 ? 2 : 1)]);
}
function built(g) {
  return [g.attributes.position.array, g.attributes.normal.array, g.index.array];
}
function block(group, color, at, size, turn = 0) {
  add(group, built(new BoxGeometry(...size).rotateY(turn)), color, ...at);
}
function drum(group, color, at, radius, height, edges = 12, side = false) {
  const geo = new CylinderGeometry(radius, radius, height, edges);
  if (side) geo.rotateX(Math.PI / 2);
  add(group, built(geo), color, ...at);
}

// Both sides share a casting, with reversed winding on the port set.
for (const [name, paint] of [['sump', rubber], ['case', steel], ['saddle', zinc], ['hood', grey]]) {
  add(body, castings.get(name), paint);
}
for (const sign of [-1, 1]) {
  for (const [name, paint] of [['cheek', steel], ['shoe', zinc], ['ratchet', brass]]) {
    add(body, castings.get(name), paint, 0, 0, 0, sign);
  }
  block(works, steel, [42, 127, sign * 46], [84, 9, 32]);
  for (let j = 0; j < 5; j++) {
    block(body, rubber, [j * 13, 137, sign * 46], [6, 17, 33]);
  }
  // Bushes and exposed bearing caps sit in the pierced side frame.
  drum(works, zinc, [182, 106, sign * 72], 57, 13, 20, true);
  drum(works, grey, [182, 94, sign * 91], 34, 25, 16, true);
  drum(body, steel, [182, 94, sign * 114], 24, 25, 12, true);
  drum(body, zinc, [182, 94, sign * 126], 13, 10, 6, true);
  block(body, paint, [270, 155, sign * 75], [25, 5, 55]);
  for (let j = 0; j < 3; j++) {
    block(body, rubber, [264 + j * 7, 158, sign * 75], [3, 2, 42], -.19);
  }
  for (const x of [12, 87]) drum(works, zinc, [x, 146, sign * 72], 6, 7, 6);
  block(body, steel, [141, 93, sign * 80], [52, 16, 30]);
  block(body, grey, [326, 83, sign * 78], [30, 38, 35]);
}
drum(works, grey, [182, 106, 0], 43, 175, 20, true);
for (let i = -3; i <= 3; i++) {
  drum(body, i === 2 ? brass : cable, [182, 106, i * 18], 49, 15, 16, true);
}
add(body, castings.get('cap'), brass, 37);
block(body, rubber, [37, 155, 0], [34, 15, 21]);
block(body, zinc, [37, 162, 0], [26, 8, 13]);
// Three short lamps read as a tool status signal, distinct from a drive.
block(works, steel, [352, 107, 0], [34, 31, 189]);
for (const z of [0, -72, 72]) block(lamp, light, [362, 110, z], [18, 11, 22]);
block(works, grey, [280, 124, 0], [45, 13, 128]);
block(gate, light, [275, 134, 0], [13, 8, 88]);

let triangles = 0;
for (const { prim, pos, norm, uv, tan, ix, color } of [body, works, lamp, gate]) {
  for (const [name, data] of Object.entries({POSITION: pos, NORMAL: norm, TEXCOORD_0: uv, TEXCOORD_1: uv, TANGENT: tan})) {
    prim.getAttribute(name)?.setArray(Float32Array.from(data)).setNormalized(false);
  }
  if (prim === body.prim || prim === works.prim) {
    const tint = prim.getAttribute('COLOR_0') || doc.createAccessor().setType('VEC3')
      .setBuffer(prim.getAttribute('POSITION').getBuffer());
    prim.setAttribute('COLOR_0', tint.setArray(Uint8Array.from(color, v => Math.round(v * 255))).setNormalized(true));
  }
  prim.getIndices().setArray(Uint16Array.from(ix));
  triangles += ix.length / 3;
}
works.prim.getMaterial().setBaseColorFactor([.78, .81, .83, 1]);
body.prim.getMaterial().setMetallicFactor(.59);
const measured = getBounds(scene);
for (const side of ['min', 'max']) for (let i = 0; i < 3; i++) {
  if (Math.abs(bounds[side][i] - measured[side][i]) > .0001) {
    throw Error('Mount clearance moved ' + JSON.stringify({ bounds, measured }));
  }
}
if (triangles > 2552) throw Error('Utility mount over budget: ' + triangles);
const asset = doc.getRoot().getAsset();
asset.extras = { ...asset.extras, triangleCount: triangles };
mkdirSync(dirname(destination), { recursive: true });
await io.write(destination, doc);
console.log('Service winch', triangles, 'triangles', measured);
