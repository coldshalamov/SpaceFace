import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { makeCanopyMaterial } from '../src/render/assetLoader.js';
import { SHARED_MATERIAL_ROLE } from '../src/render/sharedMaterialRoles.js';
import { createGpuParticlePool } from '../src/render/vfx/gpuParticlePool.js';

test('GPU casings and rock spall join hull and rock families', () => {
  const pool = createGpuParticlePool(new THREE.Scene(), { fragments: true });
  assert.equal(
    pool.families.casing.material.userData.spacefaceSharedMaterialRole,
    SHARED_MATERIAL_ROLE.HULL,
  );
  assert.equal(
    pool.families.stone.material.userData.spacefaceSharedMaterialRole,
    SHARED_MATERIAL_ROLE.ROCK,
  );
  assert.equal(pool.families.casing.material.userData.spacefaceBatchKey, undefined);
  assert.equal(pool.families.stone.material.userData.spacefaceBatchKey, undefined);
  pool.dispose();
});

test('authored canopy joins the canopy family without a batch key', () => {
  const source = new THREE.MeshStandardMaterial({
    color: 0x114466,
    roughness: 0.12,
    metalness: 0,
    transparent: true,
  });
  const canopy = makeCanopyMaterial(source);
  assert.equal(canopy.userData.spacefaceCanopy, true);
  assert.equal(canopy.userData.spacefaceSharedMaterialRole, SHARED_MATERIAL_ROLE.CANOPY);
  assert.equal(canopy.userData.spacefaceBatchKey, undefined);
});
