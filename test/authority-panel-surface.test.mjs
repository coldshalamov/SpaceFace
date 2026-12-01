import test from 'node:test';
import assert from 'node:assert/strict';
import { baseColorHash, primitiveCount, readRenderPackage } from './fixtures/render-package-surface.mjs';

test('authority panels share their authored surface and preserve deck and signal materials', () => {
  const pylon = readRenderPackage('customs-pylon'), platform = readRenderPackage('inspection-platform');
  const scaffold = readRenderPackage('repair-scaffold');
  const navy = baseColorHash(pylon, 'esk_paint_authority_navy');
  assert.ok(navy);
  assert.equal(navy, baseColorHash(platform, 'esk_paint_authority_navy'));
  assert.equal(navy, baseColorHash(scaffold, 'esk_paint_service_blue'));
  const deck = baseColorHash(platform, 'esk_deck_grate');
  assert.ok(deck);
  assert.notEqual(deck, navy);
  assert.equal(deck, baseColorHash(scaffold, 'esk_deck_grate'));
  for (const pkg of [pylon, platform, scaffold]) {
    for (const material of pkg.gltf.materials.filter((entry) => /^(esk_light_|esk_glass|esk_hazard_)/.test(entry.name))) {
      assert.equal(material.pbrMetallicRoughness.baseColorTexture, undefined, material.name);
    }
  }
  assert.deepEqual([pylon, platform, scaffold].map((pkg) => primitiveCount(pkg.gltf)), [5, 8, 4]);
});
