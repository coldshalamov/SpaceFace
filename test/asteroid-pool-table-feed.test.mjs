// The instanced rock pool draws rocks where the render table says they are: the live table writer
// publishes ticks, the frame record's presented() reads them at the presented moment, and the pool
// poses each rock root from that. A rock with no live entity keeps its ordinary mesh pose.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { displayFixture } from './helpers/displaySample.mjs';
import { beginFrameRecord } from '../src/render/presentedFrameRecord.js';
import {
  createAsteroidInstancePool, disposeAsteroidInstancePool, readAsteroidTablePosition, registerAsteroidBaseLeaf, resolveAsteroidInstanceEntityId, syncAsteroidInstancePool,
} from '../src/render/instanceLayer/instanceLayer.js';

function rock(id, x, z) {
  return { id, occupantGeneration: 1, alive: true, type: 'asteroid', pos: { x, y: 0, z }, vel: { x: 0, z: 0 }, rot: 0, team: 0 };
}

function setup() {
  const scene = new THREE.Scene();
  const pool = createAsteroidInstancePool(scene);
  const geometry = new THREE.IcosahedronGeometry(1, 1);
  const material = new THREE.MeshStandardMaterial();
  const make = (entity, rx, rz) => {
    const root = new THREE.Group();
    root.position.set(rx, 0, rz);
    const leaf = new THREE.Mesh(geometry, material);
    leaf.userData.asteroidInstanceTypeId = 'ast_common_rock';
    leaf.userData.asteroidInstanceVariant = 0;
    root.userData.asteroidInstanceBody = leaf;
    root.add(leaf);
    scene.add(root);
    assert.equal(registerAsteroidBaseLeaf(pool, entity, root), true);
    return root;
  };
  const camera = new THREE.PerspectiveCamera(90, 1, 0.1, 5000);
  camera.position.set(0, 0, 900);
  camera.lookAt(0, 0, 0);
  return { pool, make, camera };
}

test('rock roots are posed from the render table at the presented moment', () => {
  const { display, publish } = displayFixture();
  const { pool, make, camera } = setup();
  try {
    const entity = rock(5, 100, 40);
    const root = make(entity, -999, -999); // a stale mesh pose the table must override
    const state = { render: {}, entities: new Map([[5, entity]]) };
    for (const tick of [10, 11]) {
      entity.pos.x = 100 + tick * 2;
      entity.rot = tick / 100;
      publish([entity], tick / 60);
    }
    beginFrameRecord(state, display.sample(10.5 / 60), display, 0, 0);
    const feed = { camera, records: [entity], recordsDirty: true, origin: { x: 100, z: 0 }, presented: state.render.frameRecord.presented };
    const stats = syncAsteroidInstancePool(pool, feed);
    assert.equal(stats.submitted, 1);
    assert.ok(Math.abs(root.position.x - 21) < 1e-9, `x between ticks 10 and 11 in frame-local units, got ${root.position.x}`);
    assert.equal(root.position.z, 40);
    assert.ok(Math.abs(root.rotation.y + 0.105) < 1e-9);
    const mesh = pool.variants[0].mesh;
    assert.ok(Math.abs(mesh.instanceMatrix.array[12] - 21) < 1e-4, 'the drawn instance sits at the table pose');
  } finally {
    display.dispose();
    disposeAsteroidInstancePool(pool);
  }
});

test('a rock presented() cannot resolve (not a live entity) keeps its mesh pose', () => {
  const { display, publish } = displayFixture();
  const { pool, make, camera } = setup();
  try {
    const known = rock(5, 100, 0);
    const unknown = rock(6, 0, 0);
    const root = make(unknown, 12, 7);
    const state = { render: {}, entities: new Map([[5, known]]) };
    publish([known], 3 / 60);
    beginFrameRecord(state, 1, display, 0, 0);
    syncAsteroidInstancePool(pool, {
      camera, records: [unknown], recordsDirty: true, origin: { x: 0, z: 0 }, presented: state.render.frameRecord.presented,
    });
    assert.equal(root.position.x, 12);
    assert.equal(root.position.z, 7);
    assert.equal(readAsteroidTablePosition(pool, state.render.frameRecord.presented, { x: 0, z: 0 }, 6, 0, new THREE.Vector3()), null,
      'no table row: the ordinary mesh pose path keeps the rock');
  } finally {
    display.dispose();
    disposeAsteroidInstancePool(pool);
  }
});

function liveTable() {
  const { display, publish } = displayFixture();
  const entity = rock(5, 100, 40);
  const state = { render: {}, entities: new Map([[5, entity]]) };
  for (const tick of [10, 11]) {
    entity.pos.x = 100 + tick * 2;
    publish([entity], tick / 60);
  }
  beginFrameRecord(state, 1, display, 0, 0);
  return { entity, state, display };
}

test('a snapshot correction is healed on the table pose, never snapped', () => {
  const { entity, state, display } = liveTable();
  const { pool, make, camera } = setup();
  try {
    const root = make(entity, 0, 0);
    const seen = [];
    // The fence's heal owns the correction offset: it receives the raw table pose and returns the drawn one.
    const blend = (id, x, z, yaw, out) => { seen.push({ id, x, z }); out.x = x - 3; out.z = z + 1; out.yaw = yaw; return out; };
    syncAsteroidInstancePool(pool, {
      camera, records: [entity], recordsDirty: true, origin: { x: 100, z: 0 },
      presented: state.render.frameRecord.presented, blend,
    });
    assert.deepEqual(seen, [{ id: 5, x: 122, z: 40 }], 'the raw table pose goes through the heal once');
    assert.equal(root.position.x, 19, 'the drawn pose is the healed one');
    assert.equal(root.position.z, 41);
  } finally {
    display.dispose();
    disposeAsteroidInstancePool(pool);
  }
});

test('a bucket that falls back to direct drawing still poses the rock root from the table', () => {
  const { entity, state, display } = liveTable();
  const { pool, make, camera } = setup();
  try {
    const root = make(entity, 0, 0);
    const feed = () => ({
      camera, records: [entity], recordsDirty: true, origin: { x: 0, z: 0 }, presented: state.render.frameRecord.presented,
    });
    syncAsteroidInstancePool(pool, feed());
    root.position.set(-5, 0, -5); // something else moved the root: the fallback must still re-pose it
    // The batch is unadmitted with nothing bridging it: the leaves draw directly this pass.
    pool.variants[0].mesh.userData.pipelinesPending = true;
    syncAsteroidInstancePool(pool, feed());
    assert.equal(root.position.x, 122, 'the direct-drawn rock sits at the table pose');
    assert.equal(root.position.z, 40);
  } finally {
    display.dispose();
    disposeAsteroidInstancePool(pool);
  }
});

test('a hidden rock wakes from the table pose, not its stale root transform', () => {
  const { entity, state, display } = liveTable();
  const { pool, make, camera } = setup();
  try {
    const root = make(entity, 90000, 90000); // stale root far outside the view
    root.visible = false;
    const presented = state.render.frameRecord.presented;
    const position = readAsteroidTablePosition(pool, presented, { x: 100, z: 0 }, 5, 0, new THREE.Vector3());
    assert.deepEqual([position.x, position.z], [22, 40], 'classification reads the table pose');
    camera.updateMatrixWorld();
    const frustum = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    assert.equal(frustum.containsPoint(root.position), false, 'the stale root is not in view');
    assert.equal(frustum.containsPoint(position), true, 'the table pose is in view');
    assert.equal(syncAsteroidInstancePool(pool, { camera, records: [entity], recordsDirty: true, origin: { x: 100, z: 0 }, presented }).submitted, 0);
    root.visible = true; // the presentation pass wakes it from the table classification
    assert.equal(syncAsteroidInstancePool(pool, { camera, records: [entity], recordsDirty: true, origin: { x: 100, z: 0 }, presented }).submitted, 1);
    assert.equal(root.position.x, 22);
  } finally {
    display.dispose();
    disposeAsteroidInstancePool(pool);
  }
});

test('a camera pan reuses static transforms and compacts picks while a towed rock moves', () => {
  const { pool, make, camera } = setup();
  try {
    const a = rock(7, -700, 0), b = rock(8, 500, 0);
    const roots = [make(a, -700, 0), make(b, 500, 0)];
    const options = { camera, recordsDirty: false, origin: { x: 0, z: 0 },
      presented: id => ({ ...(id === 7 ? a : b).pos, rot: 0 }) };
    assert.equal(syncAsteroidInstancePool(pool, options).submitted, 2);
    const mesh = pool.variants[0].mesh;
    const pick = slot => resolveAsteroidInstanceEntityId(pool, mesh, slot);
    assert.equal(pick(1), b.id);
    let updates = 0;
    for (const root of roots) {
      const update = root.updateWorldMatrix;
      root.updateWorldMatrix = function (...args) { updates++; return update.apply(this, args); };
    }
    camera.position.x += 20;
    assert.equal(syncAsteroidInstancePool(pool, options).matrixUploads, 0);
    camera.position.x = 600;
    assert.equal(syncAsteroidInstancePool(pool, options).submitted, 1);
    assert.equal(updates, 0, 'a cull change alone never recomposes a stationary subtree');
    assert.equal(pick(0), b.id);
    assert.equal(pick(1), null);
    assert.equal(mesh.instanceMatrix.array[12], 500);
    b.pos.x = 580;
    options.poseDirty = true;
    syncAsteroidInstancePool(pool, options);
    assert.equal(updates, 1, 'only the moving root refreshes');
    assert.equal(mesh.instanceMatrix.array[12], 580);
    assert.equal(pick(0), b.id);
    camera.position.x = 0;
    assert.equal(syncAsteroidInstancePool(pool, options).submitted, 2);
    assert.equal(pick(0), a.id);
    assert.equal(pick(1), b.id);
  } finally {
    disposeAsteroidInstancePool(pool);
  }
});
