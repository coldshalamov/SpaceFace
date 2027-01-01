import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { Box3, Matrix4, Vector3 } from 'three';
import { fitShipDistancePanels } from '../scripts/lib/shipDistancePanels.mjs';

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

function measure(root) {
  const box = new Box3(), v = new Vector3();
  let tris = 0;
  for (const node of root.listNodes()) {
    if (!node.getMesh() || node.getName().startsWith('COLLISION')) continue;
    const world = new Matrix4().fromArray(node.getWorldMatrix());
    for (const p of node.getMesh().listPrimitives()) {
      const pos = p.getAttribute('POSITION'), index = p.getIndices().getArray();
      assert.ok(index.every(i => i < pos.getCount()));
      for (const attr of p.listAttributes()) {
        assert.equal(attr.getCount(), pos.getCount(), node.getName());
        assert.ok(attr.getArray().every(Number.isFinite), node.getName());
      }
      tris += index.length / 3;
      for (const i of index) box.expandByPoint(v.fromArray(pos.getElement(i, [])).applyMatrix4(world));
    }
  }
  return { box, tris };
}

const fits = [
  ['pods/pod_cargo_container', 3200, 'LOD0_MOTION_POD_PING_Lights_Cyan'],
  ['pods/pod_47a_evidence_spindle', 9700, 'LOD0_Beacon_Amber'],
  ['pods/pod_repair_patch', 1500, 'Repair_Patch'],
  ['gear/skid_quad', 1000],
  ['gear/skid_trio', 1000, 'Skid_Replacement_Foot'],
  ['cockpits/cockpit_slab', 600],
  ['cockpits/cockpit_recessed', 450],
  ['cockpits/cockpit_dome', 1900],
];

for (const [file, budget, preserved] of fits) {
  test(file + ' keeps its anchors, materials, moving frames and outer fit', async () => {
    const doc = await io.read('assets/ships/release/parts/' + file + '.glb');
    const root = doc.getRoot(), before = measure(root);
    const original = root.listNodes().map(n => ({
      n, parent: n.getParentNode(), matrix: n.getWorldMatrix(),
      materials: n.getMesh()?.listPrimitives().map(p => p.getMaterial()) || [],
    }));
    const fixed = preserved && original.find(({ n }) => n.getName() === preserved).n.getMesh().listPrimitives()[0];
    const fixedPositions = fixed?.getAttribute('POSITION');
    await fitShipDistancePanels(doc, root.getDefaultScene().getExtras().spacefaceAsset.assetId);
    assert.equal(root.listNodes().length, original.length);
    if (fixed) assert.equal(fixed.getAttribute('POSITION'), fixedPositions);
    for (const { n, parent, matrix, materials } of original) {
      assert.equal(n.getParentNode(), parent, n.getName());
      assert.deepEqual(n.getWorldMatrix(), matrix, n.getName());
      const prims = n.getMesh()?.listPrimitives() || [];
      assert.equal(prims.length, materials.length);
      prims.forEach((p, i) => assert.equal(p.getMaterial(), materials[i]));
    }
    const after = measure(root);
    assert.ok(after.tris <= budget, file + ' ' + after.tris);
    for (const side of ['min', 'max']) {
      assert.ok(before.box[side].distanceTo(after.box[side]) < .003, side + ' ' + file);
    }
  });
}
