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
  ['greebles/greeble_antennas', 1700, 'Antenna_Loop'],
  ['greebles/greeble_armor_plates', 900],
  ['greebles/greeble_hatches', 1000, 'Hatch_Handle'],
  ['greebles/greeble_nav_lights', 1000],
  ['greebles/greeble_pipes', 1000],
  ['greebles/greeble_rcs', 1100],
  ['greebles/greeble_vents', 630],
  ['fins/fin_crystalline', 400],
  ['fins/fin_delta', 350],
  ['fins/fin_stabilator', 400],
  ['fins/fin_swept_smuggler', 300],
  ['fins/fin_radiator_grid', 530, 'Radiator_Status'],
  ['hulls/hull_capital', 3500],
  ['hulls/hull_corvette', 2050],
  ['hulls/hull_fighter', 2050],
  ['hulls/hull_freighter', 2750],
  ['hulls/hull_frigate', 2700],
  ['hulls/hull_gunship', 2600],
  ['hulls/hull_interceptor', 1950],
  ['hulls/hull_miner', 2200],
  ['hulls/hull_multirole', 1700],
  ['gear/skid_quad', 1000],
  ['gear/skid_trio', 1000, 'Skid_Replacement_Foot'],
  ['cockpits/cockpit_slab', 600],
  ['cockpits/cockpit_recessed', 450],
  ['cockpits/cockpit_dome', 1900],
  ['engines/engine_industrial', 3500],
  ['engines/engine_ion_small', 1600],
  ['engines/engine_ion_twin', 3300],
  ['engines/engine_plasma_ring', 1700],
  ['engines/engine_resonator', 1500],
  ['engines/engine_vector', 1300],
  ['weapons/weapon_gatling', 1850],
  ['weapons/weapon_heavy_cannon', 1400, 'Heavy_Muzzle_Glow'],
  ['weapons/weapon_lance', 850],
  ['weapons/weapon_pulse_cannon', 1300, 'Pulse_Muzzle_Glow'],
  ['weapons/weapon_railgun', 900, 'Rail_Accent_Slit'],
  ['weapons/weapon_turret_dual', 1500],
  ['hazard-totems/heat-core', 1400],
  ['hazard-totems/arc-coil', 3050, 'LOD0_coil-core-band'],
  ['hazard-totems/induction-crucible', 2900, 'LOD0_crucible-neon-lip'],
];

for (const [file, budget, preserved] of fits) {
  test(file + ' keeps its anchors, materials, moving frames and outer fit', async () => {
    const doc = await io.read('assets/ships/release/parts/' + file + '.glb');
    const root = doc.getRoot(), before = measure(root);
    const original = root.listNodes().map(n => ({
      n, parent: n.getParentNode(), matrix: n.getWorldMatrix(),
      drive: n.getName().startsWith('HOOK_DRIVE_') && n.getMesh()?.listPrimitives()[0].getAttribute('POSITION'),
      materials: n.getMesh()?.listPrimitives().map(p => p.getMaterial()) || [],
    }));
    const fixed = preserved && original.find(({ n }) => n.getName() === preserved).n.getMesh().listPrimitives()[0];
    const fixedPositions = fixed?.getAttribute('POSITION');
    await fitShipDistancePanels(doc, root.getDefaultScene().getExtras().spacefaceAsset?.assetId ?? root.getAsset().extras.assetId);
    assert.equal(root.listNodes().length, original.length);
    if (fixed) assert.equal(fixed.getAttribute('POSITION'), fixedPositions);
    for (const { n, parent, matrix, drive, materials } of original) {
      assert.equal(n.getParentNode(), parent, n.getName());
      assert.deepEqual(n.getWorldMatrix(), matrix, n.getName());
      const prims = n.getMesh()?.listPrimitives() || [];
      if (drive) assert.equal(prims[0].getAttribute('POSITION'), drive, n.getName());
      assert.equal(prims.length, materials.length);
      prims.forEach((p, i) => assert.equal(p.getMaterial(), materials[i]));
    }
    if (file === 'hazard-totems/heat-core') {
      // A split UV triangle would sample unrelated hot cells on its way
      // across the atlas. Both maps must stay within a single trim tile.
      const [p] = root.listMeshes()[0].listPrimitives();
      const uv = p.getAttribute('TEXCOORD_0'), ix = p.getIndices().getArray();
      const tile = i => uv.getElement(i, []).map(v => Math.floor(v * 4)).join(',');
      const cells = new Set();
      for (let i = 0; i < ix.length; i += 3) {
        const cell = tile(ix[i]);
        assert.equal(tile(ix[i + 1]), cell);
        assert.equal(tile(ix[i + 2]), cell);
        cells.add(cell);
      }
      assert.ok(cells.has('1,3'), 'the seams still use the warm emission cell');
    }
    const after = measure(root);
    assert.ok(after.tris <= budget, file + ' ' + after.tris);
    for (const side of ['min', 'max']) {
      assert.ok(before.box[side].distanceTo(after.box[side]) < .003, side + ' ' + file);
    }
  });
}
