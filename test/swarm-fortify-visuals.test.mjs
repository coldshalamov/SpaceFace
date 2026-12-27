import test from 'node:test';
import assert from 'node:assert/strict';
import { Raycaster, Vector3 } from 'three';
import { buildSwarmFortifyVisual } from '../src/render/swarmFortifyVisuals.js';
import { SWARM_FLOOR_WALL_GUN_RISE_S } from '../src/data/swarmFloor.js';
import { applyKineticTurretShotPresentation } from '../src/core/simLaneMain.js';

function structure(deviceId, health = 140) {
  return { radius: 12, alive: true, hull: health, hullMax: 140, data: { swarmFortify: { deviceId } } };
}

test('Fortify hardware resources survive retiring another instance and do not share health state', () => {
  const first = buildSwarmFortifyVisual(structure('gravity_beacon'));
  const secondEntity = structure('gravity_beacon');
  const second = buildSwarmFortifyVisual(secondEntity);
  assert.equal(first.children[0].geometry, second.children[0].geometry, 'instances share the finite hardware geometry');
  let disposed = 0;
  first.children[0].geometry.addEventListener('dispose', () => disposed++);
  first.children[0].geometry.dispose();
  first.children[0].material.dispose();
  assert.equal(disposed, 0, 'one retired entity cannot evict the shared kit');

  const healthy = second.children[2].material;
  first.userData.updateRuntimeState(structure('gravity_beacon', 20));
  assert.notEqual(first.children[2].material, healthy);
  assert.equal(second.children[2].material, healthy, 'damage changes only the affected emitter');
  const snapshot = JSON.stringify(secondEntity);
  second.userData.updateRuntimeState(secondEntity);
  assert.equal(JSON.stringify(secondEntity), snapshot, 'presentation never writes simulation health');
  secondEntity.alive = false;
  second.userData.updateRuntimeState(secondEntity);
  assert.notEqual(second.children[2].material, healthy, 'a destroyed device visibly powers down');
});

test('each Fortify device has physical hardware inside its collision footprint', () => {
  for (const deviceId of ['gravity_beacon', 'repulsor_pylon', 'tesla_pair', 'kinetic_turret', 'reflector_fin']) {
    const model = buildSwarmFortifyVisual(structure(deviceId));
    assert.equal(model.userData.interactionKind, 'fortify-structure');
    for (const child of model.children) {
      const positions = child.geometry.getAttribute('position');
      for (let i = 0; i < positions.count; i++) {
        assert.ok(Math.hypot(positions.getX(i), positions.getZ(i)) <= 1.02,
          `${deviceId} hardware protrudes outside the physical footprint`);
      }
      assert.ok(!child.material.transparent, 'hardware is solid geometry, not a transparent card');
    }
  }
  assert.equal(buildSwarmFortifyVisual(structure('missing-device')), null);
});

test('Fortify outriggers leave daylight between both forks and both teeth at lower cost', () => {
  for (const [id, legs, offset, oldTriangles] of [
    ['gravity_beacon', 3, 0, 3304], ['repulsor_pylon', 4, 0, 3988],
    ['tesla_pair', 4, Math.PI / 4, 6492], ['kinetic_turret', 4, Math.PI / 4, 3196],
  ]) {
    const model = buildSwarmFortifyVisual(structure(id));
    model.scale.setScalar(1);
    model.updateMatrixWorld(true);
    assert.equal(model.children.length, 3);
    let triangles = 0, bytes = 0;
    for (const { geometry: g } of model.children) {
      triangles += (g.index?.count ?? g.attributes.position.count) / 3;
      bytes += g.index?.array.byteLength ?? 0;
      for (const a of Object.values(g.attributes)) bytes += a.array.byteLength;
    }
    assert.ok(triangles < oldTriangles && bytes < oldTriangles * 3 * 32, id);
    // Start below the working head. The pin crosses the slot, and the two
    // teeth land on opposite sides of a second gap at the end of the foot.
    const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0), 0, .4);
    for (let i = 0; i < legs; i++) {
      const a = offset + i * 2 * Math.PI / legs;
      const c = Math.cos(a), s = Math.sin(a);
      const height = (x, z) => {
        ray.ray.origin.set(c * x - s * z, .16, s * x + c * z);
        return ray.intersectObjects(model.children)[0]?.point.y;
      };
      assert.equal(height(.56, 0), undefined, id);
      assert.ok(height(.76, 0) > 0, id);
      assert.equal(height(.926, 0), undefined, id);
      for (const side of [-1, 1]) {
        assert.ok(height(.56, .14 * side) > .1, id);
        assert.ok(height(.926, .09 * side) < -.09, id);
      }
    }
  }
});

test('turret hardware faces the canonical shot heading without turning its physical body', () => {
  const entity = structure('kinetic_turret');
  entity.rot = 0.25;
  entity.data.swarmFortify.aimHeading = Math.PI / 2;
  const model = buildSwarmFortifyVisual(entity);
  const snapshot = JSON.stringify(entity);
  model.userData.updateRuntimeState(entity);
  assert.equal(model.children[0].rotation.y, -(Math.PI / 2 - entity.rot));
  assert.equal(JSON.stringify(entity), snapshot);
});

test('a worker turret rises, turns once and mirrors only the live occupant’s shots', () => {
  const entity = { ...structure('kinetic_turret'), id: 3, occupantGeneration: 7, pos: { y: 0 }, rot: 0.25 };
  const mark = entity.data.swarmFortify;
  const riseAt = 10;
  const duration = SWARM_FLOOR_WALL_GUN_RISE_S;
  Object.assign(mark, { floorRiseAt: riseAt, operational: false, ammo: 32, aimHeading: 0.5 });
  const model = buildSwarmFortifyVisual(entity);
  const [housing, , emitter] = model.children;
  const earlyDepth = housing.position.y;
  const earlyRotation = housing.rotation.y;
  const off = emitter.material;
  model.userData.updateRuntimeState(entity, riseAt + duration / 2);
  assert.ok(housing.position.y > earlyDepth);
  assert.ok(housing.rotation.y > earlyRotation && housing.rotation.y < mark.aimHeading);
  assert.equal(emitter.material, off);
  model.userData.updateRuntimeState(entity, riseAt + duration + 0.01);
  assert.equal(housing.rotation.y, -(mark.aimHeading - entity.rot));
  assert.equal(housing.rotation.y - earlyRotation, 2 * Math.PI);
  assert.notEqual(emitter.material, off, 'the worker’s spawn stamp is enough to finish the rise');

  const entities = new Map([[entity.id, entity]]);
  const shot = { ownerId: entity.id, ownerGeneration: 7, fortifyDeviceId: 'kinetic_turret', dir: 1.25, ammoRemaining: 0 };
  applyKineticTurretShotPresentation(entities, { ...shot, ownerGeneration: 6 });
  assert.equal(mark.aimHeading, 0.5);
  assert.equal(mark.ammo, 32);
  applyKineticTurretShotPresentation(entities, shot);
  model.userData.updateRuntimeState(entity, riseAt + duration + 0.02);
  assert.equal(housing.rotation.y, -1);
  assert.equal(mark.operational, true);
  assert.equal(mark.ammo, 0);
  assert.equal(emitter.material, off);
});
