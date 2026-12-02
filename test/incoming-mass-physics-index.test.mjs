import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { emitIncomingMassCue } from '../src/systems/tacticalAI.js';

test('incoming mass skips fixed Foundry bodies and follows long crossings, live body changes and reused IDs', () => {
  const sim = createSimulation();
  const { state, bus } = sim;
  state.mode = 'flight';
  const player = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 }, radius: 10, hull: 100 });
  state.playerId = player.id;
  const fixed = sim.spawn({
    type: 'station', _noMesh: true, collides: true, radius: 40, hull: 1000,
    pos: { x: 120, z: 0 }, vel: { x: -200, z: 0 },
    physicsBody: { dynamic: false, mass: 600 },
    data: { roomOwner: 'survival-arena', foundryHallPiece: 'obstacle', roomDynamic: false },
  });
  const rockSpec = {
    type: 'asteroid', collides: true, radius: 8, hull: 1000,
    pos: { x: 2400, z: 0 }, vel: { x: 0, z: 0 }, physicsBody: { dynamic: true, mass: 60 },
  };
  const rock = sim.spawn(rockSpec);
  const events = [];
  bus.on('ai:telegraph', event => events.push(event));
  const index = state.entityIndex;
  assert.equal(index.ready, true);
  const expectCue = (expected) => {
    emitIncomingMassCue(state, bus);
    const indexed = events.splice(0);
    index.ready = false;
    try {
      emitIncomingMassCue(state, bus);
      assert.deepEqual(indexed, events.splice(0), 'the fallback walk agrees');
    } finally {
      index.ready = true;
    }
    assert.deepEqual(indexed.map(event => event.entityId), expected === undefined ? [] : [expected]);
  };
  try {
    assert.ok(index.physicsBodies.includes(fixed));
    rock.physicsSleeping = true;
    const velocity = Object.getOwnPropertyDescriptor(fixed, 'vel');
    let velocityReads = 0;
    Object.defineProperty(fixed, 'vel', { configurable: true, get() {
      velocityReads++;
      return velocity.value;
    } });
    try {
      expectCue(undefined);
      assert.equal(velocityReads, 0, 'the fixed hall piece is rejected before reading its velocity');
    } finally {
      Object.defineProperty(fixed, 'vel', velocity);
    }
    rock.physicsSleeping = false;
    rock.vel.x = -2600; // Same-tick motion publication, beyond an ordinary nearby query.
    expectCue(rock.id);

    fixed.physicsBody = { ...fixed.physicsBody, dynamic: true };
    expectCue(fixed.id);
    fixed.physicsBody.dynamic = false;
    expectCue(rock.id);

    sim.helpers.removeEntity(fixed.id, { immediate: true });
    const replacement = sim.spawn({ ...rockSpec, id: fixed.id, pos: { x: 80, z: 0 }, vel: { x: -220, z: 0 } });
    assert.equal(replacement.id, fixed.id);
    assert.notEqual(replacement.occupantGeneration, fixed.occupantGeneration);
    expectCue(replacement.id);
  } finally {
    sim.dispose();
  }
});
