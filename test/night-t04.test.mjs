// T04 trial: throw on nth event, retry, duplicates, stale id generation and
// out-of-order impact chain, verified against a hand-derived reference model.
//
// Delivery expectations below are derived from the BEFORE semantics of
// requiredCombatOutcomes.js and must hold unchanged by the cursor fix:
//  - ack is per-event on dispatch success (main-pass cursor advances and the
//    record leaves `waiting` immediately); a declined (false) or throwing
//    dispatch leaves the record and its suffix queued, never acked-skipped.
//  - coalescing merges into the head BEFORE dispatch; laters marked
//    coalescedInto are skipped on retry, so a throw never double-merges.
//  - accept() deduplicates by (epoch, sequence): first arrival wins, any
//    redelivery at or below the cursor is ignored.
//  - delivery order is sequence order (lead-clock records may play ahead of
//    the presented prefix, in sequence order among themselves).
//  - same target id at a new generation never coalesces with the old life,
//    and presentedCombatCuePayload suppresses the old life's cues.
//
// Scan expectations are AFTER-fix exact tick-getter counts (consumer records
// are stored by reference, so a counting `tick` getter observes every
// pending-entry visit a drain makes). BEFORE counts, derived from the old
// code, are noted per test; the count assertions fail on the old code.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  combatCueRidesLeadClock,
  createRequiredCombatOutcomeConsumer,
  createRequiredCombatOutcomeProducer,
  presentedCombatCuePayload,
} from '../src/runtime/requiredCombatOutcomes.js';
import { killFactClaimId, leanPayload, restoreLeanPayload } from '../src/core/simGameplayFactChannel.js';

function coverage(epoch, coverageTick, gameplayCommit, outcomeSequence) {
  return { epoch, coverageTick, gameplayCommit, outcomeSequence };
}

function impactEvent(tick, index) {
  return {
    kind: 'physics:impact',
    tick,
    payload: { idA: index, idB: 99, pos: { x: index, z: 0 }, impulse: 10 },
  };
}

function damageRecord(sequence, { targetId = 40, generation = 9, attackerId = 99, applied = 1, x = 0, tick = 50 } = {}) {
  return {
    kind: 'combat:damage', tick, sequence, gameplayCommit: 1,
    payload: { targetId, targetGeneration: generation, attackerId, applied, pos: { x, z: 0 } },
  };
}

// Install a counting tick getter. Producer events cannot use this (capture
// spreads a private copy); consumer records are stored by reference.
function countedTick(record, counter) {
  const tick = record.tick;
  Object.defineProperty(record, 'tick', {
    enumerable: true, configurable: true,
    get() { counter.reads++; return tick; },
  });
  return record;
}

test('throw on the nth event: prefix acked per-event, suffix retained exactly, retry redelivers from nth', () => {
  const producer = createRequiredCombatOutcomeProducer();
  producer.reset(4);
  for (let i = 1; i <= 6; i++) assert.equal(producer.capture(impactEvent(i * 10, i)), true);
  assert.equal(producer.seal(coverage(4, 60, 1, 6)), 6);
  const batch = structuredClone(producer.pending());
  assert.deepEqual(batch.records.map((r) => r.sequence), [1, 2, 3, 4, 5, 6]);

  const delivered = [];
  let failThird = true;
  const consumer = createRequiredCombatOutcomeConsumer({
    dispatch(record) {
      if (failThird && record.sequence === 3) throw new Error('paint fault');
      delivered.push(record.sequence);
    },
  });
  assert.equal(consumer.accept(batch), true);
  assert.deepEqual(delivered, [], 'nothing paints before coverage advertises the commits');
  consumer.cover(coverage(4, 60, 1, 6));
  assert.deepEqual(delivered, [1, 2], 'events before the throwing record were accepted and acked');
  assert.deepEqual(consumer.acknowledgement(), { epoch: 4, sequence: 2 });
  assert.equal(consumer.getStats().waiting, 4, 'pending = seq 3..6, exactly');
  assert.equal(consumer.getStats().dispatchFailures, 1);

  // Producer-side reference: acking the consumer watermark leaves 3..6 pending.
  assert.equal(producer.ack({ epoch: 3, sequence: 2 }), false, 'stale epoch credit rejected');
  assert.equal(producer.ack({ epoch: 4, sequence: 99 }), false, 'credit beyond sealed rejected');
  assert.equal(producer.ack(consumer.acknowledgement()), true);
  assert.equal(producer.ack({ epoch: 4, sequence: 2 }), true, 'repeated credit is a no-op');
  assert.deepEqual(producer.pending().records.map((r) => r.sequence), [3, 4, 5, 6]);
  assert.equal(producer.getStats().retained, 4);
  assert.equal(producer.getStats().acknowledged, 2);

  failThird = false;
  consumer.cover(coverage(4, 60, 1, 6));
  assert.deepEqual(delivered, [1, 2, 3, 4, 5, 6], 'retry redelivers from seq 3: no skip, no duplicate of acked 1-2');
  assert.deepEqual(consumer.acknowledgement(), { epoch: 4, sequence: 6 });
  assert.equal(consumer.getStats().waiting, 0);
  assert.equal(producer.ack(consumer.acknowledgement()), true);
  assert.equal(producer.pending(), null);
  assert.equal(producer.getStats().retained, 0);
});

test('duplicates: first arrival wins while waiting, whole-batch retry after completion replays nothing', () => {
  const records = [1, 2, 3, 4].map((sequence) => ({
    ...damageRecord(sequence, { targetId: 40 + sequence }),
    payload: { targetId: 40 + sequence, targetGeneration: 9, attackerId: 99, applied: sequence, tag: `orig${sequence}`, pos: { x: 0, z: 0 } },
  }));
  const batch = { epoch: 4, records };
  const seen = [];
  const consumer = createRequiredCombatOutcomeConsumer({
    dispatch: (record) => seen.push({ s: record.sequence, tag: record.payload.tag }),
  });
  assert.equal(consumer.accept(batch), true);
  assert.equal(consumer.getStats().waiting, 4);
  assert.equal(consumer.accept(batch), true, 'same batch again while waiting is a no-op');
  assert.equal(consumer.getStats().waiting, 4);
  const impostor = { ...records[1], payload: { ...records[1].payload, tag: 'impostor' } };
  assert.equal(consumer.accept({ epoch: 4, records: [impostor] }), true);
  assert.equal(consumer.getStats().waiting, 4, 'duplicate sequence does not replace or enqueue');

  consumer.cover(coverage(4, 50, 1, 4));
  assert.deepEqual(seen, [
    { s: 1, tag: 'orig1' }, { s: 2, tag: 'orig2' }, { s: 3, tag: 'orig3' }, { s: 4, tag: 'orig4' },
  ], 'first arrival per sequence is the one delivered');
  assert.deepEqual(consumer.acknowledgement(), { epoch: 4, sequence: 4 });
  consumer.accept(batch);
  consumer.cover(coverage(4, 50, 1, 4));
  assert.equal(seen.length, 4, 'post-completion retry replays nothing');
  assert.equal(consumer.getStats().waiting, 0);
});

test('stale generation: same id at a new generation never coalesces, and old-life cues are suppressed when presented', () => {
  const producer = createRequiredCombatOutcomeProducer();
  producer.reset(4);
  const events = [
    { kind: 'combat:damage', tick: 50, payload: { targetId: 40, targetGeneration: 9, attackerId: 99, applied: 10, pos: { x: 0, z: 0 } } },
    { kind: 'combat:damage', tick: 50, payload: { targetId: 40, targetGeneration: 9, attackerId: 99, applied: 20, pos: { x: 10, z: 0 } } },
    { kind: 'combat:damage', tick: 50, payload: { targetId: 40, targetGeneration: 10, attackerId: 99, applied: 7, pos: { x: 90, z: 0 } } },
  ];
  for (const event of events) assert.equal(producer.capture(event), true);
  assert.equal(producer.seal(coverage(4, 50, 1, 3)), 3);
  const batch = structuredClone(producer.pending());
  const seen = [];
  const consumer = createRequiredCombatOutcomeConsumer({
    dispatch: (record) => seen.push({
      s: record.sequence, g: record.payload.targetGeneration,
      n: record.payload.coalescedCount ?? 1, v: record.payload.applied, x: record.payload.pos.x,
    }),
  });
  consumer.accept(batch);
  consumer.cover(coverage(4, 50, 1, 3));
  assert.deepEqual(seen, [
    { s: 1, g: 9, n: 2, v: 30, x: 5 },
    { s: 3, g: 10, n: 1, v: 7, x: 90 },
  ], 'gen-9 pair coalesces; recycled id at gen 10 delivers separately, never merged into gen 9');
  assert.deepEqual(consumer.acknowledgement(), { epoch: 4, sequence: 3 });

  const shown = (generation) => ({
    byId: new Map([[40, { occupantGeneration: generation, pos: { x: 100, z: 100 }, rot: 0, radius: 2 }]]),
  });
  const stalePayload = {
    targetId: 40, cueTargetId: 40, cueTargetGeneration: 9,
    cueOffsetX: 1, cueOffsetZ: 2, pos: { x: 0, z: 0 },
  };
  assert.equal(presentedCombatCuePayload('combat:damage', stalePayload, shown(10)), null,
    'a gen-9 cue against the gen-10 occupant is suppressed');
  const live = presentedCombatCuePayload('combat:damage', stalePayload, shown(9));
  assert.equal(live.pos.x, 101, 'the matching life still presents at its interpolated centre');
});

test('out-of-order impact chain with a throwing head: merges once in sequence order, retry never double-merges', () => {
  const producer = createRequiredCombatOutcomeProducer();
  producer.reset(4);
  const dmg = (targetId, applied, x) => ({
    kind: 'combat:damage', tick: 50,
    payload: { targetId, targetGeneration: 9, attackerId: 21, applied, pos: { x, z: 0 } },
  });
  for (const event of [dmg(40, 10, 0), dmg(40, 20, 10), dmg(40, 30, 20), dmg(41, 1, 0)]) {
    assert.equal(producer.capture(event), true);
  }
  assert.equal(producer.seal(coverage(4, 50, 1, 4)), 4);
  const records = structuredClone(producer.pending()).records;

  const seen = [];
  let failHead = true;
  const consumer = createRequiredCombatOutcomeConsumer({
    dispatch(record) {
      if (failHead && record.sequence === 1) throw new Error('paint fault');
      seen.push({
        s: record.sequence, n: record.payload.coalescedCount ?? 1,
        v: record.payload.applied, x: record.payload.pos.x,
      });
    },
  });
  // Reverse-order single-record batches: delivery must still follow sequence.
  for (const record of [records[2], records[0], records[1], records[3]]) {
    assert.equal(consumer.accept({ epoch: 4, records: [record] }), true);
  }
  assert.equal(consumer.getStats().waiting, 4);
  consumer.cover(coverage(4, 50, 1, 4));
  assert.deepEqual(seen, [], 'head threw: nothing delivered, nothing acked');
  assert.equal(consumer.acknowledgement(), null);
  assert.equal(consumer.getStats().waiting, 4, 'coalesced laters stay queued behind the unacked head');
  assert.equal(consumer.getStats().dispatchFailures, 1);

  failHead = false;
  consumer.cover(coverage(4, 50, 1, 4));
  assert.deepEqual(seen, [
    { s: 1, n: 3, v: 60, x: 10 },
    { s: 4, n: 1, v: 1, x: 0 },
  ], 'merged exactly once in sequence order (applied 10+20+30, weighted x 10), then the barrier record');
  assert.deepEqual(consumer.acknowledgement(), { epoch: 4, sequence: 4 });
  assert.equal(consumer.getStats().waiting, 0);
});

test('partial drain retains the exact remaining sequence', () => {
  const producer = createRequiredCombatOutcomeProducer();
  producer.reset(4);
  for (let i = 1; i <= 6; i++) assert.equal(producer.capture(impactEvent(i * 10, i)), true);
  assert.equal(producer.seal(coverage(4, 60, 1, 6)), 6);
  const batch = structuredClone(producer.pending());
  const delivered = [];
  const consumer = createRequiredCombatOutcomeConsumer({
    dispatch: (record) => delivered.push(record.sequence),
  });
  consumer.accept(batch);
  consumer.cover(coverage(4, 30, 1, 6));
  assert.deepEqual(delivered, [1, 2, 3], 'only records due at tick 30 drain');
  assert.deepEqual(consumer.acknowledgement(), { epoch: 4, sequence: 3 });
  assert.equal(consumer.getStats().waiting, 3);
  assert.equal(producer.ack(consumer.acknowledgement()), true);
  assert.deepEqual(producer.pending().records.map((r) => r.sequence), [4, 5, 6]);

  consumer.cover(coverage(4, 60, 1, 6));
  assert.deepEqual(delivered, [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(consumer.acknowledgement(), { epoch: 4, sequence: 6 });
  assert.equal(consumer.getStats().waiting, 0);
});

test('producer head cursor: partial acks, compaction turnover, and exact pending suffix at every step', () => {
  const producer = createRequiredCombatOutcomeProducer({ capacity: 4 });
  producer.reset(1);
  const seqs = () => producer.pending()?.records.map((r) => r.sequence) ?? null;
  for (let i = 1; i <= 4; i++) assert.equal(producer.capture(impactEvent(10, i)), true);
  assert.equal(producer.seal(coverage(1, 10, 1, 4)), 4);
  assert.deepEqual(seqs(), [1, 2, 3, 4]);
  assert.equal(producer.ack({ epoch: 1, sequence: 3 }), true);
  assert.deepEqual(seqs(), [4]);
  assert.equal(producer.getStats().retained, 1);
  for (let i = 5; i <= 7; i++) assert.equal(producer.capture(impactEvent(10, i)), true);
  assert.equal(producer.seal(coverage(1, 10, 2, 7)), 3);
  assert.deepEqual(seqs(), [4, 5, 6, 7]);
  // Head has advanced 3 + 3 = 6 entries past a capacity-4 array: compaction
  // drops the dead prefix, leaving exactly seq 7 logically pending.
  assert.equal(producer.ack({ epoch: 1, sequence: 6 }), true);
  assert.deepEqual(seqs(), [7]);
  assert.equal(producer.getStats().retained, 1);
  assert.equal(producer.getStats().acknowledged, 6);
  assert.equal(producer.ack({ epoch: 1, sequence: 7 }), true);
  assert.equal(producer.pending(), null);
  assert.equal(producer.capture(impactEvent(10, 8)), true, 'capacity freed exactly by the acks');
  assert.equal(producer.capture(impactEvent(10, 9)), true);
  assert.equal(producer.seal(coverage(1, 10, 3, 9)), 2);
  assert.deepEqual(seqs(), [8, 9]);
  assert.equal(producer.getStats().overflow, 0);
  assert.equal(producer.getStats().invalid, 0);
});

test('doctrine lookahead held by a coverage gap: start is superseded once the end arrives, never painted', () => {
  const startPayload = {
    entityId: 8, sourceGeneration: 3, sourceX: 10, sourceZ: 20,
    targetId: 1, targetGeneration: 5, targetX: 4, targetZ: 6,
    kind: 'detonator_fuse', doctrineId: 'detonator_run', phase: 'fuse_cue', tick: 10, durationTicks: 60,
  };
  const start = { kind: 'ai:telegraph', tick: 10, sequence: 1, gameplayCommit: 1, payload: startPayload };
  const filler = damageRecord(2, { targetId: 55, generation: 1, tick: 10 });
  const end = {
    kind: 'ai:doctrinePhase', tick: 40, sequence: 3, gameplayCommit: 2,
    payload: { ...startPayload, tick: 40, phase: 'breakaway' },
  };
  const seen = [];
  const consumer = createRequiredCombatOutcomeConsumer({
    dispatch: (record) => seen.push(record.sequence),
  });
  consumer.cover(coverage(3, 50, 2, 3));
  assert.equal(consumer.accept({ epoch: 3, records: [start, end] }), true);
  assert.deepEqual(seen, [], 'advertised prefix incomplete (seq 2 missing): start held, not painted');
  assert.equal(consumer.acknowledgement(), null);
  assert.equal(consumer.getStats().waiting, 2);
  assert.equal(consumer.accept({ epoch: 3, records: [filler] }), true);
  assert.deepEqual(seen, [2, 3], 'complete prefix supersedes the start; filler and end paint in sequence order');
  assert.deepEqual(consumer.acknowledgement(), { epoch: 3, sequence: 3 });
  assert.equal(consumer.getStats().waiting, 0);
});

test('scan count: a drain visits each pending tick once, with no per-drain coalesce index rescan', () => {
  // BEFORE: first coalesce() in the drain built an index by scanning every
  // waiting record (8 due() tick reads) on top of the 8 main-pass due reads
  // = 16 reads. AFTER: maintained target groups mean coalesce touches only
  // the head's own group (self, skipped by sequence) = 8 reads, the
  // main-pass dues alone.
  const counter = { reads: 0 };
  const records = [];
  for (let i = 1; i <= 8; i++) {
    records.push(countedTick(damageRecord(i, { targetId: 40 + i }), counter));
  }
  const delivered = [];
  const consumer = createRequiredCombatOutcomeConsumer({
    dispatch: (record) => delivered.push(record.sequence),
  });
  assert.equal(consumer.accept({ epoch: 4, records }), true);
  counter.reads = 0;
  consumer.cover(coverage(4, 50, 1, 8));
  assert.deepEqual(delivered, [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(counter.reads, 8, 'one due() tick read per delivered record; no waiting-list rescan');
  assert.deepEqual(consumer.acknowledgement(), { epoch: 4, sequence: 8 });
  assert.equal(consumer.getStats().waiting, 0);
});

test('scan count: lead pass resumes after played/skipped entries instead of re-walking the prefix per drain', () => {
  // BEFORE: every drain re-walked seq 1..6 in the lead pass (6 break-check
  // tick reads) and rebuilt the coalesce index at seq 2 (6 more due reads):
  // drain 1 = 13 reads (incl. main-pass head due), identical retry = 13.
  // AFTER: drain 1 = 7 (main due + 6 lead break-checks, no index scan);
  // identical retry = 1 (main-pass head due only; lead cursor already past
  // every entry, so the lead pass visits nothing).
  const P = 21;
  const counter = { reads: 0 };
  const presented = (sequence) => countedTick({
    kind: 'physics:impact', tick: 50, sequence, gameplayCommit: 1,
    payload: { idA: sequence, idB: 99, pos: { x: 0, z: 0 } },
  }, counter);
  const lead = (sequence, targetId) => countedTick(
    damageRecord(sequence, { targetId, attackerId: P }), counter);
  const records = [presented(1), lead(2, 40), lead(3, 41), presented(4), lead(5, 42), presented(6)];
  const delivered = [];
  const consumer = createRequiredCombatOutcomeConsumer({
    ridesLeadClock: (record) => combatCueRidesLeadClock(record.kind, record.payload, P),
    dispatch: (record) => delivered.push(record.sequence),
  });
  assert.equal(consumer.accept({ epoch: 4, records }), true);
  const cover = { ...coverage(4, 50, 1, 6), presentedTick: 40, leadTick: 50 };

  counter.reads = 0;
  consumer.cover(cover);
  assert.deepEqual(delivered, [2, 3, 5], 'lead cues play ahead of the held presented head, in sequence order');
  assert.equal(consumer.acknowledgement(), null, 'prefix credit waits for seq 1');
  assert.equal(consumer.getStats().waiting, 6);
  assert.equal(counter.reads, 7);

  counter.reads = 0;
  consumer.cover(cover);
  assert.deepEqual(delivered, [2, 3, 5], 'identical retry replays nothing');
  assert.equal(counter.reads, 1, 'lead pass resumes past played/skipped entries; only the main head is due-checked');

  counter.reads = 0;
  consumer.cover({ ...coverage(4, 50, 1, 6), presentedTick: 50, leadTick: 50 });
  assert.deepEqual(delivered, [2, 3, 5, 1, 4, 6]);
  assert.deepEqual(consumer.acknowledgement(), { epoch: 4, sequence: 6 });
  assert.equal(consumer.getStats().waiting, 0);
  assert.equal(counter.reads, 3, 'main-pass dues for the three presented records; played entries skip without a tick read');
});

test('simGameplayFactChannel holds no pending list: payload encoding is single-pass and stateless between calls', () => {
  let reads = 0;
  const counted = {};
  for (const key of ['a', 'b']) {
    Object.defineProperty(counted, key, {
      enumerable: true, configurable: true,
      get() { reads++; return key === 'a' ? 1 : 2; },
    });
  }
  const wire = leanPayload(counted);
  assert.ok(reads > 0, 'encoding reads the payload it was given');
  reads = 0;
  leanPayload({ plain: 1 });
  leanPayload({ plain: 2 });
  assert.equal(reads, 0, 'later calls never rescan an earlier payload; nothing is retained');

  const roundTrip = restoreLeanPayload(structuredClone(
    leanPayload({ x: 1, bad: NaN, nested: { y: Infinity } })));
  assert.equal(roundTrip.payload.x, 1);
  assert.ok(Number.isNaN(roundTrip.payload.bad));
  assert.equal(roundTrip.payload.nested.y, Infinity);
  assert.equal(roundTrip.payload.$e, undefined);

  // Kill-claim identity is generation-scoped: a recycled id is a new life.
  const claim = (generation) => killFactClaimId(4, { id: 7, occupantGeneration: generation, simTime: 1.5 });
  assert.notEqual(claim(1), claim(2));
  assert.equal(claim(1), claim(1));
});
