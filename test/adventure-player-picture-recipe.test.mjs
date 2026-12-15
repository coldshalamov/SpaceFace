import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveShipDecal } from '../src/core/shipAppearance.js';
import { markPlayerVisualRevision } from '../src/core/playerVisualRevision.js';
import { authoredCompositionFingerprintForEntity, paletteFor } from '../src/render/partsLibrary.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/ships.js';
import { createRenderTable, createRenderTableReader, createRenderTableWriter } from '../src/core/renderTable.js';
import { createCommittedCombatFrameView } from '../src/runtime/committedCombatFrame.js';
import { createRepresentativeCombatActorWriter } from '../src/runtime/representativeCombatActors.js';
import { buildSimInitParts } from '../src/runtime/simWorkerChannel.js';
import {
  createAdventurePlayerRecipe, FIRST_ADVENTURE_PLAYER_RECIPE_KEY as key, isAdventurePlayerRecipeKey,
  matchesAdventurePlayerRecipe, readAdventurePlayerRecipe,
} from '../src/runtime/adventurePlayerPictureRecipe.js';

function makePlayer(fit, appearance = null) {
  return { id: 1, alive: true, ...makeShipEntitySpec('ship_kestrel', {
    factionId: 'faction_free', isPlayer: true, appearance,
    fittings: fittingsFromDefaultModules('ship_kestrel', fit), legacyWeaponFallback: false,
  }) };
}

test('sparse recipes round-trip two exact legal player refits and retain a legacy null paint', () => {
  const legacy = makePlayer(['wpn_pulse_laser_s', 'mod_shield_booster_s', 'mod_engine_ion_m']);
  legacy.data.factionId = null;
  const refit = makePlayer(['wpn_autocannon_s', 'mod_shield_liner_s', 'mod_engine_fusion_m'], {
    hullColor: '#4c5e60', accentColor: '#bebc84', finish: 'polished', wear: 0.18, decalId: 'none',
  });
  const recipes = [legacy, refit].map((entity, index) => {
    const recipe = createAdventurePlayerRecipe(entity, key + index);
    assert.ok(recipe);
    const read = readAdventurePlayerRecipe(structuredClone(recipe));
    assert.deepEqual(read, recipe);
    assert.ok(Object.isFrozen(read.data.fittings) && Object.isFrozen(read.data.weapons[0]));
    assert.ok(matchesAdventurePlayerRecipe(entity, read));
    const drawn = { ...read, id: entity.id };
    assert.deepEqual(paletteFor(drawn), paletteFor(entity));
    assert.equal(authoredCompositionFingerprintForEntity(drawn), authoredCompositionFingerprintForEntity(entity));
    return read;
  });
  assert.equal(recipes[0].data.appearance, null);
  assert.equal(recipes[0].data.factionId, null);
  assert.equal(resolveShipDecal(recipes[0]), 'borrowed_time');
  assert.equal(recipes[1].data.appearance.decalId, 'none');
  assert.equal(matchesAdventurePlayerRecipe(refit, recipes[0]), false);
  assert.equal(matchesAdventurePlayerRecipe(legacy, recipes[1]), false);
  legacy.data.kestrelPersonalMarkAtSpawn = false;
  assert.equal(matchesAdventurePlayerRecipe(legacy, recipes[0]), false);
});

test('sparse recipe wire rejects malformed paint, arbitrary art, illegal fits and mount spoofing', () => {
  const stock = makePlayer(['wpn_pulse_laser_s', 'mod_shield_booster_s'], { decalId: 'none' });
  const recipe = createAdventurePlayerRecipe(stock, key);
  assert.ok(recipe);
  for (const corrupt of [
    payload => { payload.key = key - 1; },
    payload => { payload.data.appearance.decalId = '../external.svg'; },
    payload => { payload.data.assetRef = 'wholeships/custom.glb'; },
    payload => { payload.data.fittings[1] = 'wpn_pulse_laser_s'; },
    payload => { payload.data.weapons[0].slotIndex = 1; },
    payload => { payload.data.weapons[0].facing = 'rear'; },
    payload => { payload.data.weapons.push(payload.data.weapons[0]); },
    payload => { payload.data.weapons[0].visual = { assetRef: 'external.glb' }; },
  ]) {
    const payload = structuredClone(recipe);
    corrupt(payload);
    assert.equal(readAdventurePlayerRecipe(payload), null);
  }
  stock.data.variantKit = 'unvalidated';
  assert.equal(createAdventurePlayerRecipe(stock, key), null);
  assert.equal(matchesAdventurePlayerRecipe(stock, recipe), false);
  assert.equal(isAdventurePlayerRecipeKey(key + 65_536), false);
});

for (const transport of ['shared', 'transfer']) {
  test(`${transport} committed world packet keeps a direct Adventure player life across a painted refit`, () => {
    const player = makePlayer(['wpn_pulse_laser_s', 'mod_shield_booster_s']);
    player.occupantGeneration = 7;
    player.pos = { x: 0, y: 0, z: 0 };
    player.vel = { x: 0, y: 0, z: 0 };
    const state = { run: { kind: 'adventure' }, playerId: player.id, tick: 0, simTime: 0,
      entities: new Map([[player.id, player]]), entityList: [player] };
    const descriptor = transport === 'shared'
      ? buildSimInitParts({ renderTableCapacity: 8 }).renderTableDescriptor
      : createRenderTable({ transfer: true, capacity: 8 });
    assert.ok(descriptor, `${transport} render table allocated`);
    const actorWriter = createRepresentativeCombatActorWriter();
    const writer = createRenderTableWriter(descriptor, { actors: actorWriter });
    const reader = transport === 'shared'
      ? createRenderTableReader(descriptor)
      : createRenderTableReader(null, { transfer: true });
    const journal = { activePoseEntities: () => state.entityList, getActiveGeneration: () => 1 };
    const clock = { lifecycleGeneration: 3 };
    const view = createCommittedCombatFrameView();
    view.setTableFed(true);

    function publish() {
      state.tick++;
      state.simTime = state.tick / 60;
      const combat = {
        epoch: 2, sequence: state.tick, admissionGeneration: 1,
        gameplayCommit: state.tick, physicsCommit: state.tick,
        resolvedInputSequence: 0, outcomeSequence: 0, stepCount: state.tick,
        timeOrigin: 1, monotonicMs: state.simTime * 1000,
      };
      const rows = writer.writeTick(state, state.tick, state.simTime, 0, journal, clock, null, combat);
      assert.ok(rows > 0, `a complete committed packet arrived (${JSON.stringify(writer.getStats())})`);
      if (transport === 'transfer') {
        const transfer = writer.takeTransfer();
        assert.ok(reader.acceptTransfer(transfer));
      }
      const { snapshot } = reader.read();
      assert.ok(snapshot?.valid);
      assert.equal(snapshot.combat?.sequence, combat.sequence);
      assert.ok(view.applyAccepted(snapshot.combat, 1));
      return view.actors.byId.get(player.id);
    }

    const first = publish();
    const originalRecipe = first.visualRecipe;
    assert.ok(isAdventurePlayerRecipeKey(originalRecipe.key));
    assert.equal(first.data.appearance, null);
    assert.equal(publish().visualRecipe, originalRecipe);
    player.data = makePlayer(['wpn_autocannon_s', 'mod_shield_booster_s'], {
      hullColor: '#4c5e60', finish: 'polished', wear: 0.18, decalId: 'none',
    }).data;
    markPlayerVisualRevision(player);
    const refit = publish();
    assert.equal(refit, first);
    assert.equal(refit.occupantGeneration, 7);
    assert.equal(refit.appearanceRevision, 1);
    assert.ok(refit.visualRecipe.key > originalRecipe.key);
    assert.equal(authoredCompositionFingerprintForEntity(refit), authoredCompositionFingerprintForEntity(player));
    assert.equal(refit.data.weapons[0].defId, 'wpn_autocannon_s');
    player.data.variantKit = 'unvalidated';
    markPlayerVisualRevision(player);
    assert.equal(publish(), undefined);
    assert.ok(view.actors.handedBack(player.id, 7));
    assert.equal(view.actors.handbackPoses.get(player.id).handbackVisualRevision, 2);
    assert.equal(publish(), undefined);
    assert.equal(view.actors.handbackPoses.get(player.id).handbackVisualRevision, 2);
  });
}
