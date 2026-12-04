import assert from 'node:assert/strict';
import test from 'node:test';
import { BoxGeometry, Mesh, MeshBasicMaterial } from 'three';

import {
  clearStaticBatchGeometryCacheForTests,
  ensureStaticBatchGeometryBounds,
  releaseStaticBatchGeometryForObject,
  rememberStaticBatchGeometry,
  retainStaticBatchGeometryForObject,
  staticBatchGeometryCacheKey,
  staticBatchGeometryCacheSize,
  takeCachedStaticBatchGeometry,
} from '../src/render/staticBatchGeometryCache.js';

test('same urls and part matrices share one immutable marked geometry', () => {
  clearStaticBatchGeometryCacheForTests();
  const matrix = { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] };
  const bucket = {
    urls: new Set(['a.glb', 'b.glb']),
    tags: { lod: 'lod1' },
    entries: [
      { primitive: { name: 'hull' }, partMatrix: matrix },
    ],
  };
  const key = staticBatchGeometryCacheKey(bucket);
  assert.equal(key, staticBatchGeometryCacheKey(bucket));
  const geometry = new BoxGeometry(2, 3, 4);
  const positions = [...geometry.attributes.position.array];
  rememberStaticBatchGeometry(key, geometry);
  assert.equal(staticBatchGeometryCacheSize(), 1);
  const taken = takeCachedStaticBatchGeometry(key);
  assert.equal(taken, geometry);
  assert.equal(takeCachedStaticBatchGeometry(key), taken, 'repeat consumers reuse the same upload');
  assert.equal(taken.userData.spacefaceSharedAsset, true, 'entity teardown must not dispose the cache owner');
  assert.deepEqual([...taken.attributes.position.array], positions);
  assert.equal(takeCachedStaticBatchGeometry('missing'), null);
  clearStaticBatchGeometryCacheForTests();
  geometry.dispose();
});

test('a batch a live mesh still draws keeps its key under cache pressure', () => {
  clearStaticBatchGeometryCacheForTests();
  const geometry = new BoxGeometry();
  rememberStaticBatchGeometry('drawn-live', geometry);
  const mesh = new Mesh(geometry, new MeshBasicMaterial());
  assert.equal(retainStaticBatchGeometryForObject(mesh), true);
  for (let i = 0; i < 96; i++) rememberStaticBatchGeometry(`idle-${i}`, new BoxGeometry());
  // Evicting a leased record cannot free its buffers: the mesh still owns them. It only loses
  // the content key, so the next identical compose merges and uploads a second copy. Keep it.
  assert.equal(takeCachedStaticBatchGeometry('drawn-live'), geometry,
    'a live batch hit never forces a duplicate merge+upload');
  assert.equal(staticBatchGeometryCacheSize(), 49, 'the bound still caps idle rebuilds at 48');
  releaseStaticBatchGeometryForObject(mesh);
  clearStaticBatchGeometryCacheForTests();
});

test('retiring a cohort restores the idle bound without another geometry admission', () => {
  clearStaticBatchGeometryCacheForTests();
  const material = new MeshBasicMaterial();
  let disposed = 0;
  const meshes = Array.from({ length: 96 }, (_, index) => {
    const geometry = new BoxGeometry();
    geometry.addEventListener('dispose', () => disposed++);
    rememberStaticBatchGeometry(`cohort-${index}`, geometry);
    const mesh = new Mesh(geometry, material);
    retainStaticBatchGeometryForObject(mesh);
    return mesh;
  });
  try {
    assert.equal(staticBatchGeometryCacheSize(), 96);
    for (const mesh of meshes.slice(1)) releaseStaticBatchGeometryForObject(mesh);
    assert.equal(staticBatchGeometryCacheSize(), 49, 'one live key and 48 idle keys remain');
    assert.equal(disposed, 47);
    assert.equal(takeCachedStaticBatchGeometry('cohort-0'), meshes[0].geometry);

    releaseStaticBatchGeometryForObject(meshes[0]);
    assert.equal(staticBatchGeometryCacheSize(), 48);
    assert.equal(disposed, 48);
  } finally {
    for (const mesh of meshes) releaseStaticBatchGeometryForObject(mesh);
    clearStaticBatchGeometryCacheForTests();
    material.dispose();
  }
});

test('retiring an idle alias keeps the geometry owned by its other key', () => {
  clearStaticBatchGeometryCacheForTests();
  const geometry = new BoxGeometry(), material = new MeshBasicMaterial();
  const mesh = new Mesh(geometry, material);
  let disposed = 0;
  geometry.addEventListener('dispose', () => disposed++);
  try {
    rememberStaticBatchGeometry('first', geometry, 1);
    retainStaticBatchGeometryForObject(mesh);
    rememberStaticBatchGeometry('second', geometry, 1);
    releaseStaticBatchGeometryForObject(mesh);
    assert.equal(takeCachedStaticBatchGeometry('first'), null);
    assert.equal(takeCachedStaticBatchGeometry('second'), geometry);
    assert.equal(disposed, 0);
  } finally {
    releaseStaticBatchGeometryForObject(mesh);
    clearStaticBatchGeometryCacheForTests();
    material.dispose();
  }
  assert.equal(disposed, 1);
});

test('shared batch bounds are recomputed once, including when source bounds exist', () => {
  clearStaticBatchGeometryCacheForTests();
  const geometry = new BoxGeometry(2, 3, 4);
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
  geometry.boundingSphere.radius = 999;
  geometry.boundingBox.max.x = 999;
  let sphereCalls = 0;
  let boxCalls = 0;
  const sphere = geometry.computeBoundingSphere.bind(geometry);
  const box = geometry.computeBoundingBox.bind(geometry);
  geometry.computeBoundingSphere = () => { sphereCalls++; sphere(); };
  geometry.computeBoundingBox = () => { boxCalls++; box(); };
  rememberStaticBatchGeometry('bounds', geometry);
  ensureStaticBatchGeometryBounds(geometry);
  assert.notEqual(geometry.boundingSphere.radius, 999);
  assert.equal(geometry.boundingBox.max.x, 1);
  ensureStaticBatchGeometryBounds(takeCachedStaticBatchGeometry('bounds'));
  assert.equal(sphereCalls, 1);
  assert.equal(boxCalls, 1);
  clearStaticBatchGeometryCacheForTests();
});
