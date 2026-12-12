import { createSimulation, SIM_DT } from '../../src/core/sim.js';
import { createRunState } from '../../src/core/runState.js';
import { spawnBudget } from '../../src/systems/spawnBudget.js';
import { survivalWave } from '../../src/systems/survivalWave.js';
import { planWave } from '../../src/systems/survivalWavePlanner.js';
import { swarmElites } from '../../src/systems/swarmElites.js';
import { noteSwarmPilotAction } from '../../src/systems/swarmSafety.js';
import { ensureFoundryHall } from '../../src/systems/foundryHallRuntime.js';
import { ensureSwarmSpaceLevel } from '../../src/systems/swarmSpaceLevelRuntime.js';

// Exercise authored packages through admission, real hulls, affix stamps and
// cohort retirement without loading rendering, the world, or character AI.
export function openRound({ wave, arenaId = 'the_hive', seed = 151, prepare }) {
  const sim = createSimulation({ seed, systems: [spawnBudget, survivalWave, swarmElites] });
  const { state, bus } = sim;
  state.mode = 'flight';
  const pilot = sim.spawn({ type: 'ship', team: 0, isPlayer: true, hull: 200, hullMax: 200,
    radius: 14, pos: { x: 825, z: -350 }, vel: { x: 0, z: 0 } });
  state.playerId = pilot.id;
  state.run = { ...createRunState({ kind: 'survival', seed, ruleset: 'swarm' }), arenaId, wave, phase: 'active' };
  noteSwarmPilotAction(state);
  ensureFoundryHall(state);
  ensureSwarmSpaceLevel(state);
  const plan = planWave({ seed, wave, arenaId, mode: 'swarm', playerOrigin: pilot.pos });
  prepare?.(plan);
  const clears = [];
  bus.on('run:waveCleared', receipt => clears.push(receipt));
  bus.emit('run:wavePlanned', { wave, plan });
  bus.emit('run:waveStarted', { wave });
  const waves = sim.registry.get('survivalWave');
  return {
    state, bus, pilot, plan, clears, dispose: () => sim.dispose(),
    live: () => [...state.entities.values()].filter(e => e.alive && e.data?.runCohort === 'survival'),
    kill(e) {
      e.alive = false;
      bus.emit('entity:killed', { id: e.id, killerId: pilot.id, simTime: state.simTime });
      bus.emit('entity:destroyed', { id: e.id, entity: e });
    },
    step(n = 1) {
      for (let i = 0; i < n; i++) {
        state.tick++;
        state.simTime += SIM_DT;
        waves.update(SIM_DT, state);
      }
    },
  };
}
