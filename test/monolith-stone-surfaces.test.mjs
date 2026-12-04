import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('monolith landmarks share a mapped stone texture and retain their geometry', () => {
  const images = [];
  for (const [key, stone, signal, triangles] of [
    ['orcus-signal-plinth', 'PlinthStone', 'SignalLamp', [12, 24]],
    ['triton-aperture-monolith', 'MonolithStone', 'ApertureLamp', [48, 8]],
  ]) {
    const bytes = readFileSync(new URL(`../assets/ships/release/render-packages/${key}/render.glb`, import.meta.url));
    const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
    const primitives = gltf.meshes.flatMap((mesh) => mesh.primitives);
    assert.deepEqual(primitives.map((primitive) => gltf.accessors[primitive.indices].count / 3), triangles, key);
    const stoneIndex = gltf.materials.findIndex((material) => material.name === stone);
    const signalMaterial = gltf.materials.find((material) => material.name === signal);
    assert.notEqual(stoneIndex, -1, stone);
    const map = gltf.materials[stoneIndex].pbrMetallicRoughness.baseColorTexture;
    assert.ok(map, stone);
    const texture = gltf.textures[map.index];
    images.push(gltf.images[texture.extensions.KHR_texture_basisu.source].uri);
    for (const primitive of primitives.filter((item) => item.material === stoneIndex)) {
      assert.notEqual(primitive.attributes.TEXCOORD_0, undefined, stone);
    }
    assert.equal(signalMaterial.pbrMetallicRoughness.baseColorTexture, undefined, signal);
    assert.equal(signalMaterial.alphaMode ?? 'OPAQUE', 'OPAQUE', signal);
  }
  assert.equal(images[0], images[1]);
  assert.match(images[0], /\/_shared\/images\//);
});
