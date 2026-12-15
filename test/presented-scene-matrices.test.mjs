import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { updatePresentedSceneMatrices } from '../src/render/presentedSceneMatrices.js';

// A live instance carrier (the mark partsLibrary pool chunks and the pool
// carriers carry): fixed transform, instances live in its buffer, so the
// presented pass must not walk it until a moving attachment is grafted on.
function carrier(geometry, material) {
  const mesh = new THREE.InstancedMesh(geometry, material, 4);
  mesh.userData.spacefaceInstancePool = true;
  mesh.matrixAutoUpdate = false;
  mesh.count = 0;
  return mesh;
}

test('a live instance carrier updates through its buffers until a moving attachment is added', () => {
  const world = scene();
  const geo = new THREE.BoxGeometry(), material = new THREE.MeshBasicMaterial();
  const sphere = new THREE.SphereGeometry();
  const mesh = carrier(geo, material);
  const sibling = carrier(sphere, material);
  world.add(mesh, sibling);
  updatePresentedSceneMatrices(world);
  const siblingNative = sibling.updateMatrixWorld.bind(sibling);
  let siblingVisits = 0;
  sibling.updateMatrixWorld = force => { siblingVisits++; siblingNative(force); };
  const native = mesh.updateMatrixWorld.bind(mesh);
  let visits = 0;
  mesh.updateMatrixWorld = (force) => { visits++; native(force); };
  const pose = new THREE.Matrix4();
  for (let n = 1; n <= 60; n++) {
    mesh.count = 1;
    mesh.setMatrixAt(0, pose.makeTranslation(n, 0, 0));
    mesh.instanceMatrix.needsUpdate = true;
    updatePresentedSceneMatrices(world);
  }
  assert.equal(visits, 0, 'buffer-only instance writes never walk the carrier');
  mesh.getMatrixAt(0, pose);
  assert.equal(pose.elements[12], 60);

  const socket = new THREE.Object3D();
  mesh.add(socket);
  socket.position.x = 14;
  updatePresentedSceneMatrices(world);
  assert.equal(socket.matrixWorld.elements[12], 14);
  assert.equal(siblingVisits, 0, 'only the chunk with the graft is active');
  const graftedVisits = visits;
  assert.ok(graftedVisits > 0, 'the grafted chunk poses through the presented pass');

  mesh.remove(socket);
  updatePresentedSceneMatrices(world);
  socket.position.x = 99;
  updatePresentedSceneMatrices(world);
  assert.equal(socket.matrixWorld.elements[12], 14,
    'a removed graft is no longer posed by the carrier pass');

  mesh.add(socket);
  socket.position.x = 14;
  world.remove(mesh);
  const removedVisits = visits;
  updatePresentedSceneMatrices(world);
  assert.equal(visits, removedVisits, 'removing the carrier releases its graft work');
  const next = scene();
  next.add(mesh);
  updatePresentedSceneMatrices(next);
  const mounted = visits;
  socket.position.x = 29;
  updatePresentedSceneMatrices(next);
  assert.equal(socket.matrixWorld.elements[12], 29);
  updatePresentedSceneMatrices(world);
  assert.equal(visits, mounted + 1, 'only the new scene continues to pose the graft');
  sphere.dispose();
  mesh.dispose();
  sibling.dispose();
  geo.dispose();
  material.dispose();
});

function scene() {
  const root = new THREE.Scene();
  root.matrixAutoUpdate = false;
  root.matrixWorldAutoUpdate = false;
  return root;
}

test('presented matrix refresh skips culled branches and refreshes their latest pose on re-entry', () => {
  const root = scene();
  const hull = new THREE.Group();
  const plate = new THREE.Object3D();
  hull.add(plate);
  root.add(hull);
  updatePresentedSceneMatrices(root);
  let visits = 0;
  const base = plate.updateMatrixWorld.bind(plate);
  plate.updateMatrixWorld = (force) => { visits++; base(force); };
  hull.visible = false;
  hull.userData.sfHiddenFreezeQueued = true;
  hull.position.set(20, 0, 30);
  plate.position.set(4, 0, 7);
  for (let i = 0; i < 60; i++) updatePresentedSceneMatrices(root);
  assert.equal(visits, 0, 'hidden descendants should do no matrix work');
  assert.equal(hull.matrixWorldNeedsUpdate, true);
  hull.visible = true;
  updatePresentedSceneMatrices(root);
  assert.equal(visits, 1);
  assert.deepEqual(new THREE.Vector3().setFromMatrixPosition(plate.matrixWorld).toArray(), [24, 0, 37]);
});

test('hidden static instance chunks do not dirty the presentation matrix walk', () => {
  const root = scene();
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshBasicMaterial();
  const chunk = new THREE.InstancedMesh(geometry, material, 1);
  chunk.userData.spacefaceInstancePool = true;
  chunk.matrixAutoUpdate = false;
  chunk.updateMatrix();
  chunk.visible = false;
  root.add(chunk);
  chunk.matrixWorldNeedsUpdate = false;

  updatePresentedSceneMatrices(root);
  assert.equal(chunk.matrixWorldNeedsUpdate, false,
    'a dormant static identity chunk does not need a deferred re-entry compose');
  assert.deepEqual(chunk.matrixWorld.toArray(), new THREE.Matrix4().toArray());

  chunk.visible = true;
  updatePresentedSceneMatrices(root);
  assert.deepEqual(chunk.matrixWorld.toArray(), new THREE.Matrix4().toArray(),
    'the same frame that re-shows the chunk still has its correct world matrix');
  chunk.dispose();
  geometry.dispose();
  material.dispose();
});

test('a hidden frozen branch retains parent changes and child grafts before re-entry', () => {
  const root = scene();
  const hull = new THREE.Group();
  hull.matrixAutoUpdate = false;
  hull.updateMatrix();
  hull.userData.sfHiddenFrozen = true;
  hull.userData.sfMatrixFrozen = true;
  root.add(hull);
  updatePresentedSceneMatrices(root);
  hull.visible = false;
  root.matrixWorld.makeTranslation(50, 0, 70);
  root.matrixWorldNeedsUpdate = true;
  updatePresentedSceneMatrices(root);
  const plate = new THREE.Object3D();
  plate.position.set(2, 0, 3);
  plate.matrixAutoUpdate = false;
  plate.updateMatrix();
  hull.add(plate);
  hull.visible = true;
  updatePresentedSceneMatrices(root);
  assert.deepEqual(new THREE.Vector3().setFromMatrixPosition(plate.matrixWorld).toArray(), [52, 0, 73]);
});

test('unflagged hidden branches defer presentation but retain native world queries and full updates', () => {
  const root = scene();
  const helper = new THREE.Object3D();
  helper.visible = false;
  helper.position.set(3, 4, 5);
  root.add(helper);
  updatePresentedSceneMatrices(root);
  assert.deepEqual(new THREE.Vector3().setFromMatrixPosition(helper.matrixWorld).toArray(), [0, 0, 0]);
  assert.equal(helper.matrixWorldNeedsUpdate, true);
  assert.deepEqual(helper.getWorldPosition(new THREE.Vector3()).toArray(), [3, 4, 5]);
  helper.position.set(6, 7, 8);
  root.updateMatrixWorld(true);
  assert.deepEqual(new THREE.Vector3().setFromMatrixPosition(helper.matrixWorld).toArray(), [6, 7, 8]);
  helper.position.set(3, 4, 5);
  helper.visible = true;
  updatePresentedSceneMatrices(root);
  assert.deepEqual(new THREE.Vector3().setFromMatrixPosition(helper.matrixWorld).toArray(), [3, 4, 5]);
});

test('ordinary composing scenes keep full native hidden-branch updates', () => {
  const helper = new THREE.Object3D();
  helper.visible = false;
  helper.position.set(3, 4, 5);
  const ordinary = new THREE.Scene();
  ordinary.position.set(8, 9, 10);
  ordinary.add(helper);
  updatePresentedSceneMatrices(ordinary);
  assert.deepEqual(new THREE.Vector3().setFromMatrixPosition(helper.matrixWorld).toArray(), [11, 13, 15]);
});

test('visible static roots still visit newly grafted children on retail Three', () => {
  const root = scene();
  const hull = new THREE.Group();
  hull.matrixAutoUpdate = false;
  hull.userData.sfMatrixFrozen = true;
  root.add(hull);
  updatePresentedSceneMatrices(root);
  const part = new THREE.Object3D();
  part.position.set(3, 0, 5);
  hull.add(part);
  updatePresentedSceneMatrices(root);
  assert.deepEqual(new THREE.Vector3().setFromMatrixPosition(part.matrixWorld).toArray(), [3, 0, 5]);
});

test('dense hidden hulls do no descendant work while visible matrices match a full walk', () => {
  const root = scene();
  const visible = new THREE.Object3D();
  visible.position.set(1, 2, 3);
  root.add(visible);
  let visits = 0;
  for (let i = 0; i < 40; i++) {
    const hull = new THREE.Group();
    hull.visible = false;
    for (let j = 0; j < 100; j++) {
      const part = new THREE.Object3D();
      const base = part.updateMatrixWorld.bind(part);
      part.updateMatrixWorld = (force) => { visits++; base(force); };
      hull.add(part);
    }
    root.add(hull);
  }
  root.updateMatrixWorld();
  assert.equal(visits, 4000);
  const expected = visible.matrixWorld.toArray();
  visits = 0;
  updatePresentedSceneMatrices(root);
  assert.equal(visits, 0);
  assert.deepEqual(visible.matrixWorld.toArray(), expected);
});

test('hidden top-level camera light and bone transforms retain native updates', () => {
  const root = scene();
  for (const object of [new THREE.PerspectiveCamera(), new THREE.PointLight(), new THREE.Bone()]) {
    object.visible = false;
    object.position.set(4, 5, 6);
    root.add(object);
  }
  updatePresentedSceneMatrices(root);
  for (const object of root.children) {
    assert.deepEqual(new THREE.Vector3().setFromMatrixPosition(object.matrixWorld).toArray(), [4, 5, 6]);
  }
});

test('visible lights refresh hidden target paths without walking hidden sibling geometry', () => {
  const root = scene();
  const light = new THREE.DirectionalLight();
  const hidden = new THREE.Group();
  const target = new THREE.Object3D();
  const geometry = new THREE.Mesh();
  hidden.visible = false;
  hidden.position.set(10, 20, 30);
  target.position.set(1, 2, 3);
  hidden.add(target, geometry);
  light.target = target;
  root.add(light, hidden);
  let visits = 0;
  const base = geometry.updateMatrixWorld.bind(geometry);
  geometry.updateMatrixWorld = (force) => { visits++; base(force); };
  updatePresentedSceneMatrices(root);
  assert.deepEqual(new THREE.Vector3().setFromMatrixPosition(target.matrixWorld).toArray(), [11, 22, 33]);
  assert.equal(visits, 0);
  hidden.position.set(40, 50, 60);
  updatePresentedSceneMatrices(root);
  assert.deepEqual(new THREE.Vector3().setFromMatrixPosition(target.matrixWorld).toArray(), [41, 52, 63]);
  assert.equal(visits, 0);
  hidden.visible = true;
  updatePresentedSceneMatrices(root);
  assert.equal(visits, 1);
  assert.deepEqual(new THREE.Vector3().setFromMatrixPosition(geometry.matrixWorld).toArray(), [40, 50, 60]);
});
