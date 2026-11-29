import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('tanker and welding drone reuse existing deck and panel surfaces without changing signals', () => {
  const read = (key) => { const b = readFileSync(new URL(`../assets/ships/release/render-packages/${key}/render.glb`, import.meta.url)); return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12))); };
  const tanker = read('tanker-coupling'), drone = read('welding-drone'), scaffold = read('repair-scaffold');
  const uri = (gltf, name) => { const m = gltf.materials.find((item) => item.name === name); assert.ok(m?.pbrMetallicRoughness.baseColorTexture, name); assert.equal(m.extras.spacefaceUseScalarPbr, true, name); const t = gltf.textures[m.pbrMetallicRoughness.baseColorTexture.index]; return gltf.images[t.extensions.KHR_texture_basisu.source].uri; };
  assert.equal(uri(tanker, 'esk_deck_grate'), uri(scaffold, 'esk_deck_grate'));
  assert.equal(uri(drone, 'esk_paint_service_blue'), uri(scaffold, 'esk_paint_service_blue'));
  for (const gltf of [tanker, drone]) for (const m of gltf.materials.filter((item) => /^(esk_light_|esk_glass|esk_hazard_)/.test(item.name))) assert.equal(m.pbrMetallicRoughness.baseColorTexture, undefined, m.name);
  assert.deepEqual([tanker, drone].map((gltf) => gltf.meshes.reduce((n, mesh) => n + mesh.primitives.length, 0)), [9, 6]);
});

test('utility module reuses panel texture and keeps its signal and band distinct', () => {
  const read = (key) => { const b = readFileSync(new URL(`../assets/ships/release/render-packages/${key}/render.glb`, import.meta.url)); return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12))); };
  const utility = read('utility-module'), scaffold = read('repair-scaffold');
  const uri = (gltf, name) => {
    const material = gltf.materials.find((item) => item.name === name);
    assert.equal(material.extras.spacefaceUseScalarPbr, true);
    const texture = gltf.textures[material.pbrMetallicRoughness.baseColorTexture.index];
    return gltf.images[texture.extensions.KHR_texture_basisu.source].uri;
  };
  assert.equal(uri(utility, 'esk_paint_civic_bone'), uri(scaffold, 'esk_paint_service_blue'));
  for (const name of ['esk_paint_logistics_teal', 'esk_light_signal_amber']) {
    assert.equal(utility.materials.find((material) => material.name === name).pbrMetallicRoughness.baseColorTexture, undefined);
  }
  assert.equal(utility.meshes.reduce((count, mesh) => count + mesh.primitives.length, 0), 11);
});
