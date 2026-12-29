import { readFileSync, writeFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { ConvexHull } from 'three/addons/math/ConvexHull.js';
import { modelTruthRow } from '../src/data/modelTruth.js';

// The three shipped meshes have identity hull nodes and interleaved XYZ positions.
function quarry(id) {
  const glb = readFileSync('assets/ships/parts/places/' + id + '.glb');
  const end = 20 + glb.readUInt32LE(12);
  const { meshes, nodes, accessors, bufferViews } = JSON.parse(glb.subarray(20, end));
  const node = nodes.find(n => n.name === 'COLLISION_HULL');
  const center = new Vector3(...modelTruthRow(id).bounds.center);
  const acc = accessors[meshes[node.mesh].primitives[0].attributes.POSITION];
  const view = bufferViews[acc.bufferView];
  if (acc.componentType !== 5126 || acc.type !== 'VEC3' || node.matrix || node.translation || node.rotation || node.scale) throw Error(JSON.stringify({id,view,node}));
  const stride = (view.byteStride || 12) / 4;
  const xyz = new Float32Array(glb.buffer, glb.byteOffset + end + 8 + (view.byteOffset || 0) + (acc.byteOffset || 0), (acc.count - 1) * stride + 3);
  const samples = new Map();
  for (let i = 0; i < xyz.length; i += stride) {
    const p = new Vector3().fromArray(xyz, i).sub(center).multiplyScalar(1000).round().divideScalar(1000);
    samples.set(p.toArray().join(), p);
  }
  return [...samples.values()];
}

// Keep the six extremal points. At each step retain the vertex furthest
// beyond the current envelope. The same faces then clip weapon sweeps.
function fit(points, n) {
  const core = [];
  for (const axis of ['x', 'y', 'z']) for (const sign of [-1, 1]) {
    core.push(points.reduce((a, b) => sign * a[axis] > sign * b[axis] ? a : b));
  }
  for (;;) {
    const { faces } = new ConvexHull().setFromPoints(core);
    let error = 0, next;
    for (const v of points) for (const face of faces) {
      const d = face.distanceToPoint(v);
      if (d > error) { error = d; next = v; }
    }
    if (core.length === n || error < .001) {
      const tris = faces.flatMap(f => [f.edge, f.edge.next, f.edge.prev].map(e => core.indexOf(e.head().point)));
      return { xyz: core.flatMap(p => p.toArray().map(v => Math.round(v * 1000))), tris, error };
    }
    core.push(next);
  }
}
const solids = ['silicate', 'ice', 'slag'].map(k => 'place_rock_' + k + '_monolith');

const file = 'src/data/passageStoneHulls.js';
let output = '// Baked from COLLISION_HULL by node scripts/bake-passage-stones.mjs --write\n'
  + '// xyz in thousandths of a model unit around the render centre, then triangle indices.\n'
  + 'export const PASSAGE_STONE_HULLS = {\n';
for (const id of solids) {
  const { xyz, tris, error } = fit(quarry(id), 60);
  if (error > modelTruthRow(id).bounds.size[0] * .02) throw Error(id + ' exceeds face tolerance');
  output += '  ' + id + ': {\n    xyz: ' + JSON.stringify(xyz) + ',\n    tris: ' + JSON.stringify(tris) + ',\n  },\n';
}
output += '};\n';
if (process.argv.includes('--write')) writeFileSync(file, output);
else if (readFileSync(file, 'utf8').replaceAll('\r\n', '\n') !== output) throw Error('Rebake ' + file);
