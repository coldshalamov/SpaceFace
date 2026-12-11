import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createAsteroidMotionTracker } from '../src/render/asteroidMotionPresentation.js';
import { createAsteroidInstancePool, registerAsteroidBaseLeaf, submitAsteroidPose, syncAsteroidInstancePool } from '../src/render/instanceLayer/instanceLayer.js';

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
