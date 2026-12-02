import test from 'node:test';
import assert from 'node:assert/strict';
import { refreshEntityPhysicsIndex } from '../src/core/coreSystem.js';
import { createSimulation } from '../src/core/sim.js';
import { emitIncomingMassCue } from '../src/systems/tacticalAI.js';

test('incoming mass skips fixed Foundry bodies and follows long crossings, live body publication and reused IDs', () => {
  const sim = createSimulation();
  const { state, bus } = sim;
  state.mode = 'flight';
  const player = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 }, radius: 10, hull: 100 });
  state.playerId = player.id;
  assert.equal(state.entityIndex.incomingMassBodies, null, 'ordinary physics uses its existing list');
  const fixedSpec = {
    type: 'station', _noMesh: true, collides: true, radius: 40, hull: 1000,
    pos: { x: 120, z: 0 }, vel: { x: -200, z: 0 },
    physicsBody: { dynamic: false, mass: 600 },
    data: { roomOwner: 'survival-arena', foundryHallPiece: 'obstacle', roomDynamic: false },
  };
  const fixed = sim.spawn(fixedSpec);
  const retainedFixed = sim.spawn({ ...fixedSpec, pos: { x: 140, z: 0 } });
  const rockSpec = {
    type: 'asteroid', collides: true, radius: 8, hull: 1000,
    pos: { x: 2400, z: 0 }, vel: { x: 0, z: 0 }, physicsBody: { dynamic: true, mass: 60 },
  };
  const rock = sim.spawn(rockSpec);
  const events = [];
  bus.on('ai:telegraph', event => events.push(event));
  const index = state.entityIndex;
  const candidates = index.incomingMassBodies;
  const expectCue = (expected) => {
    emitIncomingMassCue(state, bus);
    const projected = events.splice(0);
    const projection = index.incomingMassBodies;
    index.incomingMassBodies = null;
    try {
      emitIncomingMassCue(state, bus);
      assert.deepEqual(projected, events.splice(0), 'the original ordered physics walk agrees');
    } finally {
      index.incomingMassBodies = projection;
    }
    assert.equal(projected[0]?.entityId, expected);
  };
  try {
    assert.ok(index.physicsBodies.includes(fixed));
    assert.deepEqual(candidates, [player, rock]);
    rock.physicsSleeping = true;
    expectCue(undefined);
    rock.physicsSleeping = false;
    rock.vel.x = -2600; // Same-tick motion publication, beyond an ordinary nearby query.
    expectCue(rock.id);

    assert.ok(refreshEntityPhysicsIndex(state, fixed, fixed.occupantGeneration));
    fixed.physicsBody = { ...fixed.physicsBody, dynamic: true };
    assert.ok(refreshEntityPhysicsIndex(state, fixed, fixed.occupantGeneration));
    assert.deepEqual(candidates, [player, fixed, rock], 'same-life re-admission preserves source order');
    expectCue(fixed.id);
    fixed.physicsBody.dynamic = false;
    assert.ok(refreshEntityPhysicsIndex(state, fixed, fixed.occupantGeneration));
    assert.deepEqual(candidates, [player, rock]);
    expectCue(rock.id);

    sim.helpers.removeEntity(fixed.id, { immediate: true });
    const replacement = sim.spawn({ ...rockSpec, id: fixed.id, pos: { x: 80, z: 0 }, vel: { x: -220, z: 0 } });
    assert.equal(replacement.id, fixed.id);
    assert.notEqual(replacement.occupantGeneration, fixed.occupantGeneration);
    assert.deepEqual(candidates, [player, rock, replacement]);
    expectCue(replacement.id);
    sim.helpers.removeEntity(retainedFixed.id, { immediate: true });
    assert.equal(index.incomingMassBodies, null, 'the projection releases after the last fixed piece leaves');
    expectCue(replacement.id);
  } finally {
    sim.dispose();
  }
});
