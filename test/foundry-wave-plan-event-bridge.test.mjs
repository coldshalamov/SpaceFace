import assert from 'node:assert/strict';
import test from 'node:test';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import { FOUNDRY_ARENA_ID as arenaId } from '../src/data/survivalArenas.js';
import { planFoundryVisualReserve } from '../src/runtime/foundryVisualReservePlan.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';

test('the Foundry wave receipt preserves the exact reserve on launch and later rounds', () => {
  for (const wave of [1, 6, 12]) {
    const plan = planWave({
      arenaId, seed: 73311, wave, mode: 'swarm', swarmStake: 'ironbound',
      teachOpening: wave === 1, buildSummary: { dominant: 'collision' },
    });
    const result = projectBridgeEvent('run:wavePlanned', { wave, tick: 120, plan });
    assert.equal(result.reason, 'adapter');
    assert.equal(result.dropped, false);
    const restored = structuredClone(result.flat);
    assert.equal(restored.wave, wave);
    assert.equal(restored.tick, 120);
    for (const key of ['wave', 'concurrent', 'spawnCap', 'killTarget']) {
      assert.equal(restored.plan.swarm[key], plan.swarm[key]);
    }
    assert.deepEqual(restored.plan.swarm.roster, plan.swarm.roster);
    assert.deepEqual(
      restored.plan.schedule.map(({ count, debut, wall, characterScoreId, rideFreight }) =>
        [count, debut, wall, characterScoreId, rideFreight]),
      plan.schedule.map(({ count, debut, wall, characterScoreId, rideFreight }) =>
        [count, debut, wall, characterScoreId, rideFreight]),
    );
    const authority = planFoundryVisualReserve(plan, { arenaId });
    assert.ok(authority?.reserveCapacity > 0);
    assert.deepEqual(planFoundryVisualReserve(restored.plan, { arenaId }), authority);
  }
});

test('the bridge keeps special schedule identities without carrying simulation state', () => {
  const entry = {
    enemyId: 'wasp_swarmer', count: 1, atTick: 42, wall: true, characterScoreId: 'character-score',
    positions: [{ x: 1, z: 2 }],
  };
  const plan = { mode: 'swarm', schedule: [entry], packages: [entry], swarm: {} };
  const { flat } = projectBridgeEvent('run:wavePlanned', { wave: 31, plan });
  const { positions, ...expected } = entry;
  assert.deepEqual(flat.plan.schedule, [expected]);
  assert.deepEqual(flat.plan.packages, [expected]);
});
