// PERF-59 — static-subtree prune contract for the vendored updateMatrixWorld override.
// A node marked userData.sfMatrixFrozen (subtree fully matrixAutoUpdate === false, applied by
// src/render/staticChildMatrices.js) is skipped on clean frames; a forced descent (an ancestor
// rewrote), a pending matrixWorldNeedsUpdate (the dirty path), and grafts via add()/attach()
// all still reach it, so world-matrix output is identical to the unpatched walk.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const VENDOR_URL = new URL('../vendor/three.module.js', import.meta.url);
const SRC = readFileSync(fileURLToPath(VENDOR_URL), 'utf8');
const THREE = await import(VENDOR_URL.href);

test('vendored three overrides updateMatrixWorld with the sfMatrixFrozen prune', () => {
  assert.match(SRC, /Object3D\.prototype\.updateMatrixWorld = function \( force \)/);
  assert.match(SRC, /!force && child\.matrixWorldNeedsUpdate === false/);
  assert.match(SRC, /child\.userData\.sfMatrixFrozen === true \) continue/);
});

test('vendored add()/attach() clear sfMatrixFrozen up the ancestor chain', () => {
  assert.match(SRC, /Object3D\.prototype\.add = function/);
  assert.match(SRC, /Object3D\.prototype\.attach = function/);
  assert.match(SRC, /spacefaceUnfreezeStaticAncestors/);
});

test('affine transforms and projected products retain winding and allow aliased operands', () => {
  const parent = new THREE.Matrix4().makeRotationY(0.44).setPosition(125, 6, -71);
  const part = new THREE.Matrix4().set(-2, 1, 0, 12, 0, 3, 0, -1, 0, 0, 5, 4, 0, 0, 0, 1);
  const projection = new THREE.PerspectiveCamera(58, 16 / 9, 1, 750).projectionMatrix;
  assert.equal(part.determinant(), -30);
  assert.equal(new THREE.Matrix4().makeScale(0, 3, 1).determinant(), 0);
  for (const [left, right] of [[parent, part], [projection, parent], [part, projection]]) {
    const expected = Array.from({ length: 16 }, (_, index) => {
      let value = 0;
      for (let k = 0; k < 4; k++) {
        value += left.elements[4 * k + (index & 3)] * right.elements[(index & ~3) + k];
      }
      return value;
    });
    for (const product of [left.clone().multiply(right), right.clone().premultiply(left)]) {
      assert.ok(product.elements.every((v, i) => v === expected[i]));
      assert.ok(Math.abs(product.determinant() - left.determinant() * right.determinant()) < 1e-10);
    }
  }
});

function visitCounts(root) {
  const counts = new Map();
  root.traverse((node) => {
    counts.set(node, 0);
    const base = node.updateMatrixWorld.bind(node);
    node.updateMatrixWorld = (force) => {
      counts.set(node, counts.get(node) + 1);
      base(force);
    };
  });
  return counts;
}

function frozenLeaf(name) {
  const node = new THREE.Object3D();
  node.name = name;
  node.matrixAutoUpdate = false;
  node.updateMatrix();
  return node;
}

test('marked subtrees are skipped on clean frames but still reached under force or dirty', () => {
  const scene = new THREE.Object3D();
  scene.matrixAutoUpdate = false;
  const frozen = frozenLeaf('frozen');
  const frozenChild = frozenLeaf('frozenChild');
  frozen.add(frozenChild);
  // Marks land post-compose (freezeStaticTransformRoot order): flag the fully frozen subtree.
  frozenChild.userData.sfMatrixFrozen = true;
  frozen.userData.sfMatrixFrozen = true;
  const live = new THREE.Object3D();
  live.name = 'live';
  scene.add(frozen);
  scene.add(live);
  const counts = visitCounts(scene);

  // The freeze-time updateMatrix() leaves matrixWorldNeedsUpdate set — pass one is dirty.
  scene.updateMatrixWorld();
  assert.equal(counts.get(frozen), 1);
  scene.updateMatrixWorld();
  assert.equal(counts.get(frozen), 1, 'clean walk must not descend into a marked subtree');
  assert.equal(counts.get(frozenChild), 1);
  assert.equal(counts.get(live), 2);

  // Dirty path: updateMatrix() on a frozen node re-arms the walk for exactly one pass.
  frozen.position.set(3, 0, 4);
  frozen.updateMatrix();
  scene.updateMatrixWorld();
  assert.equal(counts.get(frozen), 2, 'needsUpdate must defeat the skip for one pass');
  assert.equal(counts.get(frozenChild), 2, 'descendants refresh under the re-armed parent');
  scene.updateMatrixWorld();
  assert.equal(counts.get(frozen), 2, 'prune resumes once the dirty flag is consumed');
  assert.equal(counts.get(frozenChild), 2);

  // Forced descent (an ancestor rewrote this frame) still reaches marked subtrees.
  scene.matrixWorldNeedsUpdate = true;
  scene.updateMatrixWorld();
  assert.equal(counts.get(frozen), 3);
  assert.equal(counts.get(frozenChild), 3);
});

test('PERF-138 transform-signature memo: unchanged nodes skip compose, world output identical', () => {
  assert.match(SRC, /sfTransformSignatureClean/);
  assert.match(SRC, /sfTransformSignatureStore/);
  assert.match(SRC, /matrixWorldNeedsUpdate \|\| !sfTransformSignatureClean/);

  const scene = new THREE.Object3D();
  scene.matrixAutoUpdate = false;
  const parent = new THREE.Object3D();
  const child = new THREE.Object3D();
  parent.add(child);
  scene.add(parent);

  // Pass one composes + stores the signature (first-seen fields are never "clean").
  scene.updateMatrixWorld();
  assert.ok(parent.sfTransformSig, 'signature stored at first compose');
  assert.equal('sfTransformSig' in parent.userData, false, 'runtime poses stay out of cloned asset data');
  let composed = 0;
  const base = parent.updateMatrix.bind(parent);
  parent.updateMatrix = () => { composed++; return base(); };

  // Pass two on an unmoved subtree: no compose, and no minted force either — the child
  // evaluates its own signature and skips too.
  scene.updateMatrixWorld();
  assert.equal(composed, 0, 'unchanged transform skips the compose');
  assert.equal(parent.matrixWorldNeedsUpdate, false, 'no flag minted on a clean frame');
  const before = child.matrixWorld.elements.slice();

  // A moved parent still recomposes and its child follows through the minted force.
  parent.position.x += 5;
  scene.updateMatrixWorld();
  assert.equal(composed, 1, 'moved node recomposes');
  const moved = child.matrixWorld.elements.slice();
  assert.notDeepEqual(moved, before, 'child world follows the moved parent');
  assert.ok(Math.abs(moved[12] - before[12] - 5) < 1e-10);

  // A manual needsUpdate re-runs compose even when the signature is unchanged —
  // the stomp semantics upstream gave direct .matrix writers are preserved.
  parent.matrixWorldNeedsUpdate = true;
  scene.updateMatrixWorld();
  assert.equal(composed, 2, 'manual needsUpdate re-runs compose');
});

test('world-space reads leave a settled hull clean and wake it on movement or graft', () => {
  const scene = new THREE.Scene();
  const hull = new THREE.Group();
  const socket = new THREE.Object3D();
  const plate = new THREE.Object3D();
  const target = new THREE.Vector3();
  scene.add(hull);
  hull.add(socket, plate);
  socket.position.set(2, 1, 3);
  scene.updateMatrixWorld();
  assert.deepEqual(socket.getWorldPosition(target).toArray(), [2, 1, 3]);
  assert.equal(hull.matrixWorldNeedsUpdate, false);
  assert.equal(socket.matrixWorldNeedsUpdate, false);

  hull.position.x = 7;
  assert.equal(socket.getWorldPosition(target).x, 9);
  scene.updateMatrixWorld();
  assert.equal(plate.matrixWorld.elements[12], 7, 'a query may not consume sibling dirt');
  const carrier = new THREE.Group();
  carrier.position.x = 30;
  scene.add(carrier);
  scene.updateMatrixWorld();
  carrier.add(hull);
  assert.equal(socket.getWorldPosition(target).x, 39);
  scene.updateMatrixWorld();
  assert.equal(plate.matrixWorld.elements[12], 37);
  hull.removeFromParent();
  hull.updateMatrixWorld();
  assert.equal(plate.matrixWorld.elements[12], 7);

  const base = socket.updateMatrix;
  socket.updateMatrix = function () {
    this.position.z += 4;
    base.call(this);
  };
  assert.equal(socket.getWorldPosition(target).z, 7, 'custom query-time writers still run');
});

test('a reparented rigid plate refreshes its whole subtree once, even with replaced asset metadata', () => {
  const scene = new THREE.Scene();
  const rig = new THREE.Group();
  const gantry = new THREE.Group();
  const plate = new THREE.Group();
  const socket = new THREE.Object3D();
  const brace = new THREE.Object3D();
  scene.add(rig, gantry);
  rig.position.x = 38;
  gantry.position.x = -14;
  plate.position.x = 2;
  brace.position.x = 1;
  plate.add(socket, brace);
  rig.add(plate);
  plate.updateMatrix();
  plate.matrixAutoUpdate = false;
  plate.sfOwnStaticWorld();
  plate.userData = { sfMatrixFrozen: true, sfStaticWorld: true };
  scene.updateMatrixWorld();
  const counts = visitCounts(scene);
  const target = new THREE.Vector3();
  assert.equal(brace.matrixWorld.elements[12], 41);
  gantry.add(plate);
  assert.equal(socket.getWorldPosition(target).x, -12);
  scene.updateMatrixWorld();
  assert.equal(brace.matrixWorld.elements[12], -11);
  scene.updateMatrixWorld();
  assert.equal(counts.get(plate), 1);
  gantry.clear();
  plate.updateMatrixWorld();
  assert.equal(brace.matrixWorld.elements[12], 3);
});

test('W140 F-A renderQuadPass keeps the render-state bookkeeping contract', () => {
  assert.match(SRC, /this\.renderQuadPass = function \( scene, camera \)/);
  // Draws each top-level drawable through the same objects.update → renderObject
  // tail the finished list takes; no projectObject/render-list assembly.
  assert.match(SRC, /function renderQuadObject\( object, scene, camera, overrideMaterial \)/);
  assert.match(SRC, /renderQuadObject\( children\[ i \], scene, camera, overrideMaterial \)/);
  // Keep the native background gate on this path as well.
  assert.match(SRC, /const renderBackground = xr\.enabled === false/);
});

test('world matrices stay identical to an unmarked walk after grafts and repose', () => {
  const build = (mark) => {
    const scene = new THREE.Object3D();
    scene.matrixAutoUpdate = false;
    const outer = new THREE.Object3D();
    outer.matrixAutoUpdate = false;
    outer.updateMatrix();
    const inner = new THREE.Object3D();
    inner.matrixAutoUpdate = false;
    inner.updateMatrix();
    outer.add(inner);
    scene.add(outer);
    if (mark) {
      inner.userData.sfMatrixFrozen = true;
      outer.userData.sfMatrixFrozen = true;
    }
    return { scene, outer, inner };
  };

  const run = ({ scene, outer, inner }) => {
    outer.position.set(10, 0, -2);
    outer.updateMatrix();
    inner.position.set(0, 5, 0);
    inner.rotation.y = Math.PI / 4;
    inner.updateMatrix();
    scene.updateMatrixWorld();
    // Second pass is clean: the marked subtree is skipped entirely while the unmarked one
    // recomputes the same values — skipped writes must equal recomputed writes.
    scene.updateMatrixWorld();
    return inner.matrixWorld.elements.slice();
  };

  assert.deepEqual(run(build(true)), run(build(false)));

  // A live node grafted under a frozen parent must keep updating — add() clears the marks.
  const parent = frozenLeaf('parent');
  parent.userData.sfMatrixFrozen = true;
  const graft = new THREE.Object3D();
  parent.add(graft);
  assert.notEqual(parent.userData.sfMatrixFrozen, true);
});

test('a copied object owns its transform cache and dropping a pivot restores the local pose', () => {
  const hull = new THREE.Group();
  hull.position.set(11, 0, 6);
  hull.scale.set(2, 3, 4);
  hull.pivot = new THREE.Vector3(1, 0, 1);
  hull.updateMatrixWorld();
  assert.equal(hull.matrixWorld.elements[12], 10);
  const copy = hull.clone();
  copy.pivot = null;
  copy.updateMatrixWorld();
  assert.equal(copy.matrixWorld.elements[12], 11);
  assert.notEqual(copy.sfTransformSig, hull.sfTransformSig);
  hull.pivot = null;
  hull.updateMatrixWorld();
  assert.equal(hull.matrixWorld.elements[12], 11);
});
