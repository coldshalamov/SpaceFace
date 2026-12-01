// FLOOR-GRAVITY-1 — a free body's height and whole attitude reach the mesh on the same clock as
// its slide: pose table row -> presentation world -> fence pack -> mesh, interpolated.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { POSE_ROW, POSE_ROW_STRIDE, createPoseTableWriter } from '../src/core/simPoseTable.js';
import { createPresentationWorld } from '../src/render/presentationWorld.js';
import { applySnapshotPoseToMesh, createSnapshotFence, packPresentationWorldToFence } from '../src/render/snapshotFence.js';

function physicsQuat(axis, angle) {
  return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...axis).normalize(), angle);
}

test('the pose table carries a free body attitude; a planar body carries none', () => {
  assert.equal(POSE_ROW_STRIDE, 16);
  const writer = createPoseTableWriter(null, { capacity: 8 });
  const q = physicsQuat([1, 0, 1], 0.9);
  const rock = { id: 5, alive: true, occupantGeneration: 1, pos: { x: 10, y: -14, z: 20 }, vel: { x: 1, y: 0, z: 0 }, rot: 0.3,
    quat: { x: q.x, y: q.y, z: q.z, w: q.w } };
  const ship = { id: 6, alive: true, occupantGeneration: 1, pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 1 };
  const state = { tick: 1, simTime: 1 / 60, entityList: [rock, ship], entities: new Map([[5, rock], [6, ship]]), playerId: 0 };
  const journal = { getActiveGeneration: () => 1 };
  writer.write(state, journal, {});
  const buffer = writer.takeTransfer();
  assert.ok(buffer, 'a transferable table');
  const HEADER_BYTES = 16 * 4 + 18 * 8; // Int32 header + Float64 header (simPoseTable.js)
  const rows = new Float64Array(buffer, HEADER_BYTES, 2 * POSE_ROW_STRIDE);
  const rockRow = rows[POSE_ROW.ID] === 5 ? 0 : POSE_ROW_STRIDE;
  const shipRow = rockRow === 0 ? POSE_ROW_STRIDE : 0;
  assert.equal(rows[rockRow + POSE_ROW.ID], 5);
  assert.equal(rows[rockRow + POSE_ROW.Y], -14);
  assert.ok(Math.abs(rows[rockRow + POSE_ROW.QX] - q.x) < 1e-12 && Math.abs(rows[rockRow + POSE_ROW.QW] - q.w) < 1e-12);
  assert.equal(rows[shipRow + POSE_ROW.QW], 0);
});

test('a free body draws its height and whole attitude, blended between packs', () => {
  const world = createPresentationWorld();
  const fence = createSnapshotFence({ capacity: 4 });
  const q0 = physicsQuat([1, 0, 0], 0);
  const q1 = physicsQuat([1, 0, 0.5], 1.2);
  const rock = { id: 9, type: 'asteroid', alive: true, radius: 10, pos: { x: 0, y: 0, z: 0 }, rot: 0,
    quat: { x: q0.x, y: q0.y, z: q0.z, w: q0.w } };
  world.rebuildFromEntities([rock]);
  packPresentationWorldToFence(world, fence, 0, 1);
  rock.pos = { x: 6, y: -12, z: 0 };
  rock.quat = { x: q1.x, y: q1.y, z: q1.z, w: q1.w };
  world.updateFromEntities([rock]);
  packPresentationWorldToFence(world, fence, 1 / 60, 1);

  const mesh = new THREE.Group();
  assert.equal(applySnapshotPoseToMesh(mesh, fence.latestSnapshot(), 9, { x: 0, z: 0 }), true);
  assert.equal(mesh.userData.freeAttitude, true);
  assert.ok(Math.abs(mesh.position.y + 12) < 1e-4, `height ${mesh.position.y}`);
  assert.ok(Math.abs(Math.abs(mesh.quaternion.dot(q1)) - 1) < 1e-5, 'whole attitude applied');

  const half = new THREE.Group();
  assert.equal(applySnapshotPoseToMesh(half, fence.latestSnapshot(), 9, { x: 0, z: 0 }, fence.previousSnapshot(), 0.5), true);
  assert.ok(Math.abs(half.position.y + 6) < 1e-3, `height blends like x/z (${half.position.y})`);
  const mid = q0.clone().slerp(q1, 0.5);
  assert.ok(Math.abs(Math.abs(half.quaternion.dot(mid)) - 1) < 1e-3, 'attitude blends between packs');
});

test('an attitude-only turn is not skipped as an unchanged pose', () => {
  const world = createPresentationWorld();
  const fence = createSnapshotFence({ capacity: 4 });
  const q0 = physicsQuat([1, 0, 0], 0);
  const q1 = physicsQuat([1, 0, 0], 1.2);
  const rock = { id: 11, type: 'asteroid', alive: true, radius: 10, pos: { x: 0, y: -8, z: 0 }, rot: 0,
    quat: { x: q0.x, y: q0.y, z: q0.z, w: q0.w } };
  world.rebuildFromEntities([rock]);
  packPresentationWorldToFence(world, fence, 0, 1);
  const slot = world.getSlotForEntityId(11);
  world.clearDirty(slot);

  rock.quat = { x: q1.x, y: q1.y, z: q1.z, w: q1.w };
  world.updateFromEntities([rock]);

  const attitudeOffset = slot * 4;
  assert.equal(world.attitude[attitudeOffset], q1.x, 'the mirrored attitude follows the entity');
  assert.notEqual(world.dirtyMasks[slot] & 1, 0, 'the turn marks a transform update');

  packPresentationWorldToFence(world, fence, 1 / 60, 1);
  const mesh = new THREE.Group();
  assert.equal(applySnapshotPoseToMesh(mesh, fence.latestSnapshot(), 11, { x: 0, z: 0 }), true);
  assert.ok(Math.abs(Math.abs(mesh.quaternion.dot(q1)) - 1) < 1e-5,
    'a body rotating in place draws the new attitude');
});

test('a planar body keeps the yaw path and drops any tilt left from a free life', () => {
  const world = createPresentationWorld();
  const fence = createSnapshotFence({ capacity: 4 });
  const ship = { id: 3, type: 'ship', alive: true, radius: 14, pos: { x: 0, y: 0, z: 0 }, rot: 0.7 };
  world.rebuildFromEntities([ship]);
  packPresentationWorldToFence(world, fence, 0, 1);
  const mesh = new THREE.Group();
  mesh.userData.freeAttitude = true;
  mesh.rotation.x = 0.4; mesh.rotation.z = 0.2;
  assert.equal(applySnapshotPoseToMesh(mesh, fence.latestSnapshot(), 3, { x: 0, z: 0 }), true);
  assert.equal(mesh.userData.freeAttitude, false);
  assert.equal(mesh.rotation.x, 0);
  assert.equal(mesh.rotation.z, 0);
  assert.ok(Math.abs(mesh.rotation.y + 0.7) < 1e-6);
});
