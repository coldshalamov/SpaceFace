import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createDynamicBufferCoordinator } from '../src/render/dynamicBufferRanges.js';
import { SweptSurfaceBatch } from '../src/render/forceLanguage/sweptSurfaceBatch.js';

// A held force surface resubmitted unchanged must not re-upload its instance
// attributes; one changed component uploads only that item's span. Driven
// through the real coordinator publish pass (scene.onBeforeRender), the same
// route the renderer uses.

function desc(base) {
  const d = new Float32Array(36);
  for (let i = 0; i < 36; i++) d[i] = base + i * 0.25;
  return d;
}

function makeFixture(capacity = 4) {
  const scene = new THREE.Scene();
  const coordinator = createDynamicBufferCoordinator(scene);
  const camera = new THREE.PerspectiveCamera();
  const batch = new SweptSurfaceBatch(scene, { capacity, name: 'SF_QuietSweptFixture' });
  // Run one publish+ack so the initial force-full upload is consumed and the
  // coordinator is in steady state, exactly as after the first rendered frame.
  function renderFrame() {
    const epoch = coordinator.arm();
    scene.onBeforeRender({}, scene, camera, null);
    const ranges = [];
    batch.attributes.forEach((attribute, index) => {
      for (const r of attribute.updateRanges) ranges.push({ index, start: r.start, count: r.count });
      if (attribute.updateRanges.length > 0) {
        attribute.clearUpdateRanges();
        attribute.onUploadCallback();
      }
    });
    coordinator.disarm(epoch);
    return ranges;
  }
  function submit(items, time = 0) {
    assert.equal(batch.begin(time), true);
    for (const item of items) assert.equal(batch.add(item), true);
    batch.end();
  }
  return { scene, coordinator, camera, batch, renderFrame, submit };
}

const A = desc(10);
const B = desc(200);
const B2 = desc(200); B2[1] += 3; // one shifted corner in block 0 of slot 1

test('held unchanged surface uploads nothing on resubmission; one shifted corner uploads one span', () => {
  const f = makeFixture();
  try {
    f.submit([A, B], 1);
    const first = f.renderFrame();
    assert.ok(first.length > 0, 'first use uploads');
    assert.equal(f.batch.mesh.count, 2);

    const bytesAfterFirst = f.batch.owner.diagnostics.requestedUploadBytes;

    // The commit latch is observable through the coordinator's dormant-replay
    // latch: commitDynamicBufferOwner resets it, so an identical end() that
    // skips the commit must leave it untouched.
    f.batch.owner.replayDormantSequence = 7;
    f.submit([A, B], 2);
    assert.equal(f.batch.owner.replayDormantSequence, 7, 'identical end() skips the commit');
    assert.deepEqual(f.renderFrame(), [], 'identical resubmission uploads nothing');
    assert.equal(f.batch.owner.diagnostics.requestedUploadBytes, bytesAfterFirst);

    // A material generation change is not identical: it commits (resetting the
    // latch) but still uploads no buffer ranges on its own.
    f.batch.owner.replayDormantSequence = 7;
    f.batch.material.needsUpdate = true;
    f.submit([A, B], 3);
    assert.equal(f.batch.owner.replayDormantSequence, 0, 'material generation change commits');
    assert.deepEqual(f.renderFrame(), [], 'material generation alone uploads no ranges');

    f.submit([A, B2], 3);
    assert.deepEqual(f.renderFrame(), [{ index: 0, start: 4, count: 4 }],
      'one changed component uploads only that item span of that attribute');
    assert.equal(f.batch.mesh.count, 2);
  } finally {
    f.batch.dispose();
    f.coordinator.dispose();
  }
});

test('count-only retirement keeps the count and uploads nothing; identical slot reuse uploads nothing', () => {
  const f = makeFixture();
  try {
    f.submit([A, B], 1);
    f.renderFrame();

    f.submit([A], 2);
    assert.deepEqual(f.renderFrame(), [], 'retiring slot 1 needs no upload');
    assert.equal(f.batch.mesh.count, 1, 'count-only retirement still commits the new count');
    assert.equal(f.batch.mesh.visible, true);

    f.submit([A, B], 3);
    assert.deepEqual(f.renderFrame(), [], 'reused slot with identical retained values needs no upload');
    assert.equal(f.batch.mesh.count, 2);

    const C = desc(500); // slot 1 reused with different matter
    f.submit([A, C], 4);
    const ranges = f.renderFrame();
    assert.ok(ranges.length > 0, 'reused slot with new values uploads');
    assert.ok(ranges.every((r) => r.start >= 4), 'only slot 1 spans upload');
  } finally {
    f.batch.dispose();
    f.coordinator.dispose();
  }
});

test('pending uploads survive an unconsumed identical resubmission and a final clear', () => {
  const f = makeFixture();
  try {
    f.submit([A, B], 1);
    f.renderFrame();

    // Change slot 1, then resubmit identically before any render consumes it.
    f.submit([A, B2], 2);
    f.submit([A, B2], 3);
    assert.deepEqual(f.renderFrame(), [{ index: 0, start: 4, count: 4 }],
      'unconsumed pending span publishes exactly once');

    f.submit([], 4);
    assert.deepEqual(f.renderFrame(), [], 'final clear uploads nothing');
    assert.equal(f.batch.mesh.count, 0);
    assert.equal(f.batch.mesh.visible, false);

    f.submit([A], 5);
    assert.deepEqual(f.renderFrame(), [], 'still-resident slot 0 values need no re-upload after clear');
    assert.equal(f.batch.mesh.count, 1);
    assert.equal(f.batch.mesh.visible, true);
  } finally {
    f.batch.dispose();
    f.coordinator.dispose();
  }
});

test('slot retired before its pending upload was consumed re-uploads on identical reuse', () => {
  const f = makeFixture();
  try {
    f.submit([A, B], 1);
    f.renderFrame();

    f.submit([A, B2], 2); // slot 1 changes; no render consumes it
    f.submit([A], 3); // the coordinator keeps slot 1 pending outside the active draw
    assert.deepEqual(f.renderFrame(), [], 'retired slot has nothing to upload');
    assert.equal(f.batch.mesh.count, 1);

    f.submit([A, B2], 4); // identical CPU values, but the GPU never received B2
    assert.deepEqual(f.renderFrame(), [{ index: 0, start: 4, count: 4 }],
      'stale reused slot re-uploads its span');
    assert.equal(f.batch.mesh.count, 2);
  } finally {
    f.batch.dispose();
    f.coordinator.dispose();
  }
});

test('held slots between edited runs stay resident through a withheld upload and shrink', () => {
  const f = makeFixture(48);
  try {
    const items = Array(48).fill(B);
    f.submit(items);
    f.renderFrame();
    items[2] = items[3] = items[45] = items[46] = B2;
    f.submit(items);
    f.submit(items.slice(0, 3));
    assert.deepEqual(f.renderFrame(), [{ index: 0, start: 8, count: 4 }]);
    f.submit(items);
    assert.deepEqual(f.renderFrame(), [
      { index: 0, start: 12, count: 4 },
      { index: 0, start: 180, count: 8 },
    ]);
  } finally {
    f.batch.dispose();
    f.coordinator.dispose();
  }
});

test('uncoordinated fallback: identical resubmission and repeated end() bump no attribute version', () => {
  const batch = new SweptSurfaceBatch(new THREE.Scene(), { capacity: 4, name: 'SF_QuietFallback' });
  try {
    assert.equal(batch.owner, null);
    batch.begin(1); batch.add(A); batch.add(B); batch.end();
    const versions = batch.attributes.map((a) => a.version);
    assert.ok(versions.some((v) => v > 0), 'first use marks attributes for upload');

    batch.begin(2); batch.add(A); batch.add(B); batch.end();
    batch.end(); // repeated end without a new submission
    assert.deepEqual(batch.attributes.map((a) => a.version), versions,
      'identical submission never re-marks attributes for upload');
    assert.equal(batch.mesh.count, 2);

    batch.begin(3); batch.add(A); batch.end();
    assert.equal(batch.mesh.count, 1, 'count-only retirement commits without new uploads');
    assert.deepEqual(batch.attributes.map((a) => a.version), versions);
  } finally {
    batch.dispose();
  }
});
