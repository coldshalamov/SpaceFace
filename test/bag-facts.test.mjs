// The bag walk answers for archetype naming, remembered recipes and vitals bits
// from one pass over `data`. These tests pin: every field the slow answers read
// is watched, a remembered answer never differs, live facts arrive once per change.
import test from 'node:test';
import assert from 'node:assert/strict';

import { LOOK_KEYS } from '../src/core/bagFacts.js';
import {
  archetypeIndexOf, archetypeKeyOf, archetypeNameForIndex,
} from '../src/data/archetypeKeys.js';
import {
  foundryGeologyRecipes, makeSwarmStockVisualSpec, representativeCombatRecipeForEntity,
  rememberedCombatRecipe,
} from '../src/runtime/representativeCombatActors.js';
import {
  ADVENTURE_RESCUE_ROCK_KEY, adventureRockRecipe, FIRST_ADVENTURE_ROCK_KEY,
} from '../src/runtime/adventureRockRecipes.js';
import { combatCargoRecipe, FIRST_COMBAT_CARGO_KEY } from '../src/runtime/combatCargoRecipes.js';
import { adventureSpectrumRecipeForBody } from '../src/runtime/adventureSpectrumRecipes.js';
import { SPECTRUM_PLACEMENTS } from '../src/data/spectrum/placements.js';
import { spectrumCaseById } from '../src/data/spectrum/scenarios.js';
import { forEachSpectrumBody } from '../src/data/spectrum/liveBodies.js';
import { SECTOR_BY_ID } from '../src/data/sectors.js';
import { COMMODITIES } from '../src/data/commodities.js';
import { HELIOS_ROPE_CACHE } from '../src/data/worldOneOffs.js';
import { MAW_OWNER, MAW_TAG, MAW_WORKSITE_VERSION } from '../src/data/mawWorksiteIdentity.js';
import { ROCK_BODIES } from '../src/data/rockSubstances.js';
import {
  collectEntityVitals, createRenderVitalEvents, entityVitalsOf,
} from '../src/runtime/entityVitals.js';

// --- specimens: entities the slow recipe answers actually accept, built from the recipes ---

function geologyRock() {
  const recipe = [...foundryGeologyRecipes()][0];
  return {
    type: 'asteroid', alive: true, radius: recipe.radius,
    data: {
      ...recipe.data, swarmArenaDebris: true, authoredGeologySkin: true,
      placeTargetRadius: recipe.radius, size: recipe.radius,
    },
  };
}

function shrunkIceRock() {
  const body = ROCK_BODIES.find(b => b.substance === 'ice');
  const recipe = [...foundryGeologyRecipes()].find(r => r.data.placeId === `place_${body.id}`);
  if (!recipe) throw new Error('no ice geology recipe found');
  return {
    type: 'asteroid', alive: true, radius: body.radius - 1,
    data: {
      ...recipe.data, swarmArenaDebris: true, authoredGeologySkin: true,
      placeTargetRadius: body.radius, size: body.radius,
    },
  };
}

function fieldRock() {
  for (let key = FIRST_ADVENTURE_ROCK_KEY; key < FIRST_ADVENTURE_ROCK_KEY + 100000; key++) {
    const recipe = adventureRockRecipe(key);
    if (recipe && !('placeId' in recipe.data) && !('tint' in recipe.data)
        && recipe.data.typeId === 'ast_common_rock') {
      return { type: 'asteroid', alive: true, radius: 20, data: { ...recipe.data, fieldId: 'f_bagfacts' } };
    }
  }
  throw new Error('no field rock recipe found');
}

function restockRock() {
  const rock = fieldRock();
  delete rock.data.fieldId;
  rock.data.restock = true;
  return rock;
}

function rescueRock() {
  const recipe = adventureRockRecipe(ADVENTURE_RESCUE_ROCK_KEY);
  return { type: 'asteroid', alive: true, radius: recipe.radius, data: { ...recipe.data } };
}

function heliosRock() {
  const recipe = adventureRockRecipe(ADVENTURE_RESCUE_ROCK_KEY + 1);
  const field = SECTOR_BY_ID.get('sector_helios_prime').fields.find(f => f.id === 'f_helios_starter');
  return {
    type: 'asteroid', alive: true, radius: field.boulders[0].radius,
    homeSectorId: 'sector_helios_prime', data: { ...recipe.data },
  };
}

function mawHeliosRock() {
  const rock = heliosRock();
  Object.assign(rock.data, {
    persistenceOwner: MAW_OWNER, mawWorksiteVersion: MAW_WORKSITE_VERSION, mawSlot: 0,
    missionStoryTag: MAW_TAG, mawMissionId: 'mission_bagfacts', furnaceMaw: true,
  });
  return rock;
}

function cargoPayload() {
  for (let key = FIRST_COMBAT_CARGO_KEY + 4; key < FIRST_COMBAT_CARGO_KEY + 100000; key++) {
    const recipe = combatCargoRecipe(key);
    if (recipe?.type === 'payload' && recipe.factionId && recipe.data.commodityId) {
      return {
        type: 'payload', alive: true, factionId: recipe.factionId, radius: 5, collides: true,
        physicsBody: { dynamic: true, material: 'payload' }, data: { ...recipe.data },
      };
    }
  }
  throw new Error('no cargo payload recipe found');
}

function salvagePayload() {
  const entity = cargoPayload();
  delete entity.data.commodityId;
  entity.data.salvagePool = { [COMMODITIES[0].id]: 3 };
  return entity;
}

function cargoContainer() {
  const recipe = combatCargoRecipe(FIRST_COMBAT_CARGO_KEY);
  return {
    type: 'container', alive: true, factionId: null, radius: 7,
    data: { ...recipe.data, packagedPropRadius: 7 },
  };
}

function cargoCandle() {
  const recipe = combatCargoRecipe(FIRST_COMBAT_CARGO_KEY + 10_000_000);
  return {
    type: 'payload', alive: true, factionId: recipe.factionId, radius: HELIOS_ROPE_CACHE.radius,
    data: { ...recipe.data },
  };
}

function spectrumFx() {
  for (const [sectorId, caseIds] of Object.entries(SPECTRUM_PLACEMENTS)) {
    for (const caseId of caseIds) {
      let found = null;
      forEachSpectrumBody(spectrumCaseById(caseId), (bodyKey, at) => {
        if (at && !found) found = adventureSpectrumRecipeForBody(sectorId, caseId, bodyKey);
      });
      if (found) {
        return {
          type: 'fx', alive: true, collides: true, team: 2, factionId: null,
          radius: found.radius, data: { ...found.data },
        };
      }
    }
  }
  throw new Error('no spectrum recipe found');
}

function stockShip() {
  return structuredClone(makeSwarmStockVisualSpec('wasp_swarmer'));
}

const archetypeShip = () => ({
  type: 'ship', isPlayer: false,
  data: {
    defId: 'ship_hornet', hullDefId: 'ship_hornet', silhouette: 'dart',
    lootTableId: 'deserter', enemyId: 'deserter', enemyTypeId: 'deserter',
    appearance: { variantId: 'customs_cutter' }, bossDressing: { kind: 'commander' },
    trafficRole: 'stormshift_receiver', worldRecordId: 'wr1',
    itinerary: { kind: 'anvil_work', role: 'receiver' },
    activityCastId: 'ac1', activityId: 'a1', broodFamilyId: 'bf', familyId: 'fam', broodId: 'brood',
    placeId: 'pl', archetypeGlb: 'places/x.glb', authoredPayloadAssetId: 'ap',
    dressingId: 'dr', modelId: 'm', isGate: false,
  },
});

const archetypeDrone = () => ({
  type: 'drone', data: { familyId: 'fam', defId: 'ship_x', silhouette: 's', trafficRole: 'courier' },
});
const archetypeStation = () => ({
  type: 'station', collides: true, alive: true,
  data: {
    stationTypeId: 'blackmarket', stationType: 'x', placeId: 'pl', isGate: true,
    archetypeGlb: 'g', dressingId: 'd', modelId: 'm', roomKind: 'room',
  },
});
const archetypeWreck = () => ({
  type: 'wreck', data: { hulkVisual: { lootTableId: 'lancer' }, lootTableId: 'x', enemyId: 'y', wreckClass: 'wc' },
});
const archetypePickup = () => ({ type: 'pickup', data: { dropId: 'big_bang', kind: 'magnet' } });
const archetypeDebris = () => ({
  type: 'debris',
  data: { typeId: 'unknown', rockType: 'rt', bodyId: 'b', placeId: 'pl', rockPlaceId: 'rpl' },
});
const archetypeAsteroid = () => ({
  type: 'asteroid', data: { typeId: 'ast_common_rock', placeId: 'pl', rockPlaceId: 'rpl' },
});
const archetypeProjectile = () => ({
  type: 'projectile', data: { weaponDefId: 'wpn_x', weaponId: 'wpn_y', defId: 'ship_z', kind: 'missile' },
});
const archetypeDebrisRockTypeOnly = () => ({ type: 'debris', data: { rockType: 'rt' } });
const archetypeDebrisBodyIdOnly = () => ({ type: 'debris', data: { bodyId: 'b' } });
const archetypeDebrisRockPlaceIdOnly = () => ({ type: 'debris', data: { rockPlaceId: 'rpl' } });
const archetypeProjectileWeaponIdOnly = () => ({ type: 'projectile', data: { weaponId: 'wpn_y' } });
const archetypeStationTypeOnly = () => ({
  type: 'station', collides: true, alive: true, data: { stationType: 'x' },
});

// The entity fields the remembered recipes compare, plus the look's own type/player/data.
const COMPARED_ENTITY = new Set([
  'alive', '_noMesh', 'factionId', 'radius', 'homeSectorId', 'collides', 'team',
  'placeTargetRadius', 'dressingResident', 'physicsBody', 'type', 'isPlayer', 'data',
]);
function probedReads(entity, run) {
  const dataReads = new Set(), entityReads = new Set();
  const wrap = (target, seen) => new Proxy(target, {
    get(t, key, r) { if (typeof key === 'string') seen.add(key); return Reflect.get(t, key, r); },
    has(t, key) { if (typeof key === 'string') seen.add(key); return Reflect.has(t, key); },
    getOwnPropertyDescriptor(t, key) {
      if (typeof key === 'string') seen.add(key);
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
  });
  const data = wrap({ ...entity.data }, dataReads);
  const probe = wrap({ ...entity, data }, entityReads);
  run(probe);
  return { dataReads, entityReads };
}

function assertWatched(label, reads, allowedExtra) {
  const missing = [...reads].filter(name => !LOOK_KEYS.has(name) && !allowedExtra.has(name));
  assert.deepEqual(missing, [], `${label}: data fields read but not watched: ${missing.join(', ')}`);
}

test('every field the slow answers read is watched', () => {
  const remembered = [
    ['geology rock', geologyRock()], ['shrunk ice geology rock', shrunkIceRock()],
    ['field rock', fieldRock()], ['restock-only rock', restockRock()], ['rescue rock', rescueRock()],
    ['helios rock', heliosRock()], ['helios maw rock', mawHeliosRock(), false], ['cargo payload', cargoPayload()],
    ['salvage payload', salvagePayload()],
    ['freight container', cargoContainer()], ['candle payload', cargoCandle()],
    ['spectrum fx', spectrumFx()],
  ];
  for (const [label, entity, accepted = true] of remembered) {
    const slow = representativeCombatRecipeForEntity(entity);
    if (accepted) {
      assert.ok(slow, `${label}: specimen must be accepted by the slow recipe`);
    } else {
      assert.equal(slow, undefined, `${label}: maw lineage specimen must be rejected by the slow recipe`);
    }
    const recipe = probedReads(entity, e => representativeCombatRecipeForEntity(e));
    // Cargo candidates read orchardId/lanternWardRole only while absent; adding
    // either key is caught by the bag key walk, and a body carrying either is
    // never remembered (orchard pod, ward hardware) or not a remembered type
    // (orchard frame), so neither needs watching.
    const allowed = entity.type === 'payload' || entity.type === 'container'
      ? new Set(['orchardId', 'lanternWardRole']) : new Set();
    assertWatched(label, recipe.dataReads, allowed);
    const stray = [...recipe.entityReads].filter(name => !COMPARED_ENTITY.has(name));
    assert.deepEqual(stray, [], `${label}: entity fields read but never compared: ${stray.join(', ')}`);
  }

  const archetypes = [
    ['ship', archetypeShip], ['drone', archetypeDrone], ['station', archetypeStation],
    ['station stationType only', archetypeStationTypeOnly],
    ['wreck', archetypeWreck], ['pickup', archetypePickup], ['debris', archetypeDebris],
    ['debris rockType only', archetypeDebrisRockTypeOnly], ['debris bodyId only', archetypeDebrisBodyIdOnly],
    ['debris rockPlaceId only', archetypeDebrisRockPlaceIdOnly],
    ['asteroid', archetypeAsteroid], ['projectile', archetypeProjectile],
    ['projectile weaponId only', archetypeProjectileWeaponIdOnly],
  ];
  for (const [label, build] of archetypes) {
    const reads = probedReads(build(), e => archetypeKeyOf(e));
    assertWatched(`archetype ${label}`, reads.dataReads, new Set());
  }
});

function assertMatchesSlow(label, entity) {
  assert.equal(archetypeNameForIndex(archetypeIndexOf(entity)), archetypeKeyOf(entity),
    `${label}: remembered archetype differs from archetypeKeyOf`);
  assert.equal(rememberedCombatRecipe(entity), representativeCombatRecipeForEntity(entity),
    `${label}: remembered recipe differs from the slow recipe`);
}

function flipped(value) {
  if (typeof value === 'string') return value + '_bagtest';
  if (typeof value === 'number') return value + 1;
  if (typeof value === 'boolean') return !value;
  if (Array.isArray(value)) return [...value, '__bagtest'];
  if (value && typeof value === 'object') return { ...value, __bagtest: 1 };
  return '__bagtest';
}

test('a remembered answer never differs from the slow one', () => {
  const specimens = [
    ['geology rock', geologyRock], ['shrunk ice geology rock', shrunkIceRock], ['field rock', fieldRock],
    ['restock-only rock', restockRock], ['rescue rock', rescueRock], ['helios rock', heliosRock],
    ['helios maw rock', mawHeliosRock], ['cargo payload', cargoPayload],
    ['salvage payload', salvagePayload],
    ['freight container', cargoContainer], ['candle payload', cargoCandle],
    ['spectrum fx', spectrumFx], ['stock ship', stockShip],
    ['archetype ship', archetypeShip], ['drone', archetypeDrone], ['station', archetypeStation],
    ['station stationType only', archetypeStationTypeOnly],
    ['wreck', archetypeWreck], ['pickup', archetypePickup], ['debris', archetypeDebris],
    ['debris rockType only', archetypeDebrisRockTypeOnly], ['debris bodyId only', archetypeDebrisBodyIdOnly],
    ['debris rockPlaceId only', archetypeDebrisRockPlaceIdOnly],
    ['projectile', archetypeProjectile], ['projectile weaponId only', archetypeProjectileWeaponIdOnly],
  ];
  for (const [label, build] of specimens) {
    const entity = build();
    archetypeIndexOf(entity);
    rememberedCombatRecipe(entity);
    assertMatchesSlow(label, entity);

    for (const key of Object.keys(entity.data)) {
      if (!LOOK_KEYS.has(key)) continue;
      const before = entity.data[key];
      entity.data[key] = flipped(before);
      assertMatchesSlow(`${label} data.${key} changed`, entity);
      entity.data[key] = before;
      assertMatchesSlow(`${label} data.${key} restored`, entity);
    }

    // Nested leaves: the object keeps its identity, its inside moves.
    for (const parent of ['appearance', 'itinerary', 'hulkVisual', 'bossDressing', 'provenance']) {
      const inside = entity.data[parent];
      if (!inside || typeof inside !== 'object') continue;
      for (const leaf of Object.keys(inside)) {
        const before = inside[leaf];
        inside[leaf] = flipped(before);
        assertMatchesSlow(`${label} data.${parent}.${leaf} changed`, entity);
        inside[leaf] = before;
        assertMatchesSlow(`${label} data.${parent}.${leaf} restored`, entity);
      }
    }

    const entityFields = [
      ['radius', e => e.radius + 1], ['factionId', () => 'faction_bagtest'],
      ['team', e => (e.team ?? 0) + 1], ['collides', e => !e.collides],
      ['_noMesh', e => !e._noMesh], ['alive', () => false],
      ['homeSectorId', () => 'sector_bagtest'], ['placeTargetRadius', () => 999],
      ['dressingResident', () => true],
    ];
    for (const [name, change] of entityFields) {
      const before = entity[name];
      entity[name] = change(entity);
      assertMatchesSlow(`${label} entity.${name} changed`, entity);
      if (before === undefined) delete entity[name]; else entity[name] = before;
      assertMatchesSlow(`${label} entity.${name} restored`, entity);
    }
    const beforeBody = entity.physicsBody;
    entity.physicsBody = { dynamic: false, material: 'bagtest' };
    assertMatchesSlow(`${label} physicsBody changed`, entity);
    entity.physicsBody = beforeBody;
    assertMatchesSlow(`${label} physicsBody restored`, entity);
    if (beforeBody && typeof beforeBody === 'object') {
      const beforeDynamic = beforeBody.dynamic;
      beforeBody.dynamic = !beforeDynamic;
      assertMatchesSlow(`${label} physicsBody.dynamic changed in place`, entity);
      beforeBody.dynamic = beforeDynamic;
      assertMatchesSlow(`${label} physicsBody.dynamic restored`, entity);
    }

    entity.data.__bagtest_new__ = 'x';
    assertMatchesSlow(`${label} key added`, entity);
    delete entity.data.__bagtest_new__;
    assertMatchesSlow(`${label} key addition undone`, entity);
    const firstKey = Object.keys(entity.data)[0];
    const firstValue = entity.data[firstKey];
    delete entity.data[firstKey];
    assertMatchesSlow(`${label} key ${firstKey} deleted`, entity);
    entity.data[firstKey] = firstValue;
    assertMatchesSlow(`${label} key ${firstKey} restored`, entity);
    entity.data = { ...entity.data };
    assertMatchesSlow(`${label} bag replaced`, entity);
    const beforeType = entity.type;
    entity.type = beforeType === 'payload' ? 'asteroid' : 'payload';
    assertMatchesSlow(`${label} type changed`, entity);
    entity.type = beforeType;
    assertMatchesSlow(`${label} type restored`, entity);
  }

  // Two bodies sharing one bag: each answer follows its own entity.
  const shared = geologyRock();
  const twin = { ...structuredClone(shared), type: 'asteroid', data: shared.data };
  twin.radius = shared.radius;
  archetypeIndexOf(shared); rememberedCombatRecipe(shared);
  archetypeIndexOf(twin); rememberedCombatRecipe(twin);
  shared.data.tint = flipped(shared.data.tint);
  assertMatchesSlow('shared bag first body', shared);
  assertMatchesSlow('shared bag second body', twin);
});

test('a salvage pool changed in place moves the remembered recipe only when its commodity does', () => {
  const [first, second, third] = COMMODITIES.slice(0, 3).map(c => c.id);
  const entity = salvagePayload();
  const pool = entity.data.salvagePool;
  // Absent fields the slow answer probes are visible through this wrap; the
  // bag walk only reads keys the bag carries, so they separate the two paths.
  const reads = new Set();
  entity.data = new Proxy(entity.data, {
    get(t, key, r) { if (typeof key === 'string') reads.add(key); return Reflect.get(t, key, r); },
  });

  const firstRecipe = rememberedCombatRecipe(entity);
  assert.equal(firstRecipe, representativeCombatRecipeForEntity(entity));
  assert.equal(firstRecipe.data.commodityId, first);
  assert.ok(reads.has('volatileClass'), 'the slow answer probes an absent field');
  reads.clear();
  assert.equal(rememberedCombatRecipe(entity), firstRecipe, 'an unchanged ask returns the remembered recipe');
  assert.ok(reads.has('salvagePool'), 'an unchanged ask still recomputes the pool commodity');
  assert.ok(!reads.has('volatileClass'), 'an unchanged ask does not probe absent fields again');

  const step = (label, expected) => {
    const remembered = rememberedCombatRecipe(entity);
    assert.equal(remembered, representativeCombatRecipeForEntity(entity),
      `${label}: remembered differs from the slow answer`);
    assert.equal(remembered?.data.commodityId, expected, `${label}: commodity`);
    return remembered;
  };

  pool[second] = 2;
  assert.equal(step('second commodity added behind the first', first), firstRecipe,
    'an entry behind the first positive one changes nothing');

  pool[first] = 0;
  const secondRecipe = step('first count goes to zero', second);
  assert.notEqual(secondRecipe, firstRecipe, 'the recipe really changed');

  delete pool[second];
  const emptyRecipe = step('second commodity deleted', undefined);
  assert.notEqual(emptyRecipe, secondRecipe, 'the recipe really changed again');

  pool[third] = 4;
  const thirdRecipe = step('a new commodity added', third);
  assert.notEqual(thirdRecipe, emptyRecipe, 'the recipe really changed a third time');
});

function vitalRig(entity) {
  const state = {
    entities: new Map([[entity.id, entity]]), entityList: [entity],
    playerId: 999, simTime: 10, tick: 1,
  };
  const events = createRenderVitalEvents();
  const visit = () => {
    state.simTime += 1;
    events.visit(state, entity);
    return new Map(events.drain(state).map(([id, fields]) => [id, fields]));
  };
  return { state, events, visit };
}

test('live facts reach the page exactly once per change', () => {
  const rock = {
    id: 5, type: 'asteroid', occupantGeneration: 1, alive: true,
    data: { typeId: 'ast_common_rock', respawnAt: 100 },
  };
  const { state, events, visit } = vitalRig(rock);

  const born = visit().get(5);
  assert.equal(born['.respawnAt'], 100, 'first visit tells respawnAt');
  assert.equal(born['.typeId'], 'ast_common_rock', 'first visit tells typeId');
  assert.equal(visit().size, 0, 'an unchanged visit tells nothing again');

  rock.data.respawnAt = 200;
  assert.deepEqual(visit().get(5), { '.respawnAt': 200 }, 'a change is told once, alone');
  assert.equal(visit().size, 0, 'the change is not told twice');

  delete rock.data.respawnAt;
  assert.deepEqual(visit().get(5), { '.respawnAt': null }, 'a deleted field is cleared once');
  assert.equal(visit().size, 0, 'the clear is not repeated');

  // A capture between visits must not swallow the change.
  rock.data.respawnAt = 300;
  entityVitalsOf(rock, undefined, state);
  assert.deepEqual(visit().get(5), { '.respawnAt': 300 }, 'the visit still tells the captured change');

  // The scheduled capture moves the sent value itself; the next visit must tell it in full.
  rock.data.respawnAt = 400;
  state.simTime += 1;
  const captured = collectEntityVitals(state, new Map());
  assert.equal(captured[0][1]['.respawnAt'], 400, 'the capture itself sends the change');
  assert.deepEqual(visit().get(5), { '.respawnAt': 400 }, 'the visit retells what the capture moved');
  assert.equal(visit().size, 0, 'and then stays quiet');

  // A new life of the same body and bag is told everything again.
  rock.occupantGeneration = 2;
  assert.deepEqual(visit().get(5), { '.respawnAt': 400, '.typeId': 'ast_common_rock' },
    'a new occupant generation is told in full');

  // The same bag on another body is that body's news, told in full.
  const heir = {
    id: 6, type: 'asteroid', occupantGeneration: 1, alive: true, data: rock.data,
  };
  state.entities.set(6, heir);
  state.simTime += 1;
  events.visit(state, heir);
  const heirFields = new Map(events.drain(state)).get(6);
  assert.deepEqual(heirFields, { '.respawnAt': 400, '.typeId': 'ast_common_rock' },
    'a bag moved to another entity is told to it in full');
});

test('a bag put back after another one is told in full again', () => {
  const first = { typeId: 'ast_common_rock', respawnAt: 100 };
  const rock = { id: 9, type: 'asteroid', occupantGeneration: 1, alive: true, data: first };
  const { visit } = vitalRig(rock);
  visit();
  rock.data = { typeId: 'ast_common_rock', respawnAt: 200 };
  assert.equal(visit().get(9)['.respawnAt'], 200, 'the other bag is told');
  rock.data = first;
  assert.equal(visit().get(9)?.['.respawnAt'], 100, 'and so is the first one when it returns');
  assert.equal(visit().size, 0, 'once');
});

test('a quiet rock that gains a cold fact sends it on the next visit, and a body that lost one still clears it', () => {
  const rock = {
    id: 7, type: 'asteroid', occupantGeneration: 1, alive: true,
    data: { typeId: 'ast_common_rock' },
  };
  const { state, visit } = vitalRig(rock);

  const born = visit().get(7);
  assert.ok(born && !('dataScanLabel' in born), 'a quiet rock sends no cold fact at birth');
  assert.equal(visit().size, 0, 'a quiet rock stays silent');

  rock.data.scanLabel = 'Ore';
  assert.equal(visit().get(7)?.dataScanLabel, 'Ore', 'the gained label reaches the page');

  delete rock.data.scanLabel;
  assert.ok(!('dataScanLabel' in entityVitalsOf(rock, undefined, state)),
    'a lost label is absent from the next capture');
  assert.equal(visit().size, 0, 'the lost label is not resent by the visit');

  rock.data.scanLabel = 'Ore 2';
  assert.equal(visit().get(7)?.dataScanLabel, 'Ore 2', 'a label gained again after the loss is sent again');

  const beacon = {
    id: 8, type: 'beacon', occupantGeneration: 1, alive: true, data: {},
    _phaseBlink: { aiming: true, active: false, charge: 0.5, dist: 10, x: 1, z: 2, rot: 0, readyAt: 0 },
  };
  const blink = vitalRig(beacon);
  assert.deepEqual(blink.visit().get(8)?.phaseBlink,
    { aiming: true, active: false, charge: 0.5, dist: 10, x: 1, z: 2, rot: 0, readyAt: 0 },
    'the blink reaches the page');
  assert.equal(blink.visit().size, 0, 'the blink is not resent');

  beacon._phaseBlink = null;
  assert.deepEqual(blink.visit().get(8), { phaseBlink: null }, 'a lost blink is cleared once');
  assert.equal(blink.visit().size, 0, 'the clear is not repeated');
});
