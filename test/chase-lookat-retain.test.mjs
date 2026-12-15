/**
 * Chase lookAt retain (the shipped path): settled eye+target restores cached base
 * quat; quiet chase drift retains inside a 0.25 WU cell (#79); moving cell-cross
 * paths still match Three lookAt. Soft-GPU fps not claimed.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { applyChaseLookAt } from '../src/render/camera.js';

function freshCache() {
  return {
    eyeX: NaN, eyeY: NaN, eyeZ: NaN, targetX: NaN, targetZ: NaN, baseQuat: null,
  };
}

function quatDelta(a, b) {
  return 1 - Math.abs(a.dot(b));
}

test('settled eye+target retains after the first lookAt', () => {
  const cam = new THREE.PerspectiveCamera(50, 16 / 9, 1, 14000);
  const cache = freshCache();
  cam.position.set(10, 80, -40);
  assert.equal(applyChaseLookAt(cam, 10, 80, -40, 1, -2, cache), true);
  const first = cam.quaternion.clone();
  cam.position.set(10, 80, -40);
  assert.equal(applyChaseLookAt(cam, 10, 80, -40, 1, -2, cache), false);
  assert.ok(quatDelta(first, cam.quaternion) < 1e-12);
});

test('eye change across a retain cell forces a fresh lookAt', () => {
  const cam = new THREE.PerspectiveCamera(50, 16 / 9, 1, 14000);
  const cache = freshCache();
  cam.position.set(10, 80, -40);
  applyChaseLookAt(cam, 10, 80, -40, 1, -2, cache);
  cam.position.set(11, 80, -40);
  assert.equal(applyChaseLookAt(cam, 11, 80, -40, 1, -2, cache), true);
});

test('retain-key pos quantize holds quiet chase drift inside a 0.25 WU cell', () => {
  const cam = new THREE.PerspectiveCamera(50, 16 / 9, 1, 14000);
  const cache = freshCache();
  const base = { x: 12, y: 90, z: -50, tx: 3, tz: -2 };
  cam.position.set(base.x, base.y, base.z);
  assert.equal(
    applyChaseLookAt(cam, base.x, base.y, base.z, base.tx, base.tz, cache),
    true,
  );
  const first = cam.quaternion.clone();
  let retained = 0;
  for (let i = 1; i <= 40; i++) {
    const ex = base.x + ((i * 0.011) % 0.12);
    const ey = base.y + ((i * 0.003) % 0.12);
    const ez = base.z + ((i * 0.007) % 0.12);
    const tx = base.tx + ((i * 0.005) % 0.12);
    const tz = base.tz + ((i * 0.009) % 0.12);
    cam.position.set(ex, ey, ez);
    if (!applyChaseLookAt(cam, ex, ey, ez, tx, tz, cache)) retained += 1;
  }
  assert.equal(retained, 40);
  assert.ok(quatDelta(first, cam.quaternion) < 1e-12);
});

test('retain agrees with a no-cache always-lookAt oracle on settled and cell-crossing sequences', () => {
  // Oracle: applyChaseLookAt without a cache always runs Three lookAt on exact floats.
  // Moving frames jump whole world units so every move crosses a 0.25 WU retain cell;
  // settled frames repeat bit-identically. Both must match the oracle exactly.
  const camOracle = new THREE.PerspectiveCamera(50, 16 / 9, 1, 14000);
  const camRetain = new THREE.PerspectiveCamera(50, 16 / 9, 1, 14000);
  const cache = freshCache();
  const _rollQ = new THREE.Quaternion();
  const forward = new THREE.Vector3(0, 0, -1);

  for (let i = 0; i < 60; i++) {
    const settled = i % 4 !== 0;
    const step = Math.floor(i / 4) + 1;
    const ex = settled ? 12 : 12 + step;
    const ey = 90;
    const ez = settled ? -50 : -50 - step;
    const tx = settled ? 3 : 3 + step;
    const tz = settled ? -2 : -2 - step;
    const roll = settled ? 0 : Math.sin(i * 0.11) * 0.04;

    camOracle.position.set(ex, ey, ez);
    applyChaseLookAt(camOracle, ex, ey, ez, tx, tz, null);
    _rollQ.setFromAxisAngle(forward, roll);
    camOracle.quaternion.multiply(_rollQ);

    camRetain.position.set(ex, ey, ez);
    applyChaseLookAt(camRetain, ex, ey, ez, tx, tz, cache);
    _rollQ.setFromAxisAngle(forward, roll);
    camRetain.quaternion.multiply(_rollQ);

    assert.ok(
      quatDelta(camOracle.quaternion, camRetain.quaternion) < 1e-9,
      `quat drift at i=${i}`,
    );
  }
});
