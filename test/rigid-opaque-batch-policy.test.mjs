import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
  canBatchRenderPackageOwner,
  isRigidOpaqueBatchableSurface,
  rigidOpaqueMaterialProgramKey,
} from '../src/render/rigidOpaqueBatchPolicy.js';
import { installIllustratedSurface } from '../src/render/illustratedSurface.js';

function mesh(overrides = {}, tags = {}) {
  const geometry = overrides.geometry || new THREE.BoxGeometry(1, 1, 1);
  const material = overrides.material || new THREE.MeshStandardMaterial({ color: 0x808080 });
  const object = new THREE.Mesh(geometry, material);
  object.userData.spacefaceTags = tags;
  Object.assign(object, overrides);
  return object;
}

test('ships stations and places may enter the rigid opaque package pool', () => {
  assert.equal(canBatchRenderPackageOwner('ship'), true);
  assert.equal(canBatchRenderPackageOwner('station'), true);
  assert.equal(canBatchRenderPackageOwner('place'), true);
  assert.equal(canBatchRenderPackageOwner('asteroid'), false);
  assert.equal(canBatchRenderPackageOwner('fx'), false);
});

test('rigid opaque hulls batch; canopies plumes and damage stay out', () => {
  const hull = mesh();
  assert.equal(isRigidOpaqueBatchableSurface(hull, {}), true);

  const canopy = mesh({
    material: new THREE.MeshPhysicalMaterial({ transparent: true, opacity: 0.4, transmission: 0.8 }),
  }, { canopy: true });
  assert.equal(isRigidOpaqueBatchableSurface(canopy, { canopy: true }), false);

  const plume = mesh({
    material: new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending }),
  }, { plume: true });
  assert.equal(isRigidOpaqueBatchableSurface(plume, { plume: true }), false);

  const damaged = mesh({}, { damageRole: 'scorch' });
  assert.equal(isRigidOpaqueBatchableSurface(damaged, { damageRole: 'scorch' }), false);
});

test('custom shader materials stay direct without a proven batching transform ABI', () => {
  for (const Material of [THREE.ShaderMaterial, THREE.RawShaderMaterial]) {
    // The live station depth prepass uses this position-only transform. BatchedMesh
    // does not inject instance transforms into arbitrary ShaderMaterial source.
    const material = new Material({ vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'void main() { gl_FragColor = vec4(0.0); }', colorWrite: false });
    const source = mesh({ material });
    assert.equal(isRigidOpaqueBatchableSurface(source), false);
    assert.equal(rigidOpaqueMaterialProgramKey(material), null);
    source.geometry.dispose(); material.dispose();
  }
});

test('transform-only qualification never overrides independent animation or protected surfaces', () => {
  const options = { isTransformOnlySource: () => true };
  for (const tags of [{ damageRole: 'sensor' }, { canopy: true }, { navLight: true },
    { plume: true }, { decal: true }, { fan: true }, { turret: true }, { drive: 'core' },
    { drive: 'fan' }, { drive: 'plume' }, { animated: true }]) {
    const source = mesh({}, { motionGroup: true, ...tags });
    assert.equal(isRigidOpaqueBatchableSurface(source, source.userData.spacefaceTags, options), false);
    source.geometry.dispose(); source.material.dispose();
  }
  for (const marker of ['animated', 'fan', 'turret']) {
    const pivot = new THREE.Group(), source = mesh({}, { motionGroup: true });
    pivot.userData.spacefaceTags = { motionGroup: true, [marker]: true }; pivot.add(source);
    pivot.updateMatrixWorld(true);
    assert.equal(isRigidOpaqueBatchableSurface(source, source.userData.spacefaceTags, options), false);
    source.geometry.dispose(); source.material.dispose();
  }
  const engine = new THREE.Group(), fan = new THREE.Group(), source = mesh({}, { motionGroup: true });
  engine.userData.fan = fan; engine.add(fan); fan.add(source); engine.updateMatrixWorld(true);
  assert.equal(isRigidOpaqueBatchableSurface(source, source.userData.spacefaceTags, options), false);
  assert.equal(isRigidOpaqueBatchableSurface(source, source.userData.spacefaceTags,
    { isTransformOnlySource: () => { throw new Error('retired owner'); } }), false);
  source.geometry.dispose(); source.material.dispose();
});

test('only a handback-aware planner admits an exact isolated illustrated rim hook', () => {
  const material = new THREE.MeshStandardMaterial();
  installIllustratedSurface(material);
  const source = mesh({ material });
  const options = { plowRimHandback: true };
  assert.equal(isRigidOpaqueBatchableSurface(source), false, 'ordinary static merges have no handback owner');
  assert.equal(isRigidOpaqueBatchableSurface(source, {}, options), true);
  source.userData.powerPlowRim = 0.3;
  assert.equal(isRigidOpaqueBatchableSurface(source, {}, options), false, 'a marked mesh draws directly');

  const custom = new THREE.MeshStandardMaterial();
  custom.onBeforeRender = () => {};
  installIllustratedSurface(custom);
  assert.equal(rigidOpaqueMaterialProgramKey(custom, true), null, 'a real illustrated hook still wraps custom work');
  const copied = material.clone();
  copied.onBeforeCompile = material.onBeforeCompile;
  copied.onBeforeRender = () => {};
  assert.equal(rigidOpaqueMaterialProgramKey(copied, true), null, 'copied material stamps cannot attest a different callback');
  source.geometry.dispose();
  for (const value of [material, custom, copied]) value.dispose();
});
