import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('authority panels share their authored surface and preserve deck and signal materials', () => {
  const read = (key) => {
    const bytes = readFileSync(new URL(`../assets/ships/release/render-packages/${key}/render.glb`, import.meta.url));
    return JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
  };
  const pylon = read('customs-pylon'), platform = read('inspection-platform'), scaffold = read('repair-scaffold');
  const imageFor = (gltf, name) => {
    const mat = gltf.materials.find((item) => item.name === name);
    assert.ok(mat?.pbrMetallicRoughness.baseColorTexture, name);
    const texture = gltf.textures[mat.pbrMetallicRoughness.baseColorTexture.index];
    return gltf.images[texture.extensions.KHR_texture_basisu.source].uri;
  };
  assert.equal(imageFor(pylon, 'esk_paint_authority_navy'), imageFor(platform, 'esk_paint_authority_navy'));
  assert.equal(imageFor(pylon, 'esk_paint_authority_navy'), imageFor(scaffold, 'esk_paint_service_blue'));
  assert.notEqual(imageFor(platform, 'esk_deck_grate'), imageFor(platform, 'esk_paint_authority_navy'));
  assert.equal(imageFor(platform, 'esk_deck_grate'), imageFor(scaffold, 'esk_deck_grate')); 
  for (const gltf of [pylon, platform, scaffold]) for (const material of gltf.materials.filter((m) => /^(esk_light_|esk_glass|esk_hazard_)/.test(m.name))) {
    assert.equal(material.pbrMetallicRoughness.baseColorTexture, undefined, material.name);
  }
  assert.deepEqual([pylon, platform, scaffold].map((gltf) => gltf.meshes.reduce((n, mesh) => n + mesh.primitives.length, 0)), [5, 8, 4]);
});
