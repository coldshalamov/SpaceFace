import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { assembleDeckProps, coalesceMaterialBuckets, mergeStaticChunkGeometries } from '../src/render/arenaSets/staticDeckGeometry.js';

test('deck batching preserves authored UVs, mirrored faces, tint and per-stage limits', () => {
  const geometry = new THREE.PlaneGeometry();
  const material = new THREE.MeshStandardMaterial({ color: 0x00ff00 });
  const chunks = [new THREE.Matrix4(), new THREE.Matrix4().makeScale(-1, 1, 1)]
    .map(matrix => ({ matrix, geometry, material }));
  const merged = mergeStaticChunkGeometries(chunks, true);
  const uv = [...geometry.attributes.uv.array];
  assert.deepEqual([...merged.attributes.uv.array], [...uv, ...uv]);
  assert.deepEqual([...merged.index.array], [0, 2, 1, 2, 3, 1, 4, 5, 6, 6, 5, 7]);
  assert.deepEqual([...merged.attributes.color.array.slice(0, 3)], [0, 1, 0]);
  assert.equal(mergeStaticChunkGeometries(chunks, true, false, 7), null);
  assert.equal(mergeStaticChunkGeometries(chunks, true, true).attributes.uv, undefined);
  geometry.setAttribute('uv', new THREE.Uint8BufferAttribute(uv.map(x => x * 255), 2, true));
  assert.deepEqual([...mergeStaticChunkGeometries(chunks, false).attributes.uv.array], [...uv, ...uv]);
});

test('deck placement shares each material lookup and keeps unmerged prop poses', () => {
  const model = new THREE.Group();
  const source = new THREE.MeshStandardMaterial({ normalMap: new THREE.Texture() });
  let lookups = 0;
  source.customProgramCacheKey = () => { lookups++; return 'prop'; };
  model.add(new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), source));
  const places = [{ x: 0, z: 10, fit: 80 }, { x: 40, z: 0, fit: 80 }];
  const chunks = [];
  const own = item => item;
  assembleDeckProps(model, places, chunks, -50, 42);
  const [merged] = coalesceMaterialBuckets(chunks, own);
  assert.equal(lookups, 1);
  assert.equal(merged.geometry.boundingBox.min.y, -50);
  assert.equal(merged.geometry.boundingBox.max.y, -8);
  const [fallback, second] = coalesceMaterialBuckets(chunks, own, {
    integratedTier: true, retainSurfaceMaps: false, vertexLimit: 1,
  });
  assert.equal(second.material === fallback.material, true);
  assert.equal(fallback.material.normalMap, null);
  assert.equal(second.matrix.elements[12], 40);
  const hall = [];
  assembleDeckProps(model, places, hall, -50);
  const [full] = coalesceMaterialBuckets(hall, own, { integratedTier: true });
  assert.equal(full.geometry.boundingBox.max.y, 30);
  assert.equal(full.material.normalMap === source.normalMap, true);
});
