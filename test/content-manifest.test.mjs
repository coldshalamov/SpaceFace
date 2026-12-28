import assert from 'node:assert/strict';
import test from 'node:test';
import { ENEMY_TYPES } from '../src/data/enemies.js';
import { COMBAT_LAB_ARENAS } from '../src/data/combatLabSetups.js';
import {
  SWARM_ROSTER, SWARM_BOSS_ROTATION, SWARM_WAVE_MAX, bossPackagesFor, swarmBossFor, swarmEligibleEnemyIds,
} from '../src/data/swarmMode.js';
import { swarmPadBody } from '../src/data/swarmFloor.js';
import { swarmCastIdsFor } from '../src/data/swarmCourseCast.js';
import {
  swarmContentManifest, adventureOpeningManifest, swarmRunEnemyIds, noteUnmanifestedFamily, manifestFamily,
  manifestProofLedger, manifestStrict, setManifestStrict, manifestTierRows,
} from '../src/render/contentManifest.js';
import { adventureVolatileCargoExemplar, bodyAdmissionFamilyKey, cargoPayloadVisualId } from '../src/render/bodyAdmissionFamilies.js';
import { packagedPropSpec } from '../src/render/visualOverrides.js';
import { combatCargoRecipeForEntity } from '../src/runtime/combatCargoRecipes.js';
import { HELIOS_ROPE_CACHE } from '../src/data/worldOneOffs.js';
import { combatSpawnableExemplarSpecs, createVisualFactory } from '../src/render/visualFactory.js';
import { spawnJettisonedCargoPod } from '../src/systems/lootShards.js';
import '../src/render/precompile.js'; // installs the manifest's lean probe, as the renderer does
import { swarmRosterShipExemplarSpecs, shipArchetypeKeyForDefId } from '../src/render/partsLibrary.js';
import { allShipSpecsForPrecompile, shipSpecsForSector } from '../src/render/precompile.js';
import { SECTORS } from '../src/data/sectors.js';
import { BOSS_HULL_BY_DRESSING_KIND } from '../src/data/wholeShipVisualIdentity.js';
import { TRAFFIC_ROLES } from '../src/data/trafficPresentationReads.js';

const manifest = swarmContentManifest();
const hullIds = new Set(manifestFamily(manifest, 'enemy-hull').map((entry) => entry.id));
// Arena boss skins with their own whole-ship hull (BOSS_HULL_BY_DRESSING_KIND): manifested
// as enemy-hull rows so their GLBs prewarm with the room, but they are dressings on boss
// bodies, not enemy defs, and the roster exemplar feed never carries them.
const SKIN_HULLS = new Set(['manifold_warden', 'tidal_engine']);
const KNOWN = new Set(ENEMY_TYPES.map((enemy) => enemy.id));

test('combat payload drops match their warm bodies and each Brood silhouette stays distinct', () => {
  const specs = combatSpawnableExemplarSpecs().filter(spec => spec.type === 'payload' && spec.data.payloadType);
  const rows = manifestTierRows('mode', { mode: 'swarm' }).filter(row => row.family === 'payload');
  assert.ok(specs.some(spec => spec.data.payloadType === 'charge_cell'));
  assert.ok(specs.some(spec => spec.data.payloadType === 'brood_remains'));
  const keys = new Set();
  for (const spec of specs) {
    const live = { type: 'payload', data: { ...spec.data, kind: 'payload' } };
    const key = bodyAdmissionFamilyKey(live);
    assert.ok(key);
    assert.equal(key, bodyAdmissionFamilyKey(spec));
    assert.equal(noteUnmanifestedFamily(key, live), false);
    keys.add(key);
  }
  assert.equal(keys.size, specs.length);
  assert.equal(rows.length, keys.size);
  for (const payloadType of ['unknown_pod', 'brood_remains']) {
    const unknown = { type: 'payload', data: { kind: 'payload', payloadType, broodRemain: { kind: 'unknown' } } };
    assert.throws(() => noteUnmanifestedFamily(bodyAdmissionFamilyKey(unknown), unknown), /strict/);
  }
});

test('cooked Swarm pickups reuse the matching combat specimens outside the reward drop list', () => {
  const factory = createVisualFactory();
  const specs = combatSpawnableExemplarSpecs().filter(spec => spec.type === 'pickup');
  for (const [kind, warmKind, flags] of [
    ['swarm_repair', 'repair_canister', { swarmRepair: true }],
    ['swarm_supply_pod', 'commodity', { swarmSupplyPod: true }],
    ['credit_chip', 'credit_chip', {}],
    ['scrap', 'scrap', { wallet: 'run' }],
  ]) {
    const warm = specs.find(spec => spec.data.kind === warmKind);
    const live = { ...warm, id: kind, data: { kind, amount: 1, ...flags } };
    const key = bodyAdmissionFamilyKey(live);
    assert.equal(noteUnmanifestedFamily(key, live), false);
    assert.equal(key, bodyAdmissionFamilyKey(warm));
    const body = factory.build(live);
    const specimen = factory.build(warm);
    assert.equal(body.userData.pickupShape, specimen.userData.pickupShape);
    if (kind === 'scrap') {
      assert.equal(key, 'pickup|||||scrap||');
      assert.equal(body.userData.pickupVisual, 'scrap');
      const actual = body.userData.gem.material, warmed = specimen.userData.gem.material;
      assert.equal(actual.type, warmed.type);
      assert.equal(actual.customProgramCacheKey(), warmed.customProgramCacheKey());
    }
    const geometry = root => {
      const ids = [];
      root.traverse(child => { if (child.geometry) ids.push(child.geometry.id); });
      return ids;
    };
    const ids = geometry(body);
    assert.ok(ids.length > 0);
    assert.deepEqual(ids, geometry(specimen));
    assert.ok(!manifestFamily(manifest, 'pickup').some(row => row.id === kind));
  }
  const unknown = { type: 'pickup', data: { kind: 'unknown_supply' } };
  assert.throws(() => noteUnmanifestedFamily(bodyAdmissionFamilyKey(unknown), unknown), /strict/);
});

test('floor guns, the forge, taps and the shared crate shell admit only matching bodies', () => {
  const gun = combatSpawnableExemplarSpecs().find(spec => spec.data.swarmFloorPad);
  const keys = new Map();
  for (const kind of ['wall_gun', 'crate', 'repair', 'tap', 'forge']) {
    const { file, slot } = swarmPadBody(kind);
    const pad = { type: 'pickup', data: {
      kind: 'swarm_floor_pad', packagedPropFile: file, packagedPropSlot: slot,
      swarmFloorPad: { kind, defId: 'wpn_autocannon_s' },
    } };
    const key = bodyAdmissionFamilyKey(pad);
    assert.equal(noteUnmanifestedFamily(key, pad), false);
    assert.equal(packagedPropSpec(pad)?.file, kind === 'wall_gun' ? undefined : file);
    keys.set(kind, key);
    pad.data.packagedPropFile = 'unknown.glb';
    assert.notEqual(bodyAdmissionFamilyKey(pad), key);
    assert.throws(() => noteUnmanifestedFamily(bodyAdmissionFamilyKey(pad), pad), /strict/);
  }
  assert.equal(keys.get('wall_gun'), bodyAdmissionFamilyKey(gun));
  assert.equal(keys.get('crate'), keys.get('repair'));
  assert.equal(new Set(keys.values()).size, 4);
});

test('Swarm memorials and Adventure survivors share one warmed lifeboat model', () => {
  const specs = combatSpawnableExemplarSpecs().filter(spec => spec.data.payloadType === 'survivor_pod');
  assert.equal(specs.length, 1);
  const [warm] = specs;
  const factory = createVisualFactory();
  const key = bodyAdmissionFamilyKey(warm);
  assert.equal(factory.build(warm).userData.visualLanguage, 'ejection-lifeboat');
  for (const mode of ['swarm', 'adventure']) {
    const rows = manifestTierRows('mode', { mode }).filter(row => row.family === 'payload' && row.id === 'survivor_pod');
    assert.deepEqual(rows.map(row => row.files), [[]]);
    const live = { ...warm, id: mode, data: {
      kind: 'payload', payloadType: 'survivor_pod', tetherRole: 'survivor_pod',
      ...(mode === 'swarm' ? { playerWreck: true } : { survivorPodCausal: { ejectedAt: 1 } }),
    } };
    assert.equal(bodyAdmissionFamilyKey(live), key);
    assert.equal(noteUnmanifestedFamily(key, live), false);
    assert.equal(packagedPropSpec(live), null);
    assert.equal(factory.build(live).userData.visualLanguage, 'ejection-lifeboat');
  }
});

test('stock Adventure cargo admits the package each live body actually selects', () => {
  const cache = HELIOS_ROPE_CACHE;
  const sector = SECTORS.find(row => row.id === cache.sectorId);
  const rows = [
    ...manifestTierRows('mode', { mode: 'adventure' }),
    ...manifestTierRows('sector', { levelId: `sector:${sector.id}` }),
  ].filter(row => row.family === 'payload');
  const cargo = { kind: 'cargo', payloadType: 'jettisoned_cargo' };
  const pod = data => ({ type: 'payload', data: { ...cargo, ...data } });
  const place = placeId => ({ placeId, packagedPropFile: `places/${placeId}.glb`, packagedPropSlot: 'place' });
  const live = { ...pod({
    ...place(cache.placeId), commodityId: cache.commodityId, factionId: 'faction_scn',
    oneOffId: cache.id, name: cache.name, worldOneOff: true, anchored: true,
    homeSectorId: sector.id, sectorId: sector.id,
  }), radius: cache.radius, factionId: null };
  const worker = combatCargoRecipeForEntity(live);
  assert.ok(worker);
  assert.equal(bodyAdmissionFamilyKey(worker), bodyAdmissionFamilyKey(live));
  const keys = new Set();
  for (const entity of [pod({}), worker, ...sector.openingFreight.map(row =>
    pod({ ...place(row.placeId), payloadType: 'yard_freight' }))]) {
    const key = bodyAdmissionFamilyKey(entity);
    const spec = packagedPropSpec(entity);
    const row = rows.find(entry => entry.id === cargoPayloadVisualId(entity.data));
    assert.deepEqual(row.files, [spec.file]);
    assert.equal(row.slot, spec.slot);
    assert.equal(noteUnmanifestedFamily(key, entity), false);
    assert.ok(!keys.has(key), key);
    keys.add(key);
  }
  for (const other of [pod(place('unknown')), pod({ ...place(cache.placeId), packagedPropSlot: 'pod' }),
    pod({ volatileClass: 'corrosive' }), pod({ authoredPayloadAssetId: 'unknown' })]) {
    const key = bodyAdmissionFamilyKey(other);
    assert.ok(!keys.has(key));
    assert.throws(() => noteUnmanifestedFamily(key, other), /strict/);
  }
});

test('Adventure warms the same procedural pressure bottle that volatile jettisons draw', () => {
  const warm = adventureVolatileCargoExemplar();
  const key = bodyAdmissionFamilyKey(warm);
  const row = manifestTierRows('mode', { mode: 'adventure' }).find(entry =>
    entry.family === 'payload' && entry.id === cargoPayloadVisualId(warm.data));
  assert.deepEqual(row.files, []);
  assert.equal(row.slot, undefined);
  const factory = createVisualFactory();
  function materials(entity) {
    assert.equal(packagedPropSpec(entity), null);
    const root = factory.build(entity);
    assert.equal(root.userData.visualLanguage, 'volatile-pressure-bottle');
    return ['VolatilePod_Bottle', 'VolatilePod_ContainmentAndValve'].map(name =>
      root.getObjectByName(name).material.uuid);
  }
  const warmed = materials(warm);
  for (const commodityId of ['cmdty_fuel_cells', 'cmdty_volatiles', 'cmdty_ore_goldium', 'cmdty_ice_water']) {
    const pod = spawnJettisonedCargoPod({ tick: 1, entityList: [] }, {
      commodityId, amount: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    }, { spawnEntity: spec => ({ ...spec, id: 1 }) });
    assert.deepEqual(materials(pod), warmed);
    assert.equal(bodyAdmissionFamilyKey(pod), key);
    assert.equal(noteUnmanifestedFamily(key, pod), false);
  }
  for (const invalid of [{ volatileLamp: 'unknown' }, { commodityId: 'cmdty_scrap_metal' },
    { packagedPropFile: 'places/unknown.glb' }, { packagedPropSlot: 'pod' }, { distressBeacon: true }]) {
    const other = { ...warm, data: { ...warm.data, ...invalid } };
    const otherKey = bodyAdmissionFamilyKey(other);
    assert.notEqual(otherKey, key);
    assert.throws(() => noteUnmanifestedFamily(otherKey, other), /strict/);
  }
});

test('the manifest is deterministic', () => {
  assert.deepEqual(swarmContentManifest().entries, manifest.entries);
  assert.deepEqual(swarmRunEnemyIds(), swarmRunEnemyIds());
  assert.deepEqual(adventureOpeningManifest().entries, adventureOpeningManifest().entries);
});

test('every archetype a Swarm spawn table can produce is in the manifest (missing = 0)', () => {
  const missing = [];
  const need = (id, why) => { if (!hullIds.has(id)) missing.push(`${id} (${why})`); };
  for (const entry of SWARM_ROSTER) need(entry.enemyId, 'roster');
  for (let wave = 1; wave <= 150; wave += 1) {
    for (const id of swarmEligibleEnemyIds(wave)) need(id, `eligible w${wave}`);
    for (const id of swarmCastIdsFor(wave)) need(id, `cast w${wave}`);
    for (const arena of [null, ...COMBAT_LAB_ARENAS.map((a) => a.id)]) {
      const boss = swarmBossFor(wave, arena);
      if (boss) for (const pkg of bossPackagesFor(boss)) need(pkg.enemyId, `boss w${wave}`);
    }
  }
  for (const boss of SWARM_BOSS_ROTATION) for (const pkg of bossPackagesFor(boss)) need(pkg.enemyId, boss.id);
  assert.deepEqual(missing, [], 'spawnable archetypes missing from the manifest');
  assert.ok(SWARM_WAVE_MAX <= 150);
});

test('every manifest hull is a real enemy def or a pinned boss skin, and defs have a wreck family', () => {
  assert.deepEqual(Object.keys(BOSS_HULL_BY_DRESSING_KIND).sort(), [...SKIN_HULLS].sort(),
    'the pinned skins are exactly the whole-ship boss dressing hulls');
  for (const id of SKIN_HULLS) assert.ok(hullIds.has(id), `${id} skin hull is manifested`);
  for (const id of hullIds) {
    if (SKIN_HULLS.has(id)) continue;
    assert.ok(KNOWN.has(id), `${id} is unknown to ENEMY_TYPES`);
  }
  const wrecks = new Set(manifestFamily(manifest, 'enemy-wreck').map((entry) => entry.id));
  for (const id of hullIds) {
    if (SKIN_HULLS.has(id)) continue;
    assert.ok(wrecks.has(id), `${id} lacks a wreck entry`);
  }
  assert.ok(manifestFamily(manifest, 'pickup').length > 0);
  assert.ok(manifestFamily(manifest, 'arena-set').length >= COMBAT_LAB_ARENAS.length);
});

test('load-time prewarm feeds consume the whole manifest', () => {
  const exemplars = new Set(swarmRosterShipExemplarSpecs('t:').map((spec) => spec.data.lootTableId));
  const notWarmed = [...hullIds].filter((id) => !exemplars.has(id) && !SKIN_HULLS.has(id));
  assert.deepEqual(notWarmed, [], 'swarm exemplar warm misses manifest hulls');
  assert.deepEqual([...hullIds].filter((id) => SKIN_HULLS.has(id) && !exemplars.has(id)).sort(), [...SKIN_HULLS].sort(),
    'boss skins warm through the manifest whole-ship files, not the roster exemplar feed');
  // Hulls sharing a (ship, silhouette) program family share one spec, so compare by program key.
  const keys = new Set(allShipSpecsForPrecompile().map((spec) => spec.key));
  const byId = new Map(ENEMY_TYPES.map((enemy) => [enemy.id, enemy]));
  const cold = [...hullIds].filter((id) => !SKIN_HULLS.has(id) && !keys.has(shipArchetypeKeyForDefId(byId.get(id).shipId, byId.get(id).silhouette || id)));
  assert.deepEqual(cold, [], 'global precompile misses manifest hull program families');
});

test('old launch prewarm baseline: wave-1 eligibility left most of the run cold', () => {
  const old = swarmEligibleEnemyIds(1);
  const before = [...hullIds].filter((id) => !old.has(id));
  console.log(`manifest hulls ${hullIds.size}; missing from the old wave-1 launch warm: ${before.length}`);
  assert.ok(before.length > 20);
});

test('the Adventure opening sector is covered', () => {
  const opening = adventureOpeningManifest();
  const sector = SECTORS.find((row) => row.id === 'sector_helios_prime');
  const specs = shipSpecsForSector(sector);
  const keys = new Set(specs.map((spec) => spec.key));
  const byId = new Map(ENEMY_TYPES.map((enemy) => [enemy.id, enemy]));
  for (const id of opening.enemyIds) {
    const enemy = byId.get(id);
    assert.ok(keys.has(shipArchetypeKeyForDefId(enemy.shipId, enemy.silhouette || enemy.id)), `${id} missing from the sector precompile`);
  }
  const specIds = new Set(specs.map((spec) => spec.defId));
  for (const id of ['reaver_pirate', 'patrol_lawman']) assert.ok(opening.enemyIds.includes(id), 'scripted opening cohort');
  for (const entry of manifestFamily(opening, 'traffic-hull')) assert.ok(specIds.has(entry.id));
});

test('every hull a traffic role can field is manifested and prewarmed for Adventure', () => {
  // Roles are the spawn truth (trafficPresentationReads.js): a surveyor or ore carrier that
  // drifts onto the glass unmanifested compiles its whole hull in flight, mid-route.
  const opening = adventureOpeningManifest();
  const trafficIds = new Set(manifestFamily(opening, 'traffic-hull').map((entry) => entry.id));
  const sector = SECTORS.find((row) => row.id === 'sector_helios_prime');
  const specIds = new Set(shipSpecsForSector(sector).map((spec) => spec.defId));
  const missing = [];
  const cold = [];
  for (const [role, def] of Object.entries(TRAFFIC_ROLES)) {
    if (!def || typeof def.ship !== 'string') continue;
    if (!trafficIds.has(def.ship)) missing.push(`${def.ship} (${role})`);
    if (!specIds.has(def.ship)) cold.push(`${def.ship} (${role})`);
  }
  assert.deepEqual(missing, [], 'traffic hulls missing from the adventure manifest');
  assert.deepEqual(cold, [], 'traffic hulls missing from the sector precompile');
});

// C2 rule: node --test runs the manifest strict, so a gap fails the suite that found it. Outside
// strict (the dev browser) an unmanifested body warns once per key; under lean every repeat also
// latches a miss on the load-proof ledger, and legacy records nothing.
test('under node --test an unmanifested body is a failure; a manifest body never is', () => {
  assert.equal(manifestStrict(), true, 'node --test defaults the manifest to strict');
  assert.throws(() => noteUnmanifestedFamily('ship|y', { data: { lootTableId: 'no_such_hull' } }, () => {}), /strict/);
  assert.equal(noteUnmanifestedFamily('ship|x', { data: { lootTableId: 'wasp_swarmer' } }, () => {}), false);
});

test('outside strict mode an unmanifested body warns once and records every miss', () => {
  const was = manifestStrict();
  const ledger = manifestProofLedger();
  ledger.consumeMisses();
  setManifestStrict(false);
  try {
    const lines = [];
    const log = (message) => lines.push(message);
    assert.equal(noteUnmanifestedFamily('ship|x', { data: { lootTableId: 'wasp_swarmer' } }, log), false);
    const unknown = { data: { lootTableId: 'no_such_hull' } };
    assert.equal(noteUnmanifestedFamily('ship|y', unknown, log), true);
    noteUnmanifestedFamily('ship|y', unknown, log);
    assert.equal(lines.length, 1, 'the warning stays once per key');
    assert.equal(ledger.consumeMisses(), 2, 'each sighting records a miss');
  } finally {
    setManifestStrict(was);
  }
});
