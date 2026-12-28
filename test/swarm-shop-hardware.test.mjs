import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { SWARM_FLOOR_PLANS, SWARM_FLOOR_PAD_KIND, swarmPadBody } from '../src/data/swarmFloor.js';
import { createVisualFactory, combatSpawnableExemplarSpecs } from '../src/render/visualFactory.js';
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

test('floor offers show their specific weapon with fixed steel and glass and a single warm family', () => {
  const factory = installVisualOverrides(createVisualFactory(), { releaseMode: true });
  const tracker = createPickupMotionTracker();
  const warmSpec = combatSpawnableExemplarSpecs().find(e => e.data?.swarmFloorPad?.kind === 'wall_gun');
  const warm = factory.build(warmSpec);
  const names = new Set();
  for (const plan of Object.values(SWARM_FLOOR_PLANS)) for (const item of plan.wallGuns) {
    const e = offer(item), before = structuredClone(e);
    const root = factory.build(e);
    assert.equal(packagedPropSpec(e), null);
    assert.equal(root.userData.requestAuthoredUpgrade, undefined);
    assert.equal(root.userData.kind, 'pickup');
    assert.equal(root.children.length, 2);
    const [steel, lenses] = root.children;
    assert.ok(steel.material.isMeshStandardMaterial && steel.material.vertexColors);
    assert.equal(steel.material.emissive.getHex(), 0);
    assert.ok(lenses.material.isMeshBasicMaterial && lenses.material.vertexColors);
    assert.equal(steel.material.id, warm.children[0].material.id);
    assert.equal(lenses.material.id, warm.children[1].material.id);
    if (item.pedestal) assert.equal(steel.geometry.id, warm.children[0].geometry.id);
    assert.ok((steel.geometry.index.count + lenses.geometry.index.count) / 3 < 2100);
    const bounds = new THREE.Box3().setFromObject(root);
    assert.ok(Math.abs(bounds.max.x - body.radius) < 1e-4 && Math.abs(bounds.min.x + body.radius) < 1e-4);
    assert.ok(bounds.max.z - bounds.min.z > body.radius, 'side locks widen the overhead profile');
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
    names.add(root.name);
    disposeDetachedObject(root);
  }
  assert.equal(names.size, 6);
  const again = factory.build(warmSpec);
  assert.equal(again.children[0].geometry.id, warm.children[0].geometry.id);
});

test('future gun offers and unrelated turrets retain the explicit packaged body', () => {
  const e = offer({ id: 'future', defId: 'wpn_future' });
  assert.equal(packagedPropSpec(e).file, body.file);
  e.data.swarmFloorPad.defId = 'wpn_autocannon_s';
  e.data.kind = 'cargo';
  assert.equal(packagedPropSpec(e).file, body.file);
});
