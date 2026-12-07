// Swarm round 1 never holds: started the way the Swarm door starts it (beginRequested then
// loadoutReady) with the player idle, no intro, stock hold, wave gate or intermission waits more
// than a few seconds, and the first enemy is on the board within the round's authored time.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { runSession } from '../src/systems/runSession.js';
import { SURVIVAL_ARENA_INTRO_TICKS, SURVIVAL_WAVE_INTRO_TICKS, survivalRun } from '../src/systems/survivalRun.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { SURVIVAL_COHORT_TAG } from '../src/systems/waveMaterialization.js';
import { SWARM_RULESET, bindSwarmPressureContext, resetSwarmPressureState } from '../src/data/swarmMode.js';

const DT = 1 / 60;
const SECONDS = 60;

function boot() {
  const state = createGameState(4242);
  const bus = createBus();
  const budget = makeBudgetApi(state);
  const helpers = {
    spawnBudget: budget,
    spawnEntity(spec) {
      const id = state.nextEntityId++;
      const entity = { ...spec, id, alive: true, pos: spec.pos ? { x: spec.pos.x, z: spec.pos.z } : { x: 0, z: 0 } };
      state.entities.set(id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  const player = { id: state.nextEntityId++, alive: true, pos: { x: 0, z: 0 }, type: 'ship' };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  bus.on('entity:destroyed', (p) => budget.releaseEntity(p && p.id));
  const ctx = { state, bus, helpers };
  runSession.init(ctx);
  survivalWave.init(ctx);
  survivalRun.init(ctx);
  return { state, bus, player };
}

const hostiles = (h) => [...h.state.entities.values()].filter((e) => e.id !== h.player.id && e.alive !== false
  && e.data && e.data.runCohort === SURVIVAL_COHORT_TAG);

test('Swarm round 1 with an idle player: the first enemy arrives inside the authored intro and no phase waits', () => {
  const h = boot();
  resetSwarmPressureState();
  bindSwarmPressureContext(null);
  h.bus.emit('run:beginRequested', { kind: 'survival', ruleset: SWARM_RULESET, seed: 4242, arenaId: 'helios_core' });
  h.bus.emit('run:loadoutReady', {});
  const authored = SURVIVAL_ARENA_INTRO_TICKS + SURVIVAL_WAVE_INTRO_TICKS;
  let firstEnemyTick = null;
  let phase = null;
  let phaseSince = 0;
  let longestHold = 0;
  const phases = [];
  for (let t = 1; t <= SECONDS * 60; t++) {
    h.state.simTime += DT;
    survivalWave.update(DT);
    survivalRun.update(DT);
    const now = h.state.run && h.state.run.phase;
    if (now !== phase) {
      if (phase !== null) longestHold = Math.max(longestHold, t - phaseSince);
      phases.push(`${now}@${t}`);
      phase = now;
      phaseSince = t;
    }
    if (firstEnemyTick === null && hostiles(h).length > 0) firstEnemyTick = t;
  }
  assert.notEqual(firstEnemyTick, null, `an enemy arrives (phases: ${phases.join(' ')})`);
  assert.ok(firstEnemyTick <= authored + 60,
    `the first enemy arrives within the authored intro (${authored} ticks) plus a second, not at tick ${firstEnemyTick} (phases: ${phases.join(' ')})`);
  assert.ok(longestHold <= authored + 60, `no phase before the wave holds longer than the intro (longest ${longestHold}; ${phases.join(' ')})`);
});
