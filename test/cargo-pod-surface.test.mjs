import test from 'node:test';
import assert from 'node:assert/strict';
import {
  baseColorHash, primitiveCount, readRenderPackage,
} from './fixtures/render-package-surface.mjs';

test('cargo variants share their corrugated shell while retaining hazard and damage materials', () => {
  const hazmat = readRenderPackage('cargo-pod-hazmat'), breached = readRenderPackage('cargo-pod-standard-breached');
  const shell = baseColorHash(hazmat, 'esk_tank_shell');
  assert.ok(shell, 'the corrugated shell carries the shared wear map');
  assert.equal(shell, baseColorHash(hazmat, 'esk_struct_alloy'));
  const paint = baseColorHash(breached, 'esk_paint_logistics_teal');
  assert.ok(paint);
  assert.equal(paint, baseColorHash(breached, 'esk_struct_alloy'));
  // The graphics review gives mapped surfaces one shared embedded relief. The hazard band stays
  // a flat authored signal colour; the breach keeps its own dark-tinted scorch material.
  const hazard = hazmat.gltf.materials.find((material) => material.name === 'esk_hazard_volatile');
  assert.equal(hazard.pbrMetallicRoughness.baseColorTexture, undefined);
  const scorch = breached.gltf.materials.find((material) => material.name === 'esk_scorch');
  assert.ok(scorch.pbrMetallicRoughness.baseColorTexture, 'the breach keeps its scorch material');
  assert.ok(scorch.pbrMetallicRoughness.baseColorFactor[0] < 0.2, 'the scorch keeps its authored dark tint');
  // e1fcf4aaaa added the chevron hazard band, lot patch and cage lamp (+2 primitives).
  assert.deepEqual([hazmat, breached].map((pkg) => primitiveCount(pkg.gltf)), [8, 8]);
});
