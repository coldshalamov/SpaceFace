import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { baseColorHash, primitiveCount, readRenderPackage } from './fixtures/render-package-surface.mjs';

test('habitats and construction reuse the panel and photovoltaic surfaces without adding primitives', async () => {
  const habitats = ['habitat-pod', 'habitat-pod-derelict'].map(readRenderPackage);
  const frame = readRenderPackage('construction-frame'), solar = readRenderPackage('solar-array');
  const panel = baseColorHash(frame, 'esk_paint_civic_bone'), cells = baseColorHash(solar, 'esk_solar_cell');
  assert.ok(panel);
  assert.ok(cells);
  for (const habitat of habitats) {
    assert.equal(baseColorHash(habitat, 'esk_paint_civic_bone'), panel);
    assert.equal(baseColorHash(habitat, 'esk_solar_cell'), cells);
    for (const material of habitat.gltf.materials.filter((entry) => /^(esk_light_|esk_glass)/.test(entry.name))) {
      assert.equal(material.pbrMetallicRoughness.baseColorTexture, undefined, material.name);
    }
    // The review gives the derelict scorch the shared relief; its dark authored tint is what keeps
    // it reading as damage rather than a paint colour.
    const scorch = habitat.gltf.materials.find((entry) => entry.name === 'esk_scorch');
    if (scorch) assert.ok(scorch.pbrMetallicRoughness.baseColorFactor[0] < 0.2, habitat.key);
  }
  assert.deepEqual([...habitats, frame].map((pkg) => primitiveCount(pkg.gltf)), [9, 8, 4]);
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
