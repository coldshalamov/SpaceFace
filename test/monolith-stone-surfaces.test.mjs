import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function readModel(path) {
  const bytes = readFileSync(new URL(`../assets/ships/${path}`, import.meta.url));
  return JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
}

// The packer sorts opaque primitives. A lamp can move ahead of the stone
// without moving a single triangle from one material to the other.
function surfaceCounts(model) {
  return model.meshes.flatMap(mesh => mesh.primitives.map(p => [
    model.materials[p.material].name, model.accessors[p.indices ?? p.attributes.POSITION].count / 3,
  ])).sort();
}

test('monolith landmarks share a mapped stone texture and retain their geometry', () => {
  const images = [];
  for (const [key, stone, signal, triangles] of [
    ['orcus-signal-plinth', 'PlinthStone', 'SignalLamp', [1200, 212]],
    ['triton-aperture-monolith', 'MonolithStone', 'ApertureLamp', [48, 8]],
  ]) {
    const source = readModel(`parts/places/place_${key.replaceAll('-', '_')}.glb`);
    const gltf = readModel(`release/render-packages/${key}/render.glb`);
    const primitives = gltf.meshes.flatMap((mesh) => mesh.primitives);
    const expected = [[stone, triangles[0]], [signal, triangles[1]]].sort();
    assert.deepEqual(surfaceCounts(source), expected, `${key} authored surfaces`);
    assert.deepEqual(surfaceCounts(gltf), expected, `${key} packed surfaces`);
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
