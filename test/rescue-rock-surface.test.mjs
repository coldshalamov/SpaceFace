import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { fitRescueBoulder } from '../src/render/rescueBoulder.js';

import {
  ROCK_TRIPLANAR_FAMILIES, installRescueRockSurface, preloadRockTriplanarLibrary, requestRockTriplanarFamily,
  rockTriplanarFamilyState,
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

test('the throwable uses the three original surfaces at each LOD and retires with its source', () => {
  const root = new THREE.Group(), original = [];
  const arbitrary = new THREE.Object3D();
  root.add(arbitrary);
  for (const lod of ['lod0','lod1','lod2']) for (const layer of ['Stone','Stone_deep','Stone_strata']) {
    const leaf = new THREE.Mesh();
    leaf.scale.setScalar(3);
    leaf.material.userData = { spacefaceRescueRock: true, spacefaceAuthoredMaterialName: 'Material_' + layer };
    leaf.userData.spacefaceTags = { lod };
    original.push(leaf.geometry);
    root.add(leaf);
  }
  const twin = root.clone();
  for (const model of [root, twin]) fitRescueBoulder(model, { size: [10, 10, 10], center: [0,0,0] }, 3);
  const counts = [0, 0, 0];
  const v = new THREE.Vector3();
  for (let i = 1; i < root.children.length; i++) {
    const g = root.children[i].geometry;
    assert.equal(g, twin.children[i].geometry);
    assert.notEqual(g, original[i-1]);
    assert.ok(g.index.count > 0);
    counts[Math.floor((i-1)/3)] += g.index.count / 3;
    for (let j = 0; j < g.attributes.position.count; j++) {
      assert.ok(v.fromBufferAttribute(g.attributes.position,j).length() <= 6);
      assert.ok(Math.abs(v.fromBufferAttribute(g.attributes.normal,j).length() - 1) < 0.012);
    }
  }
  assert.ok(counts[0] < 1500 && counts[0] > counts[1] && counts[1] > counts[2]);
  let retired = 0;
  root.children[1].geometry.addEventListener('dispose', () => { retired++; });
  original[0].dispose();
  assert.equal(retired, 1);
});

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

test('no boot loads the rescue set; the live rescue rock loads its compressed maps when it exists', async () => {
  // The renderer's boot preload runs in every mode, Swarm included: it must never touch the rescue set.
  const requested = [];
  const record = (url) => { requested.push(url); return new THREE.Texture(); };
  const bootOptions = {
    loadTexture: async (url) => record(url),
    loadCompressedTexture: async (url) => { const texture = record(url); texture.isCompressedTexture = true; return texture; },
  };
  assert.equal(await preloadRockTriplanarLibrary(null, bootOptions), true);
  const rescueUrls = Object.values(ROCK_TRIPLANAR_FAMILIES.rescue.files);
  assert.ok(requested.length > 0, 'the boot families load');
  assert.ok(!requested.some((url) => /rescue_/.test(url)), `no boot request for the rescue set: ${requested.join(', ')}`);
  assert.equal(rockTriplanarFamilyState().rescue, undefined, 'no rescue slot exists until a rescue rock does');

  // A Swarm fight's rocks (hot-slag pebbles, field rock) never ask for it either.
  resetSharedMaterialsForProbe();
  const swarmPebble = { data: { swarmArenaDebris: true, placeId: 'place_rock_silicate_pebble' } };
  sharedMaterialForProbe(pebbleStone(), { tint: 'none' }, placePropInstancePalette(swarmPebble, PALETTE));
  sharedMaterialForProbe(pebbleStone(), { tint: 'none' }, PALETTE);
  assert.ok(!requested.some((url) => /rescue_/.test(url)), 'Swarm rocks never load the rescue set');

  // The Adventure opening's rescue rock, built the live way, owes its set at once: the KTX2 siblings.
  requested.length = 0;
  const { rock } = makeRescueCastSpecs({ x: 0, z: 0 }, () => 0.5);
  const rescue = sharedMaterialForProbe(pebbleStone(), { tint: 'none' }, placePropInstancePalette(rock, PALETTE));
  assert.equal(rescue.userData.spacefaceRescueRock, true);
  assert.equal(compileUniforms(rescue).sfTpOn.value, 0, 'pale flat stone while its maps decode');
  assert.equal(await requestRockTriplanarFamily('rescue'), true, 'joins the load the rock started');
  assert.deepEqual(requested.sort(), rescueUrls.map((url) => `${url}.ktx2`).sort(),
    'exactly the two compressed rescue maps, no raster when the KTX2 decodes');
  assert.equal(rockTriplanarFamilyState().rescue.on, 1);
  assert.equal(compileUniforms(rescue).sfTpOn.value, 1, 'the installed rescue rock flips onto its maps');
  requested.length = 0;
  assert.equal(await requestRockTriplanarFamily('rescue'), true);
  assert.equal(await preloadRockTriplanarLibrary(null, bootOptions), true);
  assert.equal(requested.length, 0, 'loaded once for the session');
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
  // Helios's amber key turns a neutral cream sand-gold: the rescue tint leans cold against it, the
  // field rock's does not, and its own rim is neutral (no warm edge on top of the Look's).
  const coolness = (v) => v.z / v.x;
  assert.ok(coolness(r.sfTpTint.value) > 1.5, `rescue tint counters the amber key (${r.sfTpTint.value.toArray()})`);
  assert.ok(coolness(f.sfTpTint.value) < 1, 'field rock keeps its warm stone tint');
  assert.ok(Math.abs(r.sfTpRim.value.z - r.sfTpRim.value.x) < 0.02, 'a neutral rim');

  // The strata faces stay darker than the plain face, as on every rock.
  const plain = pebbleStone();
  const strata = pebbleStone('Material_Stone_strata', new THREE.Color(0.063, 0.050, 0.037));
  assert.equal(installRescueRockSurface(plain), true);
  assert.equal(installRescueRockSurface(strata), true);
  assert.ok(compileUniforms(strata).sfTpTint.value.x < compileUniforms(plain).sfTpTint.value.x,
    'strata keep their darker band');
  assert.equal(installRescueRockSurface(new THREE.MeshStandardMaterial()), false, 'a non-rock material is left alone');
});

test('the rescue set ships compressed with its raster beside it, and a KTX2 miss falls back to the raster', async () => {
  for (const url of Object.values(ROCK_TRIPLANAR_FAMILIES.rescue.files)) {
    assert.ok(existsSync(fileURLToPath(new URL(`..${url}`, import.meta.url))), url);
    assert.ok(existsSync(fileURLToPath(new URL(`..${url}.ktx2`, import.meta.url))), `${url}.ktx2`);
  }
  // A fresh library (its own module instance) whose transcoder cannot start: the WebP carries the set.
  const fresh = await import(`../src/render/rockTriplanar.js?ktx2-miss=${Date.now()}`);
  const requested = [];
  await fresh.preloadRockTriplanarLibrary(null, {
    loadTexture: async (url) => { requested.push(url); return new THREE.Texture(); },
    loadCompressedTexture: async (url) => { requested.push(url); throw new Error('transcoder unavailable'); },
  });
  requested.length = 0;
  assert.equal(await fresh.requestRockTriplanarFamily('rescue'), true);
  for (const url of Object.values(ROCK_TRIPLANAR_FAMILIES.rescue.files)) {
    assert.ok(requested.includes(`${url}.ktx2`) && requested.includes(url), `${url}: compressed first, then raster`);
  }
  assert.equal(fresh.rockTriplanarFamilyState().rescue.on, 1);
});
