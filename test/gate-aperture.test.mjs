import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, Scene, Vector3 } from 'three';
import { GateAperture } from '../src/render/vfx/gateAperture.js';

test('only the local gate winds its physical opening and closes the field on departure', t => {
  const field = new GateAperture(new Scene());
  t.after(() => field.dispose());
  const seat = new Group(), body = new Group();
  seat.userData.hull = body;
  seat.position.set(70, 0, 42);
  body.rotation.z = Math.PI / 5;
  const gate = { id: 2, data: { isGate: true, gateTo: 'b', sectorId: 'a', dockRadius: 70 } };
  const state = { playerId: 1, world: { currentSectorId: 'a' }, entities: new Map([[2, gate]]),
    render: { meshes: new Map([[2, seat]]) }, jump: { state: 'IDLE' } };
  assert.equal(field.range({ gateId: 2, shipId: 3, inRange: true }, state), false);
  assert.equal(field.range({ gateId: 2, shipId: 1, inRange: true }, state), true);
  field.update(state, 0);
  field.update(state, 0.45);
  assert.equal(field.mesh.count, 18);
  const up = new Vector3(0, 1, 0).applyQuaternion(field.mesh.quaternion);
  assert.ok(up.distanceTo(new Vector3(1, 0, 0).applyQuaternion(body.quaternion)) < 1e-6);
  const path = field.batch.attributes[1].array;
  const start = path[1], end = path[2];
  state.jump = { via: 'gate', targetSectorId: 'b', state: 'CHARGING', chargeT: 1, chargeNeeded: 1 };
  seat.position.x -= 8192;
  field.update(state, 1.45);
  assert.equal(path[1], start);
  assert.ok(path[2] > end + 0.6);
  assert.ok(field.mesh.position.equals(seat.position));
  assert.equal(field.batch.dropped, 0);
  const tick = field.batch.attributes.map(a => Array.from(a.array));
  field.update(state, 1.45);
  assert.deepEqual(field.batch.attributes.map(a => Array.from(a.array)), tick);
  state.settings = { video: { motionReduce: true } };
  field.update(state, 1.6);
  assert.equal(field.mesh.material.uniforms.uMotion.value, 0);
  seat.visible = false;
  field.update(state, 2);
  assert.equal(field.mesh.visible, false);
  seat.visible = true;
  field.update(state, 3);
  assert.equal(field.mesh.visible, true);
  state.world.currentSectorId = 'b';
  assert.equal(field.update(state, 4), false);
  assert.equal(field.mesh.visible, false);
  assert.equal(field.gateId, null);
});

