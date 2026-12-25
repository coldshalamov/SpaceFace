import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { applyProceduralPbrFallback } from '../src/render/proceduralPbrFallback.js';
import {
  baseColorHash, baseColorImageIndex, primitiveCount, readRenderPackage,
} from './fixtures/render-package-surface.mjs';

test('the shipped parts rack shares one compressed wear texture across its structural materials', () => {
  const rack = readRenderPackage('parts-rack');
  const { gltf } = rack;
  const structural = [
    'esk_paint_service_blue', 'esk_struct_alloy', 'esk_bare_steel', 'esk_patch_plate',
    'esk_paint_civic_bone', 'esk_paint_industrial_ochre', 'esk_pipe_steel',
  ];
  const images = structural.map((name) => {
    const material = gltf.materials.find((item) => item.name === name);
    assert.ok(material, name);
    assert.ok(material.pbrMetallicRoughness.baseColorTexture, `${name} wear map`);
    assert.equal(material.extras?.spacefaceUseScalarPbr, true, `${name} keeps authored scalar response`);
    return baseColorImageIndex(gltf, name);
  });
  assert.equal(new Set(images).size, 1, 'structural materials share one texture');
  assert.equal(images[0], 0, 'the shared wear map is the package base-colour image');
  // The review adds one embedded relief map beside the wear map.
  assert.ok(gltf.images.length >= 2);
  // Byte-identical KTX2 images now live in the shared bank and resolve by uri (3cb987de46);
  // an embedded bufferView is the older spelling of the same compressed image.
  assert.ok(gltf.images.every((image) => image.mimeType === 'image/ktx2'
    && (Number.isInteger(image.bufferView) || (typeof image.uri === 'string' && image.uri.length > 0))));
  assert.equal(gltf.materials.find((item) => item.name === 'esk_light_repair')
    .pbrMetallicRoughness.baseColorTexture, undefined, 'repair light stays independently emissive');
  for (const mesh of gltf.meshes) for (const primitive of mesh.primitives) {
    assert.ok(Object.hasOwn(primitive.attributes, 'TEXCOORD_0'), 'packed geometry carries UVs');
  }
});

test('an authored scalar surface does not acquire unrelated fallback maps', () => {
  const map = new THREE.Texture();
  const material = new THREE.MeshStandardMaterial({ map, roughness: 0.6, metalness: 0.3 });
  material.userData.spacefaceUseScalarPbr = true;
  assert.equal(applyProceduralPbrFallback(material, 'mechanical', { assetId: 'place_parts_rack' }), false);
  assert.equal(material.map, map);
  assert.equal(material.normalMap, null);
  assert.equal(material.roughnessMap, null);
  assert.equal(material.metalnessMap, null);
});

test('the sorter and rack use the same compressed surface without texturing lights', () => {
  const rack = readRenderPackage('parts-rack'), sorter = readRenderPackage('ore-sorter');
  const wear = baseColorHash(rack, 'esk_paint_service_blue');
  assert.ok(wear);
  for (const name of ['esk_scorch', 'esk_paint_industrial_ochre', 'esk_truss_galv', 'esk_bare_steel']) {
    const material = sorter.gltf.materials.find((item) => item.name === name);
    assert.ok(material?.pbrMetallicRoughness.baseColorTexture, name);
    assert.equal(material.extras?.spacefaceUseScalarPbr, true, name);
    assert.equal(baseColorHash(sorter, name), wear, name);
  }
  // The review gives the ore its own relief; it must not borrow the structural wear map.
  const ore = sorter.gltf.materials.find((item) => item.name === 'esk_ore_raw');
  assert.ok(ore.pbrMetallicRoughness.baseColorTexture, 'the ore carries its authored relief');
  assert.notEqual(baseColorHash(sorter, 'esk_ore_raw'), wear);
  assert.equal(sorter.gltf.materials.find((item) => item.name === 'esk_light_mining')
    .pbrMetallicRoughness.baseColorTexture, undefined, 'mining light stays a scalar signal');
  assert.equal(primitiveCount(sorter.gltf), 6);
});

test('the transfer frame reuses the shared wear map while retaining its signal and identification materials', () => {
  const frame = readRenderPackage('illicit-transfer-frame'), rack = readRenderPackage('parts-rack');
  assert.equal(baseColorHash(frame, 'esk_paint_logistics_teal'), baseColorHash(rack, 'esk_paint_service_blue'));
  for (const name of ['esk_paint_logistics_teal', 'esk_patch_plate', 'esk_paint_industrial_ochre',
    'esk_bare_steel', 'esk_struct_alloy', 'esk_scorch', 'esk_id_plate']) {
    const material = frame.gltf.materials.find((item) => item.name === name);
    assert.ok(material?.pbrMetallicRoughness.baseColorTexture, name);
    assert.equal(material.extras?.spacefaceUseScalarPbr, true, name);
  }
  for (const name of ['esk_light_hooded_red', 'esk_hazard_stripe']) {
    assert.equal(frame.gltf.materials.find((item) => item.name === name)
      ?.pbrMetallicRoughness.baseColorTexture, undefined, name);
  }
  assert.equal(primitiveCount(frame.gltf), 9);
});
