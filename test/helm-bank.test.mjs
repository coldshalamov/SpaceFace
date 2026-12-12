import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createShipMicroMotionTracker } from '../src/render/shipMicroMotion.js';
import { createBus } from '../src/core/eventBus.js';

function fly(id, reducedMotion = false) {
  const tracker = createShipMicroMotionTracker();
  tracker.bindEvents(createBus());
  const mesh = new THREE.Group();
  const hull = mesh.userData.hull = new THREE.Group();
  mesh.add(hull);
  const actuators = { main: 0, reverse: 0, lateral: 0, yaw: 0 };
  const entity = { id: 8, type: 'ship', isPlayer: true, alive: true,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, radius: 16,
    bank: 0, pitch: 0, data: { defId: id }, _flightFrame: { actuators } };
  let t = 0, path = 0;
  function turn(frames, yaw, bend, speed = 150, torque = 0) {
    for (let i = 0; i < frames; ++i) {
      t += 1 / 60;
      path += bend / 60;
      entity.rot += yaw / 60;
      entity.angVel = yaw;
      actuators.yaw = torque;
      entity.vel.x = speed * Math.cos(path);
      entity.vel.z = speed * Math.sin(path);
      hull.rotation.set(entity.bank, 0, 0);
      tracker.updateCraftMicroMotion(entity, mesh, t, 1 / 60, { motionReduce: reducedMotion });
    }
    assert.equal(mesh.children.length, 1);
    assert.equal(hull.rotation.y, 0, 'heading stays on the root');
    return hull.rotation.x;
  }
  return { entity, turn };
}

test('actual path bends load the inside wing, mirrored and distinct from a zero-speed pivot', () => {
  for (const id of ['ship_kestrel', 'ship_wasp', 'ship_mule', 'ship_hornet']) {
    const right = fly(id);
    const bank = right.turn(24, 2, 2);
    assert.ok(bank > 0.25, id);
    assert.ok(Math.abs(bank + fly(id).turn(24, -2, -2)) < 0.025, id);
    assert.ok(fly(id).turn(24, 2, 0, 0) < bank * 0.45, id);
    assert.ok(fly(id, true).turn(24, 2, 2) < bank * 0.45, id);
    assert.ok(right.turn(6, 0.45, 0.8, 150, -130) > 0, 'checking yaw cannot reverse the wing');
    assert.ok(Math.abs(right.turn(85, 0, 0)) < 0.025, 'level flight returns to trim');
  }
  assert.ok(fly('ship_wasp').turn(6, 2, 2) > fly('ship_mule').turn(6, 2, 2) * 1.5);
});

test('impact roll and tumble recovery survive the normal helm pose', () => {
  for (const key of ['externalShove', 'tumbleRecover']) {
    const { entity, turn } = fly('ship_hornet');
    entity.presentation = { [key]: { bank: -0.3 } };
    entity.bank = -0.3;
    assert.ok(turn(5, 0, 0) < -0.27);
    assert.equal(entity.bank, -0.3);
  }
});
