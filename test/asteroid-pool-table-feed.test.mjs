// The instanced rock pool draws rocks where the render table says they are: the live table writer
// publishes ticks, the frame record's presented() reads them at the presented moment, and the pool
// poses each rock root from that. A rock with no live entity keeps its ordinary mesh pose.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { displayFixture } from './helpers/displaySample.mjs';
import {
  asteroidChanges, beginRenderEntityFrame, classifyRenderEntity, createRenderEntityFrame, detachRenderEntity,
} from '../src/render/renderEntityFrame.js';
import { beginFrameRecord } from '../src/render/presentedFrameRecord.js';
import { setRockHitFlash } from '../src/render/forceLanguage/plowRim.js';
import {
  createAsteroidInstancePool, disposeAsteroidInstancePool, readAsteroidTablePosition, registerAsteroidBaseLeaf, releaseAsteroidInstancesForEntity, resolveAsteroidInstanceEntityId, syncAsteroidInstancePool,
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

test('rock selection, instance submission and colour observation share only the same frame and life', () => {
  const { pool, make, camera } = setup();
  try {
    const entity = rock(5, 100, 40), root = make(entity, -999, -999);
    const origin = { x: 80, z: 20 }, scratch = new THREE.Vector3();
    root.userData.presentationOccupantGeneration = entity.occupantGeneration;
    let calls = 0;
    const presented = (id, out) => {
      calls++;
      out.x = entity.pos.x;
      out.z = entity.pos.z;
      out.rot = entity.rot;
      return out;
    };
    const position = (frame, observed = null, reader = presented) => readAsteroidTablePosition(
      pool, reader, origin, entity.id, 3, scratch, frame, observed,
    );
    assert.deepEqual(position(1).toArray(), [20, 3, 20]);
    syncAsteroidInstancePool(pool, { camera, records: [entity], recordsDirty: true, origin, presented, poseFrame: 1 });
    origin.x = 90;
    assert.deepEqual(position(1, root).toArray(), [10, 3, 20]);
    assert.equal(calls, 1, 'a rebase uses the raw sample without asking for the same pose again');
    entity.pos.x = 110;
    assert.equal(position(1).x, 20, 'a new selection always samples the producer');
    entity.pos.x = 120;
    root.userData.presentationOccupantGeneration++;
    assert.equal(position(1, root).x, 30, 'a reused root cannot inherit its previous life');
    entity.pos.x = 130;
    assert.equal(position(2, root).x, 40);
    entity.pos.x = 140;
    assert.equal(position(2, root, (id, out) => presented(id, out)).x, 50);
    assert.equal(calls, 5);
  } finally {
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

test('camera motion and a moving rock retain the finish until a hit changes it', t => {
  const { pool, make, camera } = setup();
  t.after(() => disposeAsteroidInstancePool(pool));
  const root = make(rock(1, 0, 0), 0, 0);
  const options = { camera, records: [{ id: 1, renderDirty: true }], recordsDirty: true };
  syncAsteroidInstancePool(pool, options);
  const mesh = pool.variants[0].mesh;
  let reads = 0;
  Object.defineProperty(root.userData, 'powerPlowRim', { get() { reads++; return 0; } });
  root.position.x = camera.position.x = 10;
  syncAsteroidInstancePool(pool, options);
  assert.equal(mesh.instanceMatrix.array[12], 10);
  assert.equal(reads, 0, 'a pose edit alone should not repack the colour');
  root.position.x = camera.position.x = 20;
  setRockHitFlash(root, 0.5);
  syncAsteroidInstancePool(pool, options);
  assert.equal(mesh.instanceColor.getY(0), -1.5);
  assert.equal(reads, 1, 'the appearance queue applies the hit once');
});

test('a stationary camera compacts removals and culls together before seating new and moving rocks', t => {
  const { pool, make, camera } = setup();
  t.after(() => disposeAsteroidInstancePool(pool));
  const rows = Array.from({ length: 12 }, (_, i) => {
    const entity = rock(i + 1, i + 1, 0);
    const root = make(entity, entity.id, 0);
    root.userData.powerPlowRim = entity.id / 16;
    root.visible = entity.id !== 3;
    return { id: entity.id, root, renderDirty: false };
  });
  const mesh = pool.variants[0].mesh;
  function check(records, ids) {
    const stats = syncAsteroidInstancePool(pool, { camera, records, recordsDirty: true });
    assert.equal(stats.submitted, ids.length);
    ids.forEach((id, slot) => {
      assert.equal(resolveAsteroidInstanceEntityId(pool, mesh, slot), id);
      assert.equal(mesh.instanceMatrix.array[slot * 16 + 12], rows[id - 1].root.position.x);
      assert.equal(mesh.instanceColor.getX(slot), 1 + id / 16);
    });
    assert.equal(resolveAsteroidInstanceEntityId(pool, mesh, ids.length), null);
    return stats.matrixEvaluations;
  }
  check(rows, [1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  releaseAsteroidInstancesForEntity(pool, 5);
  for (const id of [1, 2, 6, 9, 11]) rows[id - 1].root.visible = false;
  rows[2].root.visible = true;
  rows[7].root.position.x = 81;
  const changes = [3, 9, 8, 2, 11, 1, 6].map(id => ({ id, renderDirty: true }));
  assert.equal(check(changes, [4, 7, 8, 10, 12, 3]), 2, 'only a new and a moving rock need fresh poses');
  rows[1].root.visible = true;
  check([{ id: 2, renderDirty: true }], [4, 7, 8, 10, 12, 3, 2]);
  camera.position.x = 100;
  check([], [2, 3, 4, 7, 8, 10, 12]);
});

test('the frame passes sparse rock changes in roster order even after a reordered visit or release', t => {
  const { pool, make, camera } = setup();
  t.after(() => disposeAsteroidInstancePool(pool));
  const frame = createRenderEntityFrame();
  const rows = [1, 2, 3, 4, 5].map(id => {
    const entity = rock(id, id, 0);
    return { entity, root: make(entity, id, 0) };
  });
  function classify(list) {
    beginRenderEntityFrame(frame);
    for (const { entity, root } of list) classifyRenderEntity(frame, entity, root);
    return asteroidChanges(frame);
  }
  const sync = records => syncAsteroidInstancePool(pool, { camera, records, recordsDirty: true });
  assert.equal(sync(classify(rows)).submitted, 5);
  assert.equal(classify(rows).length, 0);
  rows[0].root.visible = rows[2].root.visible = false;
  const hidden = classify(rows);
  assert.deepEqual(hidden.map(r => r.id), [1, 3]);
  assert.equal(sync(hidden).submitted, 3);
  rows[0].root.visible = rows[2].root.visible = true;
  sync(classify(rows.toReversed()));
  const mesh = pool.variants[0].mesh;
  assert.deepEqual(rows.map((_, i) => resolveAsteroidInstanceEntityId(pool, mesh, i)), [2, 4, 5, 1, 3]);
  rows[2].root.position.x++;
  classify(rows);
  detachRenderEntity(frame, 3);
  assert.equal(asteroidChanges(frame).length, 0);
});
