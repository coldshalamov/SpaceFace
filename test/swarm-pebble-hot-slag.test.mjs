import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { installSwarmPebbleHotSlag, installTriplanarRock } from '../src/render/rockTriplanar.js';
import { sharedMaterialFor, usesSwarmPebbleHotSlag } from '../src/render/partsLibrary.js';
import { resetSharedMaterials } from './helpers/partsLibraryProbes.mjs';

function rockMaterial(family = 'silicate') {
  const material = new THREE.MeshStandardMaterial({ name: 'Material_Stone', color: 0x51463c });
  assert.equal(installTriplanarRock(material, family), true);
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

test('the Swarm pebble hot-slag variant is charcoal stone with furnace-orange cracks, in one material variant', () => {
  const material = rockMaterial();
  assert.equal(installSwarmPebbleHotSlag(material), true);
  assert.equal(material.userData.spacefaceSwarmPebbleHotSlag, true);
  assert.equal(material.customProgramCacheKey(), rockMaterial().customProgramCacheKey(), 'uniform-only variant reuses the warmed triplanar program');

  const uniforms = compileUniforms(material);
  assert.ok(uniforms.sfTpEmber.value >= 1, 'the cracks burn');
  const ember = uniforms.sfTpEmberColor.value;
  assert.ok(ember.x > 2 * ember.y && ember.y > ember.z, 'the cracks are hot orange, not gold');
  assert.ok(uniforms.sfTpTile.value > 1 / 16, 'several cracks fit on a pebble, not one stripe');
  const { x, z } = uniforms.sfTpTint.value;
  assert.ok(x < 1 && x / z < 1.6, 'the stone is dark and near neutral, never gold: embers separate it from the deck');
  assert.ok(uniforms.sfTpFloor.value < 0.08);
  assert.equal(installSwarmPebbleHotSlag(new THREE.MeshStandardMaterial()), false);
});

test('the hot-slag variant reaches Forge textured rock materials and warms their signal beads', () => {
  const stone = new THREE.MeshStandardMaterial({ name: 'Material_Stone', color: 0x51463c });
  stone.userData = { spacefaceMaterialRole: 'geology', spacefaceFinish: 'forge-v1', forgeShip: 'place_rock_slag_pebble' };
  assert.equal(installSwarmPebbleHotSlag(stone), true);
  assert.equal(stone.userData.spacefaceTriplanarRock, 'slag');
  assert.ok(compileUniforms(stone).sfTpEmber.value >= 1);

  resetSharedMaterials();
  const signal = new THREE.MeshStandardMaterial({ name: 'Material_Emissive_Cyan', color: 0x66ccff, emissive: 0x2288ff });
  signal.userData = { spacefaceMaterialRole: 'signal', spacefaceFinish: 'forge-v1', forgeShip: 'place_rock_metallic_ore_pebble' };
  const hotSignal = sharedMaterialFor(signal, { tint: 'none' }, { hull: '#ffffff', accent: '#ffffff', thruster: '#ffffff', dark: '#222222', swarmPebbleHotSlag: true });
  assert.ok(hotSignal.emissive.r > 0.9 && hotSignal.emissive.g < 0.5 && hotSignal.emissive.b < 0.2, 'cyan metal-ore beads stop fighting the hot-slag read');
});

test('the shared instancing material reuses one hot-slag variant without adopting ordinary rocks', () => {
  resetSharedMaterials();
  const palette = { hull: '#C8D8F0', accent: '#A0C4FF', thruster: '#88AAFF', dark: '#1A3A8F' };
  const hotPalette = { ...palette, swarmPebbleHotSlag: true };
  const a = sharedMaterialFor(rockMaterial(), { tint: 'none' }, hotPalette);
  const b = sharedMaterialFor(rockMaterial(), { tint: 'none' }, hotPalette);
  const plain = sharedMaterialFor(rockMaterial(), { tint: 'none' }, palette);
  assert.equal(a, b, 'same variant remains one shared material/draw bucket');
  assert.notEqual(a, plain, 'the hot-slag variant never recolours ordinary rocks');
  assert.equal(a.userData.spacefaceSwarmPebbleHotSlag, true);
  assert.equal(plain.userData.spacefaceSwarmPebbleHotSlag, undefined);
});

test('only Swarm debris pebbles select the variant; boulders, ballast and Adventure rocks do not', () => {
  assert.equal(usesSwarmPebbleHotSlag({ data: { swarmArenaDebris: true, placeId: 'place_rock_ice_pebble' } }), false, 'ice stays ice');
  assert.equal(usesSwarmPebbleHotSlag({ data: { swarmArenaDebris: true, placeId: 'place_rock_slag_pebble' } }), true);
  assert.equal(usesSwarmPebbleHotSlag({ data: { swarmArenaDebris: true, placeId: 'place_rock_slag_boulder' } }), false);
  assert.equal(usesSwarmPebbleHotSlag({ data: { swarmArenaDebris: true } }), false, 'wreck ballast keeps its look');
  assert.equal(usesSwarmPebbleHotSlag({ data: { authoredGeologySkin: true, placeId: 'place_rock_silicate_pebble' } }), false);
});
