import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('cargo variants share their corrugated shell while retaining hazard and damage materials', () => {
  const read = (key) => {
    const b = readFileSync(new URL(`../assets/ships/release/render-packages/${key}/render.glb`, import.meta.url));
    return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)));
  };
  const hazmat = read('cargo-pod-hazmat'), breached = read('cargo-pod-standard-breached');
  const imageUri = (gltf, name) => {
    const material = gltf.materials.find((m) => m.name === name);
    assert.ok(material?.pbrMetallicRoughness.baseColorTexture, name);
    assert.equal(material.extras.spacefaceUseScalarPbr, true, name);
    const texture = gltf.textures[material.pbrMetallicRoughness.baseColorTexture.index];
    return gltf.images[texture.extensions.KHR_texture_basisu.source].uri;
  };
  const uri = imageUri(hazmat, 'esk_tank_shell');
  assert.equal(uri, imageUri(hazmat, 'esk_struct_alloy'));
  assert.equal(uri, imageUri(breached, 'esk_paint_logistics_teal'));
  assert.equal(uri, imageUri(breached, 'esk_struct_alloy'));
  for (const [gltf, name] of [[hazmat, 'esk_hazard_volatile'], [breached, 'esk_scorch']]) {
    assert.equal(gltf.materials.find((m) => m.name === name).pbrMetallicRoughness.baseColorTexture, undefined);
  }
  assert.deepEqual([hazmat, breached].map((gltf) => gltf.meshes.reduce((n, mesh) => n + mesh.primitives.length, 0)), [6, 6]);
});
