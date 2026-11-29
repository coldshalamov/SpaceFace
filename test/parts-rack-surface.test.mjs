import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { applyProceduralPbrFallback } from '../src/render/proceduralPbrFallback.js';

test('the shipped parts rack shares one compressed wear texture across its structural materials', () => {
  const path = new URL('../assets/ships/release/render-packages/parts-rack/render.glb', import.meta.url);
  const bytes = readFileSync(path);
  const length = bytes.readUInt32LE(12);
  const gltf = JSON.parse(bytes.subarray(20, 20 + length));
  const structural = [
    'esk_paint_service_blue', 'esk_struct_alloy', 'esk_bare_steel', 'esk_patch_plate',
    'esk_paint_civic_bone', 'esk_paint_industrial_ochre', 'esk_pipe_steel',
  ];
  const indices = structural.map((name) => {
    const material = gltf.materials.find((item) => item.name === name);
    assert.ok(material, name);
    assert.ok(material.pbrMetallicRoughness.baseColorTexture, `${name} wear map`);
    assert.equal(material.extras?.spacefaceUseScalarPbr, true, `${name} keeps authored scalar response`);
    return material.pbrMetallicRoughness.baseColorTexture.index;
  });
  assert.equal(new Set(indices).size, 1, 'structural materials share one texture');
  assert.equal(gltf.images.length, 1);
  assert.equal(gltf.images[0].mimeType, 'image/ktx2');
  assert.equal(gltf.textures[indices[0]].extensions.KHR_texture_basisu.source, 0);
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


test('the sorter and rack use the same compressed surface without texturing ore or lights', () => {
  const read = (name) => {
    const bytes = readFileSync(new URL(`../assets/ships/release/render-packages/${name}/render.glb`, import.meta.url));
    return JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
  };
  const rack = read('parts-rack');
  const sorter = read('ore-sorter');
  assert.match(rack.images[0].uri, /^\.\.\/_shared\/images\/[a-f0-9]{64}\.ktx2$/);
  assert.equal(sorter.images[0].uri, rack.images[0].uri);
  for (const name of ['esk_scorch', 'esk_paint_industrial_ochre', 'esk_truss_galv', 'esk_bare_steel']) {
    const material = sorter.materials.find((item) => item.name === name);
    assert.ok(material?.pbrMetallicRoughness.baseColorTexture, name);
    assert.equal(material.extras?.spacefaceUseScalarPbr, true, name);
  }
  const ore = sorter.materials.find((item) => item.name === 'esk_ore_raw');
  assert.ok(ore);
  assert.equal(ore.pbrMetallicRoughness.baseColorTexture, undefined);
});


test('the transfer frame reuses the shared wear map while retaining its signal and identification materials', () => {
  const read = (key) => {
    const bytes = readFileSync(new URL(`../assets/ships/release/render-packages/${key}/render.glb`, import.meta.url));
    return JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
  };
  const frame = read('illicit-transfer-frame');
  assert.equal(frame.images[0].uri, read('parts-rack').images[0].uri);
  for (const name of ['esk_paint_logistics_teal', 'esk_patch_plate', 'esk_paint_industrial_ochre', 'esk_bare_steel', 'esk_struct_alloy', 'esk_scorch']) {
    const material = frame.materials.find((item) => item.name === name);
    assert.ok(material?.pbrMetallicRoughness.baseColorTexture, name);
    assert.equal(material.extras?.spacefaceUseScalarPbr, true, name);
  }
  for (const name of ['esk_id_plate', 'esk_light_hooded_red', 'esk_hazard_stripe']) {
    assert.equal(frame.materials.find((item) => item.name === name)?.pbrMetallicRoughness.baseColorTexture, undefined, name);
  }
});
