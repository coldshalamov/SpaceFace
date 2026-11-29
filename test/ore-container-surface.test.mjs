import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('ore container gives its mapped surfaces UVs and keeps its five packed primitives', () => {
  const bytes = readFileSync(new URL('../assets/ships/release/render-packages/ore-bulk-container/render.glb', import.meta.url));
  const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
  const hull = gltf.materials.find((material) => material.name === 'Material_Hull');
  assert.ok(hull?.pbrMetallicRoughness.baseColorTexture);
  assert.equal(hull.extras.spacefaceUseScalarPbr, true);
  assert.equal(hull.normalTexture, undefined);
  let count = 0;
  for (const mesh of gltf.meshes) for (const primitive of mesh.primitives) {
    count++;
    const material = gltf.materials[primitive.material];
    if (material.pbrMetallicRoughness?.baseColorTexture) assert.notEqual(primitive.attributes.TEXCOORD_0, undefined, material.name);
  }
  assert.equal(count, 5);
});
