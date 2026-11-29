import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('solar array ships photovoltaic detail on panels while retaining scalar lamps and structural surfaces', () => {
  const bytes = readFileSync(new URL('../assets/ships/release/render-packages/solar-array/render.glb', import.meta.url));
  const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
  const cell = gltf.materials.find((material) => material.name === 'esk_solar_cell');
  assert.ok(cell.pbrMetallicRoughness.baseColorTexture);
  assert.equal(cell.extras.spacefaceUseScalarPbr, true);
  assert.equal(gltf.images.length, 1);
  assert.equal(gltf.images[0].mimeType, 'image/ktx2');
  for (const name of ['esk_struct_alloy', 'esk_truss_galv', 'esk_light_nav_green', 'esk_light_nav_red']) {
    const material = gltf.materials.find((item) => item.name === name);
    assert.ok(material, name);
    assert.equal(material.pbrMetallicRoughness.baseColorTexture, undefined, name);
  }
  assert.equal(gltf.meshes.reduce((count, mesh) => count + mesh.primitives.length, 0), 8);
});
