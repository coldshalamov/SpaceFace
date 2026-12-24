import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { mergeStaticChunkGeometries } from '../src/render/arenaSets/staticDeckGeometry.js';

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
