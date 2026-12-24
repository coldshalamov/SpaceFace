import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, PerspectiveCamera, Vector3 } from 'three';
import { createRenderFrameMembrane } from '../src/render/frameCoordinates.js';
import { rendererCoordinates } from '../src/render/rendererCoordinates.js';

function scene() {
  const frameOrigin = { x: 256000, z: -512000 };
  const state = { world: { frameOrigin } };
  return Object.assign(Object.create(rendererCoordinates), {
    _frameMembrane: createRenderFrameMembrane().reset(state),
    _meshes: new Map(),
    _projectionViewport: { width: 800, height: 600 },
  });
}

test('global HUD points match Three projection on both sides of the camera', () => {
  const owner = scene();
  const camera = new PerspectiveCamera(60, 4 / 3, 1, 500);
  camera.position.set(2, -4, 9);
  camera.rotation.y = 0.2;
  camera.updateMatrixWorld();
  owner.cam = { obj: camera };
  for (const z of [-48, 52]) {
    const point = new Vector3(3, -7, z);
    const global = owner._frameMembrane.toGlobal(point, {});
    global.y = point.y;
    const ndc = point.project(camera);
    assert.deepEqual(owner.worldToScreen(global), {
      x: (ndc.x * 0.5 + 0.5) * 800, y: (-ndc.y * 0.5 + 0.5) * 600,
      onScreen: z < 0, behind: z > 0,
    });
  }
});

test('socket XZ tracks moving mounts and matches the full pose without decomposing', () => {
  const owner = scene();
  const hull = new Group(), muzzle = new Group();
  owner._meshes.set('ship', hull);
  hull.scale.set(2, 1, 3);
  hull.rotation.y = 0.5;
  muzzle.name = 'muzzle';
  muzzle.userData.spacefaceSocket = true;
  hull.add(muzzle);
  let decompositions = 0;
  const decompose = muzzle.matrixWorld.decompose;
  muzzle.matrixWorld.decompose = function (...args) {
    decompositions++;
    return decompose.apply(this, args);
  };
  for (const x of [5, 8]) {
    muzzle.position.set(x, 2, 6);
    const pose = owner.socketWorldPose('ship', 'muzzle');
    assert.deepEqual(owner.socketWorldPos('ship', 'muzzle'), { x: pose.x, z: pose.z });
    assert.equal(pose.x, 256000 + muzzle.matrixWorld.elements[12]);
  }
  assert.equal(decompositions, 2);
  hull.remove(muzzle);
  hull.userData.__socketCache = new Map();
  assert.equal(owner.socketWorldPos('ship', 'muzzle'), null);
});
