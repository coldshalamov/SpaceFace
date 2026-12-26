import test from 'node:test';
import assert from 'node:assert/strict';
import { SURVIVAL_WAVES, validateWaveRecipe, waveHealthOverrideIssues } from '../src/data/survivalWaves.js';
import { COMBAT_LAB_ARENAS } from '../src/data/combatLabSetups.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';

const RULING = 'Difficulty comes from geometry, mass and numbers, never enemy hit points';
test(`${RULING}: every authored recipe and thirty-wave plan keeps catalog hull values`, () => {
  for (const recipe of SURVIVAL_WAVES) assert.equal(waveHealthOverrideIssues(recipe).length, 0, recipe.id);
  // Survival recipes are authored only for the live rooms (helios/lagrange/cryo);
  // the retired lab rooms (7f9e528e3b, 5c84e460ac) reject survival planning with
  // 'no authored recipe' and field no plan whose hulls could scale. Swarm plans
  // generate for every lab arena and stay under the HP check below.
  const authoredSurvivalArenas = new Set(SURVIVAL_WAVES.map((recipe) => recipe.arenaId));
  for (const seed of [47, 4242, 7777]) {
    for (const arena of COMBAT_LAB_ARENAS) {
      for (const ruleset of ['survival', 'swarm']) {
        for (let wave = 1; wave <= 30; wave++) {
          const plan = planWave({ seed, arenaId: arena.id, wave, ruleset });
          if (ruleset === 'survival' && !authoredSurvivalArenas.has(arena.id)) {
            assert.equal(plan.ok, false, `${arena.id} survival wave ${wave}: retired room must not plan`);
            assert.ok(
              (plan.issues || []).some((item) => item.path === 'wave' && /no authored recipe/.test(item.message)),
              `${arena.id} survival wave ${wave}: rejection names the missing recipe`,
            );
            continue;
          }
          assert.notEqual(plan.ok, false, `${arena.id} ${ruleset} wave ${wave}`);
          assert.deepEqual(waveHealthOverrideIssues(plan), [], `${RULING}: ${ruleset} ${arena.id} wave ${wave}`);
        }
      }
    }
  }
});
test(`${RULING}: injecting higher hull or nested HP scaling fails recipe validation`, () => {
  assert.equal(validateWaveRecipe(SURVIVAL_WAVES[0]).ok, true);
  for (const override of [{ hpScale: 2 }, { hull: 9000 }, { stats: { health_multiplier: 1.1 } }]) {
    const recipe = structuredClone(SURVIVAL_WAVES[0]);
    Object.assign(recipe.packages[0], override);
    const result = validateWaveRecipe(recipe);
    assert.equal(result.ok, false, RULING);
    assert.ok(result.issues.some(i => i.message.includes(RULING)));
  }
});
