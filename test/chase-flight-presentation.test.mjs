import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, PerspectiveCamera, Vector3 } from 'three';
import { applyChaseLookAt } from '../src/render/camera.js';
import { createCameraGlide, stepCameraGlide } from '../src/render/cameraGlide.js';
import { followFlightHeight } from '../src/render/racingCameraBlend.js';
import { projectHullSocket } from '../src/render/instanceLayer/poseOffsets.js';
import { createShipMicroMotionTracker } from '../src/render/shipMicroMotion.js';
import { updateShipPitchPresentation } from '../src/render/shipPitchPresentation.js';

test('a pilot pitching up and rolling right keeps the commanded attitude and both exhaust sockets', () => {
  const p = { id: 10, alive: true, isPlayer: true, type: 'ship', flags: { boosting: true },
    pos: { x: 0, y: 16, z: 0 }, vel: { x: 120, y: 18, z: 0 }, bank: .95, pitch: .42, rot: 0 };
  const state = { playerId: p.id, camera: { zoomView: 'racing' }, player: {},
    entities: new Map([[p.id, p]]), entityList: [p] };
  updateShipPitchPresentation(state, .05, 1);
  assert.equal(p.pitch, .42);
  const tracker = createShipMicroMotionTracker();
  const mesh = new Group(), hull = mesh.userData.hull = new Group();
  hull.rotation.set(p.bank, 0, p.pitch);
  tracker.updateCraftMicroMotion(p, mesh, 1, .016, { playerId: p.id, chase: true });
  assert.ok(hull.rotation.x > .89);
  assert.ok(new Vector3(1,0,0).applyQuaternion(hull.quaternion).y > .37);
  const pose = tracker.peekRecord(p.id).localPose;
  for (const z of [-4, 4]) {
    const tip = projectHullSocket({}, -8, z, 0, p, pose);
    const actual = new Vector3(-8,0,z).applyQuaternion(hull.quaternion).add(hull.position);
    assert.ok(actual.distanceTo(tip) < 1e-6);
    if (z === 4) assert.ok(tip.y < -4, 'right wing is down');
  }
  tracker.updateCraftMicroMotion(p, mesh, 1.016, .016, { playerId: p.id, chase: false });
  assert.equal(hull.rotation.order, 'XYZ');
});

test('an airborne pilot stays in frame through the dive with a level horizon and real roof clearance', () => {
  const camera = new PerspectiveCamera(60, 16/9, .1, 14000);
  const pilot = new Vector3();
  for (const y of [-45, -16, 0, 24, 45]) {
    for (const pitch of [-.54, 0, .54]) {
      pilot.y = y;
      const pose = { eyeX: -45, eyeY: 18, eyeZ: 0, lookX: 21, lookZ: 0 };
      const lookY = followFlightHeight(pose, pilot, pitch, 1, false);
      camera.position.set(-45, pose.eyeY, 0);
      applyChaseLookAt(camera, -45, pose.eyeY, 0, 21, 0, null, lookY);
      camera.updateMatrixWorld();
      const centre = pilot.clone().project(camera);
      assert.ok(Math.abs(centre.x) < .001 && centre.y > -.55 && centre.y < -.05);
      assert.ok(Math.abs(camera.matrixWorld.elements[1]) < 1e-7, 'the horizon stays level');
      const glide = createCameraGlide();
      const roof = 82;
      const scale = stepCameraGlide(glide, 1/60, 21, 0, -66, pose.eyeY - lookY, 0,
        () => roof, 14000, 1, null, pilot, lookY);
      assert.ok(lookY + (pose.eyeY - lookY) * scale >= roof - .001);
    }
  }
});

