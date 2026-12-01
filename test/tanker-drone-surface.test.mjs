import test from 'node:test';
import assert from 'node:assert/strict';
import { baseColorHash, primitiveCount, readRenderPackage } from './fixtures/render-package-surface.mjs';

test('tanker and welding drone reuse existing deck and panel surfaces without changing signals', () => {
  const tanker = readRenderPackage('tanker-coupling'), drone = readRenderPackage('welding-drone');
  const scaffold = readRenderPackage('repair-scaffold');
  const deck = baseColorHash(scaffold, 'esk_deck_grate');
  assert.ok(deck);
  assert.equal(baseColorHash(tanker, 'esk_deck_grate'), deck);
  const panel = baseColorHash(scaffold, 'esk_paint_service_blue');
  assert.ok(panel);
  assert.equal(baseColorHash(drone, 'esk_paint_service_blue'), panel);
  for (const pkg of [tanker, drone]) {
    for (const material of pkg.gltf.materials.filter((entry) => /^(esk_light_|esk_glass|esk_hazard_)/.test(entry.name))) {
      assert.equal(material.pbrMetallicRoughness.baseColorTexture, undefined, material.name);
    }
  }
  assert.deepEqual([tanker, drone].map((pkg) => primitiveCount(pkg.gltf)), [9, 7]);
});

test('utility module reuses panel texture and keeps its signal and band distinct', () => {
  const utility = readRenderPackage('utility-module'), scaffold = readRenderPackage('repair-scaffold');
  const panel = baseColorHash(scaffold, 'esk_paint_service_blue');
  assert.ok(panel);
  assert.equal(baseColorHash(utility, 'esk_paint_civic_bone'), panel);
  const signal = utility.gltf.materials.find((material) => material.name === 'esk_light_signal_amber');
  assert.equal(signal.pbrMetallicRoughness.baseColorTexture, undefined, 'the signal stays a scalar lamp');
  const deck = utility.gltf.materials.find((material) => material.name === 'esk_deck_grate');
  assert.equal(deck.pbrMetallicRoughness.baseColorTexture, undefined, 'the band stays a distinct scalar surface');
  assert.equal(primitiveCount(utility.gltf), 11);
});
