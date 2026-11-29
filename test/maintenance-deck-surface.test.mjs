import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('maintenance decks share their compressed grate texture without altering light or glass materials', () => {
  const rows = ['repair-scaffold', 'inspection-platform'].map((key) => {
    const bytes = readFileSync(new URL(`../assets/ships/release/render-packages/${key}/render.glb`, import.meta.url));
    return JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
  });
  assert.equal(rows[0].images[0].uri, rows[1].images[0].uri);
  assert.match(rows[0].images[0].uri, /^\.\.\/_shared\/images\/[a-f0-9]{64}\.ktx2$/);
  for (const gltf of rows) {
    const deck = gltf.materials.find((m) => m.name === 'esk_deck_grate');
    assert.ok(deck.pbrMetallicRoughness.baseColorTexture);
    assert.equal(deck.extras.spacefaceUseScalarPbr, true);
    for (const material of gltf.materials.filter((m) => /^(esk_light_|esk_glass)/.test(m.name))) {
      assert.equal(material.pbrMetallicRoughness.baseColorTexture, undefined, material.name);
    }
  }
  assert.deepEqual(rows.map((gltf) => gltf.meshes.reduce((count, mesh) => count + mesh.primitives.length, 0)), [4, 8]);
});
