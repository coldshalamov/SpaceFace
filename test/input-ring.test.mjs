// The SAB input ring: sequence order, wraparound, overrun drops only the
// oldest and never loses a latched edge.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createInputRingBuffer,
  createInputRingProducer,
  createInputRingConsumer,
} from '../src/core/inputRing.js';
import { INPUT_VERB_BITS } from '../src/core/inputRingLayout.js';

function makeRing(capacity = 8) {
  const sab = createInputRingBuffer(capacity);
  return {
    producer: createInputRingProducer(sab),
    consumer: createInputRingConsumer(sab),
  };
}

function sample(overrides = {}) {
  return {
    sequence: 0, subtickTime: 0, buttons: 0, pressEdges: 0, releaseEdges: 0,
    deviceId: 0, moveX: 0, moveZ: 0, turnIntent: 0, reelDelta: 0,
    pointerX: 0, pointerZ: 0, ...overrides,
  };
}

test('samples drain in sequence order', () => {
  const { producer, consumer } = makeRing();
  for (let i = 1; i <= 5; i++) producer.writeSample(sample({ sequence: i, moveX: i * 100 }));
  const seen = [];
  const count = consumer.drain((s) => seen.push({ sequence: s.sequence, moveX: s.moveX }));
  assert.equal(count, 5);
  assert.deepEqual(seen.map((s) => s.sequence), [1, 2, 3, 4, 5]);
  assert.deepEqual(seen.map((s) => s.moveX), [100, 200, 300, 400, 500]);
  assert.equal(consumer.pending(), 0);
});

test('drain of an empty ring is a no-op', () => {
  const { consumer } = makeRing();
  let calls = 0;
  assert.equal(consumer.drain(() => calls++), 0);
  assert.equal(calls, 0);
});

test('wraparound: the ring cycles slots without corruption', () => {
  const { producer, consumer } = makeRing(4);
  // Cycle 40 samples through a 4-slot ring, draining as we go.
  const seen = [];
  for (let i = 1; i <= 40; i++) {
    producer.writeSample(sample({ sequence: i }));
    consumer.drain((s) => seen.push({ ...s }));
  }
  assert.equal(seen.length, 40);
  assert.deepEqual(seen.map((s) => s.sequence), Array.from({ length: 40 }, (_, i) => i + 1));
});

test('overrun drops the oldest non-edge samples and counts them', () => {
  const { producer, consumer } = makeRing(4);
  // Fill beyond capacity without draining; no edges anywhere.
  for (let i = 1; i <= 7; i++) producer.writeSample(sample({ sequence: i }));
  assert.equal(consumer.dropped() > 0, true);
  const seen = [];
  consumer.drain((s) => seen.push(s.sequence));
  // The survivors are the newest contiguous tail of the stream.
  assert.deepEqual(seen, [4, 5, 6, 7]);
});

test('overrun never loses a latched edge: victim edges fold into the survivor', () => {
  const { producer, consumer } = makeRing(4);
  const fireBit = INPUT_VERB_BITS.fire;
  const pressFire = (1 << fireBit) >>> 0;
  // Sample 1 carries the fire press edge; samples 2-6 push it out of the ring.
  producer.writeSample(sample({ sequence: 1, pressEdges: pressFire, buttons: pressFire }));
  for (let i = 2; i <= 6; i++) producer.writeSample(sample({ sequence: i }));
  const seen = [];
  consumer.drain((s) => seen.push({ ...s }));
  const mergedPress = seen.reduce((bits, s) => (bits | s.pressEdges) >>> 0, 0);
  assert.ok(mergedPress & pressFire, 'fire press edge survived the overrun');
  // And it survived exactly once — folded into exactly one surviving sample.
  const carriers = seen.filter((s) => (s.pressEdges & pressFire) !== 0);
  assert.equal(carriers.length, 1);
});

test('a full ring of edge-carriers keeps every edge through the incoming sample', () => {
  const { producer, consumer } = makeRing(2);
  const firePress = (1 << INPUT_VERB_BITS.fire) >>> 0;
  const throwPress = (1 << INPUT_VERB_BITS.throwArm) >>> 0;
  const bombPress = (1 << INPUT_VERB_BITS.dropBomb) >>> 0;
  producer.writeSample(sample({ sequence: 1, pressEdges: firePress }));
  producer.writeSample(sample({ sequence: 2, pressEdges: throwPress }));
  // Ring full of edges; the next write must still preserve them all.
  producer.writeSample(sample({ sequence: 3, pressEdges: bombPress }));
  const seen = [];
  consumer.drain((s) => seen.push({ ...s }));
  const merged = seen.reduce((bits, s) => (bits | s.pressEdges) >>> 0, 0);
  assert.ok(merged & firePress, 'fire edge kept');
  assert.ok(merged & throwPress, 'throw edge kept');
  assert.ok(merged & bombPress, 'bomb edge kept');
});

test('producer and consumer in different realms share the ring (worker_threads)', async () => {
  const { Worker } = await import('node:worker_threads');
  const sab = createInputRingBuffer(8);
  const ringPath = new URL('../src/core/inputRing.js', import.meta.url).href;
  const worker = new Worker(`
    const { parentPort, workerData } = require('node:worker_threads');
    import('${ringPath}').then(({ createInputRingConsumer }) => {
      const consumer = createInputRingConsumer(workerData.sab);
      const seen = [];
      consumer.drain((s) => seen.push(s.sequence));
      parentPort.postMessage({ seen, pending: consumer.pending() });
    });
  `, { eval: true, workerData: { sab, ringPath } });
  const producer = createInputRingProducer(sab);
  for (let i = 1; i <= 6; i++) producer.writeSample(sample({ sequence: i }));
  const result = await new Promise((resolve, reject) => {
    worker.once('message', resolve);
    worker.once('error', reject);
  });
  await worker.terminate();
  assert.deepEqual(result.seen, [1, 2, 3, 4, 5, 6]);
  assert.equal(result.pending, 0);
});
