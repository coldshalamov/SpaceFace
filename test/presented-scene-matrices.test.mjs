import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  disposePresentedSceneMatrices, presentedCastersDirty, updatePresentedSceneMatrices,
} from '../src/render/presentedSceneMatrices.js';
import { freezeStaticChildMatrices, freezeStaticTransformRootMarked } from '../src/render/staticChildMatrices.js';
import { syncHarbourUnderlay, updateHarbourUnderlay } from '../src/render/harbourUnderlay.js';
import { syncShadowCasterPolicy } from '../src/render/shadowCasterPolicy.js';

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

test('Helios buffer animation leaves the placed yard out of the roster until a rebase', t => {
  const world = scene();
  updatePresentedSceneMatrices(world);
  const handle = syncHarbourUnderlay(world, 'sector_helios_prime');
  t.after(() => syncHarbourUnderlay(world, null, { previous: handle }));
  const yard = handle.group;
  const traffic = handle.live;
  updatePresentedSceneMatrices(world);
  const start = traffic.matrixWorld.elements[12];
  const version = traffic.instanceMatrix.version;
  let visits = 0, reads = 0;
  const update = yard.updateMatrixWorld;
  yard.updateMatrixWorld = function (force) { visits++; update.call(this, force); };
  let visible = yard.visible;
  Object.defineProperty(yard, 'visible', {
    configurable: true, get() { reads++; return visible; }, set(value) { visible = value; },
  });
  for (let i = 0; i < 5; i++) {
    updateHarbourUnderlay(handle, i / 10 + 0.1, { x: 0, z: 0 });
    updatePresentedSceneMatrices(world);
  }
  assert.ok(traffic.instanceMatrix.version > version);
  assert.equal(reads, 0, 'the presentation loop does not even poll the placed root');
  assert.equal(visits, 0);
  yard.visible = false;
  updateHarbourUnderlay(handle, 1, { x: -4096, z: 0 });
  updatePresentedSceneMatrices(world);
  assert.equal(yard.matrixWorldNeedsUpdate, true);
  assert.equal(visits, 0);
  updateHarbourUnderlay(handle, 1.1, { x: -8192, z: 0 });
  yard.visible = true;
  updatePresentedSceneMatrices(world);
  updatePresentedSceneMatrices(world);
  assert.equal(visits, 1);
  assert.equal(traffic.matrixWorld.elements[12], start + 8192);
});

test('a placed caster outside the view follows one dirty ancestor, then a nested graft stays live', () => {
  const world = scene();
  const hull = new THREE.Group(), mount = new THREE.Group(), part = new THREE.Mesh();
  hull.add(mount);
  mount.add(part);
  hull.position.x = 120;
  world.add(hull);
  updatePresentedSceneMatrices(world);
  freezeStaticChildMatrices(hull);
  freezeStaticTransformRootMarked(hull);
  syncShadowCasterPolicy(hull, 'lod0', { allowCast: true });
  updatePresentedSceneMatrices(world);
  const camera = new THREE.OrthographicCamera(-30, 30, 30, -30, 1, 100);
  camera.position.z = 20;
  camera.updateMatrixWorld();
  const view = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  assert.equal(view.intersectsObject(part), false);
  assert.equal(part.castShadow, true);
  assert.equal(presentedCastersDirty(world), false);
  let visits = 0;
  const update = part.updateMatrixWorld;
  part.updateMatrixWorld = function (force) { visits++; update.call(this, force); };
  mount.position.x = 3;
  mount.updateMatrix();
  hull.position.x = 146;
  hull.updateMatrix();
  assert.equal(presentedCastersDirty(world), true);
  updatePresentedSceneMatrices(world);
  assert.equal(visits, 1);
  assert.equal(part.matrixWorld.elements[12], 149);
  assert.equal(presentedCastersDirty(world), false);
  mount.visible = false;
  part.position.x = 7;
  part.updateMatrix();
  updatePresentedSceneMatrices(world);
  assert.equal(part.matrixWorldNeedsUpdate, true);
  assert.equal(visits, 1);
  mount.visible = true;
  assert.equal(presentedCastersDirty(world), true);
  updatePresentedSceneMatrices(world);
  assert.equal(part.matrixWorld.elements[12], 156);
  assert.equal(visits, 2);
  const socket = new THREE.Object3D();
  mount.add(socket);
  let socketVisits = 0;
  const pose = socket.updateMatrixWorld;
  socket.updateMatrixWorld = function (force) { socketVisits++; pose.call(this, force); };
  for (let i = 1; i <= 3; i++) {
    socket.position.x = i;
    updatePresentedSceneMatrices(world);
    assert.equal(socket.matrixWorld.elements[12], 149 + i);
    assert.equal(socketVisits, i);
  }
  part.geometry.dispose();
  part.material.dispose();
});

test('removing or disposing a scene releases placement and carrier listeners', () => {
  const world = scene();
  const placed = new THREE.Group();
  freezeStaticTransformRootMarked(placed);
  const update = placed.updateMatrix;
  const mesh = carrier(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const light = new THREE.DirectionalLight();
  world.add(placed, mesh, light, light.target);
  updatePresentedSceneMatrices(world);
  world.remove(placed);
  assert.equal(placed.updateMatrix, update);
  world.add(placed);
  disposePresentedSceneMatrices(world);
  disposePresentedSceneMatrices(world);
  assert.equal(placed.updateMatrix, update);
  for (const node of [world, placed, mesh, light.target]) {
    for (const type of ['added', 'removed', 'childadded', 'childremoved', 'staticplacement']) {
      assert.equal(node._listeners?.[type]?.length || 0, 0);
    }
  }
  placed.position.x = 17;
  placed.updateMatrix();
  updatePresentedSceneMatrices(world);
  assert.equal(placed.matrixWorld.elements[12], 17);
  mesh.dispose();
  mesh.geometry.dispose();
  mesh.material.dispose();
});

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

test('hidden roots keep one pending update until a query consumes it, then resume in mount order', () => {
  const world = scene(), hull = new THREE.Group(), plate = new THREE.Mesh();
  const first = new THREE.Group(), last = new THREE.Group();
  hull.add(plate);
  world.add(first, hull, last);
  const order = [];
  for (const node of [first, hull, last]) {
    const update = node.updateMatrixWorld;
    node.updateMatrixWorld = function (force) { order.push(node); update.call(this, force); };
  }
  let dirty = false, writes = 0, classReads = 0;
  Object.defineProperty(hull, 'matrixWorldNeedsUpdate', {
    get() { return dirty; },
    set(value) { dirty = value; if (value) writes++; },
  });
  Object.defineProperty(hull, 'isCamera', { get() { classReads++; return false; } });
  hull.visible = false;
  updatePresentedSceneMatrices(world);
  const mountReads = classReads;
  for (let i = 0; i < 20; i++) updatePresentedSceneMatrices(world);
  assert.equal(writes, 1);
  assert.equal(classReads, mountReads);
  assert.equal(order.includes(hull), false);

  hull.updateMatrixWorld(true);
  assert.equal(dirty, false);
  const beforeHide = writes;
  hull.position.x = 14;
  plate.position.z = 8;
  updatePresentedSceneMatrices(world);
  updatePresentedSceneMatrices(world);
  assert.equal(writes, beforeHide + 1);
  order.length = 0;
  hull.visible = true;
  updatePresentedSceneMatrices(world);
  assert.deepEqual(order, [first, hull, last]);
  assert.deepEqual(new THREE.Vector3().setFromMatrixPosition(plate.matrixWorld).toArray(), [14, 0, 8]);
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
