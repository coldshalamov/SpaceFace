import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { FOUNDRY_ARENA_ID } from '../src/data/survivalArenas.js';
import { swarmStakeFor } from '../src/data/swarmStakes.js';
import { combat } from '../src/systems/combat.js';
import { runSession } from '../src/systems/runSession.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { dailySeedForDateKey } from '../src/systems/survivalRecords.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { SURVIVAL_COHORT_TAG } from '../src/systems/waveMaterialization.js';

const SYSTEMS = [combat, spawnBudget, runSession, survivalRewards, survivalWave, survivalRun];

// Same flight harness as first-hour-swarm-route. Stop at the first live clear.
function makeRun(t, seed) {
  const sim = createSimulation({ seed, systems: SYSTEMS });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  state.mode = 'flight';
  const pilot = sim.spawn({ type: 'ship', team: 0, isPlayer: true, hull: 200, hullMax: 200,
    radius: 14, pos: { x: 825, z: -350 }, vel: { x: 0, z: 0 } });
  state.playerId = pilot.id;
  const clears = [];
  const awards = [];
  bus.on('run:waveCleared', (p) => clears.push(p));
  bus.on('run:awarded', (p) => awards.push(p));
  const shootOne = () => {
    const victim = [...state.entities.values()].find((e) =>
      e.id !== pilot.id && e.alive && e.data?.runCohort === SURVIVAL_COHORT_TAG);
    if (!victim) return;
    noteSwarmPilotAction(state);
    bus.emit('projectile:hit', {
      targetId: victim.id, ownerId: pilot.id, pos: victim.pos, weaponId: 'wpn_pulse_laser_s',
      damagePacket: { channels: { kinetic: 1e6 }, subsystemShare: 0, flags: {} },
    });
  };
  const stepToClear = () => {
    for (let i = 0; i < 9000; i += 1) {
      sim.step();
      if (i % 6 === 0) shootOne();
      if (clears.length) return clears[0];
    }
    assert.fail(`round ${state.run.wave} never cleared (phase: ${state.run.phase})`);
  };
  return { state, bus, awards, stepToClear };
}

const dailyDateKey = '2026-12-14';
for (const [name, setup] of [
  ['Daily', { dailyDateKey, seed: dailySeedForDateKey(dailyDateKey), swarmStake: 'exhibition' }],
  ['Round 11 checkpoint', { startWave: 11, seed: 7, swarmStake: 'contender' }],
]) {
  test(`${name} pays stake-scaled Scrap for a full cohort clear in addition to kill pay`, (t) => {
    const { state, bus, awards, stepToClear } = makeRun(t, setup.seed);
    bus.emit('run:beginRequested', {
      kind: 'survival', ruleset: 'swarm', arenaId: FOUNDRY_ARENA_ID, zeroScrapOpening: true, ...setup,
    });
    if (setup.dailyDateKey) assert.equal(state.run.telemetry.dailyDateKey, setup.dailyDateKey);
    assert.equal(state.run.credits, 0);
    bus.emit('run:loadoutReady', {});
    const clear = stepToClear();
    const wave = setup.startWave ?? 1;
    assert.equal(clear.wave, wave);
    assert.equal(clear.runWave, wave);
    assert.equal(clear.completionKind, 'cohort');
    assert.equal(clear.starved, false);
    assert.ok(clear.killed > 0);

    const expected = Math.round(50 * wave * swarmStakeFor(setup.swarmStake).earn);
    const clearAwards = awards.filter((p) => p.reason === 'wave_cleared');
    assert.deepEqual(clearAwards.map((p) => p.credits), [expected], 'exactly one clear award');
    const otherPay = awards.reduce((sum, p) => sum + (p.reason === 'wave_cleared' ? 0 : p.credits), 0);
    assert.equal(state.run.credits - otherPay, expected, 'the clear reached the run wallet');
  });
}
