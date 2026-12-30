// The Swarm pebble rock programs are warmed under the loading veil with specimens built from the
// live recipes' own data, so the program that links at load is the program round one draws.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { swarmPebbleExemplarSpecs } from '../src/render/visualFactory.js';
import { foundryGeologyRecipes } from '../src/runtime/representativeCombatActors.js';
import { installTriplanarRock, rockTriplanarFamilyForAsset } from '../src/render/rockTriplanar.js';
import { paletteFor, sharedMaterialFor, usesSwarmPebbleHotSlag } from '../src/render/partsLibrary.js';
import { resetSharedMaterials } from './helpers/partsLibraryProbes.mjs';
import { ROCK_SIZE_CLASSES } from '../src/data/rockSubstances.js';

function stone(placeId) {
  const m = new THREE.MeshStandardMaterial({ name: 'Material_Stone', color: 0x51463c });
  m.userData = { spacefaceMaterialRole: 'geology', spacefaceFinish: 'forge-v1', forgeShip: placeId };
  assert.ok(installTriplanarRock(m, rockTriplanarFamilyForAsset(placeId)), `${placeId} has a triplanar family`);
  return m;
}

// What the live spawn stamps: the recipe's data and the birth radius. (src/runtime/representativeCombatActors.js)
const liveEntity = (recipe) => ({
  id: 9000, type: 'asteroid', radius: ROCK_SIZE_CLASSES.pebble.radius, alive: true,
  data: { ...recipe.data, placeTargetRadius: ROCK_SIZE_CLASSES.pebble.radius },
});

test('every Swarm pebble body gets one warm specimen carrying the live recipe data', () => {
  const recipes = [...foundryGeologyRecipes()].filter((r) => r.data.swarmArenaDebris === true && /_pebble$/.test(r.data.placeId));
  assert.ok(recipes.length >= 6, 'the substance set has several pebble bodies');
  const specs = swarmPebbleExemplarSpecs('warm:swarm:');
  assert.equal(specs.length, recipes.length);
  for (const recipe of recipes) {
    const spec = specs.find((s) => s.data.placeId === recipe.data.placeId);
    assert.ok(spec, recipe.data.placeId);
    for (const field of ['typeId', 'substance', 'material', 'tint', 'placeId', 'swarmArenaDebris', 'authoredGeologySkin']) {
      assert.equal(spec.data[field], recipe.data[field], `${recipe.data.placeId}.${field}`);
    }
    assert.equal(spec.radius, ROCK_SIZE_CLASSES.pebble.radius);
    assert.equal(usesSwarmPebbleHotSlag(spec), usesSwarmPebbleHotSlag(liveEntity(recipe)), 'the specimen selects the live variant');
  }
});

test('the warmed pebble material has the live pebble material key, program and variant', () => {
  const recipes = [...foundryGeologyRecipes()].filter((r) => r.data.swarmArenaDebris === true && /_pebble$/.test(r.data.placeId));
  for (const spec of swarmPebbleExemplarSpecs('warm:swarm:')) {
    const recipe = recipes.find((r) => r.data.placeId === spec.data.placeId);
    const live = liveEntity(recipe);
    resetSharedMaterials();
    const mint = (entity) => sharedMaterialFor(stone(entity.data.placeId), { tint: 'none' },
      { ...paletteFor(entity), swarmPebbleHotSlag: usesSwarmPebbleHotSlag(entity) });
    const warmed = mint(spec);
    const lived = mint(live);
    assert.equal(warmed, lived, `${spec.data.placeId}: one shared material, so one draw bucket and one program`);
    assert.equal(warmed.customProgramCacheKey(), lived.customProgramCacheKey());
    if (!usesSwarmPebbleHotSlag(spec)) continue;
    assert.equal(warmed.userData.spacefaceSwarmPebbleHotSlag, true);
    // Hot slag is uniforms only: its program key is the ordinary triplanar rock's.
    const plain = sharedMaterialFor(stone(spec.data.placeId), { tint: 'none' }, paletteFor(spec));
    assert.notEqual(plain, warmed);
    assert.equal(warmed.customProgramCacheKey(), plain.customProgramCacheKey(), 'a variant, not a second program');
  }
});
