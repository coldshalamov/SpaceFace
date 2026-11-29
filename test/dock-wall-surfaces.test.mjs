import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('dock variants retain mapped, readable armor without extra primitives or images', () => {
  for (const [key, expectedPrimitives] of [
    ['dock-interior', 18], ['dock-interior-grit', 19], ['dock-interior-military', 21],
  ]) {
    const bytes = readFileSync(new URL(`../assets/ships/release/render-packages/${key}/render.glb`, import.meta.url));
    const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
    const armorIndex = gltf.materials.findIndex((material) => material.name === 'Material_Armor');
    assert.notEqual(armorIndex, -1, key);
    const armor = gltf.materials[armorIndex];
    assert.ok(armor.pbrMetallicRoughness.baseColorTexture, key);
    assert.ok(armor.pbrMetallicRoughness.baseColorFactor[0] > 0.13, key);
    assert.equal(armor.extras.spacefaceDockPanelScale, 1, key);
    const primitives = gltf.meshes.flatMap((mesh) => mesh.primitives);
    assert.equal(primitives.length, expectedPrimitives, key);
    assert.equal(gltf.images.length, 6, key);
    for (const primitive of primitives.filter((item) => item.material === armorIndex)) {
      assert.notEqual(primitive.attributes.TEXCOORD_0, undefined, key);
    }
  }
});
