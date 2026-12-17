import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createRetainedRigidOpaqueBatchController } from '../src/render/rigidOpaqueBatch.js';
import { runAuthoredInstanceFeedTransitionProbe } from '../src/render/authoredInstancePoolProbes.js';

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

test('authored owner motion, visibility and shadow pan apply through the retained frame feed', () => {
  const result = runAuthoredInstanceFeedTransitionProbe();
  assert.equal(result.initial.count, 8);
  assert.equal(result.initial.castShadow, true);
  assert.equal(result.moved.ownersVisited, 1, 'only the moved owner is synced');
  assert.equal(result.moved.dirtyChunks, 1, 'one affected chunk is finalized');
  assert.equal(result.moved.matrixWrites, 3, 'only the moving owner rows upload');
  assert.equal(result.moved.movedSlotDelta, 4);
  assert.equal(result.moved.untouchedSurvivor, true, 'the other owner keeps its matrices');
  assert.equal(result.shadowPan.farCast, false, 'a far pan drops the chunk cast');
  assert.equal(result.shadowPan.farVisited, 0, 'the shadow pan needs no owner resync');
  assert.equal(result.shadowPan.nearCast, true, 'returning across the boundary restores the cast');
  assert.equal(result.shadowPan.nearVisited, 0);
  assert.equal(result.hidden.count, 2);
  assert.equal(result.hidden.submitted, 2);
  assert.equal(result.hidden.aSubmitted, false);
  assert.equal(result.shown.count, 5, 'the hidden owner re-enters its chunk');
  assert.equal(result.shown.aSubmitted, true);
  assert.equal(result.shown.proxiesStable, true, 're-entry keeps the same proxies');
  assert.equal(result.rebase.dx, 60);
  assert.equal(result.rebase.dz, -20);
  assert.equal(result.sunkY, -4, 'the occluder sink reaches the chunk matrix');
  assert.equal(result.restoredY, 0, 'the sink restores when the duck clears');
  assert.equal(result.signal.rimX, Math.fround(1.3));
  assert.equal(result.signal.rimResetX, 1);
  assert.equal(result.signal.damageState, 'damaged');
  assert.equal(result.signal.animatedCount, 1);
  assert.ok(result.signal.damagedVisited >= 1);
  assert.equal(result.signal.animatedVisited, 1, 'damaged owners keep syncing every frame');
  assert.equal(result.signal.settledVisited, 0, 'recovered owners leave the animated feed');
});
