import assert from 'node:assert/strict';
import index from '../src/render/assetIndex.json' with { type: 'json' };
import test from 'node:test';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { restoreRefineryBands } from '../scripts/lib/refineryBands.mjs';

const ID = 'SF_PLACE_STATION_REFINERY';
const CROWN = 'MOTION_REFINERY_CROWN_';
const primitive = node => node.getMesh().listPrimitives()[0];

function triangles(node) {
  const m = node.getWorldMatrix(), p = primitive(node);
  const pos = p.getAttribute('POSITION');
  const points = Array.from({ length: pos.getCount() }, (_, i) =>
    pos.getElement(i, []).map((x, j) => x * m[0] + m[j+12]));
  const indices = p.getIndices().getArray(), result = [];
  for (let i = 0; i < indices.length; i += 3) {
    result.push([points[indices[i]], points[indices[i+1]], points[indices[i+2]]]);
  }
  return result;
}

function checkShell(nodes, tier, prefix, x, z, lo, hi, r) {
  const base = 'LOD' + tier + '_' + prefix;
  const steel = nodes.get(base + (r === 2.58 ? 'Hull_graphite' : 'Hull'));
  const inside = p => Math.hypot(p[0]-x, p[2]-z) < r + 0.5;
  const upper = t => t.every(inside) && t.some(p => p[1] >= lo - 0.01);
  const paint = triangles(nodes.get(base + 'Warning')).filter(upper);
  assert.ok(paint.length >= 16, 'a complete stripe at every stack');
  for (const p of paint.flat()) {
    assert.ok(Math.abs(Math.hypot(p[0]-x, p[2]-z) - r) < 0.05, 'paint follows the barrel');
    assert.ok(Math.min(Math.abs(p[1]-lo), Math.abs(p[1]-hi)) < 0.03, 'level stripe edges');
  }
  // The two materials use independent node transforms and UV splits.
  // Match directed edges in assembly space to within a millimetre.
  const key = p => p.map(q => Math.round(q * 1000)).join();
  const edges = new Set();
  for (const t of [...paint, ...triangles(steel).filter(upper)]) {
    for (let i = 0; i < 3; i++) {
      const a = t[i], b = t[(i+1)%3];
      if (Math.max(a[1], b[1]) < lo - 0.01) continue; // original collar
      const u = key(a), v = key(b);
      assert.notEqual(u, v);
      if (!edges.delete(v + '/' + u)) {
        assert.ok(!edges.has(u + '/' + v), 'consistent winding');
        edges.add(u + '/' + v);
      }
    }
  }
  assert.equal(edges.size, 0, 'no exposed seams on the barrel, paint or cap');
}

test('refinery restores nine fixed and four rotating stripes per coarse tier within the vertex budget', async () => {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const doc = await io.read(index.assets['ceres-refinery'].sourceUrl);
  const nodes = new Map(doc.getRoot().listNodes().filter(n => n.getMesh()).map(n => [n.getName(), n]));
  const before = Array.from(nodes, ([name, node]) => {
    const p = primitive(node);
    return { name, p, material: p.getMaterial(), indices: p.getIndices(),
      position: p.getAttribute('POSITION'), matrix: node.getWorldMatrix() };
  });
  assert.equal(restoreRefineryBands(doc, 'SF_PLACE_STATION_MILITARY'), 0);
  assert.equal(restoreRefineryBands(doc, ID), 26);
  assert.equal(restoreRefineryBands(doc, ID), 0, 'never repair the same shell twice');
  const cost = [{}, { triangles: 0, vertices: 0 }, { triangles: 0, vertices: 0 }];
  for (const { name, p, material, indices, position, matrix } of before) {
    const node = nodes.get(name);
    assert.ok(primitive(node) === p && p.getMaterial() === material);
    assert.deepEqual(node.getWorldMatrix(), matrix);
    if (!/^LOD[12]_((MOTION_REFINERY_CROWN_)?(Hull|Warning)|Hull_graphite)$/.test(name)) {
      assert.ok(p.getIndices() === indices && p.getAttribute('POSITION') === position, name);
      continue;
    }
    const budget = cost[Number(name[3])];
    budget.triangles += (p.getIndices().getCount() - indices.getCount()) / 3;
    budget.vertices += p.getAttribute('POSITION').getCount() - position.getCount();
  }
  for (const tier of [1, 2]) {
    assert.ok(cost[tier].vertices <= 0);
    assert.ok(cost[tier].triangles <= (tier === 1 ? 280 : 230));
    checkShell(nodes, tier, '', 0, 0, 28.9, 30.1, 2.58);
    for (const s of [-1, 1]) {
      const width = tier === 1 ? 0.9 : 1.55;
      for (const [x, z, lo, r] of [[10.332, 24.945, 27.85, 3.3], [24.945, -10.332, 25.85, 3.3],
        [24.945, 10.332, 20.85, 2.8], [10.332, -24.945, 18.85, 2.8]]) {
        checkShell(nodes, tier, '', s*x, s*z, lo, lo + width, r);
      }
      for (const t of [-1, 1]) checkShell(nodes, tier, CROWN, s*4.526, t*4.526, 25.7, 26.7, 1.815);
    }
  }
});
