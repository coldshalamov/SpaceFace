import test from 'node:test';
import assert from 'node:assert/strict';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { Matrix4, Ray, Vector3 } from 'three';
import { fitShipDistancePanels } from '../scripts/lib/shipDistancePanels.mjs';

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

async function compileTier(file) {
  const doc = await io.read('assets/ships/release/parts/wholeships/' + file + '.glb');
  const root = doc.getRoot(), asset = root.getDefaultScene().getExtras().spacefaceAsset;
  const nodes = new Map(root.listNodes().map(n => [n.getName(), n]));
  const parts = root.listNodes().flatMap(node => (node.getMesh()?.listPrimitives() || []).map(p => ({
    name: node.getName(), p, material: p.getMaterial(), index: p.getIndices(), attrs: p.listAttributes(),
  })));
  await fitShipDistancePanels(doc, asset.assetId);
  const saved = [0, 0, 0];
  for (const { name, p, material, index, attrs } of parts) {
    assert.equal(p.getMaterial(), material, file + ' retains its original finish');
    const tier = Number((asset.lod === 'lod0' ? name : asset.lod)[3]);
    if (!tier || /HOOK_|CANOPY|MOTION_(?!HULL_CORE_)|COLLISION|Stone_|Beacon_|Lights_(?!Cyan$)/.test(name)) {
      assert.equal(p.getIndices(), index, name);
      p.listAttributes().forEach((a, i) => assert.equal(a, attrs[i], name));
    }
    if (tier) saved[tier] += (index.getCount() - p.getIndices().getCount()) / 3;
  }
  for (const tier of asset.lod === 'lod0' ? [1, 2] : [Number(asset.lod[3])]) {
    assert.ok(saved[tier] > 500, file + ' tier ' + tier + ' must pay for its fittings');
  }
  return nodes;
}

function fromAbove(node) {
  const [p] = node.getMesh().listPrimitives(), world = new Matrix4().fromArray(node.getWorldMatrix());
  const pos = p.getAttribute('POSITION'), idx = p.getIndices().getArray();
  const points = Array.from({ length: pos.getCount() }, (_, i) =>
    new Vector3().fromArray(pos.getElement(i, [])).applyMatrix4(world));
  return (x, z) => {
    const ray = new Ray(new Vector3(x, 10, z), new Vector3(0, -1, 0)), hit = new Vector3();
    let height = -Infinity;
    for (let i = 0; i < idx.length; i += 3) {
      if (ray.intersectTriangle(points[idx[i]], points[idx[i + 1]], points[idx[i + 2]], true, hit)) {
        height = Math.max(height, hit.y);
      }
    }
    return height;
  };
}

test('Ironback cuts paired diagonal warnings into each hood without a hole or a second surface', async () => {
  for (const file of ['ironback_production_v1_lod1', 'ironback_production_v1_lod2', 'ironback_pitborn_junk']) {
    const nodes = await compileTier(file);
    for (const level of file === 'ironback_pitborn_junk' ? [1, 2] : [0]) {
      const prefix = 'LOD' + level + '_MOTION_HULL_CORE_';
      const warning = fromAbove(nodes.get(prefix + 'Warning')), hood = fromAbove(nodes.get(prefix + 'Armor'));
      for (const side of [-1, 1]) for (const offset of [-.3, 0, .3]) {
        const z = side * (2 + offset);
        for (const x of [5, 5.75]) {
          assert.ok(Math.abs(warning(x + offset, z) - .77) < .01);
          assert.ok(hood(x + offset, z) < .74);
        }
        assert.ok(Math.abs(hood(5.375 + offset, z) - .77) < .01);
        assert.ok(warning(5.375 + offset, z) < .74);
      }
      assert.ok(fromAbove(nodes.get(prefix + 'Mechanical'))(4.6, .7) > 2.73, 'cab aerial');
    }
  }
});

test('variant engine channels and Understory spine remain lit on the original material across both swaps', async () => {
  for (const file of ['wasp_quiet_ghost', 'wasp_free_militia', 'wasp_mts_escort', 'wasp_scn_patrol', 'kestrel_understory_growth']) {
    const nodes = await compileTier(file);
    for (const level of [1, 2]) {
      const lamp = fromAbove(nodes.get('LOD' + level + '_Lights_Cyan'));
      for (const x of [-7, -4, -1, 0]) {
        if (file.startsWith('kestrel')) assert.ok(lamp(x, 0) > 2.30);
        else for (const z of [-4.3, 4.3]) assert.ok(lamp(x, z) > .85, file + ' nacelle ' + z);
      }
    }
  }
});

test('Wasp and the two Drifter variants stay lighter with their own mounts, finishes and motion', async () => {
  for (const file of ['wasp_production_v1_lod1', 'wasp_production_v1_lod2', 'drifter_helix_courier', 'drifter_archive_censor']) {
    await compileTier(file);
  }
});
