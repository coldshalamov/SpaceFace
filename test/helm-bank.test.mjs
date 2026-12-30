import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createShipMicroMotionTracker } from '../src/render/shipMicroMotion.js';
import { createBus } from '../src/core/eventBus.js';
import { createDamageRouter, scalarHitToDamagePacket } from '../src/combat/damage.js';
import { createCombatCatalog } from '../src/combat/runtime.js';

test('the damage router holds one moving Wasp, then releases a hull-length-scaled impulse, but never holds yours', () => {
  for (const [heavy, yours] of [[false, false], [true, false], [false, true], [true, true]]) {
    const bus = createBus();
    const tracker = createShipMicroMotionTracker();
    const victim = { id: 3, type: 'ship', team: 2, alive: true, occupantGeneration: 7,
      pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 10, mass: 18,
      hull: 100, hullMax: 100, armorHp: 0, shield: 100, shieldMax: 100, data: { defId: 'ship_wasp' } };
    const state = { tick: 1, playerId: yours ? 3 : 1, combat: { traces: [] },
      entities: new Map([[3, victim], [2, { id: 2, team: 1, alive: true, type: 'ship' }]]),
      settings: { gameplay: { difficulty: 'veteran' } } };
    const damage = createDamageRouter({ state, catalog: createCombatCatalog(), bus, helpers: {} }, { schedule() {} });
    tracker.bindEvents(bus, id => state.entities.get(id));
    const root = new THREE.Group();
    const hull = root.userData.hull = new THREE.Group();
    root.add(hull);
    const pose = t => {
      root.position.x = victim.pos.x;
      root.rotation.y = -victim.rot;
      tracker.updateCraftMicroMotion(victim, root, t, .01, { playerId: state.playerId });
      return hull.getWorldPosition(new THREE.Vector3());
    };
    pose(.99);
    const weaponId = heavy ? 'wpn_concussion_cannon_m' : 'wpn_concussion_cannon_s';
    damage({ attackerId: 2, targetId: 3, origin: { kind: 'weapon', weaponId },
      packet: scalarHitToDamagePacket({ damage: 5, damageType: 'kinetic', pos: { x: 0, z: -10 },
        approach: { x: 0, z: .5 }, normal: { x: 0, z: -1 } }) });
    assert.ok(victim.shield < 100 && victim.hull === 100);
    const contact = pose(1);
    victim.pos.x = 1;
    victim.rot = .25;
    if (yours) {
      for (const t of [1.01, 1.049, 1.05, 1.11, 1.171]) {
        assert.ok(pose(t).distanceTo(root.position) < .5, `your ship is drawn where it is at ${t}`);
      }
      tracker.unbindEvents();
      continue;
    }
    assert.ok(pose(1.049).distanceTo(contact) < 1e-6, 'root motion does not drag the held pose');
    const snap = pose(1.05);
    const distance = heavy ? 6 : 3;
    assert.ok(Math.abs(snap.z - distance) < .001, 'world push survives the turn');
    assert.ok(Math.abs(pose(1.11).z - distance * .5) < .35, 'eases halfway back in 60 ms');
    assert.ok(Math.abs(pose(1.171).z) < .35, 'back under the helm after 120 ms');
    assert.equal(victim.pos.x, 1);
    assert.equal(victim.rot, .25);
    bus.emit('combat:damage', { targetId: 3, targetGeneration: 6, hullDamage: 1 });
    assert.equal(tracker.peekRecord(3).strike.active, false, 'retired occupant cannot freeze a new hull');
    tracker.unbindEvents();
  }
});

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
