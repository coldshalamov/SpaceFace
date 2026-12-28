import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { getLoadSession } from '../src/core/loadSession.js';
import { buildAuthoredPlaceProp } from '../src/render/partsLibrary.js';
import { entityOnLiveCamera } from '../src/render/runtime/residencyAdmissionQueries.js';
import { isOnLiveCameraView, rootOnLiveGlass } from '../src/render/cameraClearanceGuard.js';
import {
  entityVisualCullRadius, visualCameraRadius, installVisualBounds, beginVisualHandoff, visualBoundsCollectCount,
} from '../src/render/visualCullRadius.js';

function viewpoint(y = 95, pitch = 15) {
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 1, 14000);
  camera.position.set(0, y, 100);
  camera.rotation.x = pitch * Math.PI / 180;
  camera.updateMatrixWorld();
  const state = { mode: 'flight', render: { camera }, world: { frameOrigin: { x: 0, z: 0 } } };
  getLoadSession(state).paint.firstPlayableFrameAt = 1;
  const frustum = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  return { state, frustum };
}

function dressing(placeId, radius = 26) {
  return { id: 23, type: 'fx', alive: true, occupantGeneration: 1, pos: { x: 0, y: 0, z: 0 }, radius, data: { placeId } };
}

test('real Verge tips in a pitched camera survive both first admission and the unskirted exit check', () => {
  const { state, frustum } = viewpoint();
  for (const name of ['machine_pylon', 'machine_monolith']) {
    const e = dressing(name);
    assert.equal(entityOnLiveCamera(e, state), true, 'start the build even before a mesh is present');
    const root = e.mesh = buildAuthoredPlaceProp(e);
    root.updateMatrixWorld(true);
    const footprint = entityVisualCullRadius(e, root);
    assert.equal(footprint, e.radius);
    assert.equal(rootOnLiveGlass(null, frustum, e.pos, footprint), false, 'even the horizontal skirt misses the tip');
    const reach = visualCameraRadius(root, footprint);
    const vertex = new THREE.Vector3();
    let seen = 0, far = 0;
    root.traverseVisible(leaf => {
      const pos = leaf.geometry?.attributes.position;
      if (!pos) return;
      for (let i = 0; i < pos.count; i++) {
        vertex.fromBufferAttribute(pos, i).applyMatrix4(leaf.matrixWorld);
        if (frustum.containsPoint(vertex)) seen++;
        far = Math.max(far, vertex.length());
      }
    });
    assert.ok(seen > 0 && reach >= far && reach < far * 1.04, name);
    assert.equal(isOnLiveCameraView(frustum, e.pos, reach), true);
    assert.equal(rootOnLiveGlass(null, frustum, e.pos, footprint, root), true);
    assert.equal(entityOnLiveCamera(e, state), true);
    assert.equal(entityOnLiveCamera(e, viewpoint(555, 0).state), false);
  }
});

test('prebuild camera bounds cover the actual Verge family and the capped star needle', () => {
  for (const family of ['pylon', 'monolith', 'plate', 'spine', 'husk', 'vault', 'gate_ring', 'marker', 'dock_arm', 'gantry']) {
    for (const radius of [8, 26, 90]) {
      const e = dressing('machine_' + family, radius);
      const before = visualCameraRadius(null, entityVisualCullRadius(e), e);
      const root = buildAuthoredPlaceProp(e);
      const after = visualCameraRadius(root, entityVisualCullRadius(e, root), e);
      assert.ok(before >= after && before <= 1.10 * after, family + ' ' + radius);
    }
  }
});

test('vertical movement survives origin shifts and a reused camera query cannot retain the previous altitude', () => {
  const { state } = viewpoint(100, 0);
  const e = { ...dressing(null, 5), type: 'ship' };
  state.world.frameOrigin = { x: 7100, z: -3300 };
  e.pos = { x: 7100, y: 100, z: -3300 };
  assert.equal(entityOnLiveCamera(e, state), true);
  assert.equal(entityOnLiveCamera(e, state, null, { x: 7100, z: -3300 }), true);
  assert.equal(entityOnLiveCamera(e, state, null, { ...e.pos, y: 0 }), false);
  delete e.pos.y;
  assert.equal(entityOnLiveCamera(e, state), false);
});

test('chained handoffs preserve the widest and tallest candidates until the replacement is fitted', () => {
  const e = dressing(null, 1);
  const root = new THREE.Group();
  const camera = new Float64Array(1);
  const wide = new THREE.Group(), tall = new THREE.Group();
  wide.userData.packageBounds = { center: [55, 0, 0], size: [2, 2, 2] };
  tall.userData.packageBounds = { center: [0, 90, 0], size: [2, 2, 2] };
  const read = () => {
    const flat = entityVisualCullRadius(e, root, camera);
    assert.equal(visualCameraRadius(root, flat), Math.max(flat, camera[0]));
    return [flat, camera[0]];
  };
  for (let i = 0; i < 2; i++) {
    // First without a fitted body, then with the last replacement installed.
    beginVisualHandoff(root, wide, 'lod1');
    beginVisualHandoff(root, tall, 'lod2');
    const [flat, reach] = read();
    assert.ok(flat >= 56 && flat < 57 && reach >= 91);
    root.clear();
    root.add(new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2)));
    assert.ok(installVisualBounds(root, true));
    assert.deepEqual(read(), [Math.hypot(1, 1), Math.sqrt(3)]);
  }
});

test('handovers, moving parts, nonuniform scale and live cables never pay a second fit for the camera', () => {
  const e = dressing(null, 3);
  const root = new THREE.Group();
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(2, 4, 2));
  root.scale.set(1, 2, 1);
  root.add(leaf);
  assert.ok(installVisualBounds(root, true));
  const initial = visualBoundsCollectCount();
  const reach = () => visualCameraRadius(root, entityVisualCullRadius(e, root));
  const low = reach();
  assert.ok(low < 5);
  leaf.position.y = 50;
  assert.ok(reach() >= 104);
  leaf.position.y = 0;
  assert.equal(reach(), low);
  assert.equal(initial, visualBoundsCollectCount());
  const cable = new THREE.Line(new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 10, 0),
  ]));
  root.add(cable);
  cable.position.y = 105;
  assert.ok(reach() >= 230);
  root.remove(cable);
  assert.equal(reach(), low);
  const next = new THREE.Group();
  next.userData.packageBounds = { center: [0, 42, 0], size: [4, 4, 4] };
  beginVisualHandoff(root, next, 'lod1');
  assert.ok(reach() >= 88);
  root.add(next);
  assert.ok(installVisualBounds(root, true, 'lod1'));
  assert.ok(reach() >= 88);
  root.remove(next);
  assert.equal(reach(), low);
});
