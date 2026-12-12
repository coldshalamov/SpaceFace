import assert from 'node:assert/strict';
import test from 'node:test';
import { createRunState } from '../src/core/runState.js';
import { createSimulation } from '../src/core/sim.js';
import { SWARM_ENCORE_WAVE, swarmFodderRoster, swarmActFor } from '../src/data/swarmMode.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { swarmArena } from '../src/systems/swarmArena.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';

test('Keep Going spends the ordinary entrance slots on mixed pursuit, then returns to the breaker yard', () => {
  for (const seed of [31, 907]) {
    const plan = wave => planWave({ wave, seed, arenaId: 'cryo_drift', mode: 'swarm' });
    const encore = plan(SWARM_ENCORE_WAVE);
    const opening = encore.schedule.slice(0, 4);
    assert.deepEqual(opening.map(e => e.enemyId).sort(), swarmFodderRoster(SWARM_ENCORE_WAVE).map(e => e.enemyId).sort());
    assert.equal(encore.swarm.boss, false);
    const next = plan(SWARM_ENCORE_WAVE + 1);
    assert.equal(next.swarm.act?.id, swarmActFor(SWARM_ENCORE_WAVE + 1).id);
  }
});

test('the encore restocks an empty gate court beside the pilot without double-filling', t => {
  const seed = 421;
  const sim = createSimulation({ seed, systems: [swarmArena] });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  state.mode = 'flight';
  const arenaId = 'helios_core';
  const wave = SWARM_ENCORE_WAVE;
  state.playerId = sim.spawn({ type: 'ship', isPlayer: true, team: 0, pos: { x: 810, z: 80 }, radius: 14 }).id;
  state.run = { ...createRunState({ kind: 'survival', ruleset: 'swarm', seed }), arenaId, wave, phase: 'active' };
  ensureFoundryHall(state);
  const pile = () => [...state.entities.values()].filter(e => e.alive && e.data?.stockpileId === 'gate_court');
  bus.emit('run:wavePlanned', { wave, plan: planWave({ seed, arenaId, wave, mode: 'swarm' }) });
  const stocked = pile().length;
  assert.ok(stocked >= 3);
  bus.emit('run:waveStarted', { wave });
  assert.equal(pile().length, stocked);
});
