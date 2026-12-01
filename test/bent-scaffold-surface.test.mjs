import test from 'node:test';
import assert from 'node:assert/strict';
import { baseColorHash, primitiveCount, readRenderPackage } from './fixtures/render-package-surface.mjs';

test('damaged scaffold shares the intact scaffold deck and hardware textures', () => {
  const intact = readRenderPackage('repair-scaffold'), bent = readRenderPackage('repair-scaffold-bent');
  for (const name of ['esk_deck_grate', 'esk_paint_service_blue']) {
    const map = baseColorHash(intact, name);
    assert.ok(map, name);
    assert.equal(map, baseColorHash(bent, name), name);
  }
  // The review embeds one shared relief map; the bend keeps its authored dark scorch tint.
  const scorch = bent.gltf.materials.find((material) => material.name === 'esk_scorch');
  assert.ok(scorch.pbrMetallicRoughness.baseColorTexture, 'the bend keeps its scorch material');
  assert.ok(scorch.pbrMetallicRoughness.baseColorFactor[0] < 0.2);
  assert.equal(primitiveCount(bent.gltf), 4);
});
