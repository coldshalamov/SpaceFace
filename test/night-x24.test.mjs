// X24 — worker journal retention. The sim-lane journal on the main thread is
// fed by real wire packs (the exact shape leanTransport flushJournal emits and
// simLaneJournal.applyPack consumes), read back through the yielded reader the
// presentation publisher parks between presents, and acked through
// discardThrough the way presentationRunner acknowledges the actually-applied
// sequence. A parked visit must survive an ack that evicts already-visited
// head segments, and must stop loudly when a segment it still owes is released
// by a rebuild or close.
import assert from 'node:assert/strict';
import test from 'node:test';

import { PRESENTATION_JOURNAL_KINDS } from '../src/core/presentationJournal.js';
import { createSimLaneJournal } from '../src/core/simLaneJournal.js';

const STRIDE = 18;

// One wire pack in journal sequence space [start, end). Scalar columns mirror
// the producer record layout applyPack/visitRange consume: tick, sequence
// (producer 1-based), entityId, generation, revision, pose..., visualRevision.
function handPack(start, end, kindCode) {
  const n = end - start;
  const scalars = new Float64Array(n * STRIDE);
  for (let i = 0; i < n; i++) {
    const seq = start + i;
    scalars.set([
      seq + 1, seq + 1, 100 + seq, 1, 1,
      seq * 10, seq, 0, seq * 10 - 1, seq - 1, 0,
      seq / 100, 0, 0, 0, 0, 0, 0,
    ], i * STRIDE);
  }
  return {
    start, end, count: n, scalars,
    kinds: new Uint8Array(n).fill(kindCode),
    typeIndex: new Uint16Array(n), typeTable: ['ship'],
  };
}

function fixture() {
  // Independent oracle: the records the packs carry, in order.
  const oracle = [];
  for (let seq = 0; seq < 12; seq++) {
    oracle.push([seq + 1, 100 + seq, seq * 10, PRESENTATION_JOURNAL_KINDS.TRANSFORM, 'ship'].join(':'));
  }
  return { oracle, journal: createSimLaneJournal() };
}

function applyThreeChunks({ journal }) {
  assert.equal(journal.applyPack(handPack(0, 4, 3)), true);
  assert.equal(journal.applyPack(handPack(4, 8, 3)), true);
  assert.equal(journal.applyPack(handPack(8, 12, 3)), true);
}

function tuple(record) {
  return [record.sequence, record.entityId, record.x, record.kind, record.entityType].join(':');
}

function driveTo(gen, seen, count) {
  while (seen.length < count) {
    const step = gen.next();
    if (step.done) return step;
  }
  return null;
}

function finish(gen) {
  let step;
  do { step = gen.next(); } while (!step.done);
  return step.value;
}

test('pack, visitRange and the yielded reader deliver the producer records byte-for-byte', () => {
  const fx = fixture();
  applyThreeChunks(fx);
  assert.equal(fx.journal.getWriteSequence(), 12);
  assert.equal(fx.journal.getPendingCount(), 12);
  assert.equal(fx.journal.getOldestSequence(), 0);
  assert.equal(fx.journal.hasRange(0, 12), true);
  assert.deepEqual(fx.journal.getDiagnostics(),
    { appliedPacks: 3, evictedPacks: 0, rebuildPacks: 0, retainedSegments: 3, writeSequence: 12 });

  const seen = [];
  const visited = fx.journal.visitRange(0, 12, {}, (r) => seen.push(tuple(r)));
  assert.equal(visited, 12);
  assert.deepEqual(seen, fx.oracle);

  const stepped = [];
  const gen = fx.journal.visitRangeSteps(0, 12, {}, (r) => stepped.push(tuple(r)), 5);
  assert.equal(finish(gen), 12);
  assert.deepEqual(stepped, fx.oracle, 'the yielded reader delivers the same records as the atomic visit');
});

test('a partial ack landing mid-visit evicts only visited segments and the parked visit completes', () => {
  const fx = fixture();
  applyThreeChunks(fx);
  const seen = [];
  const gen = fx.journal.visitRangeSteps(0, 12, {}, (r) => seen.push(tuple(r)), 2);
  driveTo(gen, seen, 6); // parked inside the second segment, six records applied

  // The runner's ack: discard through what was actually applied.
  fx.journal.discardThrough(6);
  assert.equal(fx.journal.getDiagnostics().evictedPacks, 1, 'only the fully-applied head segment is evicted');
  assert.equal(fx.journal.getDiagnostics().retainedSegments, 2);
  assert.equal(fx.journal.getPendingCount(), 8);

  assert.equal(finish(gen), 12, 'the parked visit still owes — and delivers — every remaining record');
  assert.deepEqual(seen, fx.oracle);
});

test('an ack at a segment boundary does not skip the next segment of a parked visit', () => {
  const fx = fixture();
  applyThreeChunks(fx);
  const seen = [];
  const gen = fx.journal.visitRangeSteps(0, 12, {}, (r) => seen.push(tuple(r)), 4);
  driveTo(gen, seen, 4); // parked exactly at the first segment boundary

  fx.journal.discardThrough(4);
  assert.equal(fx.journal.getDiagnostics().retainedSegments, 2);

  assert.equal(finish(gen), 12);
  assert.deepEqual(seen, fx.oracle, 'no segment is skipped when the head segment is evicted under a parked visit');
});

test('a suspended visit stops on replacement rebuild, at a boundary and mid-segment', () => {
  for (const sliceEvery of [4, 2]) {
    const fx = fixture();
    applyThreeChunks(fx);
    const seen = [];
    const gen = fx.journal.visitRangeSteps(0, 12, {}, (r) => seen.push(tuple(r)), sliceEvery);
    driveTo(gen, seen, sliceEvery);
    assert.equal(seen.length, sliceEvery);

    assert.equal(fx.journal.applyRebuildPack({ start: 0, end: 4, pack: handPack(0, 4, 1) }), true);
    assert.equal(fx.journal.getDiagnostics().retainedSegments, 1, 'the replacement replaces the retained set');

    assert.throws(() => gen.next(), /not retained/,
      'a visit suspended across a rebuild must stop, not silently truncate');
    assert.equal(seen.length, sliceEvery, 'nothing from the replaced range is delivered after invalidation');

    // The journal now serves exactly the rebuild range.
    const rebuilt = [];
    const visited = fx.journal.visitRange(0, 4, {}, (r) => rebuilt.push(tuple(r)));
    assert.equal(visited, 4);
    assert.equal(fx.journal.hasRange(0, 4), true);
    assert.equal(fx.journal.needsRebuild(), false);
  }
});

test('a suspended visit stops on close instead of reporting a silent partial apply', () => {
  const fx = fixture();
  applyThreeChunks(fx);
  const seen = [];
  const gen = fx.journal.visitRangeSteps(0, 12, {}, (r) => seen.push(tuple(r)), 4);
  driveTo(gen, seen, 4);

  fx.journal.close();
  assert.equal(fx.journal.isClosed(), true);
  assert.equal(fx.journal.getDiagnostics().retainedSegments, 0);
  assert.throws(() => gen.next(), /not retained/);
  assert.equal(seen.length, 4);
});

test('gap recovery: a late fill restores the contiguous range in sequence order', () => {
  const fx = fixture();
  assert.equal(fx.journal.applyPack(handPack(0, 4, 3)), true);
  assert.equal(fx.journal.applyPack(handPack(8, 12, 3)), true);
  assert.equal(fx.journal.hasRange(0, 12), false, 'the gap is reported, not papered over');
  assert.equal(fx.journal.hasRange(0, 4), true);
  assert.equal(fx.journal.hasRange(8, 12), true);

  assert.equal(fx.journal.applyPack(handPack(4, 8, 3)), true);
  assert.equal(fx.journal.hasRange(0, 12), true, 'the filled range is contiguous');

  const seen = [];
  fx.journal.visitRange(0, 12, {}, (r) => seen.push(tuple(r)));
  assert.deepEqual(seen, fx.oracle, 'visits deliver the filled range in sequence order, gaps included once');
  assert.equal(fx.journal.getPendingCount(), 12);
  assert.equal(fx.journal.getDiagnostics().retainedSegments, 3);
});

test('duplicate and backwards acks never re-report and never double-evict', () => {
  const fx = fixture();
  applyThreeChunks(fx);
  const acks = [];
  fx.journal.onAck((end) => acks.push(end));

  fx.journal.discardThrough(4);
  fx.journal.discardThrough(4);
  fx.journal.discardThrough(2);
  assert.deepEqual(acks, [4], 'the ack frontier reports each advance once');
  assert.equal(fx.journal.getDiagnostics().evictedPacks, 1);
  assert.equal(fx.journal.getDiagnostics().retainedSegments, 2);
  assert.equal(fx.journal.getPendingCount(), 8);

  fx.journal.discardThrough(8);
  assert.deepEqual(acks, [4, 8]);
  assert.equal(fx.journal.getDiagnostics().evictedPacks, 2);
  assert.equal(fx.journal.getPendingCount(), 4);

  fx.journal.discardThrough(12);
  assert.deepEqual(acks, [4, 8, 12]);
  assert.equal(fx.journal.getDiagnostics().retainedSegments, 0, 'a full ack retains no released segment');
  assert.equal(fx.journal.getPendingCount(), 0);
  assert.equal(fx.journal.visitRange(0, 12, {}, () => {}), 0, 'the evicted range delivers nothing');
});

test('callback ownership ends at close: hooks never fire and no pack lands afterwards', () => {
  const fx = fixture();
  applyThreeChunks(fx);
  let acks = 0;
  let rebuilds = 0;
  fx.journal.onAck(() => acks++);
  fx.journal.onRebuildRequest(() => rebuilds++);

  fx.journal.close();
  fx.journal.discardThrough(12);
  fx.journal.requestRebuild();
  fx.journal.onAck(() => acks++);
  fx.journal.onRebuildRequest(() => rebuilds++);
  fx.journal.discardThrough(12);
  fx.journal.requestRebuild();

  assert.equal(acks, 0);
  assert.equal(rebuilds, 0);
  assert.equal(fx.journal.needsRebuild(), false);
  assert.equal(fx.journal.applyPack(handPack(0, 4, 3)), false);
  assert.equal(fx.journal.applyRebuildPack({ start: 0, end: 4, pack: handPack(0, 4, 1) }), false);
  assert.equal(fx.journal.getDiagnostics().retainedSegments, 0);
  assert.equal(fx.journal.getDiagnostics().appliedPacks, 3, 'nothing applied after close');
});

test('a pack whose span disagrees with its count never applies', () => {
  const fx = fixture();
  const pack = handPack(0, 4, 3);
  assert.equal(fx.journal.applyPack({ ...pack, end: pack.end + 1 }), false);
  assert.equal(fx.journal.applyPack({ ...pack, end: pack.end - 1 }), false);
  assert.equal(fx.journal.getDiagnostics().appliedPacks, 0);
  assert.equal(fx.journal.getDiagnostics().retainedSegments, 0);
  assert.equal(fx.journal.applyPack(pack), true, 'the well-formed pack still applies');
});
