import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { installSwarmPebbleHotSlag, installTriplanarRock } from '../src/render/rockTriplanar.js';
import { resetSharedMaterialsForProbe, sharedMaterialForProbe, usesSwarmPebbleHotSlag } from '../src/render/partsLibrary.js';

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

test('the Swarm pebble hot-slag variant uses sodium cracks and a lifted albedo in one material variant', () => {
  const material = rockMaterial();
  assert.equal(installSwarmPebbleHotSlag(material), true);
  assert.equal(material.userData.spacefaceSwarmPebbleHotSlag, true);
  assert.equal(material.customProgramCacheKey(), rockMaterial().customProgramCacheKey(), 'uniform-only variant reuses the warmed triplanar program');

  const uniforms = compileUniforms(material);
  assert.equal(uniforms.sfTpEmber.value, 0.6);
  assert.ok(Math.abs(uniforms.sfTpEmberColor.value.x - 1.0) < 1e-6);
  assert.ok(Math.abs(uniforms.sfTpEmberColor.value.y - 0.69) < 1e-6);
  assert.ok(Math.abs(uniforms.sfTpEmberColor.value.z - 0.38) < 1e-6);
  assert.ok(uniforms.sfTpTint.value.x > 1.35, 'albedo lift separates the rock from the deck');
  assert.equal(uniforms.sfTpFloor.value, 0.085);
  assert.equal(installSwarmPebbleHotSlag(new THREE.MeshStandardMaterial()), false);
});

test('the shared instancing material reuses one hot-slag variant without adopting ordinary rocks', () => {
  resetSharedMaterialsForProbe();
  const palette = { hull: '#C8D8F0', accent: '#A0C4FF', thruster: '#88AAFF', dark: '#1A3A8F' };
  const hotPalette = { ...palette, swarmPebbleHotSlag: true };
  const a = sharedMaterialForProbe(rockMaterial(), { tint: 'none' }, hotPalette);
  const b = sharedMaterialForProbe(rockMaterial(), { tint: 'none' }, hotPalette);
  const plain = sharedMaterialForProbe(rockMaterial(), { tint: 'none' }, palette);
  assert.equal(a, b, 'same variant remains one shared material/draw bucket');
  assert.notEqual(a, plain, 'the hot-slag variant never recolours ordinary rocks');
  assert.equal(a.userData.spacefaceSwarmPebbleHotSlag, true);
  assert.equal(plain.userData.spacefaceSwarmPebbleHotSlag, undefined);
});

test('only Swarm debris pebbles select the variant; boulders, ballast and Adventure rocks do not', () => {
  assert.equal(usesSwarmPebbleHotSlag({ data: { swarmArenaDebris: true, placeId: 'place_rock_silicate_pebble' } }), true);
  assert.equal(usesSwarmPebbleHotSlag({ data: { swarmArenaDebris: true, placeId: 'place_rock_slag_pebble' } }), true);
  assert.equal(usesSwarmPebbleHotSlag({ data: { swarmArenaDebris: true, placeId: 'place_rock_slag_boulder' } }), false);
  assert.equal(usesSwarmPebbleHotSlag({ data: { swarmArenaDebris: true } }), false, 'wreck ballast keeps its look');
  assert.equal(usesSwarmPebbleHotSlag({ data: { authoredGeologySkin: true, placeId: 'place_rock_silicate_pebble' } }), false);
});
