import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { loadStaticBatchOwners } from './helpers/load-static-batch-owner.mjs';

import { prepareAuthoredVisualPipelines } from '../src/render/partsLibrary.js';

test('flight admission yields to the next present between compile and upload', async () => {
  const order = [];
  const root = { name: 'yield-root' };
  const result = await prepareAuthoredVisualPipelines(root, {
    prepareAuthoredPipelines: async (subject) => {
      order.push(`compile:${subject.name}`);
      return { compiled: true };
    },
    prepareAuthoredGpuResidency: async (subject) => {
      order.push(`upload:${subject.name}`);
      return { uploaded: true };
    },
    yieldBetweenGpuStages: true,
    yieldToNextPresent: async () => {
      order.push('yield');
    },
    isResidencyOwnerActive: () => true,
  });
  const compileIndex = order.indexOf('compile:yield-root');
  assert.ok(compileIndex >= 0);
  assert.deepEqual(order.slice(compileIndex), ['compile:yield-root', 'yield', 'upload:yield-root']);
  assert.equal(result.pipelines.compiled, true);
  assert.equal(result.gpuResidency.uploaded, true);
});

test('cancellation at the first present after a ship swap cannot dismantle the visible hull', async () => {
  const { commitAuthoredBoundary, handleAuthoredBoundaryAdmissionError } = await loadStaticBatchOwners();
  const scene = new THREE.Scene(), boundary = new THREE.Group(), fallback = new THREE.Group();
  scene.add(boundary);
  boundary.add(fallback);
  const entity = { id: 530, type: 'ship', alive: true, data: { defId: 'ship_mule' } };
  const hull = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const root = new THREE.Group();
  root.add(hull);
  root.userData.hull = hull;
  root.userData.assetId = 'ship_mule';
  let releases = 0;
  const prepared = { root, authoredParts: [], authoredSlots: {}, packagePoolReleases: [() => releases++] };
  const cancelled = new Error('upload owner retired between presents');
  let current = true;
  const options = {
    yieldBetweenGpuStages: true,
    isAdmissionBoundaryCurrent: () => current,
    async yieldToNextPresent() {
      if (root.parent !== boundary) return;
      current = false;
      throw cancelled;
    },
  };
  // Publication is synchronous, but the commit promise still owns cleanup of
  // the outgoing fallback. Its caller has not received a successful swap yet.
  await assert.rejects(commitAuthoredBoundary(boundary, fallback, entity, null, scene, options,
    active => { boundary.userData.hull = active.userData.hull; }, prepared), error => error === cancelled);
  assert.equal(boundary.userData.authoredAssetState, 'authored');
  assert.equal(fallback.parent, null);
  const fail = result => handleAuthoredBoundaryAdmissionError(boundary, entity, null, false, cancelled, result, options);
  await fail(prepared);
  assert.equal(releases, 0);
  assert.ok(root.parent === boundary && hull.parent === root);
  // A second, superseded result still needs disposal, even with a live hull here.
  const stale = new THREE.Group();
  stale.add(new THREE.Group());
  await fail({ ...prepared, root: stale });
  assert.equal(releases, 1);
  assert.equal(stale.children.length, 0);
  assert.ok(hull.parent === root);
  hull.geometry.dispose();
  hull.material.dispose();
});
