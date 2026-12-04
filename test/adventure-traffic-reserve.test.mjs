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
import {
  adventureJumpDeferredStockReady,
  adventureOpeningDeferredStockReady,
  waitForAdventureDeferredStockOpen,
} from '../src/render/deferredAdventureStock.js';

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

function deferredState() {
  return {
    mode: 'flight',
    world: { enterSerial: 7, currentSectorId: 'sector_helios_prime' },
    render: { sectorShellAdmission: false, openingGraphPublicationFrozen: false, firstPlayableFrameAt: 1000 },
  };
}

test('deferred Adventure stock waits for the real opening post-reveal state', () => {
  const state = deferredState();
  const entry = { enterSerial: 7, sectorId: 'sector_helios_prime' };
  assert.equal(adventureOpeningDeferredStockReady(state, 2999, 2000, entry), false);
  assert.equal(adventureOpeningDeferredStockReady(state, 3000, 2000, entry), true);
  state.render.sectorShellAdmission = true;
  assert.equal(adventureOpeningDeferredStockReady(state, 3000, 2000, entry), false);
  state.render.sectorShellAdmission = false;
  state.render.openingGraphPublicationFrozen = true;
  assert.equal(adventureOpeningDeferredStockReady(state, 3000, 2000, entry), false);
});

test('deferred Adventure stock does not start when its wait expires still closed', async () => {
  let clock = 0;
  let yields = 0;
  const open = await waitForAdventureDeferredStockOpen(() => false, async () => { clock += 10; yields++; }, {
    waitMs: 30,
    now: () => clock,
  });
  assert.equal(open, false);
  assert.equal(yields, 3);
});

test('jump deferred stock requires the completed current entry and live owner', async () => {
  const state = deferredState();
  const entry = { enterSerial: 7, sectorId: 'sector_helios_prime' };
  assert.equal(adventureJumpDeferredStockReady(state, entry), true);
  state.world.enterSerial = 8;
  assert.equal(adventureJumpDeferredStockReady(state, entry), false);

  let active = true;
  const ready = () => true;
  const activeOpen = await waitForAdventureDeferredStockOpen(ready, async () => {}, { isActive: () => active });
  assert.equal(activeOpen, true);
  active = false;
  const supersededOpen = await waitForAdventureDeferredStockOpen(ready, async () => {}, { isActive: () => active });
  assert.equal(supersededOpen, false);
});
