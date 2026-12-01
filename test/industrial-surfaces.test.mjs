import test from 'node:test';
import assert from 'node:assert/strict';
import {
  baseColorHash, baseColorImageIndex, primitivesForMaterial, readRenderPackage,
} from './fixtures/render-package-surface.mjs';

test('industrial housings use the shared panel texture without adding primitives', () => {
  const packages = [
    ['crusher-module', ['esk_paint_industrial_ochre', 'esk_armor_plate'], 9],
    ['drill-platform-cold', ['esk_paint_industrial_ochre'], 6],
  ];
  const shared = [];
  for (const [key, roles, expectedPrimitives] of packages) {
    const pkg = readRenderPackage(key);
    assert.equal(pkg.gltf.meshes.reduce((sum, mesh) => sum + mesh.primitives.length, 0), expectedPrimitives, key);
    for (const role of roles) {
      const map = baseColorHash(pkg, role);
      assert.ok(map, role);
      shared.push(map);
      const primitives = primitivesForMaterial(pkg.gltf, role);
      assert.ok(primitives.length, role);
      for (const primitive of primitives) assert.notEqual(primitive.attributes.TEXCOORD_0, undefined, role);
      assert.notEqual(baseColorImageIndex(pkg.gltf, role), null, role);
    }
  }
  assert.ok(shared.every((hash) => hash === shared[0]), 'the industrial roles share one wear map');
});

test('civic platforms use shared surfaces on mapped deck primitives', () => {
  for (const [key, roles, expectedPrimitives] of [
    ['passenger-platform', ['esk_paint_civic_bone'], 8],
    ['shuttle-dock', ['esk_paint_civic_bone', 'esk_deck_grate'], 12],
  ]) {
    const pkg = readRenderPackage(key);
    assert.equal(pkg.gltf.meshes.reduce((sum, mesh) => sum + mesh.primitives.length, 0), expectedPrimitives, key);
    assert.notEqual(pkg.gltf.materials.find((material) => material.name === 'esk_glass')?.doubleSided, true);
    for (const role of roles) {
      const map = baseColorHash(pkg, role);
      assert.ok(map, role);
      const primitives = primitivesForMaterial(pkg.gltf, role);
      assert.ok(primitives.length, role);
      for (const primitive of primitives) assert.notEqual(primitive.attributes.TEXCOORD_0, undefined, role);
    }
    assert.equal(baseColorHash(pkg, 'esk_paint_civic_bone'), baseColorHash(readRenderPackage('passenger-platform'), 'esk_paint_civic_bone'));
  }
});
