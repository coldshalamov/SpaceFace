import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { SWARM_FLOOR_PLANS, SWARM_FLOOR_PAD_KIND, swarmPadBody } from '../src/data/swarmFloor.js';
import { createVisualFactory, combatSpawnableExemplarSpecs } from '../src/render/visualFactory.js';
import { gunLensMaterial, gunSteelMaterial } from '../src/render/fittedGuns.js';
import { installVisualOverrides, packagedPropSpec } from '../src/render/visualOverrides.js';
import { disposeDetachedObject } from '../src/render/partsLibrary.js';
import { createPickupMotionTracker } from './helpers/pickupMotionHarness.mjs';

const body = swarmPadBody('wall_gun');
function offer({ id, defId, pedestal }) {
  return { id, type: 'pickup', alive: true, radius: 12, pos: { x: 0, z: 0 }, rot: 0,
    data: { kind: SWARM_FLOOR_PAD_KIND, roomOwner: 'survival-floor', anchored: true,
      packagedPropFile: body.file, packagedPropSlot: body.slot, packagedPropRadius: body.radius,
      swarmFloorPad: { kind: 'wall_gun', defId, padId: id,
        ...(pedestal ? { installation: 'kinetic_turret' } : {}) },
    } };
}

test('floor offers reuse fitted gun finishes and the pedestal shares its installed turret head', () => {
  const factory = installVisualOverrides(createVisualFactory(), { releaseMode: true });
  const tracker = createPickupMotionTracker();
  const specs = combatSpawnableExemplarSpecs();
  const warmSpec = specs.find(e => e.data?.swarmFloorPad?.kind === 'wall_gun');
  assert.equal(warmSpec.data.swarmFloorPad.installation, 'kinetic_turret');
  const warm = factory.build(warmSpec);
  const installed = factory.build(specs.find(e => e.data?.swarmFortify?.deviceId === 'kinetic_turret'));
  const expected = {
    wpn_autocannon_s: 'rotary', wpn_concussion_cannon_s: 'concussion', wpn_pulse_laser_m: 'pulse',
    wpn_railgun_m: 'rail', wpn_inertial_shunt_s: 'projector', wpn_beam_laser_m: 'beam',
  };
  const heads = new Map();
  for (const plan of Object.values(SWARM_FLOOR_PLANS)) for (const item of plan.wallGuns) {
    const e = offer(item), before = structuredClone(e);
    const root = factory.build(e);
    assert.equal(packagedPropSpec(e), null);
    assert.equal(root.userData.requestAuthoredUpgrade, undefined);
    assert.equal(root.userData.kind, 'pickup');
    assert.ok(Object.hasOwn(expected, item.defId));
    assert.equal(root.name, 'SwarmShopGun_' + expected[item.defId]);
    assert.equal(root.children.length, 2);
    const [steel, lenses] = root.children;
    assert.ok(steel.material.isMeshStandardMaterial && steel.material.vertexColors);
    assert.equal(steel.material.emissive.getHex(), 0);
    assert.ok(lenses.material.isMeshBasicMaterial && lenses.material.vertexColors);
    if (item.pedestal) {
      assert.equal(item.defId, warmSpec.data.swarmFloorPad.defId);
      assert.equal(steel.material.id, installed.children[0].material.id);
      assert.equal(steel.geometry.id, installed.children[0].geometry.id);
      assert.equal(lenses.geometry.id, installed.children[2].geometry.id);
      assert.equal(steel.material.id, warm.children[0].material.id);
      assert.equal(lenses.material.id, warm.children[1].material.id);
      assert.equal(steel.geometry.id, warm.children[0].geometry.id);
      assert.equal(lenses.geometry.id, warm.children[1].geometry.id);
    } else {
      assert.equal(steel.material.id, gunSteelMaterial.id);
      assert.equal(lenses.material.id, gunLensMaterial.id);
    }
    assert.ok((steel.geometry.index.count + lenses.geometry.index.count) / 3 < 2100);
    const bounds = new THREE.Box3().setFromObject(root);
    assert.ok(Math.abs(bounds.max.x - body.radius) < 1e-4 && Math.abs(bounds.min.x + body.radius) < 1e-4);
    assert.ok(bounds.max.z - bounds.min.z > body.radius, 'magazines or side locks widen the overhead profile');
    for (const mesh of root.children) {
      assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite));
      assert.equal(mesh.geometry.attributes.sfGunJoint, undefined);
      assert.ok(mesh.geometry.userData.spacefaceSharedAsset && mesh.material.userData.spacefaceSharedAsset);
    }
    const original = steel.matrixWorld.clone();
    tracker.updatePickupMotion(e, root, 10, .1, null, {});
    root.updateMatrixWorld(true);
    assert.ok(original.equals(steel.matrixWorld) && original.equals(lenses.matrixWorld));
    assert.deepEqual(e,before);
    heads.set(item.defId, steel.geometry.id);
    const resources = root.children.flatMap(mesh => [mesh.geometry, mesh.material]);
    let disposals = 0;
    const retired = () => { disposals++; };
    for (const resource of resources) resource.addEventListener('dispose', retired);
    disposeDetachedObject(root);
    for (const resource of resources) resource.removeEventListener('dispose', retired);
    assert.equal(disposals, 0, item.defId + ' keeps shared GPU resources resident');
    const rebuilt = factory.build(e);
    assert.deepEqual(rebuilt.children.flatMap(mesh => [mesh.geometry.id, mesh.material.id]), resources.map(r => r.id),
      item.defId + ' shares both surfaces after retirement');
    disposeDetachedObject(rebuilt);
  }
  assert.equal(new Set(heads.values()).size, Object.keys(expected).length, 'six distinct weapon castings');
  disposeDetachedObject(warm);
  disposeDetachedObject(installed);
});

test('future gun offers and unrelated turrets retain the explicit packaged body', () => {
  const e = offer({ id: 'future', defId: 'wpn_future' });
  assert.equal(packagedPropSpec(e).file, body.file);
  e.data.swarmFloorPad.defId = 'wpn_autocannon_s';
  e.data.kind = 'cargo';
  assert.equal(packagedPropSpec(e).file, body.file);
});
