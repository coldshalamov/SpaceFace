import test from 'node:test';
import assert from 'node:assert/strict';
import { OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';
import { presentedLodWidthPx, projectedWidthPx } from '../src/render/lod.js';

const viewport = { width: 1600, height: 900 };
const owner = { lod: {}, updateLod() {} };

function checkRadius(camera, center, radius) {
  // Project an actual camera-right radius, including for steep and east-west views.
  const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
  const rim = center.clone().addScaledVector(right, radius).project(camera);
  const expected = Math.abs(rim.x - center.clone().project(camera).x) * viewport.width / 2;
  const actual = presentedLodWidthPx(owner, center, radius, camera, viewport, false, 'prop');
  assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} vs ${expected}`);
  return actual;
}

test('elevated and diving props use lens depth across steep chase pitches, yaw and zoom', () => {
  const camera = new PerspectiveCamera(60, 16 / 9, .1, 5000);
  camera.position.set(12, 350, -27);
  for (const aim of [[0, 0, -1], [1, 0, 0], [-1, -5, 0], [0, 3, 1]]) {
    camera.lookAt(camera.position.clone().add(new Vector3(...aim)));
    camera.updateMatrixWorld();
    const center = new Vector3(18, -6, -90).applyMatrix4(camera.matrixWorld);
    camera.zoom = 1;
    camera.updateProjectionMatrix();
    const normal = checkRadius(camera, center, 12);
    camera.zoom = 2;
    camera.updateProjectionMatrix();
    assert.ok(Math.abs(checkRadius(camera, center, 12) - normal * 2) < 1e-8);
  }
});

test('turning through the lens plane does not promote blind scenery', () => {
  const camera = new PerspectiveCamera(60, 16 / 9, 1, 5000);
  camera.position.set(0, 120, 0);
  camera.updateMatrixWorld();
  const width = (x, z) => projectedWidthPx({ x, y: 120, z }, 2, camera, viewport);
  assert.equal(width(0, 10), 0);
  assert.ok(width(500, -.01) < 5);
  assert.ok(width(500, 0) < 5);
  assert.equal(projectedWidthPx({ x: 0, y: 120, z: -.25 }, .1, camera, viewport), 0);
  assert.ok(width(0, -1.5) > viewport.height);
});

test('orthographic prop size stays independent of range and tracks the submitted zoom', () => {
  const camera = new OrthographicCamera(-80, 80, 45, -45, .1, 5000);
  camera.position.y = 60;
  camera.updateMatrixWorld();
  assert.equal(checkRadius(camera, new Vector3(0, 60, -5), 4), 40);
  camera.zoom = 2;
  camera.updateProjectionMatrix();
  assert.equal(checkRadius(camera, new Vector3(0, 50, -900), 4), 80);
});

test('legacy planar callers and detached previews keep radius calibration and use 3D range', () => {
  const camera = { position: { x: 0, y: 100, z: 0 }, fov: 90, zoom: 2 };
  const width = pos => projectedWidthPx(pos, 10, camera, viewport);
  assert.ok(Math.abs(width({ x: 0, z: 0 }) - 90) < 1e-8);
  assert.equal(width({ x: 0, z: 0 }), width({ x: 0, y: 0, z: 0 }));
  assert.ok(Math.abs(width({ x: 0, y: 50, z: 0 }) - 180) < 1e-8);
  assert.equal(width({ x: 0, y: NaN, z: 0 }), 0);
  const preview = new PerspectiveCamera(90, 16 / 9);
  preview.position.set(0, 100, 100);
  assert.ok(Math.abs(projectedWidthPx({ x: 0, y: 100, z: 50 }, 10, preview, viewport) - 90) < 1e-8);
});
