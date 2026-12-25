import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createWorldObjectPicker } from '../src/render/worldObjectPicking.js';
import {
  createAsteroidInstancePool,
  readAsteroidDraw,
  readAsteroidTablePosition,
  registerAsteroidBaseLeaf,
  releaseAsteroidInstancesForEntity,
  resolveAsteroidInstanceEntityId,
  syncAsteroidInstancePool,
  translateAsteroidInstancePool,
} from '../src/render/instanceLayer/instanceLayer.js';
import { setRockHitFlash } from '../src/render/forceLanguage/plowRim.js';

function fixture(root = new THREE.Group()) {
  const camera = new THREE.OrthographicCamera(-100, 100, 80, -80, 0.1, 1000);
  camera.position.set(0, 200, 0);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const scene = new THREE.Scene();
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(8, 8, 8), new THREE.MeshBasicMaterial());
  root.add(leaf);
  scene.add(root);
  scene.updateMatrixWorld(true);
  const entity = { id: 1, type: 'ship', alive: true, radius: 1, data: {} };
  const state = { entities: new Map([[1, entity]]), entityList: [entity], render: { scene } };
  let clockMs = 1000;
  const picker = createWorldObjectPicker({
    state,
    now: () => clockMs,
    getCamera: () => camera,
    getMeshes: () => new Map([[1, root]]),
    getViewport: () => ({ width: 1000, height: 800 }),
  });
  let traversals = 0;
  const traverse = root.traverse;
  root.traverse = function (visit) { traversals += 1; return traverse.call(this, visit); };
  function pickLeaf() {
    scene.updateMatrixWorld(true);
    const point = leaf.getWorldPosition(new THREE.Vector3()).project(camera);
    return picker.pick((point.x + 1) * 500, (1 - point.y) * 400);
  }
  return { scene, root, leaf, picker, pickLeaf, traversals: () => traversals, advance: (ms) => { clockMs += ms; } };
}

test('moving a rigid ship reuses local bounds while picking its current surface', () => {
  const h = fixture();
  assert.equal(h.pickLeaf()?.leaf, h.leaf);
  for (let i = 1; i <= 12; i += 1) {
    h.root.position.set(i * 3, 0, i);
    h.root.rotation.y = i * 0.15;
    h.root.scale.set(1 + i * 0.02, 1, 1);
    assert.equal(h.pickLeaf()?.leaf, h.leaf, 'root pose changes must still update the ray hit');
  }
  assert.equal(h.traversals(), 1,
    'rigid root motion must not remeasure every leaf on every cursor frame');
  assert.equal(h.picker.pick(500, 400), null, 'the old screen point must not ghost-pick');
});

// The rule since 2026-11-22: a hull's node list and reach are re-verified when the cursor ray
// reaches its envelope, and otherwise at least every half second, not on every pick of every hull.
test('animated child motion refreshes the reachable envelope within half a second', () => {
  const h = fixture();
  assert.equal(h.pickLeaf()?.leaf, h.leaf);
  h.leaf.position.x = 70;
  h.advance(500);
  assert.equal(h.pickLeaf()?.leaf, h.leaf,
    'an animated limb outside the original radius is pickable once the envelope is re-verified');
  assert.equal(h.traversals(), 2, 'a child pose change still requires a local-envelope rebuild');
});

test('same-count body replacement refreshes the pick leaves', () => {
  const h = fixture();
  assert.equal(h.pickLeaf()?.leaf, h.leaf);
  const replacement = new THREE.Mesh(new THREE.BoxGeometry(8, 8, 8), new THREE.MeshBasicMaterial());
  replacement.position.x = 60;
  h.root.remove(h.leaf);
  h.root.add(replacement);
  h.scene.updateMatrixWorld(true);
  h.advance(500);
  assert.equal(h.picker.pick(800, 400)?.leaf, replacement);
  assert.equal(h.picker.pick(500, 400), null, 'removed body leaves must not retain cursor hits');
  assert.equal(h.traversals(), 2);
});

test('pooled rock picking follows the published instance through move, compaction and rebase', () => {
  const scene = new THREE.Scene();
  const pool = createAsteroidInstancePool(scene);
  const geometry = new THREE.IcosahedronGeometry(1, 1);
  const material = new THREE.MeshStandardMaterial();
  const camera = new THREE.OrthographicCamera(-100, 100, 80, -80, 0.1, 1000);
  camera.position.set(0, 200, 0);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();
  const viewport = { width: 1000, height: 800 };
  const entities = new Map();
  const meshes = new Map();
  const poses = new Map();
  const rocks = [];
  const make = (id, x, z) => {
    const root = new THREE.Group();
    root.position.set(x, 0, z);
    const leaf = new THREE.Mesh(geometry, material);
    leaf.scale.setScalar(6);
    leaf.userData.asteroidInstanceTypeId = 'ast_common_rock';
    leaf.userData.asteroidInstanceVariant = 0;
    root.userData.asteroidInstanceBody = leaf;
    root.add(leaf);
    scene.add(root);
    const pose = { x, z };
    poses.set(id, pose);
    const entity = { id, occupantGeneration: 1, alive: true, type: 'asteroid', radius: 6, pos: pose, rot: 0 };
    entities.set(id, entity);
    meshes.set(id, root);
    assert.equal(registerAsteroidBaseLeaf(pool, entity, root), true);
    const rock = { id, root, leaf, entity, pose };
    rocks.push(rock);
    return rock;
  };
  const rock1 = make(1, -30, 0);
  const rock2 = make(2, 0, 0);
  const rock3 = make(3, 30, 0);
  const state = {
    entities,
    entityList: [...entities.values()],
    render: { scene, meshes },
    world: { frameOrigin: { x: 0, z: 0 } },
  };
  const picker = createWorldObjectPicker({
    state,
    getCamera: () => camera,
    getMeshes: () => meshes,
    getViewport: () => viewport,
  });
  const origin = { x: 0, z: 0 };
  const presented = (id, out) => {
    const pose = poses.get(id);
    if (!pose) return null;
    out.x = pose.x;
    out.z = pose.z;
    out.rot = 0;
    return out;
  };
  const scratch = new THREE.Vector3();
  const slotMatrix = new THREE.Matrix4();
  const projected = new THREE.Vector3();
  const mesh = pool.variants[0].mesh;
  const pointFor = (id) => {
    const record = pool.byEntity.get(id)?.record;
    assert.ok(record, `entity ${id} has a pool record`);
    mesh.getMatrixAt(record.slot, slotMatrix);
    projected.setFromMatrixPosition(slotMatrix).project(camera);
    return {
      slot: record.slot,
      x: (projected.x + 1) * viewport.width * 0.5,
      y: (1 - projected.y) * viewport.height * 0.5,
    };
  };
  const pickId = (point) => picker.pick(point.x, point.y)?.entity?.id ?? null;
  let frameNumber = 0;
  const step = (recordsDirty) => {
    frameNumber++;
    for (const rock of rocks) {
      if (!entities.has(rock.id)) continue;
      readAsteroidTablePosition(pool, presented, origin, rock.id, 0, scratch, frameNumber);
    }
    return syncAsteroidInstancePool(pool, {
      records: [],
      recordsDirty,
      origin,
      presented,
      poseFrame: frameNumber,
    });
  };
  try {
    assert.equal(step(true).submitted, 3);
    assert.equal(pickId(pointFor(2)), 2, 'the centered rock picks before any motion');
    assert.equal(pickId(pointFor(1)), 1);

    rock2.pose.x = 8;
    rock2.entity.pos.x = 8;
    setRockHitFlash(rock2.root, 0.5);
    step(true);
    const movedPoint = pointFor(2);
    assert.equal(mesh.instanceMatrix.array[movedPoint.slot * 16 + 12], 8,
      'the published instance carries the moved pose');
    assert.ok(mesh.instanceColor.getY(movedPoint.slot) < -1, 'the flash reaches the moved slot');
    assert.equal(pickId(movedPoint), 2, 'the cursor hits the moved rock at its published position');
    assert.notEqual(pickId({ x: 500, y: 400 }), 2, 'the old screen point no longer picks the moved rock');
    assert.equal(resolveAsteroidInstanceEntityId(pool, mesh, movedPoint.slot), 2);

    assert.equal(releaseAsteroidInstancesForEntity(pool, 1), true);
    scene.remove(rock1.root);
    entities.delete(1);
    meshes.delete(1);
    state.entityList = [...entities.values()];
    step(true);
    assert.equal(resolveAsteroidInstanceEntityId(pool, mesh, 0), 2);
    assert.equal(resolveAsteroidInstanceEntityId(pool, mesh, 1), 3);
    assert.equal(resolveAsteroidInstanceEntityId(pool, mesh, 2), null);
    assert.equal(mesh.instanceMatrix.array[0 * 16 + 12], 8);
    assert.ok(mesh.instanceColor.getY(0) < -1, 'the flash moved to the compacted slot');
    const compactPoint2 = pointFor(2);
    const compactPoint3 = pointFor(3);
    assert.equal(pickId(compactPoint2), 2);
    assert.equal(pickId(compactPoint3), 3);
    const drawMatrix = new THREE.Matrix4();
    const drawn = readAsteroidDraw(rock2.leaf, drawMatrix);
    assert.equal(drawn?.entityId, 2);
    mesh.getMatrixAt(compactPoint2.slot, slotMatrix);
    for (let element = 0; element < 16; element++) {
      assert.equal(drawMatrix.elements[element], slotMatrix.elements[element],
        'the picked draw matrix is the published body matrix');
    }

    const dx = -12;
    for (const rock of rocks) {
      if (!entities.has(rock.id)) continue;
      rock.root.position.x += dx;
    }
    origin.x += -dx;
    translateAsteroidInstancePool(pool, dx, 0);
    step(false);
    const rebasedPoint2 = pointFor(2);
    const rebasedPoint3 = pointFor(3);
    assert.equal(mesh.instanceMatrix.array[rebasedPoint2.slot * 16 + 12], -4,
      'rebase translates the published local pose');
    assert.equal(mesh.instanceMatrix.array[rebasedPoint3.slot * 16 + 12], 18);
    assert.equal(resolveAsteroidInstanceEntityId(pool, mesh, rebasedPoint2.slot), 2);
    assert.equal(resolveAsteroidInstanceEntityId(pool, mesh, rebasedPoint3.slot), 3);
    assert.equal(pickId(rebasedPoint2), 2, 'the picked body agrees with the rebased instance');
    assert.equal(pickId(rebasedPoint3), 3);
  } finally {
    pool.dispose();
    geometry.dispose();
    material.dispose();
  }
});

import { createVisualFactory } from '../src/render/visualFactory.js';
import { entityVisualCullRadius } from '../src/render/visualCullRadius.js';

test('procedural grafts and replacement bodies grow reach while rigid picks reuse leaves', t => {
  const entity = { id: 1, type: 'prop', radius: 6, data: { propRole: 'billet', roomOwner: 'survival-arena' } };
  const root = createVisualFactory().build(entity);
  assert.ok(root.userData.convertedBounds);
  const h = fixture(root);
  const measure = t.mock.method(THREE.Box3.prototype, 'setFromObject');
  const radius = () => entityVisualCullRadius(entity, root);
  h.leaf.position.x = 30;
  h.leaf.scale.x = 2;
  assert.ok(radius() >= 38);
  assert.equal(h.pickLeaf()?.leaf, h.leaf);
  const before = h.traversals();
  for (let i = 0; i < 10; i++) {
    root.position.z = i;
    assert.ok(radius() >= 38);
    assert.equal(h.pickLeaf()?.leaf, h.leaf);
  }
  assert.equal(h.traversals(), before);
  root.position.z = 0;
  root.remove(h.leaf);
  const fragment = h.leaf.clone();
  fragment.position.x = h.leaf.position.x = 65;
  root.add(fragment);
  fragment.scale.x = 4;
  assert.ok(radius() >= 81);
  const cable = new THREE.Line(new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(), new THREE.Vector3(10, 0, 0),
  ]));
  root.add(cable);
  const rest = radius();
  cable.position.x = 200;
  assert.ok(radius() >= 210);
  cable.position.x = 0;
  assert.equal(radius(), rest);
  root.remove(cable);
  h.advance(501);
  assert.equal(h.pickLeaf()?.leaf, fragment);
  assert.equal(measure.mock.callCount(), 0);
});

import { stampRuptureClipFired, unstampRuptureClipFired } from '../src/render/visualFactory.js';
import { installVisualBounds, visualBoundsCollectCount } from '../src/render/visualCullRadius.js';

test('a swaying hull preserves the exact box of offset, mirrored and independently moving parts', () => {
  const root = new THREE.Group(), hull = new THREE.Group();
  root.scale.set(1.1, 1, 0.6);
  hull.scale.set(0.75, 0.9, 1);
  root.add(hull);
  const geometry = new THREE.BoxGeometry(4, 2, 6).translate(2, 1, -1);
  const left = new THREE.Mesh(geometry), right = new THREE.Mesh(geometry);
  left.position.x = -7;
  left.scale.set(-1, 0.7, 1.2);
  right.position.x = 7;
  right.matrixAutoUpdate = false;
  hull.add(left, right);
  assert.ok(installVisualBounds(root, true));
  const expected = new THREE.Box3(), v = new THREE.Vector3();
  for (let i = 1; i <= 20; i++) {
    hull.rotation.set(i * 0.14, i * 0.2, -i * 0.1);
    if (i % 3 === 0) left.rotation.y += 0.3;
    right.position.y = Math.sin(i) * 5;
    right.updateMatrix();
    entityVisualCullRadius({ type: 'ship', radius: 1 }, root);
    expected.setFromObject(root);
    const { center, size } = root.userData.visualBounds;
    assert.ok(expected.getCenter(v).distanceTo(new THREE.Vector3(...center)) < 1e-10);
    assert.ok(expected.getSize(v).distanceTo(new THREE.Vector3(...size)) < 1e-10);
  }
});

test('breathing child and root scales refit cached parts for every consult', t => {
  const measure = t.mock.method(THREE.Box3.prototype, 'setFromObject');
  const { root, leaf } = fixture();
  assert.ok(installVisualBounds(root, true));
  const count = visualBoundsCollectCount();
  const radius = () => entityVisualCullRadius({ type: 'ship', radius: 1, data: {} }, root);
  const rest = radius();
  for (const node of [leaf, root]) {
    for (let i = 0; i < 60; i++) {
      node.scale.setScalar(i % 2 ? 1 : 3);
      if (i % 2) assert.equal(radius(), rest);
      else assert.ok(radius() >= 12);
    }
  }
  const stamp = root.userData.visualBounds;
  root.position.set(10, 0, 40);
  root.rotation.y = 1;
  assert.equal(radius(), rest);
  assert.equal(root.userData.visualBounds, stamp);
  assert.equal(visualBoundsCollectCount(), count);
  assert.equal(measure.mock.callCount(), 0);
});

test('position and Euler rotation alone refit a pickable elongated leaf', t => {
  const measure = t.mock.method(THREE.Box3.prototype, 'setFromObject');
  const { root, leaf, pickLeaf, advance } = fixture();
  leaf.geometry = new THREE.BoxGeometry(4, 4, 30);
  root.add(new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2)));
  assert.ok(installVisualBounds(root, true));
  const count = visualBoundsCollectCount();
  const radius = () => entityVisualCullRadius({ type: 'ship', radius: 1, data: {} }, root);
  assert.ok(radius() < 42);
  assert.equal(pickLeaf()?.leaf, leaf);
  leaf.position.x += 40;
  const moved = radius();
  assert.ok(moved >= 42 && moved < 55);
  advance(501);
  assert.equal(pickLeaf()?.leaf, leaf);
  leaf.rotation.y = Math.PI / 2;
  assert.ok(radius() >= 55);
  assert.equal(visualBoundsCollectCount(), count);
  assert.equal(measure.mock.callCount(), 0);
});

test('rupture stamp and orphan reversal refresh a converted factory body', t => {
  const measure = t.mock.method(THREE.Box3.prototype, 'setFromObject');
  const entity = { id: 903, occupantGeneration: 7, type: 'prop', radius: 6,
    data: { propRole: 'billet', roomOwner: 'survival-arena' } };
  const root = createVisualFactory().build(entity);
  assert.ok(root.userData.convertedBounds);
  const radius = () => entityVisualCullRadius(entity, root);
  const fragment = new THREE.Mesh(new THREE.BoxGeometry(8, 8, 8));
  fragment.position.x = radius() + 50;
  root.add(fragment);
  stampRuptureClipFired(entity, root);
  assert.equal(root.userData.fractureRuptureFired, true);
  assert.ok(radius() >= fragment.position.x + 4);
  const replacement = fragment.clone();
  replacement.position.x = radius() + 50;
  root.remove(fragment);
  root.add(replacement);
  unstampRuptureClipFired(entity, root);
  assert.equal(root.userData.fractureRuptureFired, false);
  assert.ok(radius() >= replacement.position.x + 4);
  assert.equal(measure.mock.callCount(), 0);
});
