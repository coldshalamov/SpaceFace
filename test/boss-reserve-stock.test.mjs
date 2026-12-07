// BOSS-RESERVE-1 — the round's boss is on screen the moment it enters.
//
// The between-round reserve plans the NEXT wave while the current one is still calm
// (`planOrdinarySwarmRound(run, run.wave + 1)`), so the boss hull must be a stock row and that
// row must key the same way the live packet actor will. It did not: every boss round's hull is a
// survival hostile with an authored whole-ship body but no row in the swarm character sheet, and
// the stock key required the character stamp. The boss was listed by the plan, built, and then
// refused at the stage gate with `no-stock-key`, so its hull composed inside the entrance.
//
// Pure plan/key only — no renderer, no GPU, no DOM.
import assert from 'node:assert/strict';
import test from 'node:test';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { planOrdinarySwarmRound } from '../src/runtime/survivalRoundPlan.js';
import { planFoundryVisualReserve } from '../src/runtime/foundryVisualReservePlan.js';
import {
  makeSwarmStockVisualSpec, representativeCombatActorRecipe, representativeCombatRecipeForEntity,
} from '../src/runtime/representativeCombatActors.js';
import { authoredCompositionFingerprintForEntity, flightStockKey } from '../src/render/partsLibrary.js';

const ARENA_ID = 'helios_core';
const SEED = 73311;
const STAKE = 'contender';
const STATE = {
  mode: 'flight',
  run: { kind: 'survival', ruleset: 'swarm', retireToken: 'boss-reserve-stock-test' },
  world: { currentSectorId: 'sector_helios_prime' },
  render: {},
  entities: new Map(),
};

// The between-round warm's own plan: `planOrdinarySwarmRound(run, run.wave + 1)` while the
// previous round is in cleanup/draft/wave_intro.
const planForWave = (wave) => planWave({
  arenaId: ARENA_ID, seed: SEED, wave, mode: 'swarm', swarmStake: STAKE,
});
const reserveForWave = (wave) => planFoundryVisualReserve(planForWave(wave), {
  arenaId: ARENA_ID, seed: SEED, oneFamilyRootBudget: 64,
});
const shipRows = (reserve) => reserve.rows.filter((row) => row.enemyId);

test('the round before a boss plans the boss as stock the calm can build', () => {
  const plan = planOrdinarySwarmRound({
    ruleset: 'swarm', seed: SEED, arenaId: ARENA_ID, telemetry: { swarmStake: STAKE },
  }, 5);
  assert.ok(plan, 'wave 5 plans');
  const bossEntry = plan.schedule.find((entry) => entry.champion === true);
  assert.equal(bossEntry?.enemyId, 'dreadnought_boss', 'the boss is a scheduled champion body');

  const reserve = reserveForWave(5);
  assert.equal(reserve.unrepresentedScheduled, 0, 'every scheduled hull has a stock row');
  assert.deepEqual(reserve.unstockedSpecial, [], 'no champion is outside the stock recipes');
  const bossRow = shipRows(reserve).find((row) => row.enemyId === 'dreadnought_boss');
  assert.ok(bossRow, 'the boss is planned as reserve stock');
  assert.equal(bossRow.scheduled, 1);
  assert.equal(bossRow.opensWave, true, 'the boss opens the wave, so it is built first');
  assert.ok(bossRow.warmCount >= 1, 'the reserve holds one free boss hull');
});

test('a boss hull keys to its reserve stock without a swarm character row', () => {
  const reserve = reserveForWave(5);
  const bossRow = shipRows(reserve).find((row) => row.enemyId === 'dreadnought_boss');
  const spec = makeSwarmStockVisualSpec('dreadnought_boss');
  assert.equal(spec.data.swarmCharacter, undefined, 'the character sheet has no boss row');
  assert.equal(spec.data.runCohort, 'survival');
  const recipe = representativeCombatRecipeForEntity(spec);
  assert.equal(recipe?.key, bossRow.key, 'the boss exemplar is the stock recipe the row planned');

  // The reserve builds a preparation entity with a synthetic id; the live packet actor arrives
  // wearing the same recipe. Both must key the boss row or stage/claim refuse (`no-stock-key`).
  const prepared = { ...spec, id: `foundry-flight-reserve:1:${bossRow.key}:0` };
  assert.equal(flightStockKey(prepared, STATE, 'foundry'), bossRow.key);
  // The claim also proves the prepared body is this exact composition (the stock appearance
  // match). Materialization stamps (ai, runWave, missionTag, boss...) are not authored
  // selectors, so the live packet actor fingerprints the same as the prepared exemplar.
  const liveBoss = {
    ...spec, id: 368,
    data: {
      ...spec.data, runWave: 5, runRole: 'elite', missionTag: 'capital_boss',
      boss: { kind: 'swarm', wave: 5 }, swarmGateGroup: 'rear', ai: { huntPlayer: true, forcePlayerTarget: true },
    },
  };
  assert.equal(
    authoredCompositionFingerprintForEntity({ ...prepared, id: liveBoss.id }),
    authoredCompositionFingerprintForEntity(liveBoss),
    'the live boss wears the prepared hull exactly',
  );

  const packetActor = { ...spec, id: 368, visualRecipe: recipe };
  STATE.render = { combatActors: { active: true, entities: new Map([[368, packetActor]]), owns: () => true } };
  try {
    assert.equal(flightStockKey(packetActor, STATE, 'foundry'), bossRow.key,
      'the live packet actor claims the prepared boss hull');
  } finally {
    STATE.render = {};
  }
});

test('every ship the wave can field keys to its own row', () => {
  for (const wave of [1, 2, 5, 10, 15]) {
    const reserve = reserveForWave(wave);
    for (const row of reserve.rows.filter((entry) => entry.enemyId)) {
      const spec = { ...row.exemplar, id: `foundry-flight-reserve:1:${row.key}:0` };
      assert.equal(representativeCombatRecipeForEntity(spec)?.key, row.key,
        `wave ${wave} ${row.enemyId} keeps its roster recipe`);
      assert.equal(representativeCombatActorRecipe(row.key), representativeCombatRecipeForEntity(spec));
      assert.equal(flightStockKey(spec, STATE, 'foundry'), row.key,
        `wave ${wave} ${row.enemyId} keys its reserve stock`);
    }
  }
});

test('the survival-roster widening does not key non-cohort or mismatched hulls', () => {
  const boss = makeSwarmStockVisualSpec('dreadnought_boss');
  const adventureBoss = { ...boss, data: { ...boss.data, runCohort: null } };
  assert.equal(flightStockKey(adventureBoss, STATE, 'foundry'), null,
    'an open-route hull never takes Swarm stock');
  const wrongLoot = { ...boss, data: { ...boss.data, lootTableId: 'wasp_swarmer' } };
  assert.equal(flightStockKey(wrongLoot, STATE, 'foundry'), null,
    'a hull wearing another family\'s loot id never claims that family\'s stock');
  assert.equal(flightStockKey({ ...boss, isPlayer: true }, STATE, 'foundry'), null);
});
