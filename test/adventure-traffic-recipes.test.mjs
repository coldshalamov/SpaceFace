import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameState } from '../src/core/gameState.js';
import { TRAFFIC_ROLES } from '../src/data/trafficPresentationReads.js';
import { authoredCompositionFingerprintForEntity, wholeShipVisualForEntity } from '../src/render/partsLibrary.js';
import { adventureTrafficVisualReserveRows } from '../src/runtime/adventureTrafficRecipes.js';
import {
  createRepresentativeCombatActorView,
  representativeCombatActorRecipe, representativeCombatRecipeForEntity,
} from '../src/runtime/representativeCombatActors.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { factionHullFor, traffic } from '../src/systems/traffic.js';
import { createCombatTable } from './helpers/combatTableFeed.mjs';

const sectorId = 'sector_helios_prime';
const factionId = 'faction_scn';

function starterShiftHull(role, roll) {
  const state = createGameState(8008);
  const owner = Object.assign(Object.create(traffic), { state });
  const def = TRAFFIC_ROLES[role];
  const spec = makeShipEntitySpec(factionHullFor(def.ship, factionId, () => roll), {
    team: def.team, factionId, pos: { x: 207, z: 149 },
  });
  const ship = { ...spec, id: 23, occupantGeneration: 7, alive: true, flags: {}, vel: { x: 0, y: 0, z: 0 } };
  owner._stampTrafficDurableIdentity(ship, sectorId, role, def, 0);
  return ship;
}

for (const [role, roll, hull, asset] of [
  ['miner', 0, 'ship_mule', 'helios_cradle'],
  ['miner', 0.9, 'ship_pelican', 'helios_cradle'],
  ['ore_carrier', 0, 'ship_ironback', 'ore_barge'],
]) {
  test(`Helios starter ${role} publishes ${hull} with the ordinary ${asset} body`, () => {
    const source = starterShiftHull(role, roll);
    assert.equal(source.data.defId, hull);
    const recipe = representativeCombatRecipeForEntity(source);
    assert.ok(recipe);
    const reserve = adventureTrafficVisualReserveRows(sectorId, representativeCombatActorRecipe);
    const staged = reserve.find(({ key }) => key === recipe.key);
    assert.equal(staged.slotId, source.data.activityActorSlotId);
    assert.equal(representativeCombatRecipeForEntity(staged.exemplar), recipe);

    const sourceVisual = wholeShipVisualForEntity(source);
    const sourceFingerprint = authoredCompositionFingerprintForEntity(source);
    assert.equal(sourceVisual?.file, `wholeships/${asset}.glb`);
    assert.deepEqual(wholeShipVisualForEntity(staged.exemplar), sourceVisual);
    assert.equal(authoredCompositionFingerprintForEntity({ ...staged.exemplar, id: source.id }), sourceFingerprint);

    const state = { tick: 10, entities: new Map([[source.id, source]]), entityList: [source] };
    const view = createRepresentativeCombatActorView();
    assert.equal(view.applyAccepted(createCombatTable().publish(state).combat), true);
    const drawn = view.byId.get(source.id);
    assert.ok(view.owns(source.id, source.occupantGeneration));
    assert.equal(drawn.radius, source.radius);
    assert.deepEqual(drawn.pos, { x: source.pos.x, y: 0, z: source.pos.z });
    assert.equal(drawn.data.activityActorSlotId, source.data.activityActorSlotId);
    assert.deepEqual(wholeShipVisualForEntity(drawn), sourceVisual);
    assert.equal(authoredCompositionFingerprintForEntity(drawn), sourceFingerprint);

    assert.equal(representativeCombatRecipeForEntity({ ...source, radius: source.radius + 1 }), undefined);
    assert.equal(representativeCombatRecipeForEntity({ ...source, data: { ...source.data, name: 'A named contact' } }), undefined);
    const [weapon, ...rest] = source.data.weapons;
    assert.equal(representativeCombatRecipeForEntity({
      ...source, data: { ...source.data, weapons: [{ ...weapon, id: 'different-mount' }, ...rest] },
    }), undefined);
  });
}
