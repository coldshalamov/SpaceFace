import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { makeEntity } from '../src/core/entity.js';
import { writePhysicsControl } from '../src/core/physicsAuthority.js';
import { physics } from '../src/core/physics.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';

function ship(id, x, chip = false) {
  return makeEntity({ id, type: 'ship', alive: true, radius: 6, mass: 24,
    pos: { x, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    data: chip ? { collisionTearOff: true } : {},
    physicsBody: { schemaVersion: 1, radius: 6, mass: 24, inertiaY: 48, dynamic: true, revision: 0 } });
}

test('live contact emits once until separation, and tear-off chips emit none', async () => {
  const a = ship(1, -20), b = ship(2, 0), chip = ship(3, 80, true), target = ship(4, 100);
  const entities = [a, b, chip, target];
  const state = createGameState(91);
  state.mode = 'flight'; state.entityList = entities; state.entities = new Map(entities.map(e => [e.id, e]));
  const bus = createBus(), impacts = [];
  bus.on('physics:impact', p => impacts.push([p.aId, p.bId, p.preSolveClosingSpeed]));
  const system = Object.create(physics);
  system.init({ state, bus, helpers: {} });
  const owner = system._sg02 = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  try {
    owner.syncFromEntities(entities);
    let chipReceipts = 0;
    const drain = owner.drainContactImpacts.bind(owner);
    owner.drainContactImpacts = () => {
      const receipts = drain();
      chipReceipts += receipts.filter(r => r.aId === 3 || r.bId === 3).length;
      return receipts;
    };
    const step = () => { state.tick++; owner.step(1 / 60); system._emitSg02ContactImpacts(state); };
    for (let i = 0; i < 60; i++) {
      writePhysicsControl(a, { source: 'test', mode: 'assisted', force: { x: 3000, y: 0, z: 0 }, maxSpeed: 100 });
      writePhysicsControl(chip, { source: 'test', mode: 'assisted', force: { x: 3000, y: 0, z: 0 }, maxSpeed: 100 });
      step();
    }
    assert.ok(chipReceipts > 0, 'the real chip contact produced force receipts');
    assert.equal(impacts.length, 1, 'quiet sustained contact emits once');
    const initialSpeed = impacts[0][2];
    writePhysicsControl(a, { source: 'test', mode: 'assisted', force: { x: 300000, y: 0, z: 0 }, maxSpeed: 1000 });
    step();
    assert.equal(impacts.length, 2, 'a hard shove emits again while still touching');
    assert.deepEqual(impacts[1].slice(0, 2), [1, 2]);
    assert.ok(impacts[1][2] >= 8 && impacts[1][2] >= initialSpeed * 1.5);
    a.pos.x = -100; a.pos.z = 0; a.vel.x = 0;
    b.pos.x = 0; b.pos.z = 0; b.vel.x = 0;
    owner.resyncEntityPose(a); owner.resyncEntityPose(b);
    step();
    a.pos.x = -20; a.pos.z = 0; a.vel.x = 0;
    b.pos.x = 0; b.pos.z = 0; b.vel.x = 0;
    owner.resyncEntityPose(a); owner.resyncEntityPose(b);
    for (let i = 0; i < 60; i++) {
      writePhysicsControl(a, { source: 'test', mode: 'assisted', force: { x: 3000, y: 0, z: 0 }, maxSpeed: 100 });
      step();
    }
    assert.equal(impacts.length, 3, 'separation rearms the contact');
    assert.deepEqual(impacts[2].slice(0, 2), [1, 2]);
  } finally { owner.dispose(); }
});
