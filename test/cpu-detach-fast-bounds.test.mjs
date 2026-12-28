import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { computePlainFloat32Bounds } from '../src/render/packageCpuDetach.js';
import { replyToGlbPrepass } from '../src/render/glbPrepassWorker.js';
import { quantizedPositionBounds } from '../src/render/quantizedBounds.js';

function rand(n, seed = 7) {
  let s = seed; const a = new Float32Array(n * 3);
  for (let i = 0; i < a.length; i++) { s = (s * 1103515245 + 12345) >>> 0; a[i] = (s / 2 ** 32 - 0.5) * 200 + (i % 3) * 13; }
  return a;
}

test('fast bounds equal three.js computeBoundingBox/Sphere exactly', () => {
  for (const geom of [new THREE.TorusKnotGeometry(3, 1, 64, 8), new THREE.SphereGeometry(5, 16, 8)]) {
    geom.translate(4, -2, 9);
    const ref = geom.clone(); ref.computeBoundingBox(); ref.computeBoundingSphere();
    assert.equal(computePlainFloat32Bounds(geom), true);
    assert.deepEqual(geom.boundingBox.min.toArray(), ref.boundingBox.min.toArray());
    assert.deepEqual(geom.boundingBox.max.toArray(), ref.boundingBox.max.toArray());
    assert.deepEqual(geom.boundingSphere.center.toArray(), ref.boundingSphere.center.toArray());
    assert.equal(geom.boundingSphere.radius, ref.boundingSphere.radius);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(rand(5000), 3));
  const r = g.clone(); r.computeBoundingBox(); r.computeBoundingSphere();
  assert.equal(computePlainFloat32Bounds(g), true);
  assert.deepEqual(g.boundingBox.min.toArray(), r.boundingBox.min.toArray());
  assert.deepEqual(g.boundingBox.max.toArray(), r.boundingBox.max.toArray());
  assert.equal(g.boundingSphere.radius, r.boundingSphere.radius);
});

test('outside the plain case it declines so the caller uses three', () => {
  const inter = new THREE.InterleavedBuffer(rand(10), 3);
  const g1 = new THREE.BufferGeometry(); g1.setAttribute('position', new THREE.InterleavedBufferAttribute(inter, 3, 0));
  assert.equal(computePlainFloat32Bounds(g1), false);
  const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.BufferAttribute(new Int16Array(9), 3, false));
  assert.equal(computePlainFloat32Bounds(g2), false);
  const g3 = new THREE.BoxGeometry(); g3.morphAttributes.position = [g3.attributes.position.clone()];
  assert.equal(computePlainFloat32Bounds(g3), false);
});

test('empty positions yield an empty box and a finite zero sphere, not three NaN center', () => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3));
  assert.equal(computePlainFloat32Bounds(g), true);
  assert.equal(g.boundingBox.isEmpty(), true);
  assert.deepEqual(g.boundingSphere.center.toArray(), [0, 0, 0]);
  assert.equal(g.boundingSphere.radius, 0);
});

test('normalized quantized positions match three exactly', () => {
  for (const [Ctor, max] of [[Int16Array, 32767], [Uint16Array, 65535], [Int8Array, 127], [Uint8Array, 255]]) {
    const arr = new Ctor(30);
    for (let i = 0; i < arr.length; i++) arr[i] = Math.round((Math.sin(i * 1.7) * 0.5 + (Ctor === Uint16Array || Ctor === Uint8Array ? 0.5 : 0)) * max);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(arr, 3, true));
    const r = g.clone();
    assert.equal(computePlainFloat32Bounds(g), true);
    r.computeBoundingBox(); r.computeBoundingSphere();
    assert.deepEqual(g.boundingBox.min.toArray(), r.boundingBox.min.toArray());
    assert.deepEqual(g.boundingBox.max.toArray(), r.boundingBox.max.toArray());
    assert.equal(g.boundingSphere.radius, r.boundingSphere.radius);
  }
});

test('strided signed extrema, off-center coordinates and zero extents keep Three bounds exactly', () => {
  for (const xyz of [
    [-32768, -32767, 9, 32767, -1, 9, -777, 555, 9],
    [-30000, -100, -4, -31000, -200, -3, -32768, -32767, 0],
    [-32768, 0, -1, -32767, 0, -1],
    [0, 0, 0],
  ]) {
    const source = new Int16Array(xyz.length / 3 * 5).fill(32767);
    for (let i = 0; i < xyz.length; i++) source[1 + 5 * Math.floor(i / 3) + i % 3] = xyz[i];
    const packed = new Int16Array(xyz.length);
    const bounds = quantizedPositionBounds(source, xyz.length / 3, 5, 1, packed);
    assert.deepEqual([...packed], xyz);
    const ref = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(packed, 3, true));
    ref.computeBoundingBox();
    ref.computeBoundingSphere();
    assert.deepEqual(bounds, [...ref.boundingBox.min.toArray(), ...ref.boundingBox.max.toArray(), ref.boundingSphere.radius]);
    assert.deepEqual(quantizedPositionBounds(packed, xyz.length / 3), bounds);
  }
  const empty = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Int16Array(), 3, true));
  assert.equal(computePlainFloat32Bounds(empty), true);
  assert.equal(empty.boundingBox.isEmpty(), true);
  assert.deepEqual(empty.boundingSphere.center.toArray(), [0, 0, 0]);
  assert.equal(empty.boundingSphere.radius, 0);
});

test('a malformed position view cannot publish partial bounds or write a partial pack', () => {
  const source = new Int16Array([1, 2, 3, 10, 11, 12]);
  const packed = new Int16Array(5);
  assert.equal(quantizedPositionBounds(source, 2, 3, 0, packed), null);
  assert.deepEqual(packed, new Int16Array(5));
  assert.equal(quantizedPositionBounds(source, 2, 3, 0, new Uint16Array(6)), null);
  for (const [stride, offset] of [[2, 0], [3, -1], [3.5, 0], [4, 1], [3, 0.5]]) {
    assert.equal(quantizedPositionBounds(source, 2, stride, offset), null);
  }
});

test('shipped meshopt bounds cross the worker boundary only with retained positions', async () => {
  const file = await readFile(new URL('../assets/ships/release/render-packages/kestrel/render.glb', import.meta.url));
  const json = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12)));
  const positions = new Set(json.meshes.flatMap(mesh => mesh.primitives.map(p => p.attributes.POSITION)));
  for (const keepPositions of [true, false]) {
    const glb = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
    let reply;
    await replyToGlbPrepass({ id: 1, glb, keepPositions }, (message, transfer) => {
      reply = structuredClone(message, { transfer });
    });
    assert.equal(reply.ok, true, reply.error);
    let checked = 0;
    for (const a of reply.attributes) {
      if (!keepPositions || !positions.has(a.index)) {
        assert.equal(a.bounds, undefined);
        assert.equal(a.keptPosition, undefined);
        continue;
      }
      const original = new THREE.InterleavedBufferAttribute(
        new THREE.InterleavedBuffer(a.array, a.stride), 3, a.offset, a.normalized);
      const ref = new THREE.BufferGeometry().setAttribute('position', original);
      ref.computeBoundingBox();
      ref.computeBoundingSphere();
      assert.deepEqual(a.bounds, [...ref.boundingBox.min.toArray(), ...ref.boundingBox.max.toArray(), ref.boundingSphere.radius]);
      const fallback = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(a.keptPosition, 3, true));
      assert.equal(computePlainFloat32Bounds(fallback), true);
      assert.deepEqual(fallback.boundingBox, ref.boundingBox);
      assert.deepEqual(fallback.boundingSphere, ref.boundingSphere);
      checked++;
    }
    assert.equal(checked, keepPositions ? positions.size : 0);
  }
});
