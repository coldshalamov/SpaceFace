import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { makeEntity, stampOccupantGeneration } from '../src/core/entity.js';
import { writePhysicsControl } from '../src/core/physicsAuthority.js';
import { physics } from '../src/core/physics.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { Sg02DynamicBodyOwner, createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';

function ship(id, x, chip = false) {
  return makeEntity({ id, type: 'ship', alive: true, radius: 6, mass: 24,
    pos: { x, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    data: chip ? { collisionTearOff: true } : {},
    physicsBody: { schemaVersion: 1, radius: 6, mass: 24, inertiaY: 48, dynamic: true, revision: 0 } });
}

test('quiet compound contact rechecks its piece and follows a slide to the next one', () => {
  const a = { entity: { id: 1 }, colliders: [{ handle: 1 }] };
  const b = { entity: { id: 2 }, colliders: [{ handle: 2 }, { handle: 3 }] };
  let hit = 2, gathers = 0;
  const owner = {
    _impactMergeRows: new Map(),
    _colliderOwners: new Map(b.colliders.map(collider => [collider.handle, { rec: b, collider }])),
    world: {
      narrowPhase: { contactPairsWith(_handle, visit) { gathers++; visit(2); visit(3); } },
      contactPair(_a, other, visit) { visit({ numSolverContacts: () => +(hit === other.handle) }); },
    },
  };
  const episode = {};
  const touching = () => Sg02DynamicBodyOwner.prototype.hasSolverContact.call(owner, a, b, episode);
  assert.equal(touching(), true);
  assert.equal(touching(), true);
  assert.equal(gathers, 1);
  hit = 3;
  assert.equal(touching(), true);
  assert.equal(episode.colliderB, b.colliders[1]);
  hit = 0;
  assert.equal(touching(), false);
});

for (const restore of ['same pair', 'remapped pair', 'reused id', 'legacy save']) {
  test(`Continue during sustained contact admits only a new impact (${restore})`, async () => {
    const state = createGameState(91), bus = createBus(), hits = [];
    const a = ship(1, -6);
    let b = ship(2, 6);
    state.mode = 'flight';
    state.entityList = [a, b];
    state.entities = new Map([[a.id, a], [b.id, b]]);
    for (const e of state.entityList) stampOccupantGeneration(state, e);
    bus.on('physics:impact', p => hits.push(p.preSolveClosingSpeed));
    const system = Object.create(physics);
    system.init({ state, bus, helpers: {} });
    const owner = system._sg02 = await createSg02DynamicBodyOwner({ publishTelemetry: false });
    const step = () => {
      state.tick++;
      for (const e of [a, b]) writePhysicsControl(e, { source: 'test', mode: 'assisted',
        force: { x: e === a ? 3000 : -3000, y: 0, z: 0 }, maxSpeed: 100 });
      owner.step(1 / 60);
      system._emitSg02ContactImpacts(state);
    };
    try {
      owner.syncFromEntities(state.entityList);
      for (let i = 0; i < 15; i++) step();
      assert.equal(hits.length, 1);
      const saved = JSON.parse(JSON.stringify(system.serialize()));
      const oldWorld = owner.world;
      if (restore === 'remapped pair') {
        const replacement = ship(3, b.pos.x);
        replacement.vel.x = b.vel.x;
        stampOccupantGeneration(state, replacement);
        state.sessionEntityIdRemap = new Map([['1', a.id], ['2', replacement.id]]);
        state.entities.delete(b.id);
        state.entities.set(replacement.id, replacement);
        state.entityList[1] = b = replacement;
      }
      if (restore === 'reused id') {
        stampOccupantGeneration(state, b);
        assert.equal(system.serialize().impactContacts, undefined, 'old native contact cannot follow a new occupant');
      }
      if (restore === 'legacy save') delete saved.impactContacts;
      system.deserialize(saved);
      bus.emit('save:loaded', {});
      assert.ok(owner.world !== oldWorld);
      assert.equal(state.physicsRuntime.nativeRestore.mode, 'body-records');
      if (restore === 'same pair') {
        const nativeTick = owner.tick;
        state.tick++;
        system._updateSg02DynamicAuthority(owner.fixedDt / 2, state);
        assert.equal(owner.tick, nativeTick);
        assert.equal(owner.accumulator, owner.fixedDt / 2);
      }
      step();
      const receipt = owner._impactMergeRows.get(a.id)?.get(b.id)?.receipt;
      assert.ok(receipt?.tick === owner.tick && receipt.preSolveClosingSpeed < 8, 'real sustained force after load');
      const ongoing = restore === 'same pair' || restore === 'remapped pair';
      assert.equal(hits.length, ongoing ? 1 : 2, 'only the saved contact is suppressed');
      if (restore !== 'same pair') return;
      a.pos.x = -8; b.pos.x = 8;
      owner.resyncEntityPose(a); owner.resyncEntityPose(b);
      step();
      assert.equal(owner.hasSolverContact(owner.records.get(a.id), owner.records.get(b.id)), false);
      assert.equal(system.serialize().impactContacts, undefined, 'separation clears the saved episode');
      a.pos.x = -6; b.pos.x = 6;
      a.vel.x = b.vel.x = 0;
      owner.resyncEntityPose(a); owner.resyncEntityPose(b);
      for (let i = 0; i < 15; i++) step();
      assert.equal(hits.length, 2, 'separation re-arms the contact exactly once');
    } finally { owner.dispose(); }
  });
}

test('live contacts and hard re-hits reach collision consequences', async () => {
  const a = ship(1, -20), b = ship(2, 0), chip = ship(3, 80, true), target = ship(4, 100);
  const entities = [a, b, chip, target];
  const state = createGameState(91);
  state.mode = 'flight'; state.entityList = entities; state.entities = new Map(entities.map(e => [e.id, e]));
  const bus = createBus(), impacts = [];
  bus.on('physics:impact', p => impacts.push([p.aId, p.bId, p.preSolveClosingSpeed]));
  const consequenceSystem = Object.create(collisionConsequences);
  consequenceSystem.init({ state, bus, helpers: {} });
  let resolved = 0;
  const resolve = consequenceSystem._resolveContact;
  consequenceSystem._resolveContact = function (...args) { resolved++; return resolve.apply(this, args); };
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
    let reused = 0;
    const pair = owner.world.contactPair.bind(owner.world);
    const step = () => {
      state.tick++;
      owner.step(1 / 60);
      const solved = owner._impactMergeRows.get(a.id)?.get(b.id)?.solved;
      if (solved) {
        const ar = owner.records.get(a.id), br = owner.records.get(b.id);
        owner.world.contactPair = () => assert.fail('a second query for an already solved contact');
        try { assert.ok(owner.hasSolverContact(ar, br)); reused++; }
        finally { owner.world.contactPair = pair; }
      }
      system._emitSg02ContactImpacts(state);
    };
    for (let i = 0; i < 60; i++) {
      writePhysicsControl(a, { source: 'test', mode: 'assisted', force: { x: 3000, y: 0, z: 0 }, maxSpeed: 100 });
      writePhysicsControl(chip, { source: 'test', mode: 'assisted', force: { x: 3000, y: 0, z: 0 }, maxSpeed: 100 });
      step();
    }
    assert.ok(reused > 1, 'the sustained contact used the native force pass');
    assert.ok(chipReceipts > 0, 'the real chip contact produced force receipts');
    assert.equal(impacts.filter(p => p[0] === 1 && p[1] === 2).length, 1, 'quiet sustained contact emits once');
    assert.ok(impacts.some(p => p[0] === 3 || p[1] === 3), 'chip contact is admitted');
    assert.equal(resolved, 2, 'both contacts reach the consequence path');
    const mainImpacts = impacts.filter(p => p[0] === 1 && p[1] === 2);
    const initialSpeed = mainImpacts[0][2];
    writePhysicsControl(a, { source: 'test', mode: 'assisted', force: { x: 300000, y: 0, z: 0 }, maxSpeed: 1000 });
    step();
    assert.equal(impacts.filter(p => p[0] === 1 && p[1] === 2).length, 2, 'a hard shove emits again while still touching');
    assert.equal(resolved, 3, 'hard shove reaches consequences');
    const shove = impacts.filter(p => p[0] === 1 && p[1] === 2)[1];
    assert.ok(shove[2] >= 8 && shove[2] >= initialSpeed * 1.5);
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
    assert.equal(impacts.filter(p => p[0] === 1 && p[1] === 2).length, 3, 'separation rearms the contact');
    assert.equal(resolved, 4, 'fresh contact reaches consequences');

  } finally { consequenceSystem.destroy(); owner.dispose(); }
});
