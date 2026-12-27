import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { mining } from '../src/systems/mining.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { swarmChain } from '../src/systems/swarmChain.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';

function bank({ gap = 0.2, wall = false } = {}) {
  const seed = 142;
  const sim = createSimulation({ seed, systems: [runSession, survivalRewards, swarmChain, mining] });
  try {
    const { state, bus } = sim;
    state.mode = 'flight';
    state.playerId = sim.spawn({ type: 'ship', team: 0, isPlayer: true, pos: { x: 60, z: 70 }, hull: 200 }).id;
    state.run = { ...createRunState({ kind: 'survival', seed, ruleset: 'swarm' }),
      phase: 'active', wave: 3, arenaId: 'helios_core' };
    noteSwarmPilotAction(state);
    const hall = ensureFoundryHall(state);
    const x = hall.at.x + (wall ? hall.halfX - 68 : 400), z = hall.at.z + 300;
    const chips = [], paid = [];
    bus.on('combat:rewardPaid', p => paid.push(p));
    bus.on('entity:spawned', p => {
      const e = state.entities.get(p.id);
      if (e?.type === 'pickup' && e.data?.wallet === 'run') chips.push(e);
    });
    const start = state.run.credits;
    for (let i = 0; i < 3; i++) {
      state.simTime = i * gap;
      state.tick = Math.round(state.simTime * 60);
      const victim = sim.spawn({ type: 'ship', team: 1, pos: { x: x - (2 - i) * 28, z },
        vel: i === 2 ? { x: 140, z: 0 } : { x: 0, z: 110 }, hull: 40, radius: 8,
        data: { runCohort: 'survival', runWave: 3, level: 1, lootTableId: 'wasp_swarmer' } });
      victim.alive = false;
      const receipt = { id: victim.id, killerId: state.playerId, simTime: state.simTime, cause: 'body_collision' };
      bus.emit('entity:killed', receipt);
      bus.emit('combat:kill', receipt);
      assert.equal(paid.length, i + 1);
      const payment = paid[i];
      assert.equal(payment.victimId, victim.id);
      assert.equal(payment.wallet, 'run');
      assert.deepEqual(payment.pos, { x: victim.pos.x, y: 0, z });
      assert.deepEqual(payment.vel, { x: victim.vel.x, z: victim.vel.z });
      assert.ok(payment.credits > 0 && payment.xp > 0);
      assert.equal(state.run.credits - start, paid.reduce((sum, p) => sum + p.credits, 0));
      bus.emit('entity:killed', receipt);
      assert.equal(paid.length, i + 1, 'a replayed kill cannot pay again');
    }
    assert.equal(chips.length, 0, 'no second payout left to collect in the wake');
    assert.equal(state.run.credits - start, paid.reduce((sum, p) => sum + p.credits, 0));
    return paid.map(p => p.credits);
  } finally {
    sim.dispose();
  }
}

test('a triple pays once at each kill along the flight path, just like isolated kills', () => {
  assert.deepEqual(bank(), bank({ gap: 5 }));
});

test('steel cannot block a kill payment or move the reward off the victim', () => {
  assert.deepEqual(bank({ wall: true }), bank());
});
