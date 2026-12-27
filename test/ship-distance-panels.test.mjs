import test from 'node:test';
import assert from 'node:assert/strict';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { fitShipDistancePanels } from '../scripts/lib/shipDistancePanels.mjs';

test('the distance pass changes only rigid case indices, preserving all moving fittings and authored streams', async () => {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  for (const [file, eligible] of [
    ['ashline_choir_bell', /^LOD[12]_MOTION_HULL_CORE_(Hull|BrushedMetal|Mechanical)$/],
    ['ship_stormshift_collector_v01', /^LOD[12]_(Hull|Ceramic|Mechanical|MechanicalDark)$/],
  ]) {
    const doc = await io.read('assets/ships/release/parts/wholeships/' + file + '.glb');
    const root = doc.getRoot(), id = root.getDefaultScene().getExtras().spacefaceAsset.assetId;
    const records = root.listNodes().flatMap(node => (node.getMesh()?.listPrimitives() ?? []).map(p => ({
      node, p, matrix: node.getWorldMatrix(), index: p.getIndices(), material: p.getMaterial(),
      attrs: p.listAttributes(), count: p.getIndices().getCount(),
    })));
    await fitShipDistancePanels(doc, 'unrelated');
    for (const r of records) assert.equal(r.p.getIndices(), r.index);
    await fitShipDistancePanels(doc, id);
    const saved = [0, 0, 0];
    for (const { node, p, matrix, index, material, attrs, count } of records) {
      assert.deepEqual(node.getWorldMatrix(), matrix);
      assert.equal(p.getMaterial(), material);
      assert.equal(p.listAttributes().length, attrs.length);
      p.listAttributes().forEach((attr, i) => assert.equal(attr, attrs[i]));
      const name = node.getName();
      if (!eligible.test(name)) {
        assert.equal(p.getIndices(), index, name);
        continue;
      }
      const next = p.getIndices();
      assert.equal(next.getComponentType(), index.getComponentType());
      assert.equal(next.getCount() % 3, 0);
      assert.ok(next.getCount() > 0 && next.getCount() <= count);
      saved[name[3]] += (count - next.getCount()) / 3;
    }
    assert.ok(saved[1] > 2000 && saved[2] > 500, file);
  }
});
