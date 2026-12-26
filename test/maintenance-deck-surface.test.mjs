import test from 'node:test';
import assert from 'node:assert/strict';
import { baseColorHash, primitiveCount, readRenderPackage } from './fixtures/render-package-surface.mjs';

test('maintenance decks share their compressed grate texture without altering light or glass materials', () => {
  const scaffold = readRenderPackage('repair-scaffold'), platform = readRenderPackage('inspection-platform');
  const deck = baseColorHash(scaffold, 'esk_deck_grate');
  assert.ok(deck);
  assert.equal(deck, baseColorHash(platform, 'esk_deck_grate'));
  for (const pkg of [scaffold, platform]) {
    // 3cb987de46 (December asset bank): packages carry KTX2 maps embedded or as external
    // shared `_shared/images/<sha>.ktx2` files — either way every map is compressed KTX2.
    assert.ok(pkg.gltf.images.length >= 2, pkg.key);
    assert.ok(pkg.gltf.images.every((image) => image.mimeType === 'image/ktx2'
      && (Number.isInteger(image.bufferView) || (typeof image.uri === 'string' && image.uri.endsWith('.ktx2')))), pkg.key);
    const material = pkg.gltf.materials.find((entry) => entry.name === 'esk_deck_grate');
    assert.ok(material.pbrMetallicRoughness.baseColorTexture);
    assert.equal(material.extras.spacefaceUseScalarPbr, true);
    for (const entry of pkg.gltf.materials.filter((item) => /^(esk_light_|esk_glass)/.test(item.name))) {
      assert.equal(entry.pbrMetallicRoughness.baseColorTexture, undefined, entry.name);
    }
  }
  assert.deepEqual([scaffold, platform].map((pkg) => primitiveCount(pkg.gltf)), [4, 8]);
});
