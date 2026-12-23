import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
  createSpaceReflectionEnvironment,
  pendingReflectionMap,
  SPACE_REFLECTION_PMREM_CUBE_SIZE,
  SPACE_REFLECTION_PMREM_SIGMA_RADIANS,
} from '../src/render/spaceReflectionEnvironment.js';

test('PBR reflection rig preserves black space while providing distinct broad sources', () => {
  const blackSpace = new THREE.Texture();
  const reflection = createSpaceReflectionEnvironment(THREE, { background: blackSpace });

  assert.strictEqual(reflection.scene.background, blackSpace);
  assert.equal(reflection.diagnostics.visibleInGame, false);
  assert.equal(reflection.diagnostics.preservesDarkBackdrop, true);
  assert.equal(reflection.cards.length, 3);
  assert.deepEqual(
    reflection.cards.map((card) => card.name),
    ['reflection-key-warm', 'reflection-rim-cool', 'reflection-fill-neutral'],
  );
  assert.equal(new Set(reflection.cards.map((card) => card.userData.radiance)).size, 3,
    'key, rim, and fill must not collapse to one identical reflection response');
  assert.ok(reflection.cards.every((card) => card.userData.reflectionOnly === true));

  reflection.dispose();
  assert.equal(reflection.scene.children.length, 0);
});

test('PBR reflection convolution stays inside the live PMREM sample ceiling', () => {
  // The ceiling is measured against the real capture size: PMREMGenerator's LOD0 half-blur spans
  // cubeSize-1 pixels, and a cube-size bump (PQ-129.13: 256 -> 512) halves radiansPerPixel, so a
  // sigma that fit the old capture can silently clip the kernel on the live one.
  const cubeCapturePixels = SPACE_REFLECTION_PMREM_CUBE_SIZE - 1;
  const radiansPerPixel = Math.PI / (2 * cubeCapturePixels);
  const requestedSamples = 1 + Math.floor(3 * SPACE_REFLECTION_PMREM_SIGMA_RADIANS / radiansPerPixel);

  assert.ok(requestedSamples <= 20, `reflection PMREM requests ${requestedSamples} samples`);
});

test('the stand-in asks for the same program as the baked reflection map', () => {
  // A program sees three things of the map: that there is one, its layout and its height.
  const pending = pendingReflectionMap(THREE, 16384);
  const baked = new THREE.WebGLCubeRenderTarget(SPACE_REFLECTION_PMREM_CUBE_SIZE);
  assert.equal(pending.mapping, THREE.CubeUVReflectionMapping);
  assert.equal(pending.image.height, 4 * baked.width);
  assert.equal(pendingReflectionMap(THREE, 1024).image.height, 1024);
  baked.dispose();
});
