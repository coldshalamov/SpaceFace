import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createRetainedRigidOpaqueBatchController } from '../src/render/rigidOpaqueBatch.js';

test('a source hidden while retained stays hidden after the rollback', async () => {
  const scene = new THREE.Scene();
  const root = new THREE.Group();
  scene.add(root);
  const parent = new THREE.Group();
  root.add(parent);
  const material = new THREE.MeshStandardMaterial({ color: 0x667788 });
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const sources = [];
  for (let i = 0; i < 3; i++) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(i * 2, 0, 0);
    parent.add(mesh);
    sources.push(mesh);
  }
  scene.updateMatrixWorld(true);
  const controller = createRetainedRigidOpaqueBatchController({
    scene,
    prepare: () => Promise.resolve(true),
  });
  await controller.request([root]);
  assert.equal(controller.getDiagnostics().instances, 3);
  assert.equal(sources[0].layers.mask, 0, 'direct draw suppressed while retained');

  // A live owner hides the leaf while it is retained (damage state, scripted removal).
  sources[0].visible = false;
  await controller.request([root]);
  assert.equal(sources[0].visible, false,
    'rollback must not resurrect a source the live owner hid');
  assert.equal(sources[0].layers.mask, 1, 'source returns to the authored direct layer');
  assert.equal(controller.getDiagnostics().instances, 2,
    'the hidden source is not re-admitted into the rebuilt batch');
});
