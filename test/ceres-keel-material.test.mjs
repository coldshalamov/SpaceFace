import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('Ceres keel keeps a readable mapped armor surface across its packaged LODs', () => {
  const path = new URL('../assets/ships/release/render-packages/ceres-second-measure-keel/render.glb', import.meta.url);
  const bytes = readFileSync(path);
  const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
  const index = gltf.materials.findIndex((material) => material.name === 'Material_Armor');
  assert.notEqual(index, -1);
  const armor = gltf.materials[index].pbrMetallicRoughness;
  assert.ok(armor.baseColorTexture);
  assert.ok(armor.baseColorFactor[0] > 0.15 && armor.baseColorFactor[0] < 0.16);
  const primitives = gltf.meshes.flatMap((mesh) => mesh.primitives);
  assert.equal(primitives.length, 15);
  const armorLods = primitives.filter((primitive) => primitive.material === index);
  assert.equal(armorLods.length, 3);
  for (const primitive of armorLods) assert.notEqual(primitive.attributes.TEXCOORD_0, undefined);
  assert.equal(gltf.images.length, 6);
});
