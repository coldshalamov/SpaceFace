import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('industrial housings use the shared panel texture without adding primitives', () => {
  const packages = [
    ['crusher-module', ['esk_paint_industrial_ochre', 'esk_armor_plate'], 9],
    ['drill-platform-cold', ['esk_paint_industrial_ochre'], 6],
  ];
  const shared = [];
  for (const [key, roles, expectedPrimitives] of packages) {
    const bytes = readFileSync(new URL(`../assets/ships/release/render-packages/${key}/render.glb`, import.meta.url));
    const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
    assert.equal(gltf.meshes.reduce((sum, mesh) => sum + mesh.primitives.length, 0), expectedPrimitives, key);
    for (const role of roles) {
      const index = gltf.materials.findIndex((m) => m.name === role);
      assert.notEqual(index, -1, role);
      const map = gltf.materials[index].pbrMetallicRoughness.baseColorTexture;
      assert.ok(map, role);
      const texture = gltf.textures[map.index];
      shared.push(gltf.images[texture.extensions.KHR_texture_basisu.source].uri);
      const primitives = gltf.meshes.flatMap((mesh) => mesh.primitives).filter((p) => p.material === index);
      assert.ok(primitives.length, role);
      for (const primitive of primitives) assert.notEqual(primitive.attributes.TEXCOORD_0, undefined, role);
    }
  }
  assert.ok(shared.every((uri) => uri === shared[0] && uri.includes('/_shared/images/')));
});

test('civic platforms use shared surfaces on mapped deck primitives', () => {
  for (const [key, roles, expectedPrimitives] of [
    ['passenger-platform', ['esk_paint_civic_bone'], 7],
    ['shuttle-dock', ['esk_paint_civic_bone', 'esk_deck_grate'], 12],
  ]) {
    const bytes = readFileSync(new URL(`../assets/ships/release/render-packages/${key}/render.glb`, import.meta.url));
    const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
    assert.equal(gltf.meshes.reduce((sum, mesh) => sum + mesh.primitives.length, 0), expectedPrimitives, key);
    assert.notEqual(gltf.materials.find((material) => material.name === 'esk_glass')?.doubleSided, true);
    for (const role of roles) {
      const index = gltf.materials.findIndex((m) => m.name === role);
      assert.notEqual(index, -1, role);
      const map = gltf.materials[index].pbrMetallicRoughness.baseColorTexture;
      assert.ok(map, role);
      const texture = gltf.textures[map.index];
      assert.match(gltf.images[texture.extensions.KHR_texture_basisu.source].uri, /\/_shared\/images\//);
      const primitives = gltf.meshes.flatMap((mesh) => mesh.primitives).filter((p) => p.material === index);
      assert.ok(primitives.length, role);
      for (const primitive of primitives) assert.notEqual(primitive.attributes.TEXCOORD_0, undefined, role);
    }
  }
});
