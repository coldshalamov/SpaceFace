import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('constructed landmarks use the shared panel image on mapped surfaces', () => {
  const uris = [];
  for (const [key, roles] of [
    ['io-reach-wreck', ['NaveHull', 'TranseptStub']],
    ['nyx-false-gate', ['GateRing']],
  ]) {
    const bytes = readFileSync(new URL(`../assets/ships/release/render-packages/${key}/render.glb`, import.meta.url));
    const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
    const primitives = gltf.meshes.flatMap((mesh) => mesh.primitives);
    assert.equal(primitives.length, 2, key);
    for (const role of roles) {
      const index = gltf.materials.findIndex((material) => material.name === role);
      assert.notEqual(index, -1, role);
      const map = gltf.materials[index].pbrMetallicRoughness.baseColorTexture;
      assert.ok(map, role);
      const texture = gltf.textures[map.index];
      uris.push(gltf.images[texture.extensions.KHR_texture_basisu.source].uri);
      const surface = primitives.filter((primitive) => primitive.material === index);
      assert.ok(surface.length, role);
      for (const primitive of surface) assert.notEqual(primitive.attributes.TEXCOORD_0, undefined, role);
    }
  }
  assert.ok(uris.every((uri) => uri === uris[0] && uri.includes('/_shared/images/')));
});
