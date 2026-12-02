// ICE-ROCKS-1 — the triplanar map set is per-family robust and its maps-off branch is the
// substance's stone, not the placeholder white two independent clocks can leave on screen:
//   1. the decode/upload (a busy boot) and
//   2. the authored body's admission (a geology fallback drawn for a few frames).
//
// Run: node --test test/rock-triplanar-reliability.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
  ROCK_TRIPLANAR_FAMILIES,
  ROCK_TRIPLANAR_FLAT,
  installTriplanarRock,
  preloadRockTriplanarLibrary,
  rockTriplanarFamilyState,
  rockTriplanarReady,
  scheduleRockTriplanarRetry,
  setRockTriplanarEnabled,
} from '../src/render/rockTriplanar.js';

function shaderFor(material) {
  const shader = {
    uniforms: {},
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  };
  material.onBeforeCompile(shader, null);
  return shader;
}

test('every family names a real stone/ice colour, never the placeholder white', () => {
  for (const name of Object.keys(ROCK_TRIPLANAR_FAMILIES)) {
    const color = new THREE.Color(ROCK_TRIPLANAR_FLAT[name]);
    const max = Math.max(color.r, color.g, color.b);
    assert.ok(max < 0.95, `${name}: flat colour ${color.getHexString()} is not a white placeholder`);
    assert.ok(max > 0.02, `${name}: flat colour is not a black hole`);
  }
  assert.ok(new THREE.Color(ROCK_TRIPLANAR_FLAT.ice).b > new THREE.Color(ROCK_TRIPLANAR_FLAT.ice).r,
    'ice stays on the cool side of the palette');
  assert.ok(new THREE.Color(ROCK_TRIPLANAR_FLAT.metal).b <= new THREE.Color(ROCK_TRIPLANAR_FLAT.metal).r + 0.02,
    'iron stays neutral to warm, not ice-blue');
});

test('the maps-off branch uses the passed flat colour while the authored colour still scales the family tint', () => {
  const warm = new THREE.MeshStandardMaterial({ color: 0xd8c9b6 });
  installTriplanarRock(warm, 'metal', { flatColor: 0x5b5650 });
  const shader = shaderFor(warm);
  assert.equal(warm.color.getHex(), 0xffffff, 'the mapped branch samples the generated set');
  assert.equal(shader.uniforms.sfTpFlatColor.value.getHex(), new THREE.Color(0x5b5650).getHex(),
    'the maps-off branch reads as iron, not as the warm authored tint');
  assert.equal(shader.uniforms.sfTpOn.value, 0, 'no map has decoded yet');

  const authored = new THREE.MeshStandardMaterial({ color: 0x4e5155 });
  installTriplanarRock(authored, 'silicate');
  const authoredShader = shaderFor(authored);
  assert.equal(authoredShader.uniforms.sfTpFlatColor.value.getHex(), new THREE.Color(0x4e5155).getHex(),
    'an authored stone face keeps its own colour when no flat colour is given');
});

test('a partial decode failure retries the missing family on the live renderer', async (t) => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    const ok = await preloadRockTriplanarLibrary(null, {
      loadTexture: async (url) => {
        if (String(url).includes('ice_')) throw new Error('simulated dropped ice map');
        return new THREE.Texture();
      },
    });
    assert.equal(ok, true, 'the surviving families publish');
    assert.equal(rockTriplanarReady(), true);
    const state = rockTriplanarFamilyState();
    assert.equal(state.metal.ready, true);
    assert.equal(state.ice.ready, false);
    assert.equal(state.metal.on, 1);
    assert.equal(state.ice.on, 0, 'the failed family keeps its stone colour');

    const iron = new THREE.MeshStandardMaterial();
    installTriplanarRock(iron, 'metal');
    assert.equal(shaderFor(iron).uniforms.sfTpOn.value, 1);
    assert.equal(shaderFor(iron).uniforms.sfTpLimb.value, 0, 'a decoded family keeps the full surface');
    const ice = new THREE.MeshStandardMaterial();
    installTriplanarRock(ice, 'ice');
    assert.equal(shaderFor(ice).uniforms.sfTpOn.value, 0);
    assert.equal(shaderFor(ice).uniforms.sfTpLimb.value, 1, 'a failed family keeps a readable limb');

    setRockTriplanarEnabled(false);
    assert.equal(shaderFor(iron).uniforms.sfTpOn.value, 0, 'the look-bench switch still wins');
    setRockTriplanarEnabled(true);
    assert.equal(shaderFor(iron).uniforms.sfTpOn.value, 1);
    assert.equal(shaderFor(ice).uniforms.sfTpOn.value, 0, 'the failed family is not revived by the switch');

    t.mock.timers.enable({ apis: ['setTimeout'] });
    const requests = [];
    const warmed = [];
    let current = false;
    let failedRetry = true;
    const renderer = { initTexture: (texture) => warmed.push(texture) };
    const options = {
      isCurrent: () => current,
      loadTexture: async (url) => {
        requests.push(url);
        if (failedRetry) throw new Error('ice map still unavailable');
        return new THREE.Texture();
      },
    };
    scheduleRockTriplanarRetry(renderer, 4000, options);
    t.mock.timers.tick(4000);
    assert.equal(requests.length, 0, 'an obsolete renderer cannot start a retry');

    current = true;
    scheduleRockTriplanarRetry(renderer, 4000, options);
    t.mock.timers.tick(4000);
    await new Promise(setImmediate);
    assert.equal(rockTriplanarReady(), true, 'a failed retry preserves the loaded library');
    assert.equal(requests.length, 4);
    assert.equal(warmed.length, 0);

    failedRetry = false;
    scheduleRockTriplanarRetry(renderer, 4000, options);
    t.mock.timers.tick(4000);
    await new Promise(setImmediate);
    assert.equal(requests.length, 6);
    assert.ok(requests.every((url) => url.includes('ice_')));
    assert.equal(warmed.length, 2);
    assert.equal(rockTriplanarFamilyState().ice.ready, true);
    assert.equal(shaderFor(ice).uniforms.sfTpOn.value, 1, 'the existing material receives the recovered ice maps');
    assert.equal(scheduleRockTriplanarRetry(renderer, 4000, options), null);
  } finally { console.warn = warn; }
});
