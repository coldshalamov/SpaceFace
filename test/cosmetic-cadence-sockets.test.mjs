import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

import { vfx } from '../src/render/vfx.js';
import { createShipMicroMotionTracker } from '../src/render/shipMicroMotion.js';

// Socket pose cache — view-owned socket world-pose memoization. Validity keys on the renderer's
// pose-write stamp (root.userData.sfPoseWriteSeq, the signal _applyPresentationPose sets on every
// application) plus the socket's own composed matrixWorld, so parked emitters pay no ancestor
// walks while a reposed hull still recomputes that same frame.

function makeCtx() {
  return {
    _socketWorldPos: new THREE.Vector3(),
    _socketWorldQuat: new THREE.Quaternion(),
    _socketWorldScale: new THREE.Vector3(),
    _socketForward: new THREE.Vector3(),
    _entityLocalXZ: { x: 0, z: 0 },
    _spawnLocalXZ: { x: 0, z: 0 },
    _frameMembrane: null,
    _vfxFrameSeq: 1,
    _socketWorldPoseCached: vfx._socketWorldPoseCached,
    _socketPoseCacheFor: vfx._socketPoseCacheFor,
    _toLocalXZ(x, z, out) { out.x = x; out.z = z; return out; },
    _writeTrailSocketPose(x, y, z, fx, fy, fz) { return { x, y, z, fx, fy, fz }; },
  };
}

function makeRig() {
  const root = new THREE.Group();
  const hull = new THREE.Group();
  const socket = new THREE.Object3D();
  socket.userData.forward = [0, 0, -1];
  hull.add(socket);
  root.add(hull);
  root.updateMatrixWorld(true);
  const view = { root };
  root.userData = { sfPoseWriteSeq: 7 };
  return { root, hull, socket, view };
}

test('a stamped socket pose is reused until the renderer pose-write seq or the composed matrix moves', () => {
  const ctx = makeCtx();
  const { root, socket, view } = makeRig();
  let walks = 0;
  const original = socket.updateWorldMatrix.bind(socket);
  socket.updateWorldMatrix = (parents, children) => { walks++; return original(parents, children); };

  const first = vfx._trailSocketPoseFromObject.call(ctx, socket, view);
  assert.equal(walks, 1, 'first read composes the world pose');
  assert.ok(first && Number.isFinite(first.x));

  const second = vfx._trailSocketPoseFromObject.call(ctx, socket, view);
  assert.equal(walks, 1, 'unchanged pose and seq reuse the memoized world pose');
  assert.deepEqual(second, first);

  root.userData.sfPoseWriteSeq = 8;
  vfx._trailSocketPoseFromObject.call(ctx, socket, view);
  assert.equal(walks, 2, 'a new pose application invalidates the entry');

  // An out-of-band transform compose (authored motion, manual hull write) also invalidates via
  // the matrix fingerprint even when the renderer never stamped a new pose.
  socket.position.x = 2;
  root.updateMatrixWorld(true);
  vfx._trailSocketPoseFromObject.call(ctx, socket, view);
  assert.equal(walks, 3, 'a composed matrix change invalidates without a new stamp');
});

test('sibling sockets on one view share a single ancestor walk per vfx pass', () => {
  const ctx = makeCtx();
  const { root, hull, socket, view } = makeRig();
  const sibling = new THREE.Object3D();
  sibling.userData.forward = [1, 0, 0];
  sibling.position.set(0.5, 0, 0.5);
  hull.add(sibling);
  root.updateMatrixWorld(true);
  root.userData.sfPoseWriteSeq = 9;

  let ancestorWalks = 0;
  const wrap = (o) => {
    const original = o.updateWorldMatrix.bind(o);
    o.updateWorldMatrix = (parents, children) => {
      if (parents) ancestorWalks++;
      return original(parents, children);
    };
  };
  wrap(socket);
  wrap(sibling);

  vfx._trailSocketPoseFromObject.call(ctx, socket, view);
  assert.equal(ancestorWalks, 1);
  vfx._trailSocketPoseFromObject.call(ctx, sibling, view);
  assert.equal(ancestorWalks, 1, 'the second socket composes only its own leaf');
});

test('a socket on another part root composes against this frame\'s pose, not last frame\'s', () => {
  // Fitted airframes hang sockets off separate part roots (partsLibrary). Reading a socket on one
  // part must not let a socket on another part reuse that part's stale matrixWorld: the drive
  // socket then sat one frame behind the hull, drawing the plume detached at speed.
  const ctx = makeCtx();
  const root = new THREE.Group();
  const nosePart = new THREE.Group();
  const drivePart = new THREE.Group();
  drivePart.position.set(-4, 0, 0);
  const noseSocket = new THREE.Object3D();
  noseSocket.userData.forward = [1, 0, 0];
  const driveSocket = new THREE.Object3D();
  driveSocket.userData.forward = [-1, 0, 0];
  driveSocket.position.set(-1, 0, 0);
  nosePart.add(noseSocket);
  drivePart.add(driveSocket);
  root.add(nosePart, drivePart);
  root.userData = { sfPoseWriteSeq: 1 };
  root.updateMatrixWorld(true);
  const view = { root };

  vfx._trailSocketPoseFromObject.call(ctx, noseSocket, view);
  assert.equal(vfx._trailSocketPoseFromObject.call(ctx, driveSocket, view).x, -5);

  // Next presented frame: the renderer moves the root (no scene matrix update before vfx runs).
  root.position.x = 11;
  root.userData.sfPoseWriteSeq = 2;
  ctx._vfxFrameSeq = 2;
  vfx._trailSocketPoseFromObject.call(ctx, noseSocket, view);
  const drive = vfx._trailSocketPoseFromObject.call(ctx, driveSocket, view);
  assert.equal(drive.x, 6, `drive socket must follow the posed hull (got ${drive.x})`);
});

test('the socket pose cache is the only path: a reread of an unchanged view does not walk again', () => {
  // The socketPoseCache kill switch was removed (one code path); there is no uncached walk any more.
  const ctx = makeCtx();
  const { socket, view } = makeRig();
  let walks = 0;
  const original = socket.updateWorldMatrix.bind(socket);
  socket.updateWorldMatrix = (parents, children) => { walks++; return original(parents, children); };
  vfx._trailSocketPoseFromObject.call(ctx, socket, view);
  vfx._trailSocketPoseFromObject.call(ctx, socket, view);
  assert.ok(walks <= 1, `cached view must not re-walk on an unchanged reread (walks=${walks})`);
});

// One world clock: every craft's ambient enrichment (breath, turret settle, drill, gimbal) moves on
// every presented frame. It used to re-run on every third frame for settled craft (10 Hz at the 30
// cap) - the "pumps like a lower frame rate" the owner saw - gated by a craftCombatHot helper.
test('settled craft micro-motion runs every presented frame: no cosmetic cadence remains', () => {
  const renderer = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const motion = readFileSync(new URL('../src/render/entityViewMotion.js', import.meta.url), 'utf8');
  assert.doesNotMatch(renderer + motion, /COSMETIC_SYNC_PERIOD|cosmeticDue|_mmDtCarry/);
  assert.match(motion, /globalShipMicroMotion\.updateCraftMicroMotion\(entity, mesh, simTime, frameDt,/);
  assert.equal('craftCombatHot' in createShipMicroMotionTracker(), false);
});
