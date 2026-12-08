// Round 1 of Foundry Swarm opens on a fight: the first three Wasps are on screen at spawn, the other
// seven stay owed to the opening beat, a loose rock and the Arc Coil are both in reach of the start.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { SURVIVAL_COHORT_TAG } from '../src/systems/waveMaterialization.js';
import { SWARM_RULESET, bindSwarmPressureContext, resetSwarmPressureState } from '../src/data/swarmMode.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { planFoundryHall } from '../src/data/foundryHall.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { planFoundryHazardSpots } from '../src/systems/hazardTotems.js';

const DT = 1 / 60;

function openRound(maxTicks) {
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
  resetSwarmPressureState();
  bindSwarmPressureContext(null);
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: SWARM_RULESET, seed: 4242, arenaId: FOUNDRY_ARENA_ID });
  bus.emit('run:loadoutReady', {});
  const hostiles = () => [...state.entities.values()].filter((e) => e.id !== player.id && e.alive !== false
    && e.data && e.data.runCohort === SURVIVAL_COHORT_TAG);
  let firstTick = null;
  for (let t = 1; t <= maxTicks; t++) {
    state.simTime += DT;
    survivalWave.update(DT);
    survivalRun.update(DT);
    if (hostiles().length > 0) { firstTick = t; break; }
  }
  const seen = hostiles().map((e) => ({ id: e.data.enemyId || e.enemyId || e.kind, x: +e.pos.x.toFixed(2), z: +e.pos.z.toFixed(2) }));
  return { state, player, firstTick, seen, wasps: hostiles() };
}

test('round 1 opens with three Wasps in view at spawn, the other seven not yet spawned, identical twice', () => {
  const a = openRound(60 * 30);
  const b = openRound(60 * 30);
  assert.deepEqual(a.seen, b.seen, 'two runs digest identically');
  assert.equal(a.firstTick, b.firstTick);
  assert.equal(a.wasps.length, 3, `the first group is three Wasps, not ${a.wasps.length}`);
  for (const w of a.wasps) {
    const d = Math.hypot(w.pos.x - a.player.pos.x, w.pos.z - a.player.pos.z);
    assert.ok(d <= 700, `a first-group Wasp starts ${d.toFixed(0)} WU out (needs <= 700)`);
  }
});

test('the Foundry start holds a loose rock and the Arc Coil within reach', () => {
  const state = { run: { kind: 'survival', phase: 'active', ruleset: 'swarm', arenaId: FOUNDRY_ARENA_ID, seed: 4242 }, entities: new Map(), entityList: [] };
  const hall = ensureFoundryHall(state);
  const start = hall.start;
  const rock = Math.min(...hall.openingRocks.map((r) => Math.hypot(r.x - start.x, r.z - start.z)));
  assert.ok(rock <= 350, `nearest opening rock is ${rock.toFixed(0)} WU from the start`);
  const coil = planFoundryHazardSpots(planFoundryHall({ at: hall.at })).find((s) => s.id === 'arc_start');
  assert.ok(coil, 'the start coil is planned');
  const d = Math.hypot(coil.pos.x - start.x, coil.pos.z - start.z);
  assert.ok(d <= 350, `the coil is ${d.toFixed(0)} WU from the start`);
});
