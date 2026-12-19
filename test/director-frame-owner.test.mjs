import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createRetainedRigidOpaqueBatchController } from '../src/render/rigidOpaqueBatch.js';

// root > outer > inner > [left, right]: the leaves' direct parent and the root's direct children
// are the two levels the controller's topology snapshots already watch; `outer` is not.
function hull(geometry, material) {
  const root = new THREE.Group(), outer = new THREE.Group(), inner = new THREE.Group();
  const left = new THREE.Mesh(geometry, material), right = new THREE.Mesh(geometry, material);
  right.position.x = 3;
  inner.add(left, right); outer.add(inner); root.add(outer);
  return { root, outer, inner, left, right };
}

function rig() {
  const scene = new THREE.Scene();
  const geometry = new THREE.BoxGeometry(), material = new THREE.MeshStandardMaterial();
  const a = hull(geometry, material), b = hull(geometry, material);
  scene.add(a.root, b.root);
  scene.updateMatrixWorld(true);
  const calls = { select: [], transform: [] };
  let shared = null;
  const controller = createRetainedRigidOpaqueBatchController({
    scene,
    prepare: () => ({ ready: true }),
    assumeUniqueRoots: true,
    selectSource: (source, root = null) => {
      calls.select.push(root);
      return source !== shared;
    },
    isTransformOnlySource: (source, root = null) => {
      calls.transform.push(root);
      return true;
    },
  });
  const roots = [a.root, b.root];
  const dispose = () => { controller.dispose(); geometry.dispose(); material.dispose(); };
  return { scene, a, b, roots, calls, controller, dispose, share(source) { shared = source; } };
}

test('active revalidation hands each leaf its admitted root; planning still discovers it', async () => {
  const r = rig();
  try {
    await r.controller.sync(r.roots);
    assert.equal(r.controller.getDiagnostics().status, 'active');
    assert.equal(r.a.left.layers.mask, 0, 'retained batch owns the direct draw');
    assert.ok(r.calls.select.length > 0 && r.calls.select.every((root) => root === null),
      'plan and commit keep full root discovery');
    r.calls.select.length = 0; r.calls.transform.length = 0;
    const diagnostics = r.controller.sync(r.roots);
    assert.equal(diagnostics.status, 'active');
    // One select per retained leaf, each answered with the leaf's own admitted root.
    assert.equal(r.calls.select.length, 4);
    assert.equal(r.calls.select.filter((root) => root === r.a.root).length, 2);
    assert.equal(r.calls.select.filter((root) => root === r.b.root).length, 2);
    const expectedRoots = new Set([r.a.root, r.b.root]);
    assert.ok(r.calls.transform.length >= 4 && r.calls.transform.every((root) => expectedRoots.has(root)),
      'motion safety reuses the same admitted root');
  } finally { r.dispose(); }
});

test('hiding an unwatched ancestor still hides retained instances without a rollback', async () => {
  const r = rig();
  try {
    await r.controller.sync(r.roots);
    const before = r.controller.getDiagnostics();
    assert.equal(before.visibleInstances, 4);
    r.a.outer.visible = false;
    const hidden = r.controller.sync(r.roots);
    assert.equal(hidden.status, 'active');
    assert.equal(hidden.visibleInstances, 2);
    assert.equal(hidden.rollbacks, before.rollbacks);
    r.a.outer.visible = true;
    assert.equal(r.controller.sync(r.roots).visibleInstances, 4);
  } finally { r.dispose(); }
});

test('a leaf carried out of its admitted root by an unwatched ancestor rolls the cohort back', async () => {
  const r = rig();
  try {
    await r.controller.sync(r.roots);
    const rollbacks = r.controller.getDiagnostics().rollbacks;
    // Neither the leaves' parent nor either root's direct children change.
    r.b.outer.add(r.a.inner);
    r.scene.updateMatrixWorld(true);
    const replan = r.controller.sync(r.roots);
    const after = r.controller.getDiagnostics();
    assert.equal(after.rollbacks, rollbacks + 1);
    assert.match(after.lastDetail || '', /^root-containment@/);
    assert.equal(r.a.left.layers.mask, 1, 'direct draw restored');
    assert.equal(r.b.left.layers.mask, 1, 'direct draw restored');
    await replan;
  } finally { r.dispose(); }
});

test('a leaf the caller stops selecting still takes the full rollback on revalidation', async () => {
  const r = rig();
  try {
    await r.controller.sync(r.roots);
    const rollbacks = r.controller.getDiagnostics().rollbacks;
    r.share(r.b.right);
    const replan = r.controller.sync(r.roots);
    const after = r.controller.getDiagnostics();
    assert.equal(after.rollbacks, rollbacks + 1);
    assert.equal(after.lastDetail, 'source-state:render-hook');
    assert.equal(r.b.right.layers.mask, 1);
    await replan;
    assert.equal(r.b.right.layers.mask, 1, 'the unselected leaf stays on its direct draw');
  } finally { r.dispose(); }
});

test('a departed root still retires only its own entries', async () => {
  const r = rig();
  try {
    await r.controller.sync(r.roots);
    r.calls.select.length = 0;
    const after = r.controller.sync([r.a.root]);
    assert.equal(after.status, 'active');
    assert.equal(after.instances, 2);
    assert.equal(r.b.left.layers.mask, 1);
    assert.equal(r.a.left.layers.mask, 0);
    assert.ok(r.calls.select.every((root) => root === r.a.root));
  } finally { r.dispose(); }
});
