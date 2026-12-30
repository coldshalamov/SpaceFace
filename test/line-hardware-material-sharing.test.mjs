import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { vfx } from '../src/render/vfx.js';
import { createLineHardware, lineHardwarePart, LINE_HARDWARE_PARTS } from '../src/render/lineHardware.js';
import { lineWinchPart } from '../src/render/lineWinch.js';
import { LINE_CLASSES } from '../src/data/lineProgression.js';

function fixture() {
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const source = Array.from({ length: 4 }, (_, i) => new THREE.MeshStandardMaterial({
    color: 0x708090 + i, emissive: 0x102030 + i, emissiveIntensity: 0.3,
  }));
  const hook = () => {};
  const key = () => 'line-hardware-test';
  source[1].onBeforeCompile = hook;
  source[1].customProgramCacheKey = key;
  const primitive = (name, material) => ({ name, geometry, material, matrix: new THREE.Matrix4() });
  const records = new Map([
    [LINE_HARDWARE_PARTS[0], { primitives: [
      primitive('LOD0_drum', source[0]), primitive('LOD0_hub', source[0]), primitive('LOD0_mount', source[0]),
    ] }],
    [LINE_HARDWARE_PARTS[1], { primitives: [
      primitive('LOD0_plate', source[1]), primitive('LOD0_rim', source[2]), primitive('LOD0_bolt', source[3]),
      primitive('LOD1_excluded', source[0]),
    ] }],
  ]);
  return { geometry, source, hook, key, loadPart: async (file) => records.get(file) };
}

function state(classIndex) {
  return { simTime: 1, playerId: 1, player: { tether: { active: true } },
    entities: new Map(), lineProgression: { classIndex }, render: {} };
}

test('the swivel sits on each deck, points down the presented cable and lights only the glass', async t => {
  const live = state(1);
  const player = { alive:true, data:{defId:'ship_wasp'}, view:{root:new THREE.Group()} };
  const rig = createLineHardware(live);
  t.after(() => rig.dispose());
  assert.equal(await rig.ready,true);
  assert.ok(rig.update(player));
  const bearing = rig.root.getObjectByName('Line bearing');
  const lens = rig.root.getObjectByName('Line pupil'), drum = rig.root.getObjectByName('Line drum');
  let triangles = 0;
  rig.root.traverseVisible(o=>{ if (o.isMesh) triangles += Math.min(o.geometry.index.count, o.geometry.drawRange.count)/3; });
  assert.ok(triangles > 0 && triangles < 1000);
  // Round the skirt, the glass is in front in every other port and the wound drum in the rest.
  rig.root.updateWorldMatrix(true,true);
  for (let i=0; i<12; i++) {
    const a=(i+.5)*Math.PI/6, out=new THREE.Vector3(Math.cos(a),0,-Math.sin(a));
    const at=bearing.localToWorld(out.clone().multiplyScalar(.404).setY(.013));
    const from=bearing.localToWorld(out.clone().multiplyScalar(2).setY(.05));
    const hit=new THREE.Raycaster(from,at.sub(from).normalize()).intersectObjects([bearing,drum,lens],false)[0];
    assert.equal(hit.object.name,i%2 ? 'Line drum' : 'Line pupil',`port ${i}`);
  }
  assert.equal(bearing.material.emissive.getHex(),0);
  assert.ok(rig.root.position.y < .12);
  const idle = lens.material.color.b;
  const seat = rig.root.position.x;
  rig.followLine(seat+4,4,1);
  assert.equal(rig.root.rotation.y,-Math.PI/4,'it aims from its own seat');
  const peak = lens.material.color.b;
  assert.ok(peak>3*idle);
  live.settings = {video:{flashReduce:true}};
  rig.update(player);
  rig.followLine(1,0,1);
  assert.ok(lens.material.color.b<peak*.6);
  player.data.defId='ship_saucer';
  live.player.tether.active=false;
  rig.update(player);
  assert.ok(rig.root.position.x<-.3 && rig.root.position.x!==seat, 'clear the saucer canopy even on a same-life preview swap');
  assert.equal(rig.root.rotation.y,0);
  assert.equal(lens.material.color.b,idle);
  live.lineProgression.classIndex = 8;
  rig.update(player);
  assert.equal(meshes(rig.root).length, 3, 'bearing, wound drum and eye');
  assert.equal(lens.geometry.drawRange.count, lens.geometry.index.count);
  assert.ok(lens.material.color.b > idle, 'class crossing flashes the entire eye');
});

function meshes(root) {
  const result = [];
  root.traverse((object) => { if (object.isMesh) result.push(object); });
  return result;
}

test('every class draws its original ordered glass triangles in one private eye', async t => {
  const live = state(1), other = state(1);
  const prepared = [];
  live.render.prepareAuthoredGpuResidency = root => prepared.push(...meshes(root));
  const rig = createLineHardware(live);
  // An external loader still mounts the original swivel and five separate plates.
  const reference = createLineHardware(live, { loadPart: key => lineWinchPart(key) });
  const peer = createLineHardware(other);
  t.after(() => { rig.dispose(); reference.dispose(); peer.dispose(); });
  for (const r of [rig, reference, peer]) assert.equal(await r.ready, true);
  const pilot = { alive: true, data: { defId: 'ship_wasp' }, view: { root: new THREE.Group() } };
  peer.update(pilot);
  const eye = rig.root.getObjectByName('Line pupil');
  const sibling = peer.root.getObjectByName('Line pupil');
  const initial = sibling.geometry.drawRange.count;
  assert.notEqual(eye.geometry, sibling.geometry);
  assert.ok(prepared.includes(eye));
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  for (const cls of LINE_CLASSES) {
    live.lineProgression.classIndex = cls.index;
    for (const r of [rig, reference]) {
      r.update(pilot);
      r.followLine(2, 1, .7);
      r.root.updateWorldMatrix(true, true);
    }
    const active = [];
    reference.root.traverseVisible(o => { if (o.isMesh && o.material.isMeshBasicMaterial) active.push(o); });
    assert.equal(active.length, 1 + cls.hardware.anchorPads);
    assert.equal(meshes(rig.root).length, 3);
    let cursor = 0;
    for (const mesh of active) {
      assert.ok(mesh.material.color.equals(eye.material.color));
      const g = mesh.geometry, packed = eye.geometry;
      for (const i of g.index.array) {
        const j = packed.index.array[cursor++];
        a.fromBufferAttribute(g.attributes.position, i).applyMatrix4(mesh.matrixWorld);
        b.fromBufferAttribute(packed.attributes.position, j).applyMatrix4(eye.matrixWorld);
        assert.ok(a.distanceTo(b) < 1e-7, 'same position and triangle winding');
        assert.ok(a.fromBufferAttribute(g.attributes.color, i).equals(b.fromBufferAttribute(packed.attributes.color, j)));
      }
    }
    assert.equal(eye.geometry.drawRange.count, cursor);
    assert.equal(sibling.geometry.drawRange.count, initial);
  }
  let disposed = 0;
  eye.geometry.addEventListener('dispose', () => disposed++);
  rig.dispose(); rig.dispose();
  assert.equal(disposed, 1);
  other.lineProgression.classIndex = 8;
  assert.ok(peer.update(pilot));
  assert.equal(sibling.geometry.drawRange.count, sibling.geometry.index.count);
});

test('the opening VFX pose mounts the admitted winch and pads on the current pilot before flight', async t => {
  const live = state(1);
  live.mode = 'loading';
  const pilot = { alive: true, view: { root: new THREE.Group() } };
  live.entities.set(live.playerId, pilot);
  const rig = createLineHardware(live, { loadPart: fixture().loadPart });
  t.after(() => rig.dispose());
  const effects = Object.assign(Object.create(vfx), {
    _lineHardware: rig, _scene: new THREE.Scene(), state: live,
    helpers: { player: () => pilot }, _syncFrameMembrane() {}, _updateEnergy() {},
    _fieldGeomInitialized: false, _fieldFlowRelevant: () => false,
  });
  assert.equal(await effects._playerLineHardware().ready, true);
  effects._publishOpeningPersistentVfx();
  assert.equal(pilot.view.root.getObjectByName('LineClassHardware'), rig.root);
  assert.equal(meshes(pilot.view.root).length, 18);
  const first = pilot.view.root;
  pilot.view.root = new THREE.Group();
  effects._publishOpeningPersistentVfx();
  assert.equal(first.children.length, 0);
  assert.equal(pilot.view.root.getObjectByName('LineClassHardware'), rig.root);
});

test('a rig shares repeated private materials without coupling another rig or its sources', async () => {
  const f = fixture();
  // Two rigs on different Line Classes carry different class colours on their private materials.
  const cold = createLineHardware(state(1), { loadPart: f.loadPart });
  const hot = createLineHardware(state(8), { loadPart: f.loadPart });
  try {
    assert.equal(await cold.ready, true);
    assert.equal(await hot.ready, true);
    const coldMeshes = meshes(cold.root), hotMeshes = meshes(hot.root);
    assert.equal(coldMeshes.length, 18, 'three winch meshes and five three-part pads remain');
    assert.equal(hotMeshes.length, 18);
    const coldMaterials = new Set(coldMeshes.map((mesh) => mesh.material));
    const hotMaterials = new Set(hotMeshes.map((mesh) => mesh.material));
    assert.equal(coldMaterials.size, 4, 'one private clone per source material');
    assert.equal(hotMaterials.size, 4);
    for (const material of coldMaterials) {
      assert.ok(!hotMaterials.has(material), 'another rig owns different mutable materials');
      assert.ok(!f.source.includes(material), 'decoded source materials stay untouched');
    }
    assert.equal(coldMeshes[3].material.onBeforeCompile, f.hook);
    assert.equal(coldMeshes[3].material.customProgramCacheKey, f.key);

    const coldPlayer = { alive: true, view: { root: new THREE.Group() } };
    const hotPlayer = { alive: true, view: { root: new THREE.Group() } };
    assert.equal(cold.update(coldPlayer), true);
    assert.equal(hot.update(hotPlayer), true);
    assert.notEqual(coldMeshes[3].material.emissive.getHex(), hotMeshes[3].material.emissive.getHex(),
      'class colour updates remain independent between rigs');
    assert.equal(f.source[1].emissive.getHex(), 0x102031);
    assert.equal(f.source[1].emissiveIntensity, 0.3);

    const disposalCounts = new Map([...coldMaterials].map((material) => [material, 0]));
    let siblingDisposals = 0, sourceDisposals = 0;
    for (const material of coldMaterials) material.addEventListener('dispose', () => disposalCounts.set(material, disposalCounts.get(material) + 1));
    for (const material of hotMaterials) material.addEventListener('dispose', () => { siblingDisposals++; });
    for (const material of f.source) material.addEventListener('dispose', () => { sourceDisposals++; });
    cold.dispose();
    cold.dispose();
    assert.deepEqual([...disposalCounts.values()], [1, 1, 1, 1]);
    assert.equal(siblingDisposals, 0, 'disposing one rig does not dispose the other');
    assert.equal(sourceDisposals, 0, 'disposing a rig does not dispose its source');
    assert.equal(hot.update(hotPlayer), true, 'the other rig remains usable');
  } finally {
    cold.dispose(); hot.dispose();
    f.geometry.dispose();
    for (const material of f.source) material.dispose();
  }
});

test('multi-material primitives share duplicate slots only when an owner supplies a cache', () => {
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const source = [new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial()];
  const record = { primitives: [{ name: 'LOD0_multi', geometry,
    material: [source[0], source[0], source[1]], matrix: new THREE.Matrix4() }] };
  const shared = [], independent = [];
  try {
    const cached = lineHardwarePart(record, 'cached', shared, new Map()).children[0].material;
    assert.equal(cached[0], cached[1]);
    assert.notEqual(cached[0], cached[2]);
    assert.equal(shared.length, 2);
    const uncached = lineHardwarePart(record, 'uncached', independent).children[0].material;
    assert.notEqual(uncached[0], uncached[1], 'the original helper contract remains available');
    assert.equal(independent.length, 3);
  } finally {
    geometry.dispose();
    for (const material of [...shared, ...independent, ...source]) material.dispose();
  }
});
