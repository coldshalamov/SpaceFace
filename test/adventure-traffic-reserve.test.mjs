import { stageLoadSession } from '../src/render/loadSession.js';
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
  adventureOpeningControlWindowHoldsStreaming,
  adventureOpeningDeferredStockReady,
  waitForAdventureDeferredStockOpen,
} from '../src/render/deferredAdventureStock.js';
import { getLoadSession } from '../src/render/loadSession.js';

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
    input: { keys: {}, _activitySeq: 4 },
    world: { enterSerial: 7, currentSectorId: 'sector_helios_prime' },
    render: stageLoadSession({ 'holds.sectorShellAdmission': false, 'holds.graphPublicationFrozen': false, 'veil.holdsSim': false, 'paint.firstPlayableFrameAt': 1000 }),
  };
}

test('deferred Adventure stock waits for the real opening post-reveal state', () => {
  const state = deferredState();
  const entry = { enterSerial: 7, sectorId: 'sector_helios_prime' };
  assert.equal(adventureOpeningDeferredStockReady(state, 2999, 2000, entry), false);
  assert.equal(adventureOpeningDeferredStockReady(state, 3000, 2000, entry), false,
    'the optional stock waits for proof the pilot has control');
  state.input._activitySeq = 5;
  assert.equal(adventureOpeningDeferredStockReady(state, 3000, 2000, entry), false,
    'the first activity frame still leaves the input room to submit');
  state.input.keys.KeyW = true;
  assert.equal(adventureOpeningDeferredStockReady(state, 3599, 2000, entry), false);
  assert.equal(adventureOpeningDeferredStockReady(state, 3600, 2000, entry), true,
    'once helm input has had a beat to reach flight, the stock opens');
  assert.equal(adventureOpeningDeferredStockReady(deferredState(), 8999, 2000, entry), false);
  assert.equal(adventureOpeningDeferredStockReady(deferredState(), 9000, 2000, entry), true,
    'an untouched helm only delays the stock for a bounded control window');
  getLoadSession(state.render).holds.sectorShellAdmission = true;
  assert.equal(adventureOpeningDeferredStockReady(state, 3000, 2000, entry), false);
  getLoadSession(state.render).holds.sectorShellAdmission = false;
  getLoadSession(state.render).holds.graphPublicationFrozen = true;
  assert.equal(adventureOpeningDeferredStockReady(state, 3000, 2000, entry), false);
  getLoadSession(state.render).holds.graphPublicationFrozen = false;
  getLoadSession(state.render).veil.holdsSim = true;
  assert.equal(adventureOpeningDeferredStockReady(state, 3000, 2000, entry), false,
    'the veil-held opening cannot accept helm input, so the stock must not race it');
  getLoadSession(state.render).veil.holdsSim = false;
});

test('Adventure opening control window holds the mesh tail only until the helm proves out', () => {
  const state = { ...deferredState(), run: { kind: 'adventure' } };
  state.render.adventureOpeningControlWindow = true;
  assert.equal(adventureOpeningControlWindowHoldsStreaming(state, 3000), true);
  state.input.keys.KeyW = true;
  assert.equal(adventureOpeningControlWindowHoldsStreaming(state, 3000), true,
    'the input frame itself still leaves a beat for flight to receive it');
  assert.equal(adventureOpeningControlWindowHoldsStreaming(state, 3599), true);
  assert.equal(adventureOpeningControlWindowHoldsStreaming(state, 3600), false);
  assert.equal(state.render.adventureOpeningControlWindow, false,
    'the opening window is one-shot rather than rearming on later sector arrivals');

  const idle = { ...deferredState(), run: { kind: 'adventure' } };
  idle.render.adventureOpeningControlWindow = true;
  assert.equal(adventureOpeningControlWindowHoldsStreaming(idle, 8999), true);
  assert.equal(adventureOpeningControlWindowHoldsStreaming(idle, 9000), false,
    'an idle pilot still releases the tail inside the bounded control window');
});

test('deferred Adventure stock does not start when its wait expires still closed', async () => {
  let clock = 0;
  let yields = 0;
  const open = await waitForAdventureDeferredStockOpen(() => false, async () => { clock += 10; yields++; }, {
    waitMs: 30,
    pollMs: 1,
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
