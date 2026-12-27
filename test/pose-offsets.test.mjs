import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createAsteroidMotionTracker } from '../src/render/asteroidMotionPresentation.js';
import { createProjectileMotionTracker } from '../src/render/projectileMotionPresentation.js';
import { createOrdnanceMotionTracker } from '../src/render/ordnanceMotionPresentation.js';
import { createPickupMotionTracker, pickupMotionTarget } from '../src/render/pickupMotionPresentation.js';
import { applyLocalMotionPose } from '../src/render/instanceLayer/poseOffsets.js';
import { createAsteroidInstancePool, registerAsteroidBaseLeaf, submitAsteroidPose, syncAsteroidInstancePool } from '../src/render/instanceLayer/instanceLayer.js';

test('pickup pose is sampled before submission and composes on its live child', () => {
  const root = new THREE.Group();
  const body = new THREE.Object3D();
  root.add(body);
  root.userData.gem = body;
  const tracker = createPickupMotionTracker();
  const pose = tracker.updatePickupMotion({ id: 100, pos: { x: 5, z: 5 } }, root, 2, 0.05, { pos: { x: 0, z: 0 } });
  assert.deepEqual(body.position.toArray(), [0, 0, 0]);
  assert.deepEqual(body.rotation.toArray().slice(0, 3), [0, 0, 0]);
  applyLocalMotionPose(pickupMotionTarget(root), pose);
  assert.deepEqual(body.position.toArray(), [pose.x, pose.y, pose.z]);
  assert.deepEqual(body.rotation.toArray().slice(0, 3), [pose.rx, pose.ry, pose.rz]);
  assert.deepEqual(body.scale.toArray(), [pose.sx, pose.sy, pose.sz]);
});

test('live rock submission composes the sampled pose like the former object chain', () => {
  const scene = new THREE.Scene();
  const pool = createAsteroidInstancePool(scene);
  const root = new THREE.Group();
  root.position.set(17, 0, -8);
  root.rotation.y = 0.4;
  const body = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial());
  body.scale.setScalar(12);
  body.userData.asteroidInstanceTypeId = 'ast_common_rock';
  body.userData.asteroidInstanceVariant = 0;
  root.userData.asteroidInstanceBody = body;
  root.add(body); scene.add(root);
  const entity = { id: 7, type: 'asteroid', radius: 12, data: { isBeingMined: true, oreHP: 50, oreHPMax: 100 } };
  registerAsteroidBaseLeaf(pool, entity, root);
  const tracker = createAsteroidMotionTracker();
  const pose = tracker.updateAsteroidMotion(entity, root, 1, 0.05, { instancePool: pool });
  const oldBody = new THREE.Object3D();
  oldBody.position.set(pose.x, pose.y, pose.z);
  oldBody.rotation.set(pose.rx, pose.ry, pose.rz);
  oldBody.scale.set(pose.sx, pose.sy, pose.sz);
  oldBody.updateMatrix(); root.updateMatrixWorld(true);
  const expected = new THREE.Matrix4().multiplyMatrices(root.matrixWorld, oldBody.matrix);
  submitAsteroidPose(pool, pose.body, pose);
  pool.variants[0].mesh.userData.pipelinesPending = true;
  syncAsteroidInstancePool(pool);
  scene.updateMatrixWorld(true);
  assert.equal(body.visible, true, 'the source leaf covers a pending batch');
  for (let i = 0; i < 16; i++) assert.ok(Math.abs(body.matrixWorld.elements[i] - expected.elements[i]) < 1e-9);
  pool.variants[0].mesh.userData.pipelinesPending = false;
  syncAsteroidInstancePool(pool);
  const actual = new THREE.Matrix4();
  pool.variants[0].mesh.getMatrixAt(0, actual);
  for (let i = 0; i < 16; i++) assert.ok(Math.abs(actual.elements[i] - expected.elements[i]) < 1e-6);
  const first = actual.clone();
  submitAsteroidPose(pool, tracker.updateAsteroidMotion(entity, root, 1.1, 0.05).body, pose);
  syncAsteroidInstancePool(pool);
  pool.variants[0].mesh.getMatrixAt(0, actual);
  assert.equal(actual.equals(first), false, 'a live submitted rock keeps tumbling');
  tracker.releaseEntityMesh(entity.id);
  assert.equal(body.matrixAutoUpdate, true, 'released source leaves return to their prior owner');
});

test('retiring an old entity cannot release a recycled body owned by a newer pose', () => {
  const root = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  root.add(body);
  root.userData.asteroidInstanceBody = body;
  const tracker = createAsteroidMotionTracker();
  for (const id of [1, 2]) {
    const pose = tracker.updateAsteroidMotion({ id, type: 'asteroid', radius: 5 }, root, 1, 0.05);
    submitAsteroidPose(null, pose.body, pose);
  }
  tracker.prune(new Set([2]));
  assert.equal(body.matrixAutoUpdate, false, 'the current pose retains matrix ownership');
  tracker.releaseEntityMesh(2);
  assert.equal(body.matrixAutoUpdate, true, 'the current owner releases the body');
});

test('projectile submission preserves snapshot position and yaw and releases its pose on reuse', () => {
  const mesh = new THREE.Group();
  mesh.position.set(8, 2, -3);
  mesh.rotation.set(0.2, 0.7, -0.3);
  mesh.scale.set(2, 3, 4);
  mesh.matrixAutoUpdate = false;
  const tracker = createProjectileMotionTracker();
  const entity = { id: 10, type: 'projectile', data: { kind: 'missile' }, spawnTime: 1 };
  const pose = tracker.updateProjectileMotion(entity, mesh, 1, 1 / 60);
  assert.deepEqual(mesh.rotation.toArray().slice(0, 3), [0.2, 0.7, -0.3], 'sampling does not pose the root');
  applyLocalMotionPose(mesh, pose);
  const expected = new THREE.Object3D();
  expected.position.copy(mesh.position);
  expected.rotation.set(pose.rx, 0.7, pose.rz);
  expected.scale.set(pose.sx, pose.sy, pose.sz);
  expected.updateMatrix();
  for (let i = 0; i < 16; i++) assert.ok(Math.abs(mesh.matrix.elements[i] - expected.matrix.elements[i]) < 1e-9);
  tracker.releaseMesh(mesh);
  assert.equal(mesh.userData.projPose, undefined);
  assert.deepEqual(mesh.scale.toArray(), [2, 3, 4]);
  assert.equal(mesh.rotation.x, 0.2);
  assert.equal(mesh.rotation.z, -0.3);
});

test('a guided body points into the same 3-D flight path as its motor, even with wobble disabled', () => {
  const tracker = createProjectileMotionTracker();
  const missile = { id: 77, data: { kind: 'missile' }, vel: { x: -32, y: 30, z: 24 } };
  const root = new THREE.Group();
  const yaw = -Math.atan2(24, -32);
  for (const y of [30, 15, 0, -80, -80]) {
    root.rotation.y = yaw;
    missile.vel.y = y;
    const pose = tracker.updateProjectileMotion(missile, root, 1, 1 / 60, { reducedMotion: true });
    applyLocalMotionPose(root, pose);
    const nose = new THREE.Vector3(1, 0, 0).applyQuaternion(root.quaternion);
    assert.ok(nose.distanceTo(new THREE.Vector3(-32, y, 24).normalize()) < 1e-6);
  }
  tracker.releaseMesh(root);
  assert.deepEqual(root.rotation.toArray(), [0, yaw, 0, 'XYZ']);
});

test('ordnance submission composes sampled motion without changing snapshot position or yaw', () => {
  const mesh = new THREE.Group();
  mesh.position.set(3, 1, -6);
  mesh.rotation.y = 0.8;
  mesh.scale.set(2, 3, 4);
  mesh.matrixAutoUpdate = false;
  const tracker = createOrdnanceMotionTracker();
  const entity = { id: 18, type: 'mine', radius: 6, data: { armed: true }, pos: { x: 3, z: -6 } };
  const pose = tracker.updateOrdnanceMotion(entity, mesh, 2, 0.05, { pos: { x: 5, z: -6 } });
  assert.equal(mesh.rotation.x, 0, 'sampling does not pose the root');
  applyLocalMotionPose(mesh, pose);
  const expected = new THREE.Object3D();
  expected.position.copy(mesh.position);
  expected.rotation.set(pose.rx, 0.8, pose.rz);
  expected.scale.set(pose.sx, pose.sy, pose.sz);
  expected.updateMatrix();
  for (let i = 0; i < 16; i++) assert.ok(Math.abs(mesh.matrix.elements[i] - expected.matrix.elements[i]) < 1e-9);
});
