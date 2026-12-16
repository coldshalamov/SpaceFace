// Three CPU copies nothing reads again must not stay resident (phone tabs are killed for memory):
// interleaved position buffers orphaned by de-interleaving, the retro mount's hull triangle soup,
// and the wear sheet pixels after their upload.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
  createPackageDetachManifest,
  resetPackageDetachManifestsForTests,
} from '../src/render/packageCpuDetach.js';
import { attachRetroMounts } from '../src/render/thruster/retroMounts.js';
import { wearSheetFor } from '../src/render/illustratedWear.js';

test('interleaved buffers orphaned by de-interleaving are emptied, shared readers stay intact', () => {
  resetPackageDetachManifestsForTests();
  // KHR_mesh_quantization shape: Int16 xyz padded to stride 4, so even a position-only view is
  // interleaved. One record, read by two geometries.
  const shared = new THREE.InterleavedBuffer(new Int16Array([
    1, 2, 3, 0, 4, 5, 6, 0, 7, 8, 9, 0,
  ]), 4);
  const expected = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  const positionOnly = () => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.InterleavedBufferAttribute(shared, 3, 0));
    return geometry;
  };
  const first = positionOnly();
  const second = positionOnly();
  // A record that still carries a normal after position leaves it.
  const mixed = new THREE.InterleavedBuffer(new Float32Array([
    0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 1,
  ]), 6);
  const lit = new THREE.BufferGeometry();
  lit.setAttribute('position', new THREE.InterleavedBufferAttribute(mixed, 3, 0));
  lit.setAttribute('normal', new THREE.InterleavedBufferAttribute(mixed, 3, 3));
  // A morph geometry is never detach-eligible, so it keeps reading the record it shares.
  const held = new THREE.InterleavedBuffer(new Int16Array([1, 1, 1, 0, 2, 2, 2, 0]), 4);
  const rigid = new THREE.BufferGeometry();
  rigid.setAttribute('position', new THREE.InterleavedBufferAttribute(held, 3, 0));
  const morph = new THREE.BufferGeometry();
  morph.setAttribute('position', new THREE.InterleavedBufferAttribute(held, 3, 0));
  morph.morphAttributes.position = [new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0], 3)];

  try {
    assert.ok(createPackageDetachManifest({
      contentHash: 'orphaned-position-buffers',
      resources: [first, second, lit, rigid, morph],
    }, { redecode: () => {}, collectResources: (value) => value.resources }));

    assert.equal(shared.array.length, 0, 'the orphaned shared record holds no bytes');
    assert.ok(shared.array instanceof Int16Array, 'layout readers still see the same array type');
    for (const geometry of [first, second]) {
      const position = geometry.getAttribute('position');
      assert.notEqual(position.isInterleavedBufferAttribute, true);
      assert.deepEqual(Array.from(position.array), expected);
    }
    assert.equal(mixed.array.length, 18, 'a record another attribute still reads stays whole');
    assert.equal(lit.getAttribute('normal').data, mixed);
    assert.equal(lit.getAttribute('normal').getZ(2), 1);
    assert.equal(held.array.length, 8, 'a geometry outside the detach set keeps its record');
    assert.equal(morph.getAttribute('position').getX(1), 2);
  } finally {
    resetPackageDetachManifestsForTests();
  }
});

test('a finished retro pack never rebuilds the hull soup, and the soup is not retained', () => {
  const hullGeometry = new THREE.BoxGeometry(1.6, 0.4, 0.7);
  const position = hullGeometry.getAttribute('position');
  const getX = position.getX.bind(position);
  let reads = 0;
  position.getX = (index) => { reads += 1; return getX(index); };
  const record = () => ({
    url: 'parts/hulls/memory-cpu-copies.glb',
    assetId: 'memory-cpu-copies',
    bounds: { size: [2, 1, 1] },
    primitives: [{ geometry: hullGeometry, matrix: new THREE.Matrix4(), tags: {} }],
  });
  const attach = (defId, hullRecord) => {
    reads = 0;
    const hull = new THREE.Group();
    assert.ok(attachRetroMounts(hull, { data: { defId } }, {}, null, hullRecord));
    const meshes = [];
    hull.traverse((node) => { if (node.isMesh) meshes.push(node); });
    assert.equal(meshes.length, 6);
    return reads;
  };

  const original = record();
  const oneBuild = attach('ship_wasp', original);
  assert.ok(oneBuild > 0, 'the first attach measures the hull');
  assert.equal(attach('ship_wasp', record()), 0, 'a re-decoded record draws the cached pack');
  assert.equal(attach('ship_leviathan', original), oneBuild,
    'a new engine profile measures the hull once more: the first soup was freed');
});

test('wear sheet pixels drop after upload and come back byte for byte', () => {
  const { texture } = wearSheetFor('hitch');
  const uploaded = texture.image.data;
  const bytes = Buffer.from(Uint8Array.from(uploaded));
  assert.equal(texture.image.data, uploaded, 'one array until the upload lands');
  texture.onUpdate(texture);
  const restored = texture.image.data;
  assert.notEqual(restored, uploaded, 'the uploaded array was released');
  assert.ok(bytes.equals(Buffer.from(restored)), 'a re-upload sends identical bytes');
  assert.equal(texture.image.data, restored);
  assert.equal(texture.source.data, texture.image);
});
