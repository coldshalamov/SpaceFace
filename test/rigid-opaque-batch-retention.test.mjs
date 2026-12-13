import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  mountRigidOpaqueBatchSpecimenTwins, settleRigidOpaqueBatchSpecimenTwins, mintRigidOpaqueBatchSpecimen,
  clearRigidOpaqueBatchWarmedKeys, isRigidOpaqueBatchProgramWarmed, noteRigidOpaqueBatchProgramWarmed,
  retainRigidOpaqueBatchSpecimenMaterial, retainedRigidOpaqueBatchSpecimenMaterialCount,
} from '../src/render/rigidOpaqueBatch.js';

test('a warm draw has the hull attribute layout and a fixed three-vertex upload', () => {
  const geometry = new THREE.SphereGeometry(7, 64, 48);
  const count = geometry.attributes.position.count;
  geometry.setAttribute('color', new THREE.Uint8BufferAttribute(new Uint8Array(count * 4), 4, true));
  const source = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true }));
  const layout = g => Object.entries(g.attributes).map(([k, a]) => [k, a.itemSize, a.normalized, a.array.constructor.name]);
  for (const indexed of [true, false]) {
    if (!indexed) geometry.setIndex(null);
    const twin = mintRigidOpaqueBatchSpecimen({ surfaces: [source], lane: 'cast|receive' });
    assert.deepEqual(layout(twin.geometry), layout(geometry));
    assert.equal(twin.geometry.attributes.position.count, 3);
    assert.equal(twin.geometry.index?.count, indexed ? 3 : undefined);
    assert.equal(geometry.attributes.position.count, count);
    assert.ok(twin._colorsTexture && twin.castShadow && twin.receiveShadow);
    twin.dispose();
    twin.material.dispose();
  }
});

test('a failed compile can retry and a stale twin cannot release a new device reservation', () => {
  clearRigidOpaqueBatchWarmedKeys();
  const root = new THREE.Group();
  root.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
  const start = () => mountRigidOpaqueBatchSpecimenTwins(root);
  const first = start();
  assert.ok(first);
  assert.equal(start(), null);
  settleRigidOpaqueBatchSpecimenTwins(root, first, { incomplete: true });
  assert.equal(retainedRigidOpaqueBatchSpecimenMaterialCount(), 0);
  const stale = start();
  assert.ok(stale);
  clearRigidOpaqueBatchWarmedKeys();
  const next = start();
  assert.ok(next);
  settleRigidOpaqueBatchSpecimenTwins(root, stale, { contextLost: true });
  assert.equal(start(), null);
  settleRigidOpaqueBatchSpecimenTwins(root, next, { skipped: false });
  assert.equal(retainedRigidOpaqueBatchSpecimenMaterialCount(), 1);
  assert.equal(start(), null);
  clearRigidOpaqueBatchWarmedKeys();
});

test('warm-cache teardown disposes each owned specimen once and leaves live materials alone', () => {
  clearRigidOpaqueBatchWarmedKeys();
  const live = new THREE.MeshStandardMaterial();
  const specimen = live.clone();
  let liveDisposals = 0;
  let specimenDisposals = 0;
  live.addEventListener('dispose', () => { liveDisposals += 1; });
  specimen.addEventListener('dispose', () => { specimenDisposals += 1; });
  assert.equal(retainRigidOpaqueBatchSpecimenMaterial(specimen), true);
  assert.equal(retainRigidOpaqueBatchSpecimenMaterial(specimen), true);
  assert.equal(retainedRigidOpaqueBatchSpecimenMaterialCount(), 1);
  noteRigidOpaqueBatchProgramWarmed('shared-program');
  clearRigidOpaqueBatchWarmedKeys();
  assert.equal(specimenDisposals, 1, 'three releases only the retained material program reference');
  assert.equal(liveDisposals, 0, 'another material using the same program remains live');
  assert.equal(isRigidOpaqueBatchProgramWarmed('shared-program'), false);
  assert.equal(retainedRigidOpaqueBatchSpecimenMaterialCount(), 0);
  clearRigidOpaqueBatchWarmedKeys();
  assert.equal(specimenDisposals, 1, 'repeated teardown cannot release a reference twice');
  live.dispose();
});

test('one failed retained-material disposer does not leak the other owned references', () => {
  clearRigidOpaqueBatchWarmedKeys();
  const disposed = [];
  retainRigidOpaqueBatchSpecimenMaterial({ dispose() { disposed.push('first'); throw new Error('lost context'); } });
  retainRigidOpaqueBatchSpecimenMaterial({ dispose() { disposed.push('second'); } });
  assert.doesNotThrow(() => clearRigidOpaqueBatchWarmedKeys());
  assert.deepEqual(disposed.slice().sort(), ['first', 'second']);
  assert.equal(retainedRigidOpaqueBatchSpecimenMaterialCount(), 0);
  clearRigidOpaqueBatchWarmedKeys();
  assert.deepEqual(disposed.slice().sort(), ['first', 'second']);
});
