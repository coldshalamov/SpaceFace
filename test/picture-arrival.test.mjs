import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { claimJumperSpec } from '../src/onboarding/claimJumper.js';
import { adventureRaidReserveRows } from '../src/runtime/adventureTrafficRecipes.js';
import { representativeCombatActorRecipe, representativeCombatRecipeForEntity } from '../src/runtime/representativeCombatActors.js';
import { flightStockKey } from '../src/render/partsLibrary.js';
import { render } from '../src/render/renderer.js';
import { createPresentationWorld } from '../src/render/presentationWorld.js';
import { StationBerthLightLayer } from '../src/render/stationBerthLights.js';
import { attachStationHlod } from '../src/render/hlod.js';
import { createSectorArchetypeBank } from '../src/render/sectorArchetypeBank.js';
import { wreckPackagedFile } from '../src/render/visualFactory.js';

const sid = 'sector_helios_prime';
test('first raid reserves the disabled tow and its actual wing until their lesson is resolved', () => {
  const state = { world: { currentSectorId: sid }, run: { kind: 'adventure' }, onboarding: { castStaged: true } };
  const rows = adventureRaidReserveRows(state, representativeCombatActorRecipe);
  assert.equal(rows.length, 2);
  for (const [index, row] of rows.entries()) {
    const live = claimJumperSpec(index === 1, { x: 410, z: 113 }, 27);
    assert.equal(representativeCombatRecipeForEntity(live)?.key, row.key);
    assert.equal(flightStockKey(live, state), row.key);
    assert.equal(flightStockKey(row.exemplar, state), row.key);
    assert.deepEqual(row.exemplar.data.weapons.map(w => w.defId), live.data.weapons.map(w => w.defId));
  }
  state.onboarding.raid = { active: true, wingDone: true };
  assert.equal(adventureRaidReserveRows(state, representativeCombatActorRecipe).length, 1);
  state.onboarding.beatDoneAt = { raider: 0 };
  assert.equal(adventureRaidReserveRows(state, representativeCombatActorRecipe).length, 0);
});

test('the publication leg mounts a fresh heavy among bolts before the next poll and ignores recycled poses', () => {
  const heavy = { ...claimJumperSpec(false, { x: 1, z: 2 }, 8), id: 2, alive: true, occupantGeneration: 8 };
  const bolt = { id: 1, type: 'projectile', alive: true, data: { weaponId: 'pulse_laser' } };
  const actors = new Map([[1, bolt], [2, heavy]]);
  const calls = [];
  const owner = {
    state: { mode: 'flight', render: {}, entities: actors }, _meshes: new Map(),
    _presentationWorld: createPresentationWorld(),
    _tryMountPreparedFlightStock(actor) { calls.push(actor); return true; },
  };
  const world = owner._presentationWorld;
  world.allocateEntity(bolt);
  const stale = world.allocateEntity({ ...heavy, occupantGeneration: 7 });
  render._bindPublishedPresentationMeshes.call(owner);
  assert.deepEqual(calls, []);
  world.retire(heavy.id);
  const retired = world.allocateEntity({ ...heavy, id: 4 });
  world.retire(4);
  const fresh = world.allocateEntity(heavy);
  assert.equal(stale.slot, fresh.slot);
  assert.equal(retired.slot, fresh.slot);
  assert.equal(world.pendingMeshBindings.size, 1);
  render._bindPublishedPresentationMeshes.call(owner);
  assert.equal(world.pendingMeshBindings.size, 0);
  render._bindPublishedPresentationMeshes.call(owner);
  assert.deepEqual(calls, [heavy]);
});

test('approach, reverse and redock retain the exterior lights and rebind a replacement on the same frame', () => {
  const root = new THREE.Group();
  const entity = { id: 42, type: 'station', data: { stationId: 'station_helios' }, view: { root } };
  const replace = x => {
    // The census seats berth lights at mesh lens nodes (e2b0f1b844); a bare Group is skipped.
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
    lamp.name = 'LOD0_Light_Berth_1_floodlamp';
    lamp.position.x = x;
    root.clear().add(lamp);
    root.userData.authoredAssetState = 'authored';
    root.userData.authoredParts = [lamp];
  };
  replace(50);
  attachStationHlod(root, entity);
  const lights = new StationBerthLightLayer();
  for (const level of ['lod0', 'lod2', 'lod0']) {
    root.userData.updateLod(level);
    lights.census([entity], 1);
    assert.equal(lights.readFixtures()[0].x, 50);
  }
  replace(28);
  lights.census([entity], 1);
  assert.equal(lights.readFixtures()[0].x, 28);
  lights.dispose();
});

test('the arrival lease joins the actual restored fragment and intact hulk, then drops retired work', async () => {
  const bank = createSectorArchetypeBank({
    stackFor: () => [{ tier: 'sector', levelId: sid, manifestId: sid, rows: [], files: [] }],
    resolvePackage: entity => ({ file: wreckPackagedFile(entity), slot: 'place' }),
  });
  const aft = { id: 3, type: 'wreck', data: { markerId: 'aft', hulkOfDefId: 'ship_wasp', fracturePiece: 'remainder' } };
  const spare = { id: 4, type: 'wreck', data: { markerId: 'intact', hulkOfDefId: 'ship_mule' } };
  const state = { world: { currentSectorId: sid }, entityList: [aft, spare] };
  const loaded = [];
  const loadItem = async item => { loaded.push(item.ref); return {}; };
  const load = () => bank.loadSector(sid, { state, loadItem }).ready;
  await load();
  assert.deepEqual(loaded.sort(), [wreckPackagedFile(aft), wreckPackagedFile(spare)].sort());
  assert.ok(loaded.includes('wholeships/wasp_production_v1.glb'), 'the heavy half of a split ship is that ship');
  aft.alive = false;
  bank.noteArchetypeEvicted(wreckPackagedFile(aft).toLowerCase());
  assert.equal((await load()).requested, 0);
  assert.equal(bank.isSectorLoaded(sid), true);
  bank.releaseAll();
});
