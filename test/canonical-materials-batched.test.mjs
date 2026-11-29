import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
  createCanonicalShaderWarmupGroup,
  enforceCanonicalMaterialContract,
} from '../src/render/canonicalMaterials.js';
import {
  canonicalProgramSpecimenPoolSize,
  canonicalProgramSpecimenSignature,
  mountCanonicalProgramSpecimens,
  settleCanonicalProgramSpecimens,
} from '../src/render/programCanon.js';

test('canonicalMaterials warmup group includes BatchedMesh, InstancedMesh, AlphaMask, and Opaque PBR specimens', () => {
  const group = createCanonicalShaderWarmupGroup();
  let batchedCount = 0;
  let instancedCount = 0;
  let alphaMaskCount = 0;
  let totalMeshes = 0;

  group.traverse((obj) => {
    if (!obj || !obj.material) return;
    totalMeshes += 1;
    if (obj.isBatchedMesh === true) batchedCount += 1;
    if (obj.isInstancedMesh === true) instancedCount += 1;
    if (Number(obj.material.alphaTest) > 0) alphaMaskCount += 1;
  });

  assert.ok(totalMeshes >= 14, 'covers the closed canonical shader catalog');
  assert.ok(batchedCount >= 3, 'includes BatchedMesh standard/physical/color shader variants');
  assert.ok(instancedCount >= 4, 'includes InstancedMesh opaque/alpha/unlit variants');
  assert.ok(alphaMaskCount >= 2, 'includes AlphaMask single & instanced variants');
});

test('programCanon supports BatchedMesh specimens instead of skipping them', () => {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mat = new THREE.MeshStandardMaterial({ name: 'SF_BatchedSpecimenTest', roughness: 0.5 });
  const batched = new THREE.BatchedMesh(1, 24, 36, mat);
  const gid = batched.addGeometry(geo);
  const iid = batched.addInstance(gid);
  batched.setMatrixAt(iid, new THREE.Matrix4());
  batched.setColorAt(iid, new THREE.Color(0xffffff));

  const sig = canonicalProgramSpecimenSignature(mat, batched);
  assert.ok(sig && sig.length > 0, 'BatchedMesh produces a valid canonical program signature');

  const root = new THREE.Group();
  root.add(batched);
  const before = canonicalProgramSpecimenPoolSize();
  const mount = mountCanonicalProgramSpecimens(root);
  assert.ok(mount, 'BatchedMesh mounts a pinned canonical specimen');
  assert.equal(mount.children.length, 1);
  assert.equal(mount.children[0].isBatchedMesh, true, 'specimen preserves BatchedMesh program axis');
  assert.equal(
    canonicalProgramSpecimenSignature(mount.children[0].material, mount.children[0]),
    sig,
    'BatchedMesh specimen signature matches source exactly',
  );
  assert.equal(canonicalProgramSpecimenPoolSize(), before + 1);
  settleCanonicalProgramSpecimens(root, mount);
  geo.dispose();
});

test('enforceCanonicalMaterialContract strips zero-weight optional MeshPhysicalMaterial maps', () => {
  const mat = new THREE.MeshPhysicalMaterial({
    clearcoat: 0,
    iridescence: 0,
    sheen: 0,
    anisotropy: 0,
    transmission: 0,
    clearcoatMap: new THREE.Texture(),
    iridescenceMap: new THREE.Texture(),
    sheenColorMap: new THREE.Texture(),
    anisotropyMap: new THREE.Texture(),
    transmissionMap: new THREE.Texture(),
  });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);
  const result = enforceCanonicalMaterialContract(mesh);
  assert.equal(result.normalized, 1);
  assert.equal(mat.clearcoatMap, null);
  assert.equal(mat.iridescenceMap, null);
  assert.equal(mat.sheenColorMap, null);
  assert.equal(mat.anisotropyMap, null);
  assert.equal(mat.transmissionMap, null);
  assert.ok(mat.map && mat.normalMap && mat.roughnessMap && mat.metalnessMap && mat.aoMap && mat.emissiveMap,
    'canonical 6-slot PBR maps are populated');
});
