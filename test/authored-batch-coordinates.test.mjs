import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { normalizeStaticBatchGeometries } from '../src/render/partsLibrary.js';
import { mergeCompatibleGeometries } from '../src/render/geometryMerge.js';

test('mixed quantized and float primitives retain decoded hull layout, positions and normals when batched', () => {
  const packed = new THREE.BufferGeometry();
  const plain = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'sfHullPosition']) {
    packed.setAttribute(name, new THREE.BufferAttribute(new Int16Array([32767, 0, -32767, 0, 32767, 0, 0, 0, 0]), 3, true));
    plain.setAttribute(name, new THREE.Float32BufferAttribute([2, 0, -2, 0, 2, 0, 0, 0, 0], 3));
  }
  const [a, b] = normalizeStaticBatchGeometries([packed, plain]);
  for (const name of ['position', 'normal', 'sfHullPosition']) {
    const attr = a.getAttribute(name);
    assert.ok(attr, `${name} survives mixed-buffer batching`);
    assert.equal(attr.normalized, false);
    assert.ok(attr.array instanceof Float32Array);
    assert.deepEqual(Array.from(attr.array), [1, 0, -1, 0, 1, 0, 0, 0, 0]);
    assert.equal(b.getAttribute(name).getX(0), 2);
  }
});

test('static batches keep authored cavity shading in either order and leave plain hulls open', () => {
  for (const cavityFirst of [false, true]) {
    const plain = new THREE.PlaneGeometry(), shaded = new THREE.PlaneGeometry(), missing = new THREE.PlaneGeometry();
    const xyz = new THREE.InterleavedBuffer(new Int16Array([
      9, 32767, 0, -32767, 9, 0, 32767, 0, 9, -32767, 0, 0, 9, 0, 0, 32767,
    ]), 4);
    plain.setAttribute('sfHullPosition', new THREE.InterleavedBufferAttribute(xyz, 3, 1, true));
    const cavity = new THREE.Float32BufferAttribute([
      2, 0, 1, -.25, 3, 0, 1, -.5, 4, 0, 1, -.75, 5, 0, 1, -1,
    ], 4);
    shaded.setAttribute('sfHullPosition', cavity);
    const parts = cavityFirst ? [shaded, plain, missing] : [plain, shaded, missing];
    const merged = mergeCompatibleGeometries(normalizeStaticBatchGeometries(parts));
    const attr = merged.getAttribute('sfHullPosition');
    assert.equal(attr.itemSize, 4);
    const shadedOffset = cavityFirst ? 0 : 16, plainOffset = cavityFirst ? 16 : 0;
    assert.deepEqual(attr.array.slice(shadedOffset, shadedOffset + 16), cavity.array);
    assert.deepEqual(Array.from(attr.array.slice(plainOffset, plainOffset + 16)), [
      1, 0, -1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0,
    ]);
    for (let i = 8; i < 12; i++) assert.equal(attr.getW(i), 0);
  }
});
