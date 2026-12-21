import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { Texture } from 'three';
import { defaultShipAppearance } from '../src/core/shipAppearance.js';
import { createAdventurePlayerRecipe, FIRST_ADVENTURE_PLAYER_RECIPE_KEY } from '../src/runtime/adventurePlayerPictureRecipe.js';
import {
  CRUCIBLE_ARENA_ID, CRUCIBLE_DEFAULT_STARTER_ID, crucibleLaunchConfig, crucibleSetupFor,
  swarmPlaySetup, SWARM_DEFAULT_HULL_ID,
} from '../src/ui/crucibleLaunch.js';
import { applyPreparedCrucibleSetup } from '../src/ui/sandbox/sandboxSetup.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { COMBAT_LAB_STARTER_PACKAGES } from '../src/data/combatLabSetups.js';
import { SWARM_FEEL_PROFILE } from '../src/data/swarmFeelProfile.js';
import { SWARM_ROSTER, SWARM_RULESET } from '../src/data/swarmMode.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { fittingsFromDefaultModules, makeShipEntitySpec, ships } from '../src/systems/ships.js';
import { economy } from '../src/systems/economy.js';
import { runSession } from '../src/systems/runSession.js';
import { swarmArena } from '../src/systems/swarmArena.js';
import { applySwarmFeelSpec, lawArenaBossDressing, materializeWaveBatch } from '../src/systems/waveMaterialization.js';
import {
  authoredCompositionFingerprintForEntity, paletteFor, resolvePlaceFileForEntity, swarmCharacterDrawSpec,
  swarmRosterShipExemplarSpecs, wholeShipVisualForEntity,
} from '../src/render/partsLibrary.js';
import { representativeActorForId, syncRepresentativeCombatActors } from '../src/render/representativeCombatActors.js';
import { createPresentationWorld } from '../src/render/presentationWorld.js';
import { createVisualFactory } from '../src/render/visualFactory.js';
import { hasExplicitAuthoredGeologyPresentation } from '../src/core/presentationAdmission.js';
import { createRenderTableReader, createRenderTableWriter, RENDER_ROW, RENDER_ROW_STRIDE } from '../src/core/renderTable.js';
import { ensurePhysicsBodySpec } from '../src/core/physicsAuthority.js';
import { fieldRockPresentationLife, insertAsteroidFieldRock, promoteAsteroidFieldRock } from '../src/world/asteroidField.js';
import { collectMeshPresentationEntities, presentationCollectRadius } from '../src/world/presentationSources.js';
import { ASTEROIDS } from '../src/data/mining.js';
import { SECTORS } from '../src/data/sectors.js';
import { applySectorAnchors } from '../src/data/sectorAnchors.js';
import { resolveCollisionProxyManifest, resolveDockAnchor } from '../src/data/collisionProxyManifests.js';
import { world } from '../src/systems/world.js';
import { traffic } from '../src/systems/traffic.js';
import { targetDisplayName } from '../src/ui/targetPanel.js';
import { environmentMaterials, queueEnvironmentImpact } from '../src/systems/environmentMaterials.js';
import { makeRescueCastSpecs } from '../src/onboarding/rescueOpening.js';
import { installVisualOverrides, packagedPropSpec } from '../src/render/visualOverrides.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import { createSimulation } from '../src/core/sim.js';
import { borrowedSun } from '../src/systems/borrowedSun.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { livingPoiBehaviors } from '../src/systems/livingPoiBehaviors.js';
import { berthChoiceFor, farBerthOps } from '../src/systems/plants/farBerth.js';
import { BORROWED_SUN, BORROWED_SUN_BERTHS } from '../src/data/borrowedSun.js';
import { spawnPayloadEntity } from '../src/combat/industrialBeam.js';
import { createFreightLaneDirector, FREIGHT_DEBUT_WAVE, FREIGHT_FIRST_DEPART_S } from '../src/systems/freightLane.js';
import { weaponDrawKey } from '../src/render/weapons/recipes.js';
import { adventureTrafficVisualReserveRows } from '../src/runtime/adventureTrafficRecipes.js';
import { createAdventureFieldPictureCollector } from '../src/runtime/adventureFieldPicture.js';
import { createAdventurePlacePictureCollector } from '../src/runtime/adventurePlacePicture.js';
import { FIRST_ADVENTURE_SPECTRUM_KEY } from '../src/runtime/adventureSpectrumRecipes.js';
import { SPECTRUM_PLACEMENTS } from '../src/data/spectrum/placements.js';
import { createSpectrumModel } from '../src/systems/spectrum/model.js';
import { bindSpectrumWorld, clearSpectrumBodies, materializeSpectrum } from '../src/systems/spectrum/live.js';
import { FIRST_ADVENTURE_STATION_KEY } from '../src/runtime/adventureStationRecipes.js';
import { createCommittedCombatFrameView } from '../src/runtime/committedCombatFrame.js';
import { buildSimInitParts } from '../src/runtime/simWorkerChannel.js';
import {
  COMBAT_DRAW_ROW as ROW, COMBAT_DRAW_PACKET_SCHEMA,
  createCombatDrawPacketReader, createCombatDrawPacketWriter, createSharedCombatDrawPacket,
} from '../src/runtime/combatDrawPacket.js';
import {
  createRepresentativeCombatActorView, createRepresentativeCombatActorWriter,
  makeSwarmStockVisualSpec, representativeCombatActorRecipe, representativeCombatRecipeForEntity, REPRESENTATIVE_COMBAT_SCOPE,
} from '../src/runtime/representativeCombatActors.js';
import { feedCombatTable } from './helpers/combatTableFeed.mjs';

const actor = (spec, id, generation = 1) => ({
  team: 0, ...spec, id, occupantGeneration: generation, alive: true,
  pos: { y: 0, ...spec.pos }, vel: { x: 0, y: 0, z: 0, ...spec.vel }, flags: {},
});

function starter(bare = false) {
  return actor(makeShipEntitySpec('ship_kestrel', {
    isPlayer: true, factionId: 'faction_free', appearance: defaultShipAppearance('ship_kestrel'),
    fittings: fittingsFromDefaultModules('ship_kestrel', bare ? [] : NEW_GAME.fittedModules),
    legacyWeaponFallback: !bare,
  }), 1);
}

function foundryRock(id, generation = 1, roll = 0.9, data) {
  let spawned;
  const arena = Object.create(swarmArena);
  arena.helpers = { spawnEntity: (spec) => (spawned = actor(spec, id, generation)) };
  arena._spawnDebrisRock(70, 4, 19.5, () => roll, 0, data);
  return spawned;
}

function harness(entities, capacity = 8, shared = false) {
  const state = { tick: 10, entities: new Map(entities.map((e) => [e.id, e])), entityList: entities };
  const append = createRepresentativeCombatActorWriter();
  const view = createRepresentativeCombatActorView();
  const layout = { capacity, attachmentCapacity: 0, cueCapacity: 0 };
  const descriptor = shared ? createSharedCombatDrawPacket(capacity, layout) : null;
  const writer = createCombatDrawPacketWriter(descriptor, layout);
  const reader = createCombatDrawPacketReader();
  if (descriptor) assert.equal(reader.bindShared(structuredClone(descriptor)), true);
  const publish = (scope = REPRESENTATIVE_COMBAT_SCOPE, key = weaponDrawKey('wpn_pulse_laser_s'), timing = {}) => {
    const { tick } = state;
    const sequence = writer.write({
      epoch: 1, schema: COMBAT_DRAW_PACKET_SCHEMA, contentVersion: 1, scope, admissionGeneration: 1,
      coverageTick: tick, gameplayCommit: tick, physicsCommit: tick,
      simTime: tick / 60, timeOrigin: 10000, monotonicMs: timing.monotonicMs ?? tick * (1000 / 60),
      resolvedInputSequence: 0, outcomeSequence: 0, playerId: 1,
    }, (columns) => {
      const { rows } = columns;
      rows[ROW.ID] = 99;
      rows[ROW.BIRTH_GENERATION] = 1;
      rows[ROW.BIRTH_TICK] = 0;
      rows[ROW.VISUAL_KEY] = key;
      rows[ROW.X] = timing.projectileX ?? 0;
      rows[ROW.VX] = timing.projectileVx ?? 0;
      return { rowCount: 1 + append(state, columns, 1) };
    });
    if (!sequence) return null;
    append.confirmPublication();
    if (!descriptor) assert.equal(writer.returnCredit(reader.acceptTransfer(writer.takeTransfer())), true);
    return reader.read();
  };
  return { state, append, view, publish };
}

test('every authored live Spectrum body has a stable binary recipe and cannot duplicate its static root', (t) => {
  const state = createGameState(8008);
  const bus = createBus(), helpers = {};
  core.init({ state, bus, helpers, registry: null });
  t.after(() => core.destroy());
  state.run = { kind: 'adventure' };
  state.world.enterSerial = 1;
  const collect = createAdventurePlacePictureCollector();
  const allAssetIds = new Set();
  const allRecipeKeys = new Set();
  for (const [sectorId, caseIds] of Object.entries(SPECTRUM_PLACEMENTS)) {
    state.world.currentSectorId = sectorId;
    for (const caseId of caseIds) {
      const model = createSpectrumModel(caseId, 0, 8008);
      model.sectorId = sectorId;
      bindSpectrumWorld(model, { x: 10_000, z: -9_000 });
      materializeSpectrum(model, state, helpers);
      assert.ok(model.bindings.length, caseId);
      for (const binding of model.bindings) {
        const entity = state.entities.get(binding.entityId);
        const recipe = representativeCombatRecipeForEntity(entity);
        assert.ok(recipe?.key >= FIRST_ADVENTURE_SPECTRUM_KEY, `${caseId} ${binding.key}`);
        assert.equal(representativeCombatActorRecipe(recipe.key), recipe);
        assert.equal(allRecipeKeys.has(recipe.key), false);
        allRecipeKeys.add(recipe.key);
        allAssetIds.add(recipe.data.placeId);
        assert.deepEqual(recipe.data, entity.data);
      }
      assert.deepEqual(collect(state), { status: 'ready', places: [] });
      if (caseId === 'spectrum_cold_parallax') {
        const buoy = state.entities.get(model.bindings[0].entityId);
        const altered = { ...buoy, data: { ...buoy.data, placeId: 'place_unknown' } };
        assert.equal(representativeCombatRecipeForEntity(altered), undefined);
        const unsupported = { ...state, entityIndex: { ready: false }, entityList: [altered] };
        assert.match(collect(unsupported).reason, /requires a live presentation owner/);
      }
      clearSpectrumBodies(state, helpers);
    }
  }
  assert.deepEqual([...allAssetIds].sort(), ['place_aftermath_aft_armor_slab', 'place_container_rack_abandoned', 'place_lane_beacon']);
});

test('Spectrum packet follows native live generation, pose, Line flags and retirement on both transports', () => {
  for (const shared of [false, true]) {
    const player = starter();
    const state = { playerId: 1, entityList: [player], entities: new Map([[1, player]]) };
    const model = createSpectrumModel('spectrum_cold_parallax', 0, 8008);
    model.sectorId = 'sector_helios_prime';
    bindSpectrumWorld(model, { x: 20_000, z: -17_000 });
    materializeSpectrum(model, state, { spawnEntity(spec) {
      const buoy = actor(spec, 281, 4);
      state.entityList.push(buoy);
      state.entities.set(buoy.id, buoy);
      return buoy;
    } });
    const buoy = state.entities.get(281);
    const packet = harness(state.entityList, 8, shared);
    packet.state.entityIndex = { ready: true, ships: [player], fx: [buoy] };
    packet.append.recordBirth(packet.state, buoy);
    buoy.flags.forceRender = true;
    packet.state.tick++;
    assert.ok(packet.view.apply(packet.publish()));
    const drawn = packet.view.byId.get(buoy.id);
    assert.equal(drawn.type, 'fx');
    assert.equal(drawn.occupantGeneration, buoy.occupantGeneration);
    assert.equal(drawn.birthTick, packet.state.tick - 1);
    assert.equal(drawn.flags.forceRender, true);
    assert.equal(drawn.collides, true);
    assert.equal(drawn.data.masslineTetherable, true);
    assert.equal(drawn.data.landmarkId, buoy.data.landmarkId);
    assert.equal(drawn.data.placeId, buoy.data.placeId);
    assert.deepEqual(drawn.pos, buoy.pos);
    assert.equal(packet.append.coversPose(buoy), true);

    buoy.pos.x += 8;
    buoy.pos.z += 3;
    buoy.vel.x = 12;
    packet.state.tick++;
    assert.ok(packet.view.apply(packet.publish()));
    assert.equal(packet.view.byId.get(buoy.id), drawn);
    assert.deepEqual(drawn.pos, buoy.pos);
    assert.deepEqual(drawn.vel, buoy.vel);

    clearSpectrumBodies(state, { removeEntity(id) {
      const dying = packet.state.entities.get(id);
      dying.alive = false;
      packet.state.entities.delete(id);
    } });
    packet.state.tick++;
    assert.ok(packet.view.apply(packet.publish()));
    assert.equal(packet.view.byId.has(buoy.id), false);
    assert.equal(packet.append.coversPose(buoy), false);
  }
});

test('scope 2 reconstructs stock Kestrel, wave Wasp and authored rock with exact first poses', () => {
  const player = starter();
  const waspSpec = makeEnemySpawnSpec('wasp_swarmer', 1, { x: 30, z: 20 });
  applySwarmFeelSpec(waspSpec, 'wasp_swarmer', SWARM_FEEL_PROFILE);
  waspSpec.data.runCohort = 'survival';
  const wasp = actor(waspSpec, 2, 4);
  const rock = foundryRock(3);
  const metallic = foundryRock(4, 1, 0.9, { material: 'metal' });
  const unsupported = actor(makeEnemySpawnSpec('reaver_pirate', 1, { x: 0, z: 0 }), 5);
  const { state, append, view, publish } = harness([player, wasp, rock, metallic, unsupported]);
  append.recordBirth(state, wasp);
  state.tick++;
  assert.equal(view.apply(publish()), true);
  assert.deepEqual(view.entities.map(({ id }) => id), [1, 2, 3, 4]);
  const drawnPlayer = view.byId.get(1);
  const drawnWasp = view.byId.get(2);
  assert.equal(drawnPlayer.isPlayer, true);
  assert.deepEqual(drawnPlayer.data.appearance, player.data.appearance);
  assert.deepEqual(drawnPlayer.data.fittings, player.data.fittings);
  assert.equal(drawnWasp.birthTick, 10);
  assert.deepEqual(drawnWasp.data.swarmCharacter, wasp.data.swarmCharacter);
  assert.deepEqual(drawnWasp.pos, wasp.pos);
  assert.deepEqual(drawnWasp.prevPos, wasp.pos);
  assert.equal(drawnWasp.hull, wasp.hull);
  for (const actual of [rock, metallic]) {
    for (const field of ['placeId', 'typeId', 'tint', 'substance', 'material', 'placeTargetRadius']) {
      assert.equal(view.byId.get(actual.id).data[field], actual.data[field]);
    }
  }
  assert.ok(Object.isFrozen(drawnWasp.visualRecipe.data));
  assert.equal(view.owns(2, 4), true);
  assert.equal(view.owns(2, 3), false);
  assert.equal(view.owns(5, 1), false);
  assert.equal(view.epoch, 1);
  assert.equal(view.coverageTick, 11);
  assert.ok(representativeCombatRecipeForEntity(starter(true)));
});

test('stock Foundry wave ships reconstruct each exact warm root, including distinct shared silhouettes', () => {
  const stockIds = SWARM_ROSTER.map(({ enemyId }) => enemyId);
  const warm = new Map(swarmRosterShipExemplarSpecs(undefined, { enemyIds: new Set(stockIds) })
    .map((entry) => [entry.data.lootTableId, entry]));
  const player = starter();
  const state = { tick: 1, simTime: 0, run: { kind: 'survival', ruleset: SWARM_RULESET }, playerId: player.id,
    entities: new Map([[player.id, player]]), entityList: [player] };
  const hostiles = [];
  const helpers = {
    spawnBudget: { request: () => 1, bindEntity: () => true },
    spawnEntity(spec) {
      const entity = actor(spec, hostiles.length + 2);
      hostiles.push(entity);
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  for (const { enemyId, fromWave, role } of SWARM_ROSTER) {
    const receipt = materializeWaveBatch({ state, helpers }, {
      enemyId, role, wave: fromWave, count: 1, level: 1, swarm: true, arenaId: 'helios_core',
      positions: [{ x: 300, z: 200 }],
    });
    assert.equal(receipt.admitted, 1, enemyId);
  }
  const { view, publish } = harness(hostiles, stockIds.length + 1);
  assert.equal(view.apply(publish()), true);
  assert.equal(view.entities.length, stockIds.length);
  for (const source of hostiles) {
    const { id } = source;
    const display = view.byId.get(id);
    const enemyId = source.data.lootTableId;
    const prepared = { ...warm.get(enemyId), id };
    assert.equal(display.data.lootTableId, enemyId);
    assert.deepEqual(display.pos, source.pos);
    assert.equal(authoredCompositionFingerprintForEntity(display), authoredCompositionFingerprintForEntity(source), enemyId);
    assert.equal(authoredCompositionFingerprintForEntity(display), authoredCompositionFingerprintForEntity(prepared), enemyId);
    assert.deepEqual(paletteFor(display), paletteFor(prepared), enemyId);
    assert.deepEqual(swarmCharacterDrawSpec(display), swarmCharacterDrawSpec(source), enemyId);
  }
  const corsair = hostiles.find(({ data }) => data.lootTableId === 'corsair_raider');
  corsair.data.bossDressing = { kind: 'arena-champion' };
  assert.equal(representativeCombatRecipeForEntity(corsair), undefined);
});

test('boss fittings travel with the correct actor life and keep their authored stock recipes', () => {
  const hull = 'dreadnought_boss';
  const lawBoss = (arena, id, generation) => {
    const spec = makeSwarmStockVisualSpec(hull);
    spec.data.bossDressing = lawArenaBossDressing(arena, hull, 'elite');
    spec.data.boss = { kind: 'swarm', wave: 0 };
    return actor(spec, id, generation);
  };
  const tidal = lawBoss('lagrange_crucible', 2, 1);
  const warden = lawBoss('cryo_drift', 3, 1);
  const regent = actor(makeSwarmStockVisualSpec('forge_regent'), 4);
  regent.data.boss = { kind: 'swarm', wave: 0 };
  const actors = [tidal, warden, regent];
  const { state, view, publish } = harness(actors);
  assert.equal(view.apply(publish()), true);
  for (const source of actors) {
    const display = view.byId.get(source.id);
    const stock = makeSwarmStockVisualSpec(source.data.lootTableId);
    assert.deepEqual(display.data.bossDressing, source.data.bossDressing);
    assert.notEqual(display.data.boss, null, 'a boss body keeps its boss presence across the packet');
    assert.equal(display.visualRecipe, representativeCombatRecipeForEntity(stock));
    // A law boss with its own dressing hull (BOSS_HULL_BY_DRESSING_KIND) wears it through the packet.
    assert.equal(wholeShipVisualForEntity(display).file, wholeShipVisualForEntity(source).file);
  }
  assert.equal(wholeShipVisualForEntity(view.byId.get(tidal.id)).file, 'wholeships/tidal_engine.glb');
  assert.equal(wholeShipVisualForEntity(view.byId.get(warden.id)).file, 'wholeships/manifold_warden.glb');
  assert.equal(wholeShipVisualForEntity(view.byId.get(regent.id)).file,
    wholeShipVisualForEntity(makeSwarmStockVisualSpec('forge_regent')).file);
  const next = lawBoss('cryo_drift', tidal.id, 2);
  state.entities.set(next.id, next);
  state.entityList[0] = next;
  state.tick++;
  assert.equal(view.apply(publish()), true);
  assert.equal(view.byId.get(next.id).occupantGeneration, 2);
  assert.deepEqual(view.byId.get(next.id).data.bossDressing, warden.data.bossDressing);
  const plain = actor(makeSwarmStockVisualSpec(hull), next.id, 3);
  state.entities.set(plain.id, plain);
  state.entityList[0] = plain;
  state.tick++;
  assert.equal(view.apply(publish()), true);
  assert.equal(view.byId.get(plain.id).data.bossDressing, undefined);
  assert.equal(view.byId.get(plain.id).data.boss, null);
});

test('the public Swarm Play Hornet and its free opening gun have an exact packet recipe', () => {
  const setup = swarmPlaySetup({ seed: 7153, arenaId: 'helios_core' });
  assert.equal(setup.hullId, SWARM_DEFAULT_HULL_ID);
  assert.equal(setup.hullId, 'ship_hornet');
  const { slotIndex, defId } = setup.retryOpeningEquipment.gun;
  const fittings = [];
  fittings[slotIndex] = defId;
  const player = actor(makeShipEntitySpec(setup.hullId, {
    isPlayer: true, factionId: 'faction_free', fittings,
    appearance: defaultShipAppearance(setup.hullId), legacyWeaponFallback: false,
  }), 1);
  const { state, view, publish } = harness([player]);
  assert.equal(view.apply(publish()), true);
  const hornet = view.byId.get(1);
  assert.equal(hornet.isPlayer, true);
  assert.equal(hornet.data.defId, setup.hullId);
  assert.deepEqual(hornet.data.fittings, player.data.fittings);
  assert.equal(hornet.data.weapons[0].defId, defId);
  assert.equal(hornet.data.weapons[0].slotIndex, slotIndex);
  assert.equal(hornet.data.weapons[0].facing, player.data.weapons[0].facing);

  player.data.appearance = { ...player.data.appearance, variantId: 'customs_cutter' };
  state.tick++;
  assert.equal(view.apply(publish()), true);
  assert.equal(view.owns(1, 1), false);
  assert.equal(view.handedBack(1, 1), true);
});

function preparedCruciblePlayer(starterId, startWave = 1) {
  const setup = crucibleSetupFor({ starterId, seed: 73311,
    arenaId: CRUCIBLE_ARENA_ID, ruleset: SWARM_RULESET, startWave });
  assert.equal(setup.ok, true);
  const state = createGameState(setup.value.seed);
  state.mode = 'loading';
  const bus = createBus();
  const shipSystem = Object.create(ships);
  const economySystem = Object.create(economy);
  const runSystem = Object.create(runSession);
  const registry = new Map([
    ['ships', shipSystem], ['economy', economySystem], ['runSession', runSystem],
    ['world', { enterSector: () => true, relocatePlayerInSector: () => true }],
  ]);
  const ctx = { state, bus, registry, helpers: {} };
  economySystem.init(ctx);
  shipSystem.init(ctx);
  runSystem.init(ctx);
  shipSystem.newGame({ unfittedHullId: setup.value.hullId });
  const owned = shipSystem.ownedShip();
  const player = actor(makeShipEntitySpec(owned.defId, {
    team: 0, factionId: 'faction_free', isPlayer: true, player: state.player,
    fittings: owned.fittings, appearance: owned.appearance, legacyWeaponFallback: false,
  }), 1);
  state.playerId = player.id;
  state.entities.set(player.id, player);
  state.entityList.push(player);

  const applied = applyPreparedCrucibleSetup(ctx, crucibleLaunchConfig(setup.value, SWARM_RULESET));
  assert.equal(applied.ok, true, JSON.stringify(applied));
  assert.deepEqual(applied.fitted, setup.value.loadout);
  for (const { slotIndex, defId } of setup.value.loadout) assert.equal(player.data.fittings[slotIndex], defId);
  return { state, player, shipSystem, loadout: setup.value.loadout };
}

test('the Foundry Round 12 Ricochet Runner launch publishes its fitted Hornet', () => {
  const { state, player, shipSystem, loadout } = preparedCruciblePlayer(CRUCIBLE_DEFAULT_STARTER_ID, 12);
  assert.equal(state.run.telemetry.startWave, 12);

  const packet = harness([player]);
  assert.equal(packet.view.apply(packet.publish()), true);
  const drawn = packet.view.byId.get(player.id);
  assert.ok(drawn, 'the enabled packet scope must own the fully fitted player');
  assert.equal(authoredCompositionFingerprintForEntity(drawn), authoredCompositionFingerprintForEntity(player));
  const authoredHull = wholeShipVisualForEntity(player);
  assert.ok(authoredHull?.file);
  assert.deepEqual(wholeShipVisualForEntity(drawn), authoredHull);
  assert.deepEqual(drawn.data.fittings, player.data.fittings);
  const weaponMount = ({ id, defId, slotIndex, facing, size }) => ({ id, defId, slotIndex, facing, size });
  assert.deepEqual(drawn.data.weapons, player.data.weapons.map(weaponMount));
  assert.equal(representativeCombatActorRecipe(drawn.visualRecipe.key), drawn.visualRecipe);
  assert.ok(Object.isFrozen(drawn.visualRecipe.data.fittings));

  const moduleSlot = loadout.find(({ defId }) => defId === 'mod_bank_shot').slotIndex;
  assert.equal(shipSystem.unfitModule({ slotIndex: moduleSlot }), true);
  packet.state.tick++;
  assert.equal(packet.view.apply(packet.publish()), true);
  assert.equal(packet.view.owns(player.id, player.occupantGeneration), false);
  assert.equal(packet.view.handedBack(player.id, player.occupantGeneration), true);
});

test('every other authored Crucible starter round-trips its exact fitted composition', () => {
  for (const { id } of COMBAT_LAB_STARTER_PACKAGES) {
    if (id === CRUCIBLE_DEFAULT_STARTER_ID) continue;
    const { player } = preparedCruciblePlayer(id);
    const { view, publish } = harness([player]);
    assert.equal(view.apply(publish()), true, id);
    const drawn = view.byId.get(player.id);
    assert.ok(drawn, id);
    assert.equal(authoredCompositionFingerprintForEntity(drawn), authoredCompositionFingerprintForEntity(player), id);
    const authoredHull = wholeShipVisualForEntity(player);
    assert.ok(authoredHull?.file, id);
    assert.deepEqual(wholeShipVisualForEntity(drawn), authoredHull, id);
  }
});

test('movement stays in one life and snaps across gaps, teleports and reused IDs', () => {
  const rock = foundryRock(3);
  const { state, view, publish } = harness([rock]);
  assert.ok(view.apply(publish()));
  const first = view.byId.get(3);
  state.tick++;
  rock.pos.x += 12;
  assert.ok(view.apply(publish()));
  assert.equal(view.byId.get(3), first);
  view.presentSample(0.5, 0);
  assert.ok(Math.abs(first.pos.x - (rock.pos.x - 6)) < 0.00001);
  state.tick += 2;
  rock.pos.x += 12;
  assert.ok(view.apply(publish()));
  assert.equal(first.prevPos.x, rock.pos.x);
  state.tick++;
  rock.flags.noInterp = true;
  rock.pos.x += 180;
  assert.ok(view.apply(publish()));
  assert.equal(first.prevPos.x, rock.pos.x);
  state.tick++;
  const next = foundryRock(3, 2, 0.1);
  state.entities.set(3, next);
  state.entityList = [rock, next];
  assert.ok(view.apply(publish()));
  assert.equal(view.owns(3, 1), false);
  assert.equal(view.owns(3, 2), true);
  assert.notEqual(view.byId.get(3), first);
  assert.equal(view.byId.get(3).data.placeId, next.data.placeId);
  assert.equal(view.byId.get(3).prevPos.x, next.pos.x);
});

test('committed actors and projectiles share a paced, monotonic sample through jitter and pauses', () => {
  for (const pace of [1, 0.7]) {
    const rock = foundryRock(3);
    rock.vel.x = 60;
    const { state, publish } = harness([rock]);
    const view = createCommittedCombatFrameView();
    const wallStep = 1000 / (60 * pace);

    function commit(monotonicMs, x) {
      rock.pos.x = x;
      const sample = publish(REPRESENTATIVE_COMBAT_SCOPE, undefined, {
        monotonicMs, projectileX: x, projectileVx: 60,
      });
      assert.equal(view.applyAccepted(sample, 1), true);
      feedCombatTable(view, sample);
      state.tick++;
    }

    function show(monotonicMs, expected, scale = pace) {
      view.present(10000 + monotonicMs, scale);
      for (const row of [view.actors.byId.get(3), view.projectiles.entities[0]]) {
        assert.ok(Math.abs(row.pos.x - expected) < 1e-7, `${pace}× ${row.type}: ${row.pos.x} vs ${expected}`);
      }
    }

    const second = 100 + wallStep;
    commit(100, 0);
    show(100, 0);
    commit(second, 1);
    show(second + wallStep / 2, 0.5);
    // No coast past the newest commit (f107aa280a): a late publication holds at its pose.
    show(second + 1.25 * wallStep, 1);

    const late = second + 1.3 * wallStep;
    commit(late, 2);
    show(late, 1 + 0.3 / 1.3);
    const mid = 1 + 0.8 / 1.3;
    show(late + wallStep / 2, mid);
    show(late + 0.51 * wallStep, mid, pace * 0.93);

    const paused = late + 5000;
    show(paused, mid, 0);
    show(paused + 100, mid);
    commit(paused + 120, 3);
    show(paused + 120, 2);
    show(paused + 120 + 1.5 * wallStep, 3);
    show(paused + 120 + 10 * wallStep, 3);
    assert.equal(view.observation.monotonicMs, paused + 120);
  }
});

test('only a complete known packet with fresh scope and tick can remove a represented actor', () => {
  const rock = foundryRock(3);
  const { state, view, publish } = harness([rock], 2);
  const first = publish();
  assert.ok(view.apply(first));
  state.tick++;
  const extra = foundryRock(4);
  state.entityList.push(extra);
  state.entities.set(4, extra);
  assert.equal(publish(), null);
  assert.equal(view.owns(3, 1), true);

  state.entityList = [];
  assert.equal(view.apply(publish(REPRESENTATIVE_COMBAT_SCOPE, 1_695_000_001)), false);
  assert.equal(view.apply(publish(1)), false);
  assert.equal(view.apply(first), false);
  assert.equal(view.owns(3, 1), true);
  state.tick -= 2;
  assert.equal(view.apply(publish()), false);
  state.tick += 3;
  assert.equal(view.apply(publish()), true);
  assert.equal(view.owns(3, 1), false);
});

test('native Foundry ice keeps its authored packet life while its sunlight radius shrinks', () => {
  const ice = foundryRock(3, 1, 0.9, { material: 'cryo' });
  const { state, append, view, publish } = harness([ice]);
  const birthRadius = ice.radius;
  const birthRecipe = representativeCombatRecipeForEntity(ice);
  assert.equal(ice.data.placeId, 'place_rock_ice_boulder');
  assert.ok(birthRecipe);
  state.world = {
    currentSectorId: 'sector_helios_prime', sectors: { sector_helios_prime: { id: 'sector_helios_prime' } },
  };
  assert.equal(view.apply(publish()), true);
  const initialRevision = view.byId.get(ice.id).appearanceRevision;

  while (state.tick < 34) {
    state.tick++;
    environmentMaterials._tickRockSubstance(state);
  }
  assert.ok(ice.radius < 14, 'ice shrinks below the size class of its authored place');
  assert.equal(ice.data.size, birthRadius);
  assert.equal(ice.data.placeTargetRadius, birthRadius);
  assert.equal(view.apply(publish()), true);
  const current = view.byId.get(ice.id);
  assert.equal(current.visualRecipe, birthRecipe);
  assert.equal(current.radius, ice.radius);
  assert.equal(current.appearanceRevision, initialRevision);
  assert.equal(append.coversPose(ice), true);
  assert.equal(view.handbackPoses.size, 0);

  assert.equal(representativeCombatRecipeForEntity({ ...ice, radius: birthRadius + 1 }), undefined);
  assert.equal(representativeCombatRecipeForEntity({ ...ice,
    data: { ...ice.data, size: 25, placeTargetRadius: 25 },
  }), undefined, 'the visual place must agree with the original size class');
  const rock = foundryRock(4);
  rock.radius -= 1;
  assert.equal(representativeCombatRecipeForEntity(rock), undefined, 'the exception applies only to canonical ice');

  ice.data.tint = '#f00';
  state.tick++;
  assert.equal(view.apply(publish()), true);
  assert.equal(view.owns(ice.id, ice.occupantGeneration), false);
  assert.equal(view.handedBack(ice.id, ice.occupantGeneration), true);
});

test('handback persists across dropped samples, ends on death, and cannot follow a reused id', () => {
  const player = starter();
  const { state, view, publish } = harness([player]);
  assert.ok(view.apply(publish()));
  assert.equal(view.owns(1, 1), true);
  assert.equal(view.handedBack(1, 1), false);

  player.data.appearance = { ...player.data.appearance, hullColor: '#aa1177' };
  state.tick++;
  publish(); // The renderer skips the first marker.
  state.tick++;
  assert.ok(view.apply(publish()));
  assert.equal(view.owns(1, 1), false);
  assert.equal(view.handedBack(1, 1), true);
  assert.equal(view.entities.length, 0);

  player.alive = false;
  state.tick++;
  assert.ok(view.apply(publish()));
  assert.equal(view.handedBack(1, 1), false);
  assert.equal(view.owns(1, 1), false);

  const replacement = starter();
  replacement.occupantGeneration = 2;
  replacement.data.appearance = player.data.appearance;
  state.entities.set(1, replacement);
  state.entityList.push(replacement);
  state.tick++;
  assert.ok(view.apply(publish()));
  assert.equal(view.handedBack(1, 1), false);
  assert.equal(view.handedBack(1, 2), false);
  assert.equal(view.owns(1, 2), false);

  replacement.data.appearance = defaultShipAppearance('ship_kestrel');
  state.tick++;
  assert.ok(view.apply(publish()));
  assert.equal(view.owns(1, 2), true);
});

test('a failed full packet cannot establish a later handback for its staged actors', () => {
  const player = starter();
  const rock = foundryRock(3);
  const { state, view, publish } = harness([player, rock], 2);
  assert.equal(publish(), null);
  state.entities.delete(3);
  player.data.appearance = { ...player.data.appearance, hullColor: '#aa1177' };
  state.tick++;
  assert.ok(view.apply(publish()));
  assert.equal(view.owns(1, 1), false);
  assert.equal(view.handedBack(1, 1), false);
});

test('an explicit handback advances the held old visual to its own committed pose', () => {
  const player = starter();
  const { state, view, publish } = harness([player], 2);
  const structural = { ...player, data: { ...player.data } };
  const displayed = { entities: new Map([[1, structural]]), render: { combatActors: {
    entities: view.byId, owns: view.owns, handedBack: view.handedBack,
    get active() { return view.active; }, get epoch() { return view.epoch; },
    get handbackPoses() { return view.handbackPoses; },
  } } };
  const bindings = [];
  const world = createPresentationWorld();
  const owner = {
    _presentationWorld: world,
    _ensureRepresentativeActor(actor) { bindings.push(['packet', actor.pos.x]); },
    _handBackRepresentativeActor(actor, incoming) {
      bindings.push(['structural', actor.pos.x, incoming]);
      world.allocateEntity(incoming);
    },
    _retireRepresentativeActor() { bindings.push(['retired']); },
  };
  assert.equal(view.apply(publish()), true);
  const old = view.byId.get(1);
  syncRepresentativeCombatActors(displayed, owner);

  player.data.appearance = { ...player.data.appearance, hullColor: '#aa1177' };
  player.pos = { x: 10, y: 2, z: 3 };
  player.vel = { x: 9, y: 0, z: 4 };
  player.rot = 0.7;
  player.bank = 0.2;
  player.pitch = -0.3;
  player.angVel = 0.1;
  const overflow = foundryRock(3);
  state.entities.set(3, overflow);
  state.entityList.push(overflow);
  state.tick++;
  assert.equal(publish(), null);
  syncRepresentativeCombatActors(displayed, owner);
  assert.equal(old.pos.x, 0, 'failed extraction leaves the previous complete pose');

  state.entities.delete(3);
  state.tick++;
  assert.equal(view.apply(publish()), true);
  syncRepresentativeCombatActors(displayed, owner);
  assert.equal(representativeActorForId(displayed, 1), old);
  assert.equal(view.entities.length, 0, 'the marker claims pose without claiming a mesh');
  assert.deepEqual(view.poseEntities, [old]);
  assert.deepEqual(old.pos, player.pos);
  assert.deepEqual(old.vel, player.vel);
  assert.deepEqual([old.rot, old.bank, old.pitch, old.angVel], [0.7, 0.2, -0.3, 0.1]);
  assert.deepEqual(bindings.at(-1), ['packet', 10]);

  structural.data = { ...player.data };
  structural.pos = { ...old.latestPos };
  syncRepresentativeCombatActors(displayed, owner);
  assert.deepEqual(bindings.at(-1), ['structural', 10, structural]);
  const slot = world.getSlotForEntityId(1);
  world.applySharedPoseTable({ rows: [1, 1, 1, 4, 2, 3, 0, 0, 0, 0, 0, 0], count: 1 }, false);
  assert.equal(world.x[slot], 4);
  syncRepresentativeCombatActors(displayed, owner);
  assert.equal(world.x[slot], 10, 'a late legacy row cannot overwrite the committed handback pose');

  const reused = starter();
  reused.occupantGeneration = 2;
  reused.pos.x = 90;
  state.entities.set(1, reused);
  state.entityList[0] = reused;
  state.tick++;
  assert.equal(view.apply(publish()), true);
  assert.equal(view.handedBack(1, 1), false);
  assert.equal(view.byId.get(1).pos.x, 90);
  assert.equal(old.pos.x, 10);
});

test('live Foundry freight and ordinary restored cargo use the indexed exact packet recipes', (t) => {
  const state = createGameState(19);
  const bus = createBus(), helpers = {};
  core.init({ state, bus, helpers, registry: null });
  t.after(() => core.destroy());
  const director = createFreightLaneDirector({ state, bus, helpers });
  t.after(() => director.destroy());
  director.arm({ arenaId: 'helios_core', at: { x: 0, z: 0 }, installedAt: 0, wave: FREIGHT_DEBUT_WAVE });
  state.simTime = FREIGHT_FIRST_DEPART_S;
  director.update(1 / 60, state);
  const container = state.entityList.find((row) => row.type === 'container');
  assert.ok(container);
  assert.equal(state.entityIndex.containers.includes(container), true);
  assert.equal(state.entityIndex.payloads.includes(container), false);

  // Open an ordinary industrial lot with the old-save/tow identity fields. They
  // remain on the physical entity while the drawing is reconstructed independently.
  const pod = spawnPayloadEntity(state, {
    worldRecordId: 'test:restored-loose-lot', ownerId: 'yard', transientSector: false,
    pos: { x: 110, z: 80 }, vel: { x: 6, z: -2 }, radius: 7,
    salvagePool: { cmdty_ice: 0, cmdty_scrap_metal: 4 },
  }, helpers);
  assert.equal(state.entityIndex.payloads.includes(pod), true);
  const { state: projection, view, publish } = harness(state.entityList, state.entityList.length + 2);
  projection.entityIndex = state.entityIndex;
  projection.entityList = { [Symbol.iterator]() { assert.fail('packet publication must use the typed lanes'); } };
  assert.ok(view.apply(publish()));
  const drawContainer = view.byId.get(container.id);
  const drawPod = view.byId.get(pod.id);
  assert.ok(view.owns(container.id, container.occupantGeneration));
  assert.ok(view.owns(pod.id, pod.occupantGeneration));
  assert.equal(drawContainer.radius, container.radius);
  assert.equal(drawContainer.data.masslineTetherable, true);
  assert.deepEqual(packagedPropSpec(drawContainer), packagedPropSpec(container));
  assert.deepEqual(packagedPropSpec(drawPod), packagedPropSpec(pod));
  assert.equal(drawPod.data.commodityId, 'cmdty_scrap_metal');
  assert.equal(drawPod.pos.x, pod.pos.x);
  assert.equal(drawPod.vel.z, pod.vel.z);
  assert.equal(pod.data.worldRecordId, 'test:restored-loose-lot');
  const factory = createVisualFactory();
  const before = factory.build(pod), after = factory.build(drawPod);
  assert.deepEqual(before.scale.toArray(), after.scale.toArray());
  assert.equal(before.userData.visualLanguage, after.userData.visualLanguage);
  assert.equal(before.userData.commodityPresentationId, after.userData.commodityPresentationId);
  assert.equal(before.userData.commodityPresentationColor, after.userData.commodityPresentationColor);

  const activeKey = drawContainer.visualRecipe.key;
  container.data.freightString = null;
  projection.tick++;
  assert.ok(view.apply(publish()));
  assert.notEqual(drawContainer.visualRecipe.key, activeKey);
  assert.equal(drawContainer.appearanceRevision, 1);
  assert.deepEqual(packagedPropSpec(drawContainer), packagedPropSpec(container));

  pod.data.volatileLamp = true;
  projection.tick++;
  assert.ok(view.apply(publish()));
  assert.equal(view.handedBack(pod.id, pod.occupantGeneration), true);
  assert.ok(helpers.removeEntity(container.id));
  projection.tick++;
  assert.ok(view.apply(publish()));
  assert.equal(view.owns(container.id, container.occupantGeneration), false);
  assert.ok(helpers.removeEntity(container.id, { immediate: true }));
  assert.equal(state.entityIndex.containers.includes(container), false);
});

test('specialty cargo identities remain on their existing structural paths', () => {
  for (const data of [
    { payloadType: 'survivor_pod' }, { payloadType: 'brood_remains' },
    { volatileClass: 'exotic' }, { foldAberrant: true }, { payloadType: 'jettisoned_cargo' },
    { playerJettisonOrigin: { owner: 1 }, pickupEmbargoUntil: 3 },
    { authoredPayloadAssetId: 'pod_cargo_container' }, { assetRef: 'asset.slice.civilian_pod' },
    { packagedPropFile: 'places/anything_else.glb' }, { freightCustodyPod: true },
  ]) {
    const cargo = actor({ type: 'payload', radius: 6, data: { kind: 'payload', ...data } }, 1);
    assert.equal(representativeCombatRecipeForEntity(cargo), undefined, JSON.stringify(data));
  }
});

test('the native Candle Fleet pod keeps its authored body and moving tether life in the packet', (t) => {
  const state = createGameState(19);
  const bus = createBus(), helpers = {};
  core.init({ state, bus, helpers, registry: null });
  t.after(() => core.destroy());
  const native = Object.assign(Object.create(world), { state, bus, helpers });
  const sector = applySectorAnchors(SECTORS.find(({ id }) => id === 'sector_helios_prime'));
  const active = {};
  native._spawnHeliosRopeCache(sector, active);
  const pod = state.entities.get(active.heliosRopeCacheId);
  assert.ok(pod);
  assert.deepEqual([pod.pos.x, pod.pos.z], [1800, -820]);
  assert.ok(representativeCombatRecipeForEntity(pod), JSON.stringify({ faction: pod.factionId, data: pod.data }));
  const { state: projection, view, publish } = harness([pod]);
  assert.ok(view.apply(publish()));
  const drawn = view.byId.get(pod.id);
  assert.ok(drawn);
  assert.deepEqual(drawn.pos, { ...pod.pos });
  assert.equal(drawn.radius, pod.radius);
  assert.equal(drawn.data.masslineTetherable, pod.data.masslineTetherable);
  assert.equal(drawn.data.oneOffId, pod.data.oneOffId);
  const art = packagedPropSpec(drawn);
  assert.deepEqual(art, { ...packagedPropSpec(pod), radius: pod.radius });
  assert.equal(art.file, 'places/place_cargo_pod_standard.glb');
  const factory = createVisualFactory();
  installVisualOverrides(factory, { releaseMode: true });
  const boundary = factory.build(drawn);
  assert.ok(boundary.userData.authoredPackageUrl.endsWith('/' + art.file));
  assert.equal(typeof boundary.userData.requestAuthoredUpgrade, 'function');

  pod.pos.x += 40;
  pod.vel.z = 11;
  projection.tick++;
  assert.ok(view.apply(publish()));
  assert.equal(view.byId.get(pod.id), drawn);
  assert.ok(view.owns(pod.id, pod.occupantGeneration));
  assert.equal(drawn.pos.x, pod.pos.x);
  assert.equal(drawn.vel.z, 11);

  for (const override of [{ oneOffId: 'other-pod' }, { placeId: 'place_debris_chunk' },
    { packagedPropFile: 'places/place_ore_bulk_container.glb' }, { packagedPropRadius: 15 }, { assetRef: 'override' }]) {
    assert.equal(representativeCombatRecipeForEntity({ ...pod, data: { ...pod.data, ...override } }), undefined);
  }
});

test('the restored Kestrel spawn mark selects the exact current livery without masking a different decal', () => {
  const player = starter();
  const recipe = representativeCombatRecipeForEntity(player);
  assert.equal(recipe.key, 1_000_000_000);
  const restored = { ...player, data: { ...player.data, kestrelPersonalMarkAtSpawn: true } };
  const { view, publish } = harness([restored]);
  assert.ok(view.apply(publish()));
  const drawn = view.byId.get(restored.id);
  assert.equal(drawn.visualRecipe, recipe);
  assert.equal(drawn.occupantGeneration, restored.occupantGeneration);
  assert.deepEqual(paletteFor(drawn), paletteFor(restored));
  assert.equal(authoredCompositionFingerprintForEntity(drawn), authoredCompositionFingerprintForEntity(restored));
  // An appearance record owns the decal, so the spawn mark cannot split the composition.
  assert.equal(authoredCompositionFingerprintForEntity(restored), authoredCompositionFingerprintForEntity(player));
  const legacy = { ...player, data: { ...player.data, appearance: null, kestrelPersonalMarkAtSpawn: true } };
  assert.notEqual(authoredCompositionFingerprintForEntity(legacy),
    authoredCompositionFingerprintForEntity({ ...legacy, data: { ...legacy.data, kestrelPersonalMarkAtSpawn: false } }));

  restored.data.appearance = { ...restored.data.appearance, decalId: 'none' };
  assert.equal(representativeCombatRecipeForEntity(restored), undefined);
});

test('the original v17 Kestrel retains its native palette and old fitted modules', () => {
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/saves/continue-v17-tether.json', import.meta.url), 'utf8'));
  const saved = fixture.data.entities.player;
  const restored = actor({ ...saved, isPlayer: true, factionId: saved.factionId || 'faction_free',
    data: { ...saved.data, kestrelPersonalMarkAtSpawn: true } }, 1);
  const recipe = createAdventurePlayerRecipe(restored, FIRST_ADVENTURE_PLAYER_RECIPE_KEY);
  assert.ok(recipe);
  const drawn = { ...restored, data: recipe.data };
  assert.equal(recipe.data.appearance, null);
  assert.deepEqual(drawn.data.fittings, saved.data.fittings);
  assert.deepEqual(paletteFor(drawn), paletteFor(restored));
  assert.equal(authoredCompositionFingerprintForEntity(drawn), authoredCompositionFingerprintForEntity(restored));
  assert.equal(representativeCombatRecipeForEntity(restored), undefined);
});

test('the original v17 Continue crate selects the generic sealed tow recipe without a saved kind', () => {
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/saves/continue-v17-tether.json', import.meta.url), 'utf8'));
  const saved = fixture.data.entities.persistent.find((entity) => entity.id === fixture.data.player.tether.targetId);
  assert.ok(saved && saved.type === 'payload');
  assert.equal(saved.data.kind, undefined);
  assert.equal(saved.data.commodityId, undefined);
  const crate = actor(saved, 8, 41);
  const { view, publish } = harness([crate]);
  assert.ok(view.apply(publish()));
  const drawn = view.byId.get(crate.id);
  assert.ok(view.owns(crate.id, 41));
  assert.equal(drawn.radius, saved.radius);
  assert.deepEqual(drawn.pos, crate.pos);
  assert.deepEqual(packagedPropSpec(drawn), packagedPropSpec(crate));
  assert.equal(createVisualFactory().build(drawn).userData.visualLanguage, 'sealed-cargo-canister');
  assert.equal(representativeCombatRecipeForEntity({ ...crate, data: { name: 'Another tow pod' } }), drawn.visualRecipe);

  for (const data of [
    { rigWorkshopCargo: { delivered: false } }, { rigWorkshopJob: 'loan' },
    { lanternWardId: 'site' }, { orchardKind: 'pod', authoredPayloadAssetId: 'custom' },
    { payloadStableId: 'animated-crate' }, { kind: 'unknown-special' },
  ]) {
    assert.equal(representativeCombatRecipeForEntity({ ...crate, data }), undefined, JSON.stringify(data));
  }
  assert.equal(representativeCombatRecipeForEntity({ ...crate, physicsBody: { ...crate.physicsBody, dynamic: false } }), undefined);
});

test('ordinary Helios live geology and actual fractured pieces draw with the same art and share the RTB2 actor roster', (t) => {
  const state = createGameState(19);
  const bus = createBus(), helpers = {};
  core.init({ state, bus, helpers, registry: null });
  t.after(() => core.destroy());
  const sector = SECTORS.find(({ id }) => id === 'sector_helios_prime');
  // The authored catalog is the source of truth: 42 starter rocks, 28 in the outer belt and
  // 18 in the gate-shadow belt added for the first-haul ambush. `_spawnFieldsChunks` spawns
  // exactly `count` rocks per field, so the live geology must match this total, not the old
  // 70-rock starter-plus-outer budget.
  assert.deepEqual(
    Object.fromEntries(sector.fields.map((field) => [field.id, field.count])),
    { f_helios_starter: 42, f_helios_outer: 28, f_helios_gate_shadow: 18 },
  );
  const geology = Object.assign(Object.create(world), { state, bus, helpers });
  const sources = [];
  const rng = helpers.mulberry32(19);
  for (const field of sector.fields) {
    const authoredFallback = ASTEROIDS.find(({ id }) => id === field.type).authoredPlaceId;
    const hero = geology._spawnAsteroid(field, {}, field.center, field.clusterRadius, rng, authoredFallback);
    const dormant = geology._spawnAsteroid(field, {}, { x: field.center.x + 1200, z: field.center.z },
      field.clusterRadius, rng, null, null, null, 2);
    const promoted = promoteAsteroidFieldRock(state, dormant.id, helpers, 'tether');
    assert.ok(hero && promoted);
    sources.push(hero, promoted);
  }
  const parent = helpers.spawnEntity({
    type: 'asteroid', pos: { x: 5000, z: 5000 }, vel: { x: 3, z: 2 }, radius: 18,
    hull: 420, hullMax: 420, mass: 2400, collides: true, angVel: 0.4,
    data: structuredClone(sources[3].data),
  });
  const fracture = Object.assign(Object.create(environmentMaterials), { state, bus, helpers });
  assert.equal(fracture._fracture(parent), true);
  const fragments = state.entityList.filter((entity) => entity.data?.materialFragment);
  assert.equal(fragments.length, 4);
  sources.push(...fragments);

  const { state: projection, view, append, publish } = harness(state.entityList, sources.length + 2);
  projection.entityIndex = state.entityIndex;
  projection.entityList = { [Symbol.iterator]() { assert.fail('live extraction must use typed entity lanes'); } };
  assert.ok(view.apply(publish()));
  const factory = createVisualFactory();
  for (const source of sources) {
    const drawn = view.byId.get(source.id);
    assert.ok(drawn, `${source.data.fieldId}: ${source.data.substance}`);
    assert.equal(drawn.id, source.id, 'procedural displacement uses the same ID seed');
    assert.equal(drawn.radius, source.radius);
    assert.deepEqual(drawn.pos, { x: source.pos.x, y: source.pos.y, z: source.pos.z });
    assert.deepEqual(drawn.vel, { x: source.vel.x, y: source.vel.y, z: source.vel.z });
    for (const key of ['typeId', 'substance', 'material', 'tint', 'placeId', 'placeTargetRadius']) {
      assert.equal(drawn.data[key], source.data[key], key);
    }
    assert.equal(hasExplicitAuthoredGeologyPresentation(drawn), hasExplicitAuthoredGeologyPresentation(source));
    assert.equal(authoredCompositionFingerprintForEntity(drawn), authoredCompositionFingerprintForEntity(source));
    const before = factory.build(source).userData.asteroidBody;
    const after = factory.build(drawn).userData.asteroidBody;
    assert.equal(before.geometry, after.geometry);
    assert.equal(before.material, after.material);
  }
  assert.ok(fragments.every((source) => view.byId.get(source.id).data.tetherPayload));
  assert.ok(fragments.every((source) => view.byId.get(source.id).data.materialFragment));
  const parts = buildSimInitParts({ renderTableCapacity: sources.length + 2 });
  assert.ok(parts.renderTableDescriptor, 'the shared RTB2 render table is allocated');
  const tableWriter = createRenderTableWriter(parts.renderTableDescriptor, { actors: append });
  const tableReader = createRenderTableReader(parts.renderTableDescriptor);
  const journal = { getActiveGeneration: () => 1, activePoseEntities: () => state.entityList };
  const combat = {
    epoch: 1, sequence: 1, admissionGeneration: 1, gameplayCommit: state.tick, physicsCommit: state.tick,
    resolvedInputSequence: 0, outcomeSequence: 0, timeOrigin: 0, monotonicMs: 0, stepCount: state.tick,
  };
  tableWriter.writeTick(state, state.tick, state.simTime, 0, journal, null, null, combat);
  assert.equal(combat.published, true);
  const { snapshot } = tableReader.read();
  for (const source of sources) {
    const row = tableReader.rowOf(snapshot, source.id);
    assert.ok(row >= 0, `${source.data.fieldId}: ${source.data.substance} is in the RTB2 roster`);
    const o = row * RENDER_ROW_STRIDE;
    const recipe = representativeCombatRecipeForEntity(source);
    assert.ok(recipe, `${source.id} has an authored actor recipe`);
    assert.equal(snapshot.rows[o + RENDER_ROW.VISUAL_KEY], recipe.key);
    assert.ok(append.coversPose(source));
  }
  const parentRow = tableReader.rowOf(snapshot, parent.id);
  assert.ok(parentRow >= 0, 'the retired parent still has its compatibility row in the RTB2 roster');
  const parentOffset = parentRow * RENDER_ROW_STRIDE;
  assert.equal(snapshot.rows[parentOffset + RENDER_ROW.OCCUPANT], parent.occupantGeneration);
  assert.equal(snapshot.rows[parentOffset + RENDER_ROW.X], parent.pos.x);
  assert.equal(snapshot.rows[parentOffset + RENDER_ROW.Z], parent.pos.z);
  assert.equal(snapshot.rows[parentOffset + RENDER_ROW.VISUAL_KEY], 0);
});

test('Adventure field packets match the native camera and player runway across a rebase', () => {
  const state = createGameState(19);
  const player = { id: 400, occupantGeneration: 3, pos: { x: 10_000, z: -8_000 }, maxSpeed: 160 };
  state.playerId = player.id;
  state.entities.set(player.id, player);
  state.simTime = 2;
  Object.assign(state.world, { currentSectorId: 'helios', enterSerial: 4, frameOrigin: { x: 9_000, z: -8_200 } });
  const camera = { zoom: 144, liveZoom: 175, composedZoom: 250, fov: 54, aspect: 2, tilt: 60 };
  state.camera = camera;
  const radius = presentationCollectRadius(state);
  const lookX = player.pos.x + 1.5 * radius;
  camera.focus = { x: lookX - state.world.frameOrigin.x, z: player.pos.z - state.world.frameOrigin.z };
  const insert = (x, vel = 0) => insertAsteroidFieldRock(state, {
    pos: { x, z: player.pos.z }, vel: { x: vel, z: 0 }, lastExactT: 0, radius: 8,
  });
  const playerRock = insert(player.pos.x - 0.3 * radius);
  const overlap = insert(player.pos.x + 0.6 * radius);
  const cameraRock = insert(lookX + 0.2 * radius);
  const inbound = insert(lookX + radius + 180 + 480, -240);
  insert(lookX + radius + 180, 240);
  const collect = createAdventureFieldPictureCollector();
  const native = collectMeshPresentationEntities(state)
    .filter(row => row.fieldResident).map(row => row.id).sort((a, b) => a - b);
  assert.deepEqual(native, [playerRock.id, overlap.id, cameraRock.id, inbound.id]);
  assert.deepEqual(collect(state).rocks.map(row => row.id), native);

  const frame = {
    ...camera, focusX: camera.focus.x, focusZ: camera.focus.z,
    frameOriginX: state.world.frameOrigin.x, frameOriginZ: state.world.frameOrigin.z,
    playerId: player.id, playerGeneration: player.occupantGeneration,
    sectorId: state.world.currentSectorId, enterSerial: state.world.enterSerial,
  };
  state.world.frameOrigin = { x: 21_000, z: -9_000 };
  state.camera = { zoom: 144, fieldRunwayFrame: frame };
  const picture = collect(state);
  assert.deepEqual(picture.rocks.map(row => row.id), native);
  assert.equal(collect(state), picture);
  assert.equal(picture.rocks[2].fieldRockSourceLife, fieldRockPresentationLife(cameraRock));
  assert.deepEqual(picture.rocks[3].pos, inbound.pos, 'wire position stays on its shelf-time anchor');

  for (const wrongIdentity of [{ playerGeneration: 2 }, { sectorId: 'other' }, { enterSerial: 3 },
    { frameOriginZ: undefined }]) {
    state.camera.fieldRunwayFrame = { ...frame, ...wrongIdentity };
    assert.deepEqual(collect(state).rocks.map(row => row.id), [playerRock.id, overlap.id]);
  }
});

test('native Helios named boulders keep their dormant art and source identity after promotion', (t) => {
  const state = createGameState(19);
  const bus = createBus(), helpers = {};
  core.init({ state, bus, helpers, registry: null });
  t.after(() => core.destroy());
  const sector = SECTORS.find(({ id }) => id === 'sector_helios_prime');
  const field = sector.fields.find(({ id }) => id === 'f_helios_starter');
  const geology = Object.assign(Object.create(world), { state, bus, helpers });
  const dormantRocks = field.boulders.map(def => geology._spawnAuthoredBoulder(
    sector, field, { _homeSectorId: sector.id }, def,
  ));
  const player = { id: -1, pos: dormantRocks[0].pos, maxSpeed: 160 };
  const collect = createAdventureFieldPictureCollector();
  const authority = { ...state, entities: new Map([[player.id, player]]), playerId: player.id };
  const picture = collect(authority);
  assert.equal(picture.status, 'ready');
  assert.equal(picture.rocks.length, dormantRocks.length);
  assert.equal(collect(authority), picture);
  const sources = dormantRocks.map(dormant => ({
    dormant, live: promoteAsteroidFieldRock(state, dormant.id, helpers, '47a-opening'),
  }));
  assert.deepEqual(collect(authority).rocks, []);
  const { view, publish } = harness(sources.map(({ live }) => live), sources.length + 1);
  assert.ok(view.apply(publish()));
  const factory = createVisualFactory();
  for (const { dormant, live } of sources) {
    const drawn = view.byId.get(live.id);
    assert.ok(drawn, dormant.data.authoredBoulderId);
    assert.equal(drawn.fieldRockSourceLife, fieldRockPresentationLife(dormant));
    assert.equal(drawn.id, dormant.id);
    assert.equal(drawn.radius, dormant.radius);
    for (const key of ['typeId', 'substance', 'material', 'tint', 'fieldId', 'asteroidSlotId', 'authoredBoulderId']) {
      assert.equal(drawn.data[key], dormant.data[key], key);
    }
    const stocked = picture.rocks.find(rock => rock.id === dormant.id);
    assert.equal(stocked.fieldRockLife, drawn.fieldRockSourceLife);
    assert.deepEqual(stocked.pos, dormant.pos);
    const before = factory.build(stocked).userData.asteroidBody;
    const after = factory.build(drawn).userData.asteroidBody;
    assert.equal(before.geometry, after.geometry);
    assert.equal(before.material, after.material);
    assert.equal(representativeCombatRecipeForEntity({
      ...live, data: { ...live.data, opticMaterial: 'diamond' },
    }), undefined);
  }
});

test('native impact material keeps the same authored rescue rock life and drawn body', (t) => {
  const rock = actor(makeRescueCastSpecs({ x: 0, z: 0 }, () => 0.5).rock, 269, 69);
  rock.data.tetherPayload = true;
  const packet = harness([starter(), rock]);
  const { state, view, publish } = packet;
  assert.equal(rock.data.material, 'rock');
  assert.ok(view.apply(publish()));
  const drawn = view.byId.get(rock.id);
  const visualKey = drawn.visualRecipe.key;
  const { occupantGeneration, birthTick, appearanceRevision } = drawn;
  const textures = { baseColor: new Texture(), normal: new Texture(), orm: new Texture() };
  const factory = createVisualFactory({ rockSurfaceLibrary: { textures } });
  t.after(() => {
    factory.disposeOwnedRockMaterials();
    for (const texture of Object.values(textures)) texture.dispose();
  });
  const initialMesh = factory.build(drawn).userData.asteroidBody;
  assert.equal(initialMesh.material.map, textures.baseColor);

  assert.equal(queueEnvironmentImpact(state, rock, 120, { actorId: 1 }), true);
  assert.equal(rock.data.material, 'rock');
  assert.ok(rock.data.materialCondition);
  assert.equal(rock.data.playerModified, true);
  state.tick++;
  assert.ok(view.apply(publish()));
  assert.equal(view.handbackPoses.size, 0);
  assert.equal(view.byId.get(rock.id), drawn);
  assert.equal(drawn.visualRecipe.key, visualKey);
  assert.equal(drawn.occupantGeneration, occupantGeneration);
  assert.equal(drawn.birthTick, birthTick);
  assert.equal(drawn.appearanceRevision, appearanceRevision);
  assert.equal(drawn.data.tetherPayload, true);
  const nativeMesh = factory.build(rock).userData.asteroidBody;
  const currentMesh = factory.build(drawn).userData.asteroidBody;
  for (const mesh of [nativeMesh, currentMesh]) {
    assert.equal(mesh.geometry, initialMesh.geometry);
    assert.equal(mesh.material, initialMesh.material);
  }
  assert.equal(representativeCombatRecipeForEntity({ ...rock, data: { ...rock.data, material: 'metal' } }), undefined);
});

test('noncanonical named, optical and custom geology keeps its own presentation authority', () => {
  const base = actor({ type: 'asteroid', radius: 10, data: {
    fieldId: 'normal-field', typeId: 'ast_common_rock', substance: 'silicate', material: 'rock',
  } }, 50);
  assert.ok(representativeCombatRecipeForEntity(base));
  for (const special of [
    { authoredBoulderId: 'helios_boulder_rim' }, { scanLabel: 'Survey objective' },
    { opticStructureId: 'lattice', opticMaterial: 'stone' },
    { activityObjectSlotId: 'opening_face' }, { tint: 0x123456 },
    { authoredGeologySkin: true, placeId: 'place_asteroid_graffiti', placeTargetRadius: 10 },
  ]) {
    assert.equal(representativeCombatRecipeForEntity({ ...base, data: { ...base.data, ...special } }), undefined);
  }
});

test('authored Helios gates reconstruct the same packaged ring and throat from an empty view', (t) => {
  const state = createGameState(19);
  const bus = createBus(), helpers = {};
  core.init({ state, bus, helpers, registry: null });
  t.after(() => core.destroy());
  const sector = SECTORS.find(({ id }) => id === 'sector_helios_prime');
  const active = { stations: [], gates: [] };
  const native = Object.assign(Object.create(world), { state, bus, helpers });
  native._spawnGates(sector, active, helpers.mulberry32(19));
  assert.ok(active.gates.length > 0);
  const gates = active.gates.map(({ id }) => state.entities.get(id));
  const { state: projection, append, view, publish } = harness(gates, gates.length + 1);
  projection.entityIndex = state.entityIndex;
  assert.ok(view.apply(publish()));
  for (const gate of gates) {
    const drawn = view.byId.get(gate.id);
    assert.ok(drawn, JSON.stringify(gate.data));
    assert.equal(drawn.radius, gate.radius);
    assert.equal(drawn.factionId, gate.factionId);
    assert.equal(drawn.occupantGeneration, gate.occupantGeneration);
    for (const [key, value] of Object.entries(gate.data)) assert.deepEqual(drawn.data[key], value, key);
    assert.deepEqual(drawn.pos, { x: gate.pos.x, y: gate.pos.y, z: gate.pos.z });
    assert.ok(append.coversPose(gate));
    assert.equal(resolvePlaceFileForEntity(drawn), 'places/place_gate_jump_ring.glb');
    assert.equal(authoredCompositionFingerprintForEntity(drawn), authoredCompositionFingerprintForEntity(gate));
    const nativeProxy = resolveCollisionProxyManifest(gate);
    assert.equal(nativeProxy.opening, 'gate-throat');
    assert.deepEqual(resolveCollisionProxyManifest(drawn), nativeProxy);
  }
  const gate = gates[0];
  gate.data.machineGate = 'authored-special-override';
  projection.tick++;
  assert.ok(view.apply(publish()));
  assert.equal(view.owns(gate.id, gate.occupantGeneration), false);
  assert.equal(view.handedBack(gate.id, gate.occupantGeneration), true);
  assert.equal(append.coversPose(gate), false);
});

test('native catalog stations reconstruct the authored body and dock corridor from committed rows', (t) => {
  const state = createGameState(19);
  const bus = createBus(), helpers = {};
  core.init({ state, bus, helpers, registry: null });
  t.after(() => core.destroy());
  const native = Object.assign(Object.create(world), { state, bus, helpers });
  const stationSources = SECTORS.flatMap((sector) => {
    const active = { stations: [] };
    const rng = helpers.mulberry32(19);
    let rolls = 0;
    native._spawnStations(sector, active, () => { rolls++; return rng(); });
    assert.equal(rolls, active.stations.length * 2, sector.id);
    return active.stations.map(({ id }) => state.entities.get(id));
  });
  for (const station of stationSources) ensurePhysicsBodySpec(station);
  const { state: projection, append, view, publish } = harness(stationSources, stationSources.length + 1);
  projection.entityIndex = state.entityIndex;
  assert.ok(view.apply(publish()));
  const helm = starter();
  for (const source of stationSources) {
    const drawn = view.byId.get(source.id);
    assert.ok(drawn, source.data.stationId);
    assert.ok(drawn.visualRecipe.key >= FIRST_ADVENTURE_STATION_KEY);
    assert.equal(representativeCombatActorRecipe(drawn.visualRecipe.key), drawn.visualRecipe);
    assert.equal(drawn.occupantGeneration, source.occupantGeneration);
    assert.equal(drawn.factionId, source.factionId);
    assert.equal(drawn.radius, source.radius);
    assert.deepEqual(drawn.data, source.data);
    assert.deepEqual(drawn.pos, { x: source.pos.x, y: source.pos.y, z: source.pos.z });
    assert.equal(drawn.rot, source.rot);
    const file = resolvePlaceFileForEntity(source);
    assert.ok(file?.endsWith('.glb'), source.data.stationId);
    assert.equal(resolvePlaceFileForEntity(drawn), file);
    assert.equal(authoredCompositionFingerprintForEntity(drawn), authoredCompositionFingerprintForEntity(source));
    const nativeProxy = resolveCollisionProxyManifest(source);
    const drawnProxy = resolveCollisionProxyManifest(drawn);
    assert.deepEqual(drawnProxy, nativeProxy);
    const approach = resolveDockAnchor(source, nativeProxy, helm);
    assert.deepEqual(resolveDockAnchor(drawn, drawnProxy, helm), approach);
    if (source.data.stationId === 'station_helios' || source.data.stationId === 'station_coalition') {
      assert.ok(approach, source.data.stationId);
    }
    assert.ok(append.coversPose(source));
  }

  const den = stationSources.find(({ data }) => data.stationId === 'station_smuggler');
  const privateKey = view.byId.get(den.id).visualRecipe.key;
  assert.equal(view.byId.get(den.id).data.dockDeny, 'private');
  delete den.data.dockDeny; // Production berth unlock clears this field.
  const helios = stationSources.find(({ data }) => data.stationId === 'station_helios');
  helios.data.archetypeGlb = 'place_station_military';
  const coalition = stationSources.find(({ data }) => data.stationId === 'station_coalition');
  coalition.physicsBody = { ...coalition.physicsBody, useMeasuredSkin: false };
  const ceres = stationSources.find(({ data }) => data.stationId === 'station_ceres');
  const ceresRunway = {
    familyId: 'convoy_industrial_route', sectorId: ceres.data.sectorId,
    zoneId: 'zone_ceres_refinery', zoneCenter: ceres.pos, zoneRadius: 120,
  };
  state.world.activeSector.stations = [{ id: ceres.id, pos: ceres.pos }];
  livingPoiBehaviors._annotateNearestAnchor.call({ state }, ceresRunway);
  assert.equal(ceresRunway.anchorEntityId, ceres.id);
  ceres.data.plantsPl245HushUntil = null;
  const tethys = stationSources.find(({ data }) => data.stationId === 'station_tethys');
  const stationDrawn = view.byId.get(tethys.id);
  const stationRecipe = stationDrawn.visualRecipe;
  const farBerth = Object.create(farBerthOps);
  farBerth._initFarBerth();
  const cutter = {
    id: 100_000, pos: { x: tethys.pos.x - 15, z: tethys.pos.z }, vel: { x: 121, z: 0 }, radius: 6,
  };
  const reactionState = { mode: 'flight', simTime: 2.2333333333333334, playerId: cutter.id };
  for (let i = 0; i < 3; i++) {
    const queued = { id: cutter.id + i + 1, type: 'ship', pos: { x: tethys.pos.x - 40, z: tethys.pos.z }, data: {} };
    farBerth._reactFarBerth(queued, null, [tethys], reactionState, cutter);
    assert.equal(berthChoiceFor(tethys, reactionState.simTime), i < 2 ? 'far_pier' : 'chalked');
  }
  assert.equal(tethys.data.farPierUntil, 92.23333333333333);
  projection.tick++;
  assert.ok(view.apply(publish()));
  assert.equal(view.byId.get(den.id).visualRecipe.key, privateKey - 1);
  assert.deepEqual(view.byId.get(den.id).data, den.data);
  assert.equal(view.owns(helios.id, helios.occupantGeneration), false);
  assert.equal(view.handedBack(helios.id, helios.occupantGeneration), true);
  assert.equal(append.coversPose(helios), false);
  assert.equal(view.handedBack(coalition.id, coalition.occupantGeneration), true);
  assert.equal(append.coversPose(coalition), false);
  assert.ok(append.coversPose(ceres));
  assert.equal(authoredCompositionFingerprintForEntity(view.byId.get(ceres.id)),
    authoredCompositionFingerprintForEntity(ceres));
  assert.equal(view.byId.get(tethys.id), stationDrawn);
  assert.equal(stationDrawn.visualRecipe, stationRecipe);
  assert.equal(stationDrawn.occupantGeneration, tethys.occupantGeneration);
  assert.equal(authoredCompositionFingerprintForEntity(stationDrawn), authoredCompositionFingerprintForEntity(tethys));
  assert.ok(append.coversPose(tethys));
  tethys.data.farPierUntil = '92.23';
  assert.equal(representativeCombatRecipeForEntity(tethys), undefined);
  tethys.data.farPierUntil = 92.23333333333333;
  tethys.data.farPierChalkUntil = Infinity;
  projection.tick++;
  assert.ok(view.apply(publish()));
  assert.ok(view.handedBack(tethys.id, tethys.occupantGeneration));
});

test('the native Borrowed Sun preserves its exact authored berth across visit phases', (t) => {
  const keys = new Set();
  for (const [itineraryLeg, berth] of BORROWED_SUN_BERTHS.entries()) {
    const sim = createSimulation({ seed: 19, systems: [spawnBudget, borrowedSun] });
    t.after(() => sim.dispose());
    const { state } = sim;
    const owner = sim.registry.get('borrowedSun');
    state.mode = 'flight';
    state.world.currentSectorId = berth.sectorId;
    owner.deserialize({ ...owner.serialize(), itineraryLeg, visitId: itineraryLeg + 1 });
    owner.afterContinue();
    owner._materialize();
    const carrier = owner._find();
    assert.ok(carrier, berth.sectorId);
    ensurePhysicsBodySpec(carrier);
    carrier.data.borrowedSunVisit = { visitId: itineraryLeg + 1, phase: 'deploy', phaseStartTick: 0 };
    const { state: projection, append, view, publish } = harness([carrier], 2);
    projection.entityIndex = state.entityIndex;
    assert.ok(view.apply(publish()));
    const drawn = view.byId.get(carrier.id);
    assert.ok(drawn);
    keys.add(drawn.visualRecipe.key);
    assert.equal(drawn.data.stationId, BORROWED_SUN.stationId);
    assert.equal(drawn.data.sectorId, berth.sectorId);
    assert.equal(drawn.occupantGeneration, carrier.occupantGeneration);
    assert.equal(resolvePlaceFileForEntity(drawn), 'places/place_station_trade_hub.glb');
    assert.equal(authoredCompositionFingerprintForEntity(drawn), authoredCompositionFingerprintForEntity(carrier));
    assert.deepEqual(resolveCollisionProxyManifest(drawn), resolveCollisionProxyManifest(carrier));
    assert.ok(append.coversPose(carrier));
    carrier.data.borrowedSunVisit.phase = 'open';
    projection.tick++;
    assert.ok(view.apply(publish()));
    assert.equal(view.byId.get(carrier.id).visualRecipe.key, drawn.visualRecipe.key);
    carrier.data.placeTargetRadius += 1;
    assert.equal(representativeCombatRecipeForEntity(carrier), undefined);
  }
  assert.equal(keys.size, BORROWED_SUN_BERTHS.length);
});

test('Helios entry draws the four authored work hulls as RTB2 actor rows without structural pose rows', (t) => {
  const state = createGameState(19);
  const bus = createBus(), helpers = {};
  core.init({ state, bus, helpers, registry: null });
  const sector = SECTORS.find(({ id }) => id === 'sector_helios_prime');
  state.world.currentSectorId = sector.id;
  const native = Object.assign(Object.create(world), { state, bus, helpers });
  const active = { stations: [], gates: [] };
  native._spawnStations(sector, active, helpers.mulberry32(19));
  const owner = Object.create(traffic);
  owner.init({ state, bus, helpers, registry: new Map([['world', native]]) });
  t.after(() => { owner.destroy(); core.destroy(); });
  owner._onSectorEnter({ sector, continuous: true });
  const jobs = state.traffic.freighters.filter(({ authoredActivityCast }) => authoredActivityCast);
  assert.equal(jobs.length, 4);
  const sources = jobs.map(({ id }) => state.entities.get(id));
  const reserve = adventureTrafficVisualReserveRows(sector.id, representativeCombatActorRecipe);
  const authoredReserve = reserve.filter(({ exemplar }) => exemplar.data.authoredActivityCast === true);
  assert.equal(authoredReserve.length, 4);
  assert.ok(Object.isFrozen(reserve));
  assert.equal(new Set(reserve.map(({ key }) => key)).size, reserve.length);
  assert.deepEqual(adventureTrafficVisualReserveRows('sector_ceres_belt', representativeCombatActorRecipe), []);
  const reserveBySlot = new Map(reserve.map((row) => [row.slotId, row]));
  const { state: projection, view, append, publish } = harness(state.entityList, 32);
  projection.entityIndex = state.entityIndex;
  assert.ok(view.apply(publish()));
  const expectedFiles = {
    miner: 'helios_cradle', salvor: 'salvage_cutter', hauler: 'helios_span', patrol: 'wasp_scn_patrol',
  };
  for (const source of sources) {
    const drawn = view.byId.get(source.id);
    assert.ok(drawn, source.data.activityActorSlotId);
    assert.equal(drawn.radius, source.radius);
    const staged = reserveBySlot.get(source.data.activityActorSlotId);
    assert.equal(staged.capacity, 1);
    assert.equal(staged.warmCount, 1);
    assert.ok(Object.isFrozen(staged) && Object.isFrozen(staged.exemplar.data.weapons));
    assert.equal(staged.exemplar.pos, undefined);
    assert.equal(staged.exemplar.occupantGeneration, undefined);
    assert.equal(representativeCombatRecipeForEntity(staged.exemplar), drawn.visualRecipe);
    assert.equal(staged.key, drawn.visualRecipe.key);
    assert.equal(drawn.occupantGeneration, source.occupantGeneration);
    assert.equal(drawn.homeSectorId, source.homeSectorId);
    assert.deepEqual(drawn.pos, { x: source.pos.x, y: source.pos.y, z: source.pos.z });
    assert.equal(targetDisplayName(drawn), targetDisplayName(source));
    const file = wholeShipVisualForEntity(source)?.file;
    assert.equal(file, `wholeships/${expectedFiles[source.data.trafficRole]}.glb`);
    assert.equal(wholeShipVisualForEntity(drawn)?.file, file);
    assert.deepEqual(wholeShipVisualForEntity(staged.exemplar), wholeShipVisualForEntity(source));
    assert.equal(authoredCompositionFingerprintForEntity(drawn), authoredCompositionFingerprintForEntity(source));
    assert.equal(authoredCompositionFingerprintForEntity({ ...staged.exemplar, id: source.id }),
      authoredCompositionFingerprintForEntity(source));
    assert.equal(drawn.data.worldRecordId, undefined);
    assert.equal(drawn.data.itinerary, undefined);
    assert.ok(append.coversPose(source));
  }
  const parts = buildSimInitParts({ renderTableCapacity: 32 });
  assert.ok(parts.renderTableDescriptor, 'the shared RTB2 render table is allocated');
  const tableWriter = createRenderTableWriter(parts.renderTableDescriptor, { actors: append });
  const tableReader = createRenderTableReader(parts.renderTableDescriptor);
  const journal = { getActiveGeneration: () => 1, activePoseEntities: () => sources };
  const combat = {
    epoch: 1, sequence: 1, admissionGeneration: 1, gameplayCommit: state.tick, physicsCommit: state.tick,
    resolvedInputSequence: 0, outcomeSequence: 0, timeOrigin: 0, monotonicMs: 0, stepCount: state.tick,
  };
  tableWriter.writeTick(state, state.tick, state.simTime, 0, journal, null, null, combat);
  assert.equal(combat.published, true);
  const { snapshot } = tableReader.read();
  assert.equal(snapshot.rowCount, 4);
  for (const source of sources) {
    const row = tableReader.rowOf(snapshot, source.id);
    assert.ok(row >= 0, `${source.data.activityActorSlotId} is in the RTB2 roster`);
    const o = row * RENDER_ROW_STRIDE;
    const recipe = representativeCombatRecipeForEntity(source);
    assert.ok(recipe, `${source.id} has an authored actor recipe`);
    assert.equal(snapshot.rows[o + RENDER_ROW.VISUAL_KEY], recipe.key);
    assert.ok(append.coversPose(source));
  }

  const [named, refit, retired] = sources;
  named.data.name = 'Named contact';
  refit.data.appearance = { variantId: 'different-body' };
  retired.alive = false;
  projection.tick++;
  assert.ok(view.apply(publish()));
  for (const entity of [named, refit]) {
    assert.ok(view.handedBack(entity.id, entity.occupantGeneration));
    assert.equal(append.coversPose(entity), false);
  }
  assert.equal(view.owns(retired.id, retired.occupantGeneration), false);
  assert.equal(view.handedBack(retired.id, retired.occupantGeneration), false);
});
