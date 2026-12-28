import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { sameEnvironmentProgramShape } from '../src/render/partsLibrary.js';

function pmrem(height = 2048) {
  return new THREE.WebGLRenderTarget(3 * height / 4, height, {
    type: THREE.HalfFloatType, mapping: THREE.CubeUVReflectionMapping,
    colorSpace: THREE.LinearSRGBColorSpace,
  }).texture;
}

test('menu-warmed Foundry stock survives promotion from a live PMREM to a matching packed atlas', () => {
  const fallback = pmrem();
  const atlas = new THREE.DataTexture(null, 1536, 2048, THREE.RGBFormat, THREE.UnsignedInt5999Type);
  atlas.mapping = THREE.CubeUVReflectionMapping;
  atlas.colorSpace = THREE.LinearSRGBColorSpace;
  assert.equal(fallback.isRenderTargetTexture, true);
  assert.equal(atlas.isRenderTargetTexture, false);
  assert.equal(sameEnvironmentProgramShape(fallback, atlas), true);
  assert.equal(sameEnvironmentProgramShape(atlas, fallback), true);
  assert.equal(sameEnvironmentProgramShape(pmrem(1024), atlas), false);
  atlas.colorSpace = THREE.NoColorSpace;
  assert.equal(sameEnvironmentProgramShape(fallback, atlas), false);
});

test('reserve reuse rejects changed or unknown CubeUV heights and preserves other mapping guards', () => {
  const fallback = pmrem();
  assert.equal(sameEnvironmentProgramShape(fallback, pmrem()), true);
  assert.equal(sameEnvironmentProgramShape(fallback, pmrem(1024)), false);
  assert.equal(sameEnvironmentProgramShape(fallback, null), false);
  const texture = new THREE.Texture();
  texture.colorSpace = fallback.colorSpace;
  texture.mapping = THREE.CubeUVReflectionMapping;
  assert.equal(sameEnvironmentProgramShape(texture, texture.clone()), false);
  texture.mapping = THREE.CubeReflectionMapping;
  assert.equal(sameEnvironmentProgramShape(fallback, texture), false);
  fallback.mapping = THREE.CubeReflectionMapping;
  assert.equal(sameEnvironmentProgramShape(fallback, texture), false);
  assert.equal(sameEnvironmentProgramShape(texture, texture.clone()), true);
});
