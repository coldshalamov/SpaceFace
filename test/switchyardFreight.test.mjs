import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { buildSwitchyardFreight, buildSwitchyardRail } from '../src/render/switchyardFreight.js';
import { createOrdnanceMotionTracker } from '../src/render/ordnanceMotionPresentation.js';
import { applyLocalMotionPose } from '../src/render/instanceLayer/poseOffsets.js';
import { TETHYS_SWITCHYARD } from '../src/data/environmentalMachinery.js';

const freight = (id, loop = 'main') => ({
  id, radius: TETHYS_SWITCHYARD.carRadius, type: 'payload',
  data: { payloadType: 'switchyard_freight', switchyardLoopId: loop, switchyardCarId: loop + '_car_' + id },
});
const rail = railLength => buildSwitchyardRail({ data: { payloadType: 'switchyard_rail', railLength } });
const bounds = root => new THREE.Box3().setFromObject(root, true);

function batches(root) {
  const meshes = [];
  root.traverseVisible(o => {
    if (!o.isMesh) return;
    assert.ok(!Array.isArray(o.material) && o.geometry.groups.length === 0);
    assert.equal(o.geometry.userData.spacefaceSharedAsset, true);
    meshes.push(o);
  });
  assert.equal(meshes.length, 2);
  return meshes;
}

test('Tethys rollers meet the rail crown, and the car can derail and return on the same mount', () => {
  const e = freight(2);
  const root = buildSwitchyardFreight(e);
  const [car] = batches(root);
  const before = bounds(root);
  assert.ok(Math.abs(before.max.x - 1.76 * 1.05 * e.radius) < .001);
  assert.ok(Math.abs(before.min.y - bounds(rail(560)).max.y) < .01);
  assert.equal(car.geometry.userData.parts.filter(p => p.name === 'SwitchyardFreightBogie').length, 2);
  assert.equal(car.geometry.attributes.uv.count, car.geometry.attributes.position.count);
  e.data.switchyardDerailed = true;
  root.userData.updateSwitchyardCar(e);
  assert.equal(root.userData.visualLanguage, 'switchyard-freight-derailed');
  assert.equal(car.rotation.z, .35);
  assert.ok(bounds(root).min.y < -5);
  delete e.data.switchyardDerailed;
  root.userData.updateSwitchyardCar(e);
  assert.equal(root.userData.visualLanguage, 'switchyard-freight');
  assert.ok(before.equals(bounds(root)));
});

test('the track and the coupled car ignore ordnance tumble and restore the wheel contact after recovery', () => {
  const motion = createOrdnanceMotionTracker();
  const e = freight(14);
  const car = buildSwitchyardFreight(e);
  const [body, lamps] = batches(car);
  const track = rail(560);
  const q = { id: 321, type: 'payload', data: { payloadType: 'switchyard_rail' } };
  const start = bounds(car);
  for (const [ent, obj] of [[e, car], [q, track]]) {
    obj.rotation.set(.7, .5, .19);
    for (let i = 0; i < 16; i++) {
      const pose = motion.updateOrdnanceMotion(ent, obj, 3 + i/20, .05, null, { reducedFlash: true });
      if (pose) applyLocalMotionPose(obj, pose);
      assert.deepEqual(obj.rotation.toArray().slice(0, 3), [0, .5, 0]);
    }
  }
  lamps.onBeforeRender();
  assert.equal(lamps.material.emissiveIntensity, 1.6);
  e.data.switchyardDerailed = true;
  motion.updateOrdnanceMotion(e, car, 4, .1);
  assert.equal(body.rotation.z, .35);
  delete e.data.switchyardDerailed;
  motion.updateOrdnanceMotion(e, car, 4.1, .1);
  car.rotation.y = 0;
  assert.ok(bounds(car).equals(start));
});

test('car hardware is shared by route, and only the amber glass pulses per car', () => {
  let time = 0;
  const root = buildSwitchyardFreight(freight(1), () => time);
  const [car, light] = batches(root);
  const [next, other] = batches(buildSwitchyardFreight(freight(2)));
  const [spur, spare] = batches(buildSwitchyardFreight(freight(3,'spur')));
  assert.ok(car.geometry === next.geometry && car.geometry !== spur.geometry);
  // Food travels sealed. The scrap load changes the roof but fits the same cage.
  const loaded = part => part.name === 'SwitchyardBreakersLoad';
  assert.equal(car.geometry.userData.parts.some(loaded), false);
  assert.ok(spur.geometry.userData.parts.find(loaded).count > 0);
  assert.ok(bounds(car).equals(bounds(spur)));
  assert.equal(spur.geometry.attributes.uv.count, spur.geometry.attributes.position.count);
  assert.ok(car.material === next.material && next.material === spur.material);
  assert.ok(light.geometry === other.geometry && other.geometry === spare.geometry);
  assert.ok(light.material !== other.material);
  const initial = other.material.emissiveIntensity;
  const readings = new Set();
  for (time = 0; time < 4; time += .5) {
    light.onBeforeRender();
    readings.add(light.material.emissiveIntensity);
  }
  assert.ok(Math.max(...readings) - Math.min(...readings) > 1);
  assert.equal(other.material.emissiveIntensity, initial);
  root.userData.pickupFlashReduced = true;
  for (time = 0; time < 4; time++) {
    light.onBeforeRender();
    assert.equal(light.material.emissiveIntensity, 1.6);
  }
});

test('two batches cover each real track segment and reuse the opposite segment stock', () => {
  for (const loop of TETHYS_SWITCHYARD.loops) {
    for (const { length } of loop.segments) {
      const root = rail(length);
      const size = bounds(root).getSize(new THREE.Vector3());
      assert.deepEqual(size.toArray().map(n => +n.toFixed(3)), [length,1.2,20]);
      const other = batches(rail(length));
      for (const [i, mesh] of batches(root).entries()) {
        assert.ok(mesh.geometry === other[i].geometry && mesh.material === other[i].material);
        assert.equal(mesh.frustumCulled, false);
      }
    }
  }
});
