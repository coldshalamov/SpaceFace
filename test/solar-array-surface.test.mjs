import test from 'node:test';
import assert from 'node:assert/strict';
import { baseColorHash, primitiveCount, readRenderPackage } from './fixtures/render-package-surface.mjs';

test('solar array ships photovoltaic detail on panels while lamps stay scalar signals', () => {
  const solar = readRenderPackage('solar-array');
  const { gltf } = solar;
  const cell = gltf.materials.find((material) => material.name === 'esk_solar_cell');
  assert.ok(cell.pbrMetallicRoughness.baseColorTexture);
  assert.equal(cell.extras.spacefaceUseScalarPbr, true);
  assert.ok(gltf.images.length >= 2);
  assert.ok(gltf.images.every((image) => image.mimeType === 'image/ktx2'
    && (Number.isInteger(image.bufferView) || (typeof image.uri === 'string' && image.uri.startsWith('../_shared/images/')))));
  // The review's relief pass textures the structural shell too; it shares the package's wear map.
  const wear = baseColorHash(solar, 'esk_struct_alloy');
  assert.ok(wear);
  assert.equal(wear, baseColorHash(solar, 'esk_truss_galv'));
  for (const name of ['esk_light_nav_green', 'esk_light_nav_red', 'esk_light_signal_amber']) {
    const material = gltf.materials.find((item) => item.name === name);
    assert.ok(material, name);
    assert.equal(material.pbrMetallicRoughness.baseColorTexture, undefined, name);
  }
  assert.equal(primitiveCount(gltf), 8);
});
