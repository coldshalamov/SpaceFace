import test from 'node:test';
import assert from 'node:assert/strict';
import {
  adventureTrafficVisualReserveRows,
  splitAdventureTrafficVisualReserveRows,
} from '../src/runtime/adventureTrafficRecipes.js';
import {
  representativeCombatActorRecipe,
  representativeCombatRecipeForEntity,
} from '../src/runtime/representativeCombatActors.js';

function entityForRecipe(recipe) {
  return {
    id: `entity:${recipe.key}`,
    type: recipe.type,
    radius: recipe.radius,
    isPlayer: recipe.isPlayer,
    factionId: recipe.factionId,
    team: recipe.team,
    data: { ...recipe.data },
  };
}

test('Adventure traffic reserve exact rows follow spawned visual recipes', () => {
  const allRows = adventureTrafficVisualReserveRows('sector_helios_prime', representativeCombatActorRecipe);
  assert.equal(allRows.length, 7);
  const liveRows = allRows.slice(0, 4);
  const entities = liveRows.map((row) => entityForRecipe(representativeCombatActorRecipe(row.key)));
  for (const entity of entities) assert.ok(representativeCombatRecipeForEntity(entity), `recipe for ${entity.id}`);

  const split = splitAdventureTrafficVisualReserveRows(allRows, entities, representativeCombatRecipeForEntity);
  assert.deepEqual(split.rows.map((row) => row.key), liveRows.map((row) => row.key));
  assert.deepEqual(split.deferredRows.map((row) => row.key), allRows.slice(4).map((row) => row.key));
});

test('Adventure traffic reserve keeps exact rows for starter-shift traffic when spawned', () => {
  const allRows = adventureTrafficVisualReserveRows('sector_helios_prime', representativeCombatActorRecipe);
  const starter = allRows[4];
  const entity = entityForRecipe(representativeCombatActorRecipe(starter.key));
  assert.ok(representativeCombatRecipeForEntity(entity));

  const split = splitAdventureTrafficVisualReserveRows(allRows, [entity], representativeCombatRecipeForEntity);
  assert.deepEqual(split.rows.map((row) => row.key), [starter.key]);
  assert.equal(split.deferredRows.length, allRows.length - 1);
});
