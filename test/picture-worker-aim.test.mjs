import assert from 'node:assert/strict';
import test from 'node:test';
import { PerspectiveCamera, Vector3 } from 'three';
import { createPictureWorkerAim } from '../src/render/pictureWorkerAim.js';

test('worker aim reconstructs the drawn chase camera, including its captured world origin', () => {
  const actual = new PerspectiveCamera(55, 1.75, 0.2, 1400);
  actual.position.set(14, 130, 28);
  actual.lookAt(11, 0, -40);
  actual.rotateZ(0.1);
  actual.updateMatrixWorld(true);
  const [quatX, quatY, quatZ, quatW] = actual.quaternion.toArray();
  const picture = { presentationSequence: 18, playerId: 1, cameraFrame: { playerGeneration: 4, playerBirthTick: 0,
    eyeX: 14, eyeY: 130, eyeZ: 28, quatX, quatY, quatZ, quatW, frameOriginX: 7000, frameOriginZ: 9000,
    displayFov: 55, aspect: 1.75, displayNear: 0.2, displayFar: 1400 } };
  const aim = createPictureWorkerAim();
  assert.equal(aim.project({ x: 0, y: 0 }), null);
  assert.equal(aim.accept(picture), true);
  const ndc = new Vector3(21, 0, -54).project(actual);
  const hit = aim.project(ndc);
  assert.ok(Math.abs(hit.x - 7021) < 1e-8);
  assert.ok(Math.abs(hit.z - 8946) < 1e-8);
  const rect = { left: 32, top: 12, width: 700, height: 400 };
  const projected = {};
  assert.equal(aim.worldToScreen(hit, rect, projected), projected);
  assert.ok(Math.abs(projected.x - (32 + (ndc.x + 1) * 350)) < 1e-8);
  assert.ok(Math.abs(projected.y - (12 + (1 - ndc.y) * 200)) < 1e-8);
  assert.equal(projected.onScreen, true);
  const forward = actual.getWorldDirection(new Vector3());
  const reversePoint = actual.position.clone().addScaledVector(forward, -20);
  assert.equal(aim.worldToScreen({ x: reversePoint.x + 7000, y: reversePoint.y, z: reversePoint.z + 9000 }, rect).behind, true);
  forward.setY(0).normalize();
  const axes = { x: 0.75, y: -0.4 };
  assert.equal(aim.screenToWorldDirection(axes, axes), axes);
  assert.ok(Math.abs(axes.x - (-forward.z * 0.75 - forward.x * 0.4)) < 1e-8);
  assert.ok(Math.abs(axes.z - (forward.x * 0.75 - forward.z * 0.4)) < 1e-8);
  assert.equal(aim.accept({ ...picture, presentationSequence: 17, cameraFrame: null }), false);
  assert.equal(aim.receipt, picture);
  assert.equal(aim.accept({ ...picture, presentationSequence: 19, cameraFrame: null }), false);
  assert.equal(aim.project(ndc), null);
  assert.equal(aim.worldToScreen(hit, rect), null);
  assert.equal(aim.screenToWorldDirection(axes), null);
});
