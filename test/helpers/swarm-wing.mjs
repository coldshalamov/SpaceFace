import assert from 'node:assert/strict';
import { createSimulation } from '../../src/core/sim.js';
import { createRunState } from '../../src/core/runState.js';
import { spawnBudget } from '../../src/systems/spawnBudget.js';
import { heroBeat } from '../../src/systems/heroBeat.js';
import { survivalWave } from '../../src/systems/survivalWave.js';
import { swarmBossTricks } from '../../src/systems/swarmBossTricks.js';
import { swarmJuice } from '../../src/systems/swarmJuice.js';
import { planWave } from '../../src/systems/survivalWavePlanner.js';

export function corsairs(t) {
  const seed = 4242, arenaId = 'helios_core', wave = 10;
  const sim = createSimulation({ seed, systems: [spawnBudget, survivalWave, swarmBossTricks, heroBeat, swarmJuice] });
  t.after(() => sim.dispose());
  const { bus, state, registry } = sim;
  state.mode = 'flight';
  const pilot = sim.spawn({ type: 'ship', team: 0, isPlayer: true, pos: { x: 0, z: 0 }, mass: 38, hull: 100, radius: 12 });
  state.playerId = pilot.id;
  state.run = { ...createRunState({ kind: 'survival', seed, ruleset: 'swarm' }), phase: 'active', wave, arenaId };
  const plan = planWave({ seed, arenaId, wave, ruleset: 'swarm' });
  bus.emit('run:wavePlanned', { wave, plan });
  bus.emit('run:waveStarted', { wave });
  const tricks = registry.get('swarmBossTricks');
  function step(n = 1) {
    state.tick += n;
    state.simTime = state.tick / 60;
    tricks.update(1 / 60, state);
    registry.get('swarmJuice').update(1 / 60, state);
  }
  for (let i = 0; i < 2; i++) {
    registry.get('survivalWave').update(1 / 60, state);
    step();
  }
  const wing = [...state.entities.values()].filter(row => row.data?.lootTableId === 'corsair_raider');
  assert.equal(wing.length, 5);
  const rock = sim.spawn({ type: 'asteroid', pos: { ...wing[0].pos }, mass: 80, radius: 12 });
  function scatter() {
    bus.emit('physics:impact', { aId: wing[0].id, bId: rock.id, preSolveClosingSpeed: 200 });
  }
  return { state, bus, pilot, tricks, wing, scatter, step };
}
