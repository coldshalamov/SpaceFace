import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

import {
  ROCK_TRIPLANAR_FAMILIES, installRescueRockSurface, preloadRockTriplanarLibrary, rockTriplanarFamilyState,
} from '../src/render/rockTriplanar.js';
import {
  placePropInstancePalette, resetSharedMaterialsForProbe, sharedMaterialForProbe,
} from '../src/render/partsLibrary.js';
import { applyAuthoredMaterialProfile } from '../src/render/authoredMaterialProfiles.js';
import { makeRescueCastSpecs } from '../src/onboarding/rescueOpening.js';
import { ADVENTURE_RESCUE_ROCK_KEY, adventureRockRecipe } from '../src/runtime/adventureRockRecipes.js';

const PALETTE = Object.freeze({ hull: '#C8D8F0', accent: '#A0C4FF', thruster: '#88AAFF', dark: '#1A3A8F' });

// The silicate pebble's authored stone (place_rock_silicate_pebble.glb Material_Stone / _strata), as the
// loader hands it on: the Forge profile has already put it on the silicate triplanar surface.
function pebbleStone(name = 'Material_Stone', color = new THREE.Color(0.112, 0.093, 0.070)) {
  const material = new THREE.MeshStandardMaterial({ name, color });
  material.userData = { spacefaceMaterialRole: 'geology', spacefaceFinish: 'forge-v1', forgeShip: 'place_rock_silicate_pebble' };
  assert.equal(applyAuthoredMaterialProfile(material, 'geology', { assetId: 'place_rock_silicate_pebble' }), true);
  assert.equal(material.userData.spacefaceTriplanarRock, 'silicate');
  return material;
}

function compileUniforms(material) {
  const shader = {
    uniforms: {},
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  };
  material.onBeforeCompile(shader, null);
  return shader.uniforms;
}

const lum = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

test('the opening\'s rescue rock and its Adventure recipe take the rescue surface; field rock does not', () => {
  const { rock } = makeRescueCastSpecs({ x: 0, z: 0 }, () => 0.5);
  const fromOpening = placePropInstancePalette(rock, PALETTE);
  assert.equal(fromOpening.rescueRockSurface, true, 'the live opening cast marks the rescue rock');
  assert.equal(placePropInstancePalette(adventureRockRecipe(ADVENTURE_RESCUE_ROCK_KEY), PALETTE).rescueRockSurface, true,
    'the prepared flight template for the rescue key is built the same way');
  const boulder = adventureRockRecipe(ADVENTURE_RESCUE_ROCK_KEY + 1);
  assert.equal(placePropInstancePalette(boulder, PALETTE), PALETTE, 'the Helios starter boulders stay field rock');
  assert.equal(placePropInstancePalette({ data: { placeId: rock.data.placeId } }, PALETTE), PALETTE,
    'the same pebble model elsewhere stays field rock');
  assert.equal(placePropInstancePalette({ data: { swarmArenaDebris: true, placeId: 'place_rock_silicate_pebble' } }, PALETTE)
    .rescueRockSurface, undefined, 'Swarm hot slag is its own variant');
});

test('the rescue rock wears the pale fractured set on the shared rock program', () => {
  resetSharedMaterialsForProbe();
  const { rock } = makeRescueCastSpecs({ x: 0, z: 0 }, () => 0.5);
  const rescuePalette = placePropInstancePalette(rock, PALETTE);
  const rescue = sharedMaterialForProbe(pebbleStone(), { tint: 'none' }, rescuePalette);
  const again = sharedMaterialForProbe(pebbleStone(), { tint: 'none' }, rescuePalette);
  const field = sharedMaterialForProbe(pebbleStone(), { tint: 'none' }, PALETTE);
  assert.equal(rescue, again, 'one shared rescue material and draw bucket');
  assert.notEqual(rescue, field, 'field rocks never adopt it');
  assert.equal(rescue.userData.spacefaceRescueRock, true);
  assert.equal(field.userData.spacefaceRescueRock, undefined);
  assert.equal(field.userData.spacefaceTriplanarRock, 'silicate');
  assert.equal(rescue.customProgramCacheKey(), field.customProgramCacheKey(),
    'uniform-only variant: the warmed rock program is reused, no link at the opening');

  const r = compileUniforms(rescue);
  const f = compileUniforms(field);
  assert.notEqual(r.sfTpAlbedo, f.sfTpAlbedo, 'its own maps');
  assert.notEqual(r.sfTpOn, f.sfTpOn, 'its own readiness');
  assert.ok(lum(r.sfTpFlatColor.value) > 3 * lum(f.sfTpFlatColor.value), 'pale stone even before its maps decode');
  assert.ok(r.sfTpSat.value > f.sfTpSat.value, 'more of its cream-and-slate colour survives');

  // The strata faces stay darker than the plain face, as on every rock.
  const plain = pebbleStone();
  const strata = pebbleStone('Material_Stone_strata', new THREE.Color(0.063, 0.050, 0.037));
  assert.equal(installRescueRockSurface(plain), true);
  assert.equal(installRescueRockSurface(strata), true);
  assert.ok(compileUniforms(strata).sfTpTint.value.x < compileUniforms(plain).sfTpTint.value.x,
    'strata keep their darker band');
  assert.equal(installRescueRockSurface(new THREE.MeshStandardMaterial()), false, 'a non-rock material is left alone');
});

test('the rescue set ships and turns on with the rock library', async () => {
  for (const url of Object.values(ROCK_TRIPLANAR_FAMILIES.rescue.files)) {
    assert.ok(existsSync(fileURLToPath(new URL(`..${url}`, import.meta.url))), url);
  }
  const requested = [];
  await preloadRockTriplanarLibrary(null, {
    loadTexture: async (url) => { requested.push(url); return new THREE.Texture(); },
  });
  for (const url of Object.values(ROCK_TRIPLANAR_FAMILIES.rescue.files)) assert.ok(requested.includes(url), url);
  assert.equal(rockTriplanarFamilyState().rescue.on, 1);
  resetSharedMaterialsForProbe();
  const { rock } = makeRescueCastSpecs({ x: 0, z: 0 }, () => 0.5);
  const rescue = sharedMaterialForProbe(pebbleStone(), { tint: 'none' }, placePropInstancePalette(rock, PALETTE));
  assert.equal(compileUniforms(rescue).sfTpOn.value, 1, 'the installed rescue rock flips onto its maps');
});
