import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createUnreadyDrawableGuard, recordMountedRootForUnreadyScan } from '../src/render/pipelineReadiness.js';

test('a newly mounted flight draw binds immediately after reveal on a serial driver', () => {
  const scene = new THREE.Scene();
  const root = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  scene.add(root);
  let draws = 0;
  const draw = () => { draws++; };
  const renderer = {
    info: { programs: [] }, properties: new WeakMap(), renderBufferDirect: draw,
    userData: {
      spacefacePendingPipelineSubjects: new Set(),
      spacefaceQueuePipelineAdmission() { assert.fail('no after-present admission'); },
    },
  };
  let revealed = false;
  const guard = createUnreadyDrawableGuard(renderer, { isRevealed: () => revealed, disarmOnSettle: true });
  guard.hide(scene);
  guard.restore();
  revealed = true;
  root.add(mesh);
  recordMountedRootForUnreadyScan(mesh);
  const layers = mesh.layers.mask;
  guard.hide(scene);
  assert.equal(renderer.renderBufferDirect, draw);
  scene.traverseVisible(object => {
    if (object.isMesh && object.layers.mask === layers) {
      renderer.renderBufferDirect(null, scene, mesh.geometry, mesh.material, mesh);
    }
  });
  guard.restore();
  assert.equal(draws, 1);
  assert.equal(mesh.parent, root);
});
