import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('weapon housings share the panel images and retain their packed primitive counts', () => {
  const expected = new Map([
    ['weapon-gatling', 8], ['weapon-heavy-cannon', 6], ['weapon-lance', 7],
    ['weapon-pulse-cannon', 7], ['weapon-railgun', 7], ['weapon-turret-dual', 10],
  ]);
  const manifest = JSON.parse(readFileSync(new URL('../assets/ships/parts/parts_manifest.json', import.meta.url), 'utf8'));
  const uris = new Set();
  for (const [key, count] of expected) {
    const id = key.replaceAll('-', '_');
    const part = manifest.parts.find((entry) => entry.id === id);
    assert.ok(part, id);
    assert.equal(readFileSync(new URL(`../assets/ships/parts/${part.file}`, import.meta.url)).length, part.bytes, id);
    const bytes = readFileSync(new URL(`../assets/ships/release/render-packages/${key}/render.glb`, import.meta.url));
    const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
    const index = gltf.materials.findIndex((material) => material.name === 'Material_Hull_VitreousCeramic');
    assert.notEqual(index, -1, key);
    const material = gltf.materials[index], texture = gltf.textures[material.pbrMetallicRoughness.baseColorTexture.index];
    uris.add(gltf.images[texture.extensions.KHR_texture_basisu.source].uri);
    let primitives = 0;
    for (const mesh of gltf.meshes) for (const primitive of mesh.primitives) {
      primitives++;
      if (primitive.material === index) assert.notEqual(primitive.attributes.TEXCOORD_0, undefined, key);
    }
    assert.equal(primitives, count, key);
  }
  assert.equal(uris.size, 2, 'the housings share two panel images');
  for (const uri of uris) assert.match(uri, /_shared\/images\/[0-9a-f]{64}\.ktx2$/);
});
