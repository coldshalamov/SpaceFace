import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const readPackage = (key) => {
  const b = readFileSync(new URL(`../assets/ships/release/render-packages/${key}/render.glb`, import.meta.url));
  return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)));
};
const textureUri = (gltf, name) => {
  const material = gltf.materials.find((m) => m.name === name);
  assert.equal(material.extras.spacefaceUseScalarPbr, true, name);
  const texture = gltf.textures[material.pbrMetallicRoughness.baseColorTexture.index];
  return gltf.images[texture.extensions.KHR_texture_basisu.source].uri;
};

test('habitats and construction reuse the panel and photovoltaic surfaces without adding primitives', async () => {
  const habitats = ['habitat-pod', 'habitat-pod-derelict'].map(readPackage);
  const frame = readPackage('construction-frame'), solar = readPackage('solar-array');
  const panel = textureUri(frame, 'esk_paint_civic_bone'), cells = textureUri(solar, 'esk_solar_cell');
  for (const habitat of habitats) {
    assert.equal(textureUri(habitat, 'esk_paint_civic_bone'), panel);
    assert.equal(textureUri(habitat, 'esk_solar_cell'), cells);
    for (const material of habitat.materials.filter((m) => /^(esk_light_|esk_glass|esk_scorch)/.test(m.name))) {
      assert.equal(material.pbrMetallicRoughness.baseColorTexture, undefined, material.name);
    }
  }
  assert.deepEqual([...habitats, frame].map((gltf) => gltf.meshes.reduce((n, mesh) => n + mesh.primitives.length, 0)), [8, 7, 4]);
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  for (const name of ['habitat_pod', 'habitat_pod_derelict']) {
    const doc = await io.read(fileURLToPath(new URL(`../assets/incubator/everyday_space_kit/source/${name}.glb`, import.meta.url)));
    const dome = doc.getRoot().listNodes().find((node) => node.getName() === 'hull_domea');
    const primitive = dome.getMesh().listPrimitives()[0], position = primitive.getAttribute('POSITION'), normal = primitive.getAttribute('NORMAL');
    const p = [], n = [];
    for (let i = 0; i < position.getCount(); i++) {
      position.getElement(i, p); normal.getElement(i, n);
      const length = Math.hypot(...p);
      if (length > 1e-6) assert.ok((p[0] * n[0] + p[1] * n[1] + p[2] * n[2]) / length > 0.999, `${name} dome normal ${i}`);
    }
  }
});
