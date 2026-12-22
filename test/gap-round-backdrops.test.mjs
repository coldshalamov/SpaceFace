import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createFoundrySet } from '../src/render/arenaSets/foundrySet.js';
import { foundryBackdropForRound } from '../src/data/swarmArenaLadder.js';

test('the shift view follows the round', () => {
  assert.equal(foundryBackdropForRound(1).id, 'gantries');
  assert.equal(foundryBackdropForRound(2).id, 'second-forge');
  assert.equal(foundryBackdropForRound(3).id, 'ladle-crane');
  assert.equal(foundryBackdropForRound(5).id, 'pour');
  assert.equal(foundryBackdropForRound(10).id, 'pour');
  assert.equal(foundryBackdropForRound(21).id, 'night-shift');
  assert.equal(foundryBackdropForRound(22).id, 'ladle-crane');
  assert.equal(foundryBackdropForRound(25).id, 'pour');
  assert.equal(foundryBackdropForRound(30).id, 'pour');
});

test('live Foundry rounds recolour one mounted hall and change shifts without another model load', async t => {
  const fetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = fetch; });
  globalThis.fetch = async url => {
    if (!/^\/assets\/background\/foundry-light-bake\.(json|bin)$/.test(url)) return new Response(null, { status: 404 });
    return new Response(readFileSync(new URL('..' + url, import.meta.url)));
  };
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshStandardMaterial();
  let loads = 0;
  const set = createFoundrySet(new THREE.Scene(), {
    renderer: { initTexture() {} },
    loadDeckTexture: async () => new THREE.Texture(),
    loadPart: async () => {
      ++loads;
      return { primitives: [{ name: 'LOD0_Hull', tags: { lod: 'lod0' }, geometry, material }] };
    },
  });
  t.after(() => { set.dispose(); geometry.dispose(); material.dispose(); });
  await set.ready;
  const initialLoads = loads;
  const layers = ['Foundry stack glow', 'Foundry far works', 'Foundry freight span']
    .map(name => set.root.getObjectByName(name));
  const maps = layers.map(sprite => sprite.material.map);
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  set.root.getObjectByName('Foundry machinery and trusses').material.onBeforeCompile(shader);
  assert.match(shader.fragmentShader, /foundryRim \*/);
  const hues = new Set();
  const camera = new THREE.PerspectiveCamera();
  camera.position.x = 2100;
  set.anchorHall({ x: 2000, z: 2300 });
  for (const wave of [1, 2, 3, 1]) {
    set.installBanks([], wave);
    set.frame(1 / 60, null, { camera, simTime: 8 });
    const view = foundryBackdropForRound(wave);
    assert.equal(shader.uniforms.foundryRim.value.getHex(), view.rim);
    hues.add(shader.uniforms.foundryRim.value.getHex());
    assert.equal(layers[0].material.color.getHex(), view.horizon);
    assert.equal(layers[1].material.color.getHex(), view.works);
    assert.equal(maps[2].offset.y, wave === 3 ? .5 : 0);
    assert.deepEqual(layers.map(layer => layer.position.x), [0, 0, 10], 'the glow and the skyline stand on the top wall; the freight span slides');
    layers.forEach((layer, i) => assert.equal(layer.material.map, maps[i]));
  }
  assert.equal(hues.size, 3);
  assert.equal(loads, initialLoads);
  const slid = maps[1].offset.x;
  set.frame(1 / 60, null, { camera, motionReduce: true, simTime: 8 });
  assert.deepEqual(layers.map(layer => layer.position.x), [0, 0, 0]);
  assert.ok(slid < maps[1].offset.x, 'the skyline lags the camera along the band, so it reads as far off; still under reduced motion');
});
