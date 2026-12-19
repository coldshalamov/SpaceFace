import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
  createAsteroidInstancePool,
  readAsteroidTablePosition,
  registerAsteroidBaseLeaf,
  resolveAsteroidInstanceEntityId,
  syncAsteroidInstancePool,
  translateAsteroidInstancePool,
} from '../src/render/instanceLayer/instanceLayer.js';
import {
  beginRenderEntityFrame,
  classifyRenderEntity,
  createRenderEntityFrame,
  endRenderEntityFrame,
} from '../src/render/renderEntityFrame.js';

// One flight frame: the camera pans past the 0.25 WU cull quantum, so the pool takes its
// reclassify path and visits every record, and one rock moves. A moved rock recomposes its own
// root's world matrices; the rest of the field keeps the ones it holds, because nothing under
// them changed. (The old rule recomposed every registered rock whenever any rock moved.)
test('a moved rock recomposes only its own root while the camera moves', () => {
  const scene = new THREE.Scene();
  const pool = createAsteroidInstancePool(scene);
  const geometry = new THREE.IcosahedronGeometry(1, 2);
  const material = new THREE.MeshStandardMaterial({ color: 0x4a4540, roughness: 0.98 });
  // A 20 degree lens at 300 covers about +-52 at the rock plane. Every rock stays on glass
  // through the pans below and sits inside the shadow ortho, so membership never changes.
  const view = new THREE.PerspectiveCamera(20, 1, 0.1, 2000);
  view.position.set(0, 0, 300);
  view.lookAt(0, 0, 0);
  view.updateMatrixWorld(true);
  const shadow = new THREE.OrthographicCamera(-200, 200, 200, -200, 0.1, 1000);
  shadow.position.set(0, 0, 400);
  shadow.lookAt(0, 0, 0);
  shadow.updateMatrixWorld(true);

  const poses = new Map();
  const members = new Map();
  // Per rock: how many times the pool recomposed that root this frame.
  const composed = [];
  const place = (id, x) => {
    const root = new THREE.Group();
    root.position.set(x, 0, 0);
    const leaf = new THREE.Mesh(geometry, material);
    leaf.scale.setScalar(6);
    leaf.castShadow = true;
    leaf.receiveShadow = true;
    leaf.userData.asteroidInstanceTypeId = 'ast_common_rock';
    leaf.userData.asteroidInstanceVariant = 0;
    root.userData.asteroidInstanceBody = leaf;
    root.add(leaf);
    scene.add(root);
    const entity = { id, occupantGeneration: 1, alive: true, type: 'asteroid', radius: 6, pos: { x, z: 0 }, rot: 0 };
    assert.equal(registerAsteroidBaseLeaf(pool, entity, root), true);
    const native = root.updateWorldMatrix.bind(root);
    composed.push(0);
    root.updateWorldMatrix = (...args) => { composed[id - 1] += 1; return native(...args); };
    poses.set(id, { x, z: 0, rot: 0 });
    members.set(id, { entity, root });
  };
  [-40, -24, -8, 8, 24, 40].forEach((x, index) => place(index + 1, x));

  const presented = (id, out) => {
    const pose = poses.get(id);
    if (!pose) return null;
    out.x = pose.x;
    out.z = pose.z;
    out.rot = pose.rot;
    return out;
  };
  const origin = { x: 0, z: 0 };
  const frame = createRenderEntityFrame();
  const scratch = new THREE.Vector3();
  let frameNumber = 0;
  // One presented frame through the live producers in the renderer's order: the table read and
  // the classification of each visited rock (syncEntityViews), then the pool (asteroid-instances
  // with the options _syncAsteroidInstanceSubmission passes).
  const syncFrame = ({ pan = 0, recordsDirty = true, visited = [...members.keys()] } = {}) => {
    frameNumber++;
    composed.fill(0);
    if (pan) {
      view.position.x += pan;
      view.lookAt(0, 0, 0);
      view.updateMatrixWorld(true);
    }
    beginRenderEntityFrame(frame);
    for (const id of visited) {
      const { entity, root } = members.get(id);
      readAsteroidTablePosition(pool, presented, origin, id, root.position.y, scratch, frameNumber);
      classifyRenderEntity(frame, entity, root, { viewCulled: false });
    }
    endRenderEntityFrame(frame);
    const stats = syncAsteroidInstancePool(pool, {
      camera: view,
      shadowCamera: shadow,
      records: frame.asteroids,
      recordById: frame.byId,
      recordsDirty,
      origin,
      presented,
      poseFrame: frameNumber,
    });
    const mesh = pool.variants[0].mesh;
    return {
      stats,
      composed: [...composed],
      bytes: () => Array.from(mesh.instanceMatrix.array.slice(0, 6 * 16)),
      pick: (slot) => resolveAsteroidInstanceEntityId(pool, mesh, slot),
    };
  };
  const slotBytes = (bytes, slot) => bytes.slice(slot * 16, slot * 16 + 16);

  try {
    syncFrame();                                  // first submission: every root composes once
    const settled = syncFrame();                  // still camera, dirty feed, nothing moved
    assert.equal(settled.stats.submitted, 6);
    assert.deepEqual(settled.composed, [0, 0, 0, 0, 0, 0], 'a still camera composes nothing');
    const settledBytes = settled.bytes();

    // One rock moves through the render table while the camera pans.
    poses.set(1, { x: -34, z: 0, rot: 0 });
    const moved = syncFrame({ pan: 2 });
    assert.equal(moved.stats.submitted, 6, 'the pan keeps the whole field submitted');
    assert.deepEqual(moved.composed, [1, 0, 0, 0, 0, 0],
      'only the moved rock recomposes its root; the field keeps its world matrices');
    const movedBytes = moved.bytes();
    assert.equal(movedBytes[0 * 16 + 12], -34, 'the moved rock reached its slot');
    for (let slot = 1; slot < 6; slot++) {
      assert.equal(moved.pick(slot), slot + 1, 'submission order is unchanged');
      assert.deepEqual(slotBytes(movedBytes, slot), slotBytes(settledBytes, slot),
        'a still rock keeps its instance bytes');
    }

    // A rock with no table row keeps the ordinary mesh pose: the presentation pass writes its root.
    poses.delete(2);
    members.get(2).root.position.x = 9;
    const fallback = syncFrame({ pan: -2 });
    assert.equal(fallback.stats.submitted, 6);
    assert.deepEqual(fallback.composed, [0, 1, 0, 0, 0, 0],
      'an externally posed rock still recomposes, and still only its own root');
    assert.equal(fallback.bytes()[1 * 16 + 12], 9, 'a missing row still follows its mesh');

    // An origin shift is structural: every root recomposes once, then the field settles.
    poses.set(2, { x: 9, z: 0, rot: 0 });
    const dx = -10;
    for (const { root } of members.values()) root.position.x += dx;
    origin.x += -dx;
    translateAsteroidInstancePool(pool, dx, 0);
    const rebased = syncFrame({ recordsDirty: false, visited: [] });
    assert.equal(rebased.stats.submitted, 6);
    assert.deepEqual(rebased.composed, [1, 1, 1, 1, 1, 1], 'a rebase recomposes every root once');
    assert.equal(rebased.stats.matrixUploads, 0, 'reclassified matrices already match the translated bytes');
    assert.equal(rebased.bytes()[0 * 16 + 12], -44, 'the moved rock shifted with the origin (-34 less dx)');
    const steady = syncFrame({ recordsDirty: false, visited: [] });
    assert.deepEqual(steady.composed, [0, 0, 0, 0, 0, 0]);
    assert.equal(steady.stats.matrixEvaluations, 0, 'a settled field issues no reconciliation');
  } finally {
    pool.dispose();
    geometry.dispose();
    material.dispose();
  }
});
