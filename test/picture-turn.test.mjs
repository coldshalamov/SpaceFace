// Picture-turn: sightline obstruction is evaluated against moving geometry at its
// PRESENTED pose — the duck's corridor test, the camera-clearance floor retain, and
// the Foundry moving-row cutaway (real press producer poses the ram instances).
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
  cameraOccluderDiagnostics,
  createCameraOccluderState,
  updateCameraOccluders,
} from '../src/render/cameraOccluders.js';
import { cameraClearanceFloorAt } from '../src/render/cameraClearanceGuard.js';
import {
  createMovingRowSightlineCutaway,
  foundryRowBlocksSightline,
} from '../src/render/foundrySightlineCutaway.js';
import { createFoundryStartPressMotion } from '../src/render/arenaSets/foundryStartPressMotion.js';

const CAM = { x: 0, y: 110, z: 130 };
const FOCUS = { x: 0, y: 0, z: 0 };

function presentedRecord(id, type, radius, x, y, z) {
  const mesh = new THREE.Group();
  mesh.add(new THREE.Mesh(new THREE.BoxGeometry(4, 4, 4), new THREE.MeshBasicMaterial()));
  mesh.position.set(x, y, z);
  const entity = { id, type, radius, pos: { x, y, z } };
  return { entity, mesh, x, y, z, visible: true, viewCulled: false };
}

test('occluder duck evaluates a body at its presented height, not the plane', () => {
  const state = createCameraOccluderState();
  // Closest ray point to the presented centre (0,40,65) is at t=16150/29000,
  // rayY≈48.74. Presented top 70 blocks (on y=0 it read top 30 and never ducked).
  // Required dip = 70-(48.74-8) ≈ 29.26.
  const rec = presentedRecord(7, 'asteroid', 30, 0, 40, 65);
  for (let i = 0; i < 240; i++) updateCameraOccluders(state, [rec], CAM, FOCUS, 1 / 60, { playerId: 99 });
  const diag = cameraOccluderDiagnostics(state);
  assert.equal(diag.active, 1, 'the raised body ducks');
  const expectedDip = 70 - (110 - 110 * (16150 / 29000) - 8);
  assert.ok(Math.abs(diag.entries[0].dip - expectedDip) < 1e-6,
    `dip ${diag.entries[0].dip} settles at ${expectedDip}`);
  assert.equal(rec.mesh.position.y, 40 - diag.entries[0].dip,
    'duck lowers from the presented pose, not the plane');
});

test('a body presented wholly above the sightline never ducks', () => {
  const state = createCameraOccluderState();
  // Centre y=120, radius 30 at z=65: bottom 90 clears the y=55 ray outright.
  const rec = presentedRecord(8, 'asteroid', 30, 0, 120, 65);
  for (let i = 0; i < 240; i++) updateCameraOccluders(state, [rec], CAM, FOCUS, 1 / 60, { playerId: 99 });
  assert.equal(cameraOccluderDiagnostics(state).active, 0);
  assert.equal(rec.mesh.position.y, 120, 'presented pose untouched');
});

test('plane bodies keep the original duck (presented y = 0)', () => {
  const state = createCameraOccluderState();
  const rec = presentedRecord(9, 'asteroid', 40, 0, 0, 15);
  for (let i = 0; i < 240; i++) updateCameraOccluders(state, [rec], CAM, FOCUS, 1 / 60, { playerId: 99 });
  assert.ok(rec.mesh.position.y < 0, 'plane body still ducks below the plane');
  // Closest ray point to (0,0,15) is at t=27050/29000, rayY≈7.40; dip = 40-(7.40-8).
  const expectedDip = 40 - (110 - 110 * (27050 / 29000) - 8);
  assert.ok(Math.abs(rec.mesh.position.y + expectedDip) < 1e-6,
    `plane dip settles from the ray height, got ${rec.mesh.position.y}, want ${-expectedDip}`);
});

test('camera clearance floor does not retain a moved structural root under a held camera cell', () => {
  const child = new THREE.Mesh(new THREE.BoxGeometry(120, 40, 120), new THREE.MeshBasicMaterial());
  child.position.set(0, 10, 0);
  const root = new THREE.Group();
  root.add(child);
  root.userData = { kind: 'place' };
  root.updateMatrixWorld(true);
  const owner = { _meshes: new Map([[1, root]]), _meshesVersion: 1 };

  const roofed = cameraClearanceFloorAt(owner, 0, 0, 0);
  assert.ok(Number.isFinite(roofed) && roofed > 0, `camera under the root gets its roof, got ${roofed}`);
  assert.equal(cameraClearanceFloorAt(owner, 0, 0, 0), roofed, 'quiet retain still holds');

  // The geometry slides away presented-in-place while the camera cell never changes:
  // the retained floor must not survive the move.
  root.position.x = 600;
  root.updateMatrixWorld(true);
  assert.equal(cameraClearanceFloorAt(owner, 0, 0, 0), -Infinity, 'moved-away roof no longer retained');

  root.position.x = 0;
  root.updateMatrixWorld(true);
  assert.equal(cameraClearanceFloorAt(owner, 0, 0, 0), roofed, 'roof returns when the root returns');
});

test('foundry row test reads the presented row pose: raised plate blocks, dropped plate does not', () => {
  const camera = { x: 0, y: 70, z: -90 };
  const player = { x: 0, y: 0, z: 120 };
  assert.equal(foundryRowBlocksSightline([0, 33, 0, 120, 6, 80, 0], camera, player), true,
    'raised press face crosses the corridor');
  assert.equal(foundryRowBlocksSightline([0, 3, 0, 120, 6, 80, 0], camera, player), false,
    'the same face dropped to the deck clears it');
});

test('moving press ram: cut only the intersecting face, keep its bottom edge, restore at the dropped pose', () => {
  // Rows as the Foundry set builds them: face + four rim rails (unit box, scaled).
  const face = [0, 33, 0, 120, 6, 80];
  const rim = 6;
  const rails = [
    [-(120 - rim) / 2, 33, 0, rim, 6, 80],
    [(120 - rim) / 2, 33, 0, rim, 6, 80],
    [0, 33, -(80 - rim) / 2, 120 - rim * 2, 6, rim],
    [0, 33, (80 - rim) / 2, 120 - rim * 2, 6, rim],
  ];
  const ramMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), 5);
  const pose = new THREE.Object3D();
  const poseRow = (i, r) => {
    pose.position.set(r[0], r[1], r[2]);
    pose.scale.set(r[3], r[4], r[5]);
    pose.updateMatrix();
    ramMesh.setMatrixAt(i, pose.matrix);
  };
  poseRow(0, face);
  rails.forEach((r, i) => poseRow(i + 1, r));
  ramMesh.updateMatrixWorld(true);

  const lampMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), 2);
  // The real producer: poses ram instances from the crusher toy's presented clock.
  const motion = createFoundryStartPressMotion({
    ramMesh, ramIndex: 0, lampMesh, firstLampIndex: 0, openFrameIndex: 1,
  });
  const toy = { kind: 'crusher', cycle: { warningS: 2, surgeS: 3.5, calmS: 6.5 } };
  const publish = createMovingRowSightlineCutaway(ramMesh, 5);

  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 70, -90);
  camera.updateMatrixWorld(true);
  const player = new THREE.Vector3(0, 0, 120); // locked across the press

  const matrixAt = (i) => {
    const m = new THREE.Matrix4();
    ramMesh.getMatrixAt(i, m);
    return m.elements;
  };
  const yAxisLen = (el) => Math.hypot(el[4], el[5], el[6]);
  const xAxisLen = (el) => Math.hypot(el[0], el[1], el[2]);

  // Warning: open frame — rim rails only, centre open. The near-left rail never
  // intersects and stays exactly as posed; the far rail (row 4, at z=+37) crosses
  // the descending corridor and collapses to its bottom edge strip, nothing more.
  motion.update(toy, 1);
  const railPose = matrixAt(1).slice();
  publish(camera, player);
  assert.deepEqual(Array.from(matrixAt(1)), Array.from(railPose), 'non-intersecting rim rail untouched');
  assert.equal(ramMesh.userData.movingSightlineCutawayCount, 1, 'only the intersecting far rail is cut');
  const farRail = matrixAt(4);
  assert.ok(Math.abs(yAxisLen(farRail) - 1) < 1e-6 && Math.abs(xAxisLen(farRail) - 108) < 1e-6,
    'far rail keeps its edge strip at full width');

  // The last tooth of the climb: full face presented near the top of its travel crosses the
  // corridor. Only the face collapses — to a 1 WU strip at its bottom edge.
  motion.update(toy, 5.97);
  assert.equal(xAxisLen(matrixAt(1)), 0, 'producer presents the full face and puts the rim away');
  publish(camera, player);
  assert.equal(ramMesh.userData.movingSightlineCutawayCount, 1, 'intersecting face is cut');
  const strip = matrixAt(0);
  assert.ok(Math.abs(yAxisLen(strip) - 1) < 1e-6, `face collapsed to its edge strip, height ${yAxisLen(strip)}`);
  assert.ok(Math.abs(xAxisLen(strip) - 120) < 1e-6, 'strip keeps the face width (the gameplay edge)');
  assert.ok(strip[13] > 20 && strip[13] < 33, `strip rides the face bottom, y=${strip[13]}`);

  // The press drops (producer rewrites the instance): the cutaway re-reads the new
  // presented pose, sees the corridor clear, and restores the dropped pose itself.
  motion.update(toy, 2.2);
  publish(camera, player);
  assert.equal(ramMesh.userData.movingSightlineCutawayCount, 0, 'dropped face no longer blocks');
  const dropped = matrixAt(0);
  assert.ok(Math.abs(dropped[13] - 3) < 1e-6, `restored at the presented dropped pose, y=${dropped[13]}`);
  assert.ok(Math.abs(yAxisLen(dropped) - 6) < 1e-6, 'full face height restored');
});
