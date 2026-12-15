import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { save } from '../src/save/saveSystem.js';

function body(id, type, pos, vel, extra = {}) {
  return { id, type, alive: true, collides: true, radius: type === 'ship' ? 3 : 2,
    mass: type === 'ship' ? 10 : 20, hull: 1000, hullMax: 1000, pos, prevPos: { ...pos }, vel,
    rot: 0, angVel: 0, data: { tag: `pierce-${id}` }, flags: { persistent: true },
    physicsBody: { schemaVersion: 1, radius: type === 'ship' ? 3 : 2,
      mass: type === 'ship' ? 10 : 20, inertiaY: type === 'ship' ? 90 : 40,
      dynamic: true, shape: 'ball', material: type === 'ship' ? 'station' : 'rock', ccd: true, revision: 0 },
    ...extra };
}

test('a piercing-throw hit after a body-record Continue receipt stamps the live tick', async () => {
  const sim = createSimulation({ seed: 17, systems: [physics, save] });
  const state = sim.state;
  state.mode = 'flight';
  const player = sim.spawn({ ...body(1, 'ship', { x: -100, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }), isPlayer: true });
  state.playerId = player.id;
  const rock = sim.spawn(body(2, 'asteroid', { x: 0, y: 0, z: 0 }, { x: 100, y: 0, z: 0 }));
  const target = sim.spawn(body(3, 'ship', { x: 60, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }));
  const system = sim.registry.get('physics'), saver = sim.registry.get('save');
  try {
    assert.equal(await system.prepareBackend(state), true);
    const envelope = saver.serialize('pierce-after-continue');
    assert.equal(saver.loadEnvelope(envelope, 'pierce-after-continue'), true);
    assert.deepEqual(state.physicsRuntime.nativeRestore, { mode: 'body-records', exact: true, reason: null });
    const liveRock = state.entityList.find(e => e.data?.tag === 'pierce-2');
    const liveTarget = state.entityList.find(e => e.data?.tag === 'pierce-3');
    assert.ok(liveRock && liveTarget, 'Continue restored the thrown rock and target');
    liveRock.carry = { pierce: 1, bounce: 0, flame: 0, knock: 0, expiresTick: state.tick + 240 };
    const owner = system._sg02;
    let receipt = null, receiptTick = null;
    for (let step = 1; step <= 80 && !receipt; step++) {
      state.tick += 1; state.simTime = state.tick / 60;
      owner.step(1 / 60, state.tick);
      for (const row of owner.drainContactImpacts()) {
        if ((row.aId === liveRock.id && row.bId === liveTarget.id)
          || (row.aId === liveTarget.id && row.bId === liveRock.id)) {
          receipt = row; receiptTick = owner.tick;
        }
      }
    }
    assert.ok(receipt, 'the thrown rock pierced the light hull after Continue');
    assert.ok(receiptTick > 5, 'the hit happened several ticks after Continue');
    assert.equal(receipt.tick, receiptTick,
      'the piercing contact hook must stamp the live owner tick, not the staged pre-Continue owner');
  } finally { system._sg02?.dispose?.(); sim.dispose(); }
});
