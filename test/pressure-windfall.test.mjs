import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation } from '../src/core/sim.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { createRunState } from '../src/core/runState.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { mining } from '../src/systems/mining.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { swarmChain } from '../src/systems/swarmChain.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';

function bank({ gap = 0.2, wall = false, collectEarly = false } = {}) {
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
    const chips = [];
    bus.on('entity:spawned', p => {
      const e = state.entities.get(p.id);
      if (e?.type === 'pickup' && e.data?.wallet === 'run') chips.push(e);
    });
    const start = state.run.credits;
    const collect = chip => bus.emit('pickup:collected', { pickupId: chip.id, collectorId: state.playerId });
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
      assert.equal(chips.length, i + 1);
      if (collectEarly && i === 0) collect(chips[0]);
    }
    const wake = chips.map(c => {
      const kick = consumePhysicsCommand(c)?.impulses?.[0];
      if (!kick) return null;
      return [Math.round(c.pos.x - x + c.vel.x + kick.x / c.mass),
        Math.round(c.pos.z - z + c.vel.z + kick.z / c.mass)];
    });
    for (const chip of chips) { collect(chip); collect(chip); }
    const value = chips.reduce((sum, c) => sum + c.data.credits, 0);
    assert.ok(value > 0);
    assert.equal(state.run.credits - start, value);
    return { wake, value, ttl: chips.map((c, i) => c.data.despawnAt - i * gap) };
  } finally {
    sim.dispose();
  }
}

test('a triple sweeps its actual drops down the final flight path without a second payout', () => {
  const triple = bank();
  const singles = bank({ gap: 5 });
  assert.deepEqual(triple.wake, [[40, 0], [80, 0], [120, 0]]);
  assert.deepEqual(singles.wake, [null, null, null]);
  assert.equal(triple.value, singles.value);
  assert.deepEqual(triple.ttl, singles.ttl);
});

test('the wake stops before steel and leaves claimed chips alone', () => {
  assert.deepEqual(bank({ wall: true }).wake, [[40, 0], null, null]);
  assert.deepEqual(bank({ collectEarly: true }).wake, [null, [80, 0], [120, 0]]);
});
