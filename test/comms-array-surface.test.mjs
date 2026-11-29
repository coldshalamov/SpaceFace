import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('communications array uses one mapped material and seven primitives for its detailed surfaces', () => {
  const bytes = readFileSync(new URL('../assets/ships/release/render-packages/comms-array/render.glb', import.meta.url));
  const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
  const material = gltf.materials.find((item) => item.name === 'esk_paint_civic_bone');
  assert.ok(material?.pbrMetallicRoughness.baseColorTexture);
  assert.equal(material.extras.spacefaceUseScalarPbr, true);
  assert.equal(gltf.meshes.reduce((count, mesh) => count + mesh.primitives.length, 0), 7);
  for (const item of gltf.materials.filter((entry) => /^(esk_light_|esk_glass)/.test(entry.name))) {
    assert.equal(item.pbrMetallicRoughness.baseColorTexture, undefined, item.name);
  }
});
