// A01-03 — the eight drops are drawn, and drawn apart from chips and the repair cell.
import assert from 'node:assert/strict';
import test from 'node:test';

import * as THREE from 'three';
import { createVisualFactory, invalidateVisualFactoryCaches, setFactoryPresentationNow } from '../src/render/visualFactory.js';
import { createCrowdDraw } from '../src/render/instanceLayer/bodyArchetypes.js';
import { createPickupMotionTracker } from './helpers/pickupMotionHarness.mjs';
import { lootTrailColorFor } from '../src/render/vfx/handlers/shared.js';
import { SWARM_DROP_DEFS, SWARM_DROP_KIND } from '../src/data/swarmDrops.js';

globalThis.__SF_VISUAL_FACTORY_THROW__ = true;
test.afterEach(() => invalidateVisualFactoryCaches());

const drop = (dropId, id = 1) => ({
  id, alive: true, type: 'pickup', radius: 5, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
  data: { kind: SWARM_DROP_KIND, dropId, swarmDrop: true, amount: 1 },
});

test('every drop builds its own cartridge, hued per drop, with the pickup contract intact', () => {
  const factory = createVisualFactory();
  const hues = new Set();
  for (const def of SWARM_DROP_DEFS) {
    const g = factory.build(drop(def.id));
    assert.equal(g.name, 'SF_SwarmDrop', def.id);
    assert.equal(g.userData.visualLanguage, 'swarm-drop');
    assert.ok(g.userData.gem, 'cartridge target intact');
    assert.equal(g.userData.pickupHalo, null, 'no rings around things, owner 2026-11-23');
    hues.add(g.userData.lensMaterial.emissive.getHexString());
  }
  assert.equal(hues.size, SWARM_DROP_DEFS.length, 'all eight hues differ');
  const repair = factory.build({ ...drop('x'), data: { kind: 'swarm_repair', swarmRepair: true, amount: 1 } });
  assert.notEqual(repair.name, 'SF_SwarmDrop');
});

test('same-hue drops keep independent turns and flashes across direct and warmed draws', t => {
  const scene = new THREE.Scene();
  const factory = createVisualFactory();
  const tracker = createPickupMotionTracker();
  const entities = [drop('magnet', 41), drop('magnet', 42)];
  const roots = entities.map(e => factory.build(e));
  scene.add(...roots);
  const bodies = roots.map(root => root.userData.gem);
  const lenses = roots.map(root => root.userData.lensMaterial);
  let batch;
  const crowd = createCrowdDraw(scene, { onMeshCreated(mesh) {
    mesh.userData.sfPoolAdmissionLatched = true;
    batch = mesh;
  } });
  t.after(() => { crowd.dispose(); setFactoryPresentationNow(null); });
  crowd.warm(factory.build(drop('magnet', 99)));
  const source = batch.material[1];
  assert.ok(lenses.every(lens => lens !== source && lens.pickupPulseSource === source));
  assert.notEqual(lenses[0], lenses[1]);
  const sample = time => {
    setFactoryPresentationNow(time);
    for (let i = 0; i < roots.length; i++) {
      tracker.updatePickupMotion(entities[i], roots[i], time, 1 / 60, null,
        { reducedMotion: i === 0, reducedFlash: i === 1 });
    }
    crowd.sync(roots);
    for (const body of bodies) if (body.visible) body.onBeforeRender();
  };
  const intensity = i => (batch.instanceColor.getZ(i) - 1) * source.emissiveIntensity;
  const matrix = i => {
    const m = new THREE.Matrix4();
    batch.getMatrixAt(i, m);
    return m.elements;
  };

  sample(1);
  assert.ok(bodies.every(body => body.visible));
  const direct = bodies.map(body => body.matrixWorld.elements.map(Math.fround));
  const light = lenses.map(lens => lens.emissiveIntensity);
  const yaw = bodies.map(body => body.rotation.y);
  batch.userData.sfAdmittedOnce = true;
  crowd.sync(roots);
  assert.equal(batch.count, 2);
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(matrix(i), direct[i], 'the first retained pose matches the direct one');
    assert.ok(Math.abs(intensity(i) - light[i]) < 1e-5);
    assert.equal(bodies[i].visible, false);
  }
  const poseVersion = batch.instanceMatrix.version;
  const colorVersion = batch.instanceColor.version;
  crowd.sync(roots);
  assert.equal(batch.instanceMatrix.version, poseVersion, 'a held clock leaves transforms resident');
  assert.equal(batch.instanceColor.version, colorVersion, 'a held clock leaves colours resident');

  sample(1.5);
  assert.equal(bodies[0].rotation.y, yaw[0], 'reduced motion keeps the tracker pose');
  assert.ok(Math.abs(intensity(0) - light[0]) > 0.01, 'the still cartridge can still pulse');
  assert.ok(Math.abs(bodies[1].rotation.y - yaw[1] - 0.8) < 1e-6, 'the other turns at 1.6 rad/s');
  assert.equal(intensity(1), 1.8, 'reduced flash keeps a steady lens while turning');
  assert.deepEqual(matrix(1), bodies[1].matrixWorld.elements.map(Math.fround));
  assert.notDeepEqual(matrix(1), direct[1]);
  assert.equal(source.emissiveIntensity, 1.8);
  assert.deepEqual(lenses.map(lens => lens.emissiveIntensity), light, 'neither private lens was used as scratch');
});

test('a drop pulls its own loot-trail colour, not ore amber or repair mint', () => {
  const c = lootTrailColorFor(drop('magnet'));
  assert.notEqual(c, '#84ffd2');
  assert.notEqual(c, '#d8a050');
});
