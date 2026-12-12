import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { applyAuthoredMaterialProfile } from '../src/render/authoredMaterialProfiles.js';
import { applyIndustrialMaterialFamilies } from '../src/render/industrialMaterialFamilies.js';
import { enforceCanonicalMaterialContract } from '../src/render/canonicalMaterials.js';

test('industrial paint and tooling change the grain within one physical shader, rejected surfaces release the finish', () => {
  const paint = new THREE.MeshStandardMaterial({ name: 'Material_Hull', map: new THREE.Texture() });
  const tool = new THREE.MeshStandardMaterial({ name: 'Material_BrushedMetal', map: new THREE.Texture() });
  const root = new THREE.Mesh(new THREE.BoxGeometry(), [paint, tool]);
  for (const m of [paint, tool]) assert.ok(applyAuthoredMaterialProfile(m, null, { assetId: 'kestrel' }));
  applyIndustrialMaterialFamilies(root, 'kestrel');
  enforceCanonicalMaterialContract(root);
  const programs = [paint, tool].map(m => {
    const source = { ...THREE.ShaderLib.standard, uniforms: {} };
    m.onBeforeCompile(source, {});
    return source;
  });
  assert.equal(paint.customProgramCacheKey(), tool.customProgramCacheKey());
  assert.equal(programs[0].fragmentShader, programs[1].fragmentShader);
  const [coating, steel] = programs.map(s => s.uniforms.sfBreakGrain.value);
  assert.ok(steel[1] / steel[0] > coating[1] / coating[0] && steel[2] > coating[2]);
  const base = tool.userData.sfIndustrialBase.roughness;
  tool.userData.spacefaceProgramCanonExempt = true;
  enforceCanonicalMaterialContract(root);
  assert.equal(tool.roughness, base);
  assert.equal(tool.userData.sfIndustrialFamily, undefined);
  assert.equal(programs[1].uniforms.sfBreakGrain.value[2], 0);
  root.geometry.dispose();
  paint.dispose(); tool.dispose();
});
