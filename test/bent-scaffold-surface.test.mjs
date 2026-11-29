import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('damaged scaffold shares the intact scaffold deck and hardware textures', () => {
  const read = (key) => {
    const b = readFileSync(new URL(`../assets/ships/release/render-packages/${key}/render.glb`, import.meta.url));
    return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)));
  };
  const intact = read('repair-scaffold'), bent = read('repair-scaffold-bent');
  const uri = (gltf, name) => {
    const mat = gltf.materials.find((m) => m.name === name);
    assert.ok(mat?.pbrMetallicRoughness.baseColorTexture, name);
    assert.equal(mat.extras.spacefaceUseScalarPbr, true, name);
    const tex = gltf.textures[mat.pbrMetallicRoughness.baseColorTexture.index];
    return gltf.images[tex.extensions.KHR_texture_basisu.source].uri;
  };
  for (const name of ['esk_deck_grate', 'esk_paint_service_blue']) assert.equal(uri(intact, name), uri(bent, name));
  assert.equal(bent.meshes.reduce((n, mesh) => n + mesh.primitives.length, 0), 4);
  assert.equal(bent.materials.find((m) => m.name === 'esk_scorch').pbrMetallicRoughness.baseColorTexture, undefined);
});
