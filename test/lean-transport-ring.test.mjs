// Track A step A2: the sim event ring (src/core/simEventRing.js).
// Wrap, spill ordering, torn length, payload round trip for every kind, epochs, u32 seq wrap,
// and a 100k-event soak with a slow consumer (in-thread and across a real worker thread).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MessageChannel, Worker } from 'node:worker_threads';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  EVENT_KIND,
  HOT_SCHEMA,
  RECORD_HEADER_BYTES,
  SIM_EVENT_RING_HEADER_BYTES,
  SimEventRingConsumer,
  SimEventRingProducer,
  createSimEventRing,
  createSimEventRingBuffer,
  decodeSimEventRecords,
} from '../src/core/simEventRing.js';
import { createLeanTurnPublisher } from '../src/core/leanTurnPublish.js';
import { buildSimInitParts, buildSimInitPayload } from '../src/runtime/simWorkerChannel.js';

const MODULE_PATH = fileURLToPath(new URL('../src/core/simEventRing.js', import.meta.url));

test('shared worker init allocates only the render table, event ring and progress word', t => {
  const sizes = [];
  const Shared = globalThis.SharedArrayBuffer;
  t.after(() => { globalThis.SharedArrayBuffer = Shared; });
  globalThis.SharedArrayBuffer = new Proxy(Shared, {
    construct(target, args) {
      sizes.push(args[0]);
      return Reflect.construct(target, args);
    },
  });
  const parts = buildSimInitParts({ sab: true, renderTableCapacity: 8, eventRingCapacity: 1024 });
  const init = buildSimInitPayload({ parts, seq: 1, sab: true });
  assert.equal(init.progressWord.buffer.byteLength, 4);
  assert.deepEqual(sizes.sort(), [init.renderTable.buffer.byteLength, init.eventRing.byteLength, 4].sort());
});

// Literals shaped like the real emit sites.
function spawnInfo(id) {
  return {
    v: 2,
    entityId: id,
    occupantGeneration: 7,
    type: 'ship',
    alive: true,
    team: 2,
    factionId: 'ash_raiders',
    x: 12.5, y: -0, z: -401.25, vx: 3, vz: -4, rot: 1.25, radius: 14,
    callsign: 'Ember-3', name: null, trafficRole: null, role: 'striker',
    presentationTier: 1,
    sectorId: 'foundry',
    isPlayer: false,
    farResident: false,
    fieldResident: false,
    noMesh: false,
    flags: { boss: false, elite: true, tag: 'x', missing: null },
    fixedBody: true,
    bodyMassT: 42.5,
    vitals: { hull: 80, shield: 12.5, fuel: 0.5, aiState: { mode: 'attack' } },
    data: { callsign: 'Ember-3', shipClass: 'cutter', ai: { role: 'striker' }, loadout: [1, 2, 3] },
  };
}
const PLAYER_SPAWN = {
  ...spawnInfo(1), isPlayer: true, visualRevision: 4, dressingResident: true, dressingSourceIdentity: 9,
  promotedFieldRock: true, physicsBody: { dynamic: true, mass: 3, revision: 2, shapes: [{ r: 1 }] },
  ceresCradleReceipt: { slots: [1, 2] },
};
const IMPACT = {
  consequenceKernelVersion: 1, backend: 'custom', tick: 812, aId: 14, bId: null, pairKey: '14\u000022',
  dp: 3.5, trauma: 0.25, impulse: 120, playerInvolved: true, playerCaused: false, playerDeltaV: 2.5,
  causalActorId: null, pos: { x: 1, z: -2 }, normal: { x: 0.6, z: -0.8 },
  // measured channel present on this receipt only
  relativeSpeed: 41.5,
};
const IMPACT_HOLE = { ...IMPACT };
delete IMPACT_HOLE.relativeSpeed;
delete IMPACT_HOLE.causalActorId; // an unmeasured key stays a hole
const DAMAGE = {
  attackerId: 9007199254740991, targetId: 33, amount: 18, channels: { kinetic: 18 },
  shieldDamage: 10, armorDamage: 0, hullDamage: 8, subsystemDamage: 0,
  before: { hull: 100, shield: 10 }, after: { hull: 92, shield: 0 },
  shieldHit: true, armorHit: false, hullHit: true, dominantLayer: 'hull', brokeShield: true,
  shieldAbsorbed: true, isPlayer: false, pos: { x: 5, z: 6 }, approach: null, normal: null,
  factionId: null, factionLawful: false, targetHostileToPlayer: true, subsystemId: null,
  origin: { kind: 'weapon', id: 'w1' }, weaponId: 'autocannon', targetGeneration: null, tick: null,
  impactorId: null, impactorGeneration: null,
};
const KILL = {
  id: 33, killerId: null, type: 'ship', pos: { x: 5, z: 6 }, factionId: 'ash_raiders',
  factionLawful: false, bountyCr: 0, victimClass: 'cutter', occupantGeneration: 7, simTime: 12.3456,
  claimId: '1|33|7|12.3456', impactorId: 14,
};
const DESTROY = { id: 33, type: 'ship', pos: { x: 5, z: 6 }, radius: 14, factionId: undefined, reason: 'run_reset' };
const VITALS = { entityId: 33, occupantGeneration: 7, hull: NaN, hullMax: 100, shield: -0, shieldMax: Infinity };
const COMMAND = { sequence: 4410, tick: 812, lifecycleGeneration: 3 };

const HOT_CASES = [
  [EVENT_KIND.SPAWN, spawnInfo(55)],
  [EVENT_KIND.SPAWN, PLAYER_SPAWN],
  [EVENT_KIND.DESTROY, DESTROY],
  [EVENT_KIND.VITALS, VITALS],
  [EVENT_KIND.IMPACT, IMPACT],
  [EVENT_KIND.IMPACT, IMPACT_HOLE],
  [EVENT_KIND.DAMAGE, DAMAGE],
  [EVENT_KIND.KILL, KILL],
  [EVENT_KIND.KILL, { id: 2, killerId: 1, killerTeam: 0 }],
  [EVENT_KIND.COMMAND_APPLIED, COMMAND],
  [EVENT_KIND.DESTROY, {}],
  // Listed key with a shape the binary layout does not take: it rides the JSON tail.
  [EVENT_KIND.KILL, { id: 3, pos: { x: 1, y: 2, z: 3, w: 4 }, type: ['odd'] }],
  [EVENT_KIND.DESTROY, { id: 4, pos: { x: 1, y: 2, z: 3 } }],
];
const BUS_CASES = [
  ['toast', { text: 'Bounty +40 cr', tone: 'gain', nested: { deep: [1, { a: 'b' }] } }],
  ['audio:cue', { id: 'thud', gain: 0.5 }],
  ['comms:log', 'plain string payload'],
  ['ui:list', [1, 2, { three: 3 }]],
  ['game:tick', undefined],
  ['game:null', null],
  ['game:number', 17.25],
  ['unicode:événement', { text: 'Cérès — \u{1F680} launch' }],
];

function emitAll(producer, cases) {
  for (const [kind, payload] of cases) producer.writeRecord(kind, 100 + kind, payload);
  for (const [type, payload] of BUS_CASES) producer.writeBusEvent(type, 200, payload);
}

function expectedStream(cases) {
  return [
    ...cases.map(([kind, payload]) => ({ kind, payload })),
    ...BUS_CASES.map(([type, payload]) => ({ kind: EVENT_KIND.BUS_EVENT, type, payload })),
  ];
}

test('payload round trip for every kind through the ring', () => {
  const { producer, consumer } = createSimEventRing({ capacity: 1 << 16 });
  emitAll(producer, HOT_CASES);
  const got = consumer.drainAll();
  const want = expectedStream(HOT_CASES);
  assert.equal(got.length, want.length);
  for (let i = 0; i < want.length; i++) {
    assert.equal(got[i].kind, want[i].kind, `record ${i} kind`);
    assert.equal(got[i].seq, i);
    assert.equal(got[i].spilled, false);
    assert.deepEqual(got[i].payload, want[i].payload, `record ${i} payload`);
    if (want[i].type) assert.equal(got[i].type, want[i].type);
  }
  // Binary fields keep what JSON would lose.
  const vitals = got.find((r) => r.kind === EVENT_KIND.VITALS).payload;
  assert.ok(Number.isNaN(vitals.hull));
  assert.ok(Object.is(vitals.shield, -0));
  assert.equal(vitals.shieldMax, Infinity);
  const destroy = got.find((r) => r.kind === EVENT_KIND.DESTROY).payload;
  assert.ok(Object.hasOwn(destroy, 'factionId') && destroy.factionId === undefined);
  const hole = got[5].payload;
  assert.equal(Object.hasOwn(hole, 'causalActorId'), false, 'an absent key stays a hole');
  assert.equal(got[6].payload.attackerId, 9007199254740991, 'ids stay full safe integers');
  assert.equal(got[2].type, 'entity:destroyed');
  assert.equal(got[7].type, 'entity:killed');
  assert.equal(got[0].type, null);
  assert.equal(got[0].tick, 100 + EVENT_KIND.SPAWN);
});

test('writeEvent routes hot bus events to their binary kind and keeps the type', () => {
  const { producer, consumer } = createSimEventRing({ capacity: 1 << 14 });
  producer.writeEvent('entity:killed', 1, KILL);
  producer.writeEvent('physics:impact', 1, IMPACT);
  producer.writeEvent('combat:damage', 1, DAMAGE);
  producer.writeEvent('entity:destroyed', 1, { id: 5, reason: 'gone' });
  producer.writeEvent('toast', 1, { text: 'hi' });
  const got = consumer.drainAll();
  assert.deepEqual(got.map((r) => r.kind), [
    EVENT_KIND.KILL, EVENT_KIND.IMPACT, EVENT_KIND.DAMAGE, EVENT_KIND.DESTROY, EVENT_KIND.BUS_EVENT,
  ]);
  assert.deepEqual(got.map((r) => r.type), [
    'entity:killed', 'physics:impact', 'combat:damage', 'entity:destroyed', 'toast',
  ]);
  assert.deepEqual(got[0].payload, KILL);
  assert.deepEqual(got[1].payload, IMPACT);
  assert.deepEqual(got[2].payload, DAMAGE);
});

test('hot schemas fit the tag table and have no duplicate keys', () => {
  for (const [kind, schema] of Object.entries(HOT_SCHEMA)) {
    assert.ok(schema.length > 0 && schema.length <= 64, `kind ${kind}`);
    assert.equal(new Set(schema).size, schema.length, `kind ${kind} duplicates`);
  }
});

test('ring-only and forced-spill paths decode the same stream identically', () => {
  const ringSide = createSimEventRing({ capacity: 1 << 16 });
  emitAll(ringSide.producer, HOT_CASES);
  const fromRing = ringSide.consumer.drainAll();

  const spillOnly = new SimEventRingProducer(null);
  emitAll(spillOnly, HOT_CASES);
  const batch = spillOnly.takeSpill();
  assert.equal(batch.count, fromRing.length);
  const consumer = new SimEventRingConsumer(null);
  consumer.acceptSpill(batch);
  const fromSpill = consumer.drainAll();
  assert.equal(fromSpill.length, fromRing.length);
  for (let i = 0; i < fromRing.length; i++) {
    assert.equal(fromSpill[i].spilled, true);
    assert.deepEqual({ ...fromSpill[i], spilled: false }, fromRing[i], `record ${i}`);
  }
  // The batch bytes also decode standalone.
  assert.equal(decodeSimEventRecords(batch.bytes).length, fromRing.length);
});

test('wrap: records never straddle the end, a pad fills the tail, every size and phase', () => {
  const { producer, consumer } = createSimEventRing({ capacity: 1024 });
  let seq = 0;
  const seen = [];
  // Payload sizes chosen so the write position steps through every 8-byte phase of the ring.
  for (let round = 0; round < 400; round++) {
    const text = 'x'.repeat(round % 37);
    producer.writeBusEvent('w', round, { round, text });
    assert.equal(producer.hasSpill(), false, `round ${round} spilled in a drained ring`);
    consumer.drain((rec) => seen.push(rec));
    seq++;
  }
  assert.equal(seen.length, seq);
  seen.forEach((rec, i) => {
    assert.equal(rec.seq, i);
    assert.deepEqual(rec.payload, { round: i, text: 'x'.repeat(i % 37) });
  });
  assert.equal(consumer.diagnostics().tornReads, 0);
});

test('wrap with exactly 8 bytes (one pad header) left before the end', () => {
  for (const tail of [8, 16, RECORD_HEADER_BYTES]) {
    const buffer = createSimEventRingBuffer({ capacity: 1024 });
    const header = new Int32Array(buffer, 0, 16);
    // Both counters sit `tail` bytes before the end, one lap in (counters are monotonic).
    header[0] = 1024 + 1024 - tail;
    header[1] = 1024 + 1024 - tail;
    const producer = new SimEventRingProducer(buffer);
    const consumer = new SimEventRingConsumer(buffer);
    producer.writeRecord(EVENT_KIND.KILL, 9, KILL);
    assert.equal(producer.hasSpill(), false, `tail ${tail}`);
    const used = (Atomics.load(header, 0) - Atomics.load(header, 1)) >>> 0;
    assert.equal(used, tail + producer.diagnostics().ringBytesWritten, 'pad + record');
    const got = consumer.drainAll();
    assert.equal(got.length, 1);
    assert.deepEqual(got[0].payload, KILL);
    assert.equal(Atomics.load(header, 1), Atomics.load(header, 0), 'consumer caught up past the pad');
    assert.equal(consumer.diagnostics().tornReads, 0);
  }
});

test('u32 byte counters wrap past 2^32', () => {
  const buffer = createSimEventRingBuffer({ capacity: 256 });
  const header = new Int32Array(buffer, 0, 16);
  header[0] = -64; // 0xFFFFFFC0
  header[1] = -64;
  const producer = new SimEventRingProducer(buffer);
  const consumer = new SimEventRingConsumer(buffer);
  const got = [];
  for (let i = 0; i < 50; i++) {
    producer.writeBusEvent('c', i, { i });
    consumer.drain((r) => got.push(r.payload.i));
  }
  assert.deepEqual(got, Array.from({ length: 50 }, (_, i) => i));
  assert.ok((Atomics.load(header, 0) >>> 0) < 0x80000000, 'write counter wrapped');
});

test('spill ordering: a full ring spills, later ring records wait for the spill, order is exact', () => {
  const { producer, consumer } = createSimEventRing({ capacity: 1024 });
  const emitted = [];
  const emit = (i) => {
    const payload = { i, pad: 'z'.repeat(40) };
    producer.writeBusEvent('e', i, payload);
    emitted.push(payload);
  };
  for (let i = 0; i < 40; i++) emit(i); // far more than 1 KB: the ring fills, the rest spills
  assert.ok(producer.hasSpill(), 'the ring filled and the producer spilled instead of waiting');
  const firstSpill = producer.takeSpill();
  // The consumer frees ring space, then the producer writes again before the spill is received.
  const got = consumer.drainAll();
  const ringCount = got.length;
  assert.ok(ringCount > 0 && ringCount < 40);
  for (let i = 40; i < 45; i++) emit(i);
  assert.equal(producer.hasSpill(), false, 'after takeSpill the ring takes records again');
  // Those new ring records are ahead of the spill: they must wait.
  assert.equal(consumer.drain((r) => got.push(r)), 0);
  assert.equal(consumer.diagnostics().waitingForSeq, ringCount);
  consumer.acceptSpill(firstSpill);
  consumer.drain((r) => got.push(r));
  assert.equal(got.length, 45);
  got.forEach((rec, i) => {
    assert.equal(rec.seq, i);
    assert.deepEqual(rec.payload, emitted[i]);
  });
  assert.ok(got.some((r) => r.spilled) && got.some((r) => !r.spilled));
  assert.equal(consumer.diagnostics().waitingForSeq, null);
});

test('sticky spill keeps one step\'s overflow contiguous even when the ring frees mid-step', () => {
  const { producer, consumer } = createSimEventRing({ capacity: 512 });
  for (let i = 0; i < 30; i++) producer.writeBusEvent('e', i, { i });
  assert.ok(producer.hasSpill());
  consumer.drainAll(); // ring frees, but the step still spills (contiguous batch)
  for (let i = 30; i < 33; i++) producer.writeBusEvent('e', i, { i });
  const batch = producer.takeSpill();
  const records = decodeSimEventRecords(batch.bytes);
  assert.equal(records.length, batch.count);
  records.forEach((r, k) => assert.equal(r.seq, batch.firstSeq + k));
  assert.equal(records.at(-1).payload.i, 32);
  consumer.acceptSpill(batch);
  const rest = consumer.drainAll();
  assert.equal(rest.at(-1).payload.i, 32);
});

test('oversized records go to the spill and keep their place', () => {
  const { producer, consumer } = createSimEventRing({ capacity: 1024 });
  producer.writeBusEvent('small', 0, { a: 1 });
  producer.writeBusEvent('big', 0, { blob: 'q'.repeat(600) }); // > capacity / 4
  const batch = producer.takeSpill();
  assert.equal(batch.count, 1);
  producer.writeBusEvent('after', 0, { b: 2 });
  const got = consumer.drainAll();
  assert.deepEqual(got.map((r) => r.type), ['small']);
  consumer.acceptSpill(batch);
  got.push(...consumer.drainAll());
  assert.deepEqual(got.map((r) => r.type), ['small', 'big', 'after']);
  assert.equal(got[1].payload.blob.length, 600);
});

test('torn length: garbage past the write index is never read; a bad published length is counted, not delivered', () => {
  const { buffer, producer, consumer } = createSimEventRing({ capacity: 1024 });
  producer.writeBusEvent('ok', 0, { n: 1 });
  const data = new DataView(buffer, SIM_EVENT_RING_HEADER_BYTES);
  const header = new Int32Array(buffer, 0, 16);
  const end = Atomics.load(header, 0);
  // A half-written next record (length written, index not yet published): invisible.
  data.setUint32(end, 0xFFFF, true);
  data.setUint32(end + 4, EVENT_KIND.KILL, true);
  const first = consumer.drainAll();
  assert.equal(first.length, 1);
  assert.equal(consumer.diagnostics().tornReads, 0);

  // Now corrupt a published, unread record's length.
  producer.writeBusEvent('victim', 0, { n: 2 });
  const at = end; // the victim starts where the first record ended
  for (const bad of [3, 8, 0xFFFFFF, RECORD_HEADER_BYTES - 8]) {
    data.setUint32(at, bad, true);
    let delivered;
    assert.doesNotThrow(() => { delivered = consumer.drainAll(); });
    assert.equal(delivered.length, 0, `length ${bad} must not deliver`);
  }
  const diag = consumer.diagnostics();
  assert.equal(diag.tornReads, 4);
  assert.match(diag.lastTornReason, /bad record length/);
  // The producer is never blocked by a stuck consumer: it spills.
  for (let i = 0; i < 100; i++) producer.writeBusEvent('more', 0, { i, pad: 'p'.repeat(30) });
  assert.ok(producer.hasSpill());
});

test('a record with a valid length but an unreadable body is counted and skipped, never a stall', () => {
  const { buffer, producer, consumer } = createSimEventRing({ capacity: 4096 });
  const data = new DataView(buffer, SIM_EVENT_RING_HEADER_BYTES);
  const header = new Int32Array(buffer, 0, 16);
  // Unknown kind (a stale bundle).
  let at = Atomics.load(header, 0) >>> 0;
  producer.writeBusEvent('a', 0, { n: 1 });
  data.setUint32(at, data.getUint32(at, true), true);
  data.setUint32(at + 4, 77, true);
  at = Atomics.load(header, 0) >>> 0;
  // Bad field tag in a hot record: the first tag byte sits after header, mode and count.
  producer.writeRecord(EVENT_KIND.KILL, 0, KILL);
  data.setUint8(at + RECORD_HEADER_BYTES + 2, 250);
  producer.writeBusEvent('ok', 0, { n: 3 });
  let got;
  assert.doesNotThrow(() => { got = consumer.drainAll(); });
  assert.deepEqual(got.map((r) => r.type), ['ok']);
  assert.equal(got[0].seq, 2);
  assert.equal(consumer.diagnostics().decodeFailures, 2);
  assert.equal(consumer.diagnostics().tornReads, 0);
});

test('a spill batch whose count overstates its bytes does not throw', () => {
  const producer = new SimEventRingProducer(null);
  producer.writeBusEvent('a', 0, { n: 1 });
  producer.writeBusEvent('b', 0, { n: 2 });
  const batch = producer.takeSpill();
  const consumer = new SimEventRingConsumer(null);
  consumer.acceptSpill({ ...batch, count: batch.count + 1 });
  let got;
  assert.doesNotThrow(() => { got = consumer.drainAll(); });
  assert.deepEqual(got.map((r) => r.type), ['a', 'b']);
  assert.equal(consumer.diagnostics().tornReads, 1);
});

test('a corrupted pad is torn, not skipped blindly', () => {
  const { buffer, producer, consumer } = createSimEventRing({ capacity: 1024 });
  const header = new Int32Array(buffer, 0, 16);
  // Walk to a wrap that needs a pad.
  let padAt = -1;
  for (let i = 0; i < 200 && padAt < 0; i++) {
    const before = Atomics.load(header, 0) >>> 0;
    producer.writeBusEvent('w', 0, { i, s: 'abcdefghij' });
    const after = Atomics.load(header, 0) >>> 0;
    if ((before & 1023) + (after - before) > 1024 && (after & 1023) !== 0) padAt = before & 1023;
    else consumer.drainAll();
  }
  assert.ok(padAt >= 0, 'a pad was written');
  // A pad must reach exactly to the end; claim 8 bytes more than the tail.
  new DataView(buffer, SIM_EVENT_RING_HEADER_BYTES).setUint32(padAt, 1024 - padAt + 8, true);
  assert.equal(consumer.drainAll().length, 0);
  assert.match(consumer.diagnostics().lastTornReason, /bad pad length/);
});

test('sequence numbers wrap past 2^32 without losing order', () => {
  const start = 0xFFFFFFFF - 5;
  const { producer, consumer } = createSimEventRing({ capacity: 512, initialSeq: start });
  const got = [];
  for (let i = 0; i < 60; i++) {
    producer.writeBusEvent('s', i, { i });
    if (i % 7 === 6) {
      const b = producer.takeSpill();
      consumer.drain((r) => got.push(r));
      if (b) consumer.acceptSpill(b);
      consumer.drain((r) => got.push(r));
    }
  }
  const b = producer.takeSpill();
  if (b) consumer.acceptSpill(b);
  consumer.drain((r) => got.push(r));
  assert.equal(got.length, 60);
  got.forEach((r, i) => {
    assert.equal(r.payload.i, i);
    assert.equal(r.seq, (start + i) >>> 0);
  });
  assert.equal(got[6].seq, 0, 'crossed zero');
});

test('encode failures never throw into the sim and keep their place in the order', () => {
  const { producer, consumer } = createSimEventRing({ capacity: 4096 });
  const cyclic = { a: 1 };
  cyclic.self = cyclic;
  producer.writeBusEvent('before', 0, { ok: true });
  assert.doesNotThrow(() => producer.writeBusEvent('cyclic', 0, cyclic));
  assert.doesNotThrow(() => producer.writeRecord(EVENT_KIND.KILL, 0, { id: 1, big: 10n }));
  producer.writeBusEvent('after', 0, { ok: true });
  const got = consumer.drainAll();
  assert.deepEqual(got.map((r) => r.kind), [
    EVENT_KIND.BUS_EVENT, EVENT_KIND.ENCODE_FAILED, EVENT_KIND.ENCODE_FAILED, EVENT_KIND.BUS_EVENT,
  ]);
  assert.equal(got[1].type, 'cyclic');
  assert.equal(got[2].type, `kind:${EVENT_KIND.KILL}`);
  assert.equal(typeof got[1].payload.error, 'string');
  assert.equal(producer.diagnostics().encodeFailures, 2);
  assert.equal(consumer.diagnostics().producerEncodeFailures, 2);
});

test('a new producer on a used ring starts a new epoch; a lost spill is skipped, never a deadlock', () => {
  const buffer = createSimEventRingBuffer({ capacity: 512 });
  const consumer = new SimEventRingConsumer(buffer);
  const old = new SimEventRingProducer(buffer);
  for (let i = 0; i < 30; i++) old.writeBusEvent('old', 0, { i });
  assert.ok(old.hasSpill()); // ...and the worker dies before posting it
  const lost = old.diagnostics().spillPending;
  const delivered = consumer.drainAll();
  const ringOld = delivered.length;
  assert.equal(ringOld + lost, 30);

  const fresh = new SimEventRingProducer(buffer);
  assert.equal(fresh.epoch, old.epoch + 1);
  fresh.writeBusEvent('new', 0, { j: 0 });
  fresh.writeBusEvent('new', 0, { j: 1 });
  const after = consumer.drainAll();
  assert.deepEqual(after.map((r) => r.payload.j), [0, 1]);
  assert.equal(consumer.diagnostics().epochSkippedRecords, lost);
  // The dead producer's spill, if it arrives late after all, is dropped as stale.
  consumer.acceptSpill(old.takeSpill());
  fresh.writeBusEvent('new', 0, { j: 2 });
  assert.deepEqual(consumer.drainAll().map((r) => r.payload.j), [2]);
  assert.equal(consumer.diagnostics().staleSpillDrops, lost, 'every stale record dropped');
});

test('a plain ArrayBuffer ring works for an in-page sim', () => {
  const { buffer, producer, consumer } = createSimEventRing({ capacity: 4096, shared: false });
  assert.ok(buffer instanceof ArrayBuffer);
  producer.writeRecord(EVENT_KIND.SPAWN, 3, spawnInfo(8));
  assert.deepEqual(consumer.drainAll()[0].payload, spawnInfo(8));
});

test('the producer never waits: no Atomics.wait or wall clock in the module', () => {
  const src = readFileSync(MODULE_PATH, 'utf8').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(src, /Atomics\.wait/);
  assert.doesNotMatch(src, /Math\.random|Date\.now|performance\.now/);
  assert.doesNotMatch(src, /^import /m, 'imports nothing');
});

test('100k-event soak: a slow consumer and late spills never block the producer, order is exact', () => {
  const { producer, consumer } = createSimEventRing({ capacity: 1 << 14 });
  const TOTAL = 100_000;
  const inFlight = []; // spill batches "posted" but not yet received
  let next = 0;
  let checked = 0;
  let maxBehind = 0;
  const verify = (rec) => {
    assert.equal(rec.seq, checked);
    const kind = checked % 5;
    if (kind === 0) assert.equal(rec.payload.id, checked);
    else if (kind === 1) assert.equal(rec.payload.i, checked);
    else if (kind === 2) assert.equal(rec.payload.entityId, checked);
    else if (kind === 3) assert.equal(rec.payload.n, checked);
    else assert.equal(rec.payload.targetId, checked);
    checked++;
  };
  let step = 0;
  while (next < TOTAL) {
    // One sim step: 25-75 events of mixed kinds.
    const n = Math.min(TOTAL - next, 25 + (step * 37) % 51);
    for (let k = 0; k < n; k++, next++) {
      const kind = next % 5;
      if (kind === 0) producer.writeEvent('entity:killed', step, { id: next, killerId: 1, pos: { x: next, z: -next } });
      else if (kind === 1) producer.writeBusEvent('toast', step, { i: next, text: 'hit' });
      else if (kind === 2) producer.writeRecord(EVENT_KIND.VITALS, step, { entityId: next, hull: 50 });
      else if (kind === 3) producer.writeBusEvent('audio:cue', step, { n: next, cue: 'thud', pad: 'x'.repeat(next % 90) });
      else producer.writeEvent('combat:damage', step, { targetId: next, attackerId: 2, hullDamage: 3 });
    }
    const batch = producer.takeSpill();
    if (batch) inFlight.push({ due: step + 3, batch }); // postMessage latency: three steps
    // A slow consumer: drains a little, every other step.
    while (inFlight.length && inFlight[0].due <= step) consumer.acceptSpill(inFlight.shift().batch);
    if (step % 2 === 0) consumer.drain(verify, 40);
    maxBehind = Math.max(maxBehind, next - checked);
    step++;
  }
  for (const { batch } of inFlight) consumer.acceptSpill(batch);
  consumer.drain(verify);
  assert.equal(checked, TOTAL);
  const pd = producer.diagnostics();
  assert.ok(pd.spilledTotal > 0, 'the ring filled and the producer spilled rather than waiting');
  assert.ok(maxBehind > (1 << 14) / 16, 'the consumer really was slow');
  assert.equal(consumer.diagnostics().tornReads, 0);
});

test('cross-thread soak: a worker producer and a slow main-thread consumer keep exact order', async () => {
  const TOTAL = 100_000;
  const { buffer } = createSimEventRing({ capacity: 1 << 15 });
  const consumer = new SimEventRingConsumer(buffer);
  const workerSrc = `
    const { parentPort, workerData } = require('node:worker_threads');
    import(workerData.url).then(({ SimEventRingProducer }) => {
      const producer = new SimEventRingProducer(workerData.buffer);
      let next = 0, step = 0;
      while (next < workerData.total) {
        const n = Math.min(workerData.total - next, 50);
        for (let k = 0; k < n; k++, next++) {
          if (next % 3 === 0) producer.writeEvent('entity:killed', step, { id: next, simTime: next / 60 });
          else producer.writeBusEvent('toast', step, { i: next, text: 'x'.repeat(next % 40) });
        }
        const batch = producer.takeSpill();
        if (batch) parentPort.postMessage({ batch }, [batch.bytes]);
        step++;
      }
      parentPort.postMessage({ done: true, diag: producer.diagnostics() });
    });
  `;
  const worker = new Worker(workerSrc, {
    eval: true,
    workerData: { buffer, total: TOTAL, url: pathToFileURL(MODULE_PATH).href },
  });
  let checked = 0;
  let producerDiag = null;
  let failure = null;
  const verify = (rec) => {
    if (failure) return;
    const id = rec.seq % 3 === 0 ? rec.payload.id : rec.payload.i;
    if (rec.seq !== checked || id !== checked) failure = `seq ${rec.seq} id ${id} expected ${checked}`;
    checked++;
  };
  worker.on('message', (msg) => {
    if (msg.batch) consumer.acceptSpill(msg.batch);
    if (msg.done) producerDiag = msg.diag;
  });
  await new Promise((resolve, reject) => {
    worker.on('error', reject);
    const tick = () => {
      consumer.drain(verify, 2000); // deliberately slow: a bounded drain per timer turn
      if (failure) { reject(new Error(failure)); return; }
      if (producerDiag && checked === TOTAL) { resolve(); return; }
      setTimeout(tick, 2);
    };
    setTimeout(tick, 2);
  });
  await worker.terminate();
  assert.equal(checked, TOTAL);
  assert.ok(producerDiag.spilledTotal > 0, 'the producer spilled instead of waiting on the slow reader');
  assert.equal(consumer.diagnostics().tornReads, 0);
});

test('production init ring overflow spills onto a real MessageChannel in exact FIFO order', async (t) => {
  // Build the ring the way the sim worker receives it, then overflow it with both direct producer
  // records and a lean turn publishing events/spawns. The spill crosses a real MessageChannel
  // transferable, while later ring records wait behind the in-flight spill gap.
  const parts = buildSimInitParts({ eventRingCapacity: 1024 });
  assert.equal(parts.leanRingShared, true, 'Node can share the production ring');
  const init = buildSimInitPayload({ parts, seq: 1, clockMode: 'worker-local' });
  assert.equal(init.eventRing, parts.leanRingBuffer);
  assert.ok(init.eventRing instanceof SharedArrayBuffer);

  const producer = new SimEventRingProducer(init.eventRing);
  const consumer = new SimEventRingConsumer(init.eventRing);
  const publisher = createLeanTurnPublisher(producer);
  const { port1, port2 } = new MessageChannel();
  t.after(() => {
    port1.close();
    port2.close();
  });

  const receivedMessages = [];
  const refreshWaiters = [];
  port2.on('message', (msg) => {
    receivedMessages.push(msg);
    consumer.acceptSpill(msg.spill);
    const resolve = refreshWaiters.shift();
    if (resolve) resolve(msg);
  });
  port2.start();
  const nextMessage = () => {
    if (receivedMessages.length) return Promise.resolve(receivedMessages.shift());
    return new Promise((resolve) => refreshWaiters.push(resolve));
  };

  const expected = [];
  const expectRecord = (kind, type, tick, check = null) => {
    expected.push({ kind, type, tick, check });
  };

  // Direct producer records and bus events first.
  producer.writeRecord(EVENT_KIND.SPAWN, 7, { v: 2, entityId: 501, type: 'ship' });
  expectRecord(EVENT_KIND.SPAWN, null, 7, (p) => assert.equal(p.entityId, 501));
  producer.writeBusEvent('direct:bus', 7, { tag: 'direct-0', pad: 'd'.repeat(30) });
  expectRecord(EVENT_KIND.BUS_EVENT, 'direct:bus', 7, (p) => {
    assert.equal(p.tag, 'direct-0');
    assert.equal(p.pad, 'd'.repeat(30));
  });
  producer.writeRecord(EVENT_KIND.VITALS, 7, { entityId: 77, hull: 55, hullMax: 100, shield: 0, shieldMax: 0 });
  expectRecord(EVENT_KIND.VITALS, null, 7, (p) => assert.equal(p.entityId, 77));

  // Turn 1: spawns plus a mixed hot/bus event stream that overflows the 1 KB ring.
  const turn1Spawns = [900, 901].map((id) => ({ v: 2, entityId: id, type: 'ship' }));
  for (const info of turn1Spawns) {
    expectRecord(EVENT_KIND.SPAWN, null, 10, (p) => assert.equal(p.entityId, info.entityId));
  }
  const turn1Events = [];
  for (let k = 0; k < 12; k++) {
    const pad = 'x'.repeat(30);
    if (k % 3 === 0) {
      const p = { id: 1000 + k, pad };
      turn1Events.push({ t: 'entity:killed', p });
      expectRecord(EVENT_KIND.KILL, 'entity:killed', 10, (payload) => assert.equal(payload.id, 1000 + k));
    } else if (k % 3 === 1) {
      const p = { tag: `t1-${k}`, pad };
      turn1Events.push({ t: 'toast', p });
      expectRecord(EVENT_KIND.BUS_EVENT, 'toast', 10, (payload) => assert.equal(payload.tag, `t1-${k}`));
    } else {
      const p = { id: 2000 + k, pad };
      turn1Events.push({ t: 'entity:destroyed', p });
      expectRecord(EVENT_KIND.DESTROY, 'entity:destroyed', 10, (payload) => assert.equal(payload.id, 2000 + k));
    }
  }
  const turn1 = publisher.publish({
    lifecycleGeneration: 1, stateTick: 10, tick: 10,
    spawnInfos: turn1Spawns, events: turn1Events,
  }, false);
  assert.ok(turn1?.spill, 'turn 1 overflowed the production ring and produced a spill');
  assert.equal(turn1.ringEpoch, producer.epoch);
  assert.equal(turn1.spill.firstSeq + turn1.spill.count, turn1.ringSeqEnd);
  assert.equal(turn1.spill.count, decodeSimEventRecords(turn1.spill.bytes).length,
    'spill count matches its encoded records');

  // Transfer the spill to the consumer side of a real MessageChannel.
  const spill1 = turn1.spill;
  const spill1ByteLength = spill1.bytes.byteLength;
  assert.ok(spill1ByteLength > 0);
  port1.postMessage({ spill: spill1 }, [spill1.bytes]);
  assert.equal(spill1.bytes.byteLength, 0, 'transfer detaches the sender spill buffer');

  const got = [];
  const verify = (rec) => {
    const i = got.length;
    got.push(rec);
    const want = expected[i];
    assert.ok(want, `unexpected record at ${i}`);
    assert.equal(rec.seq, i, `seq at ${i}`);
    assert.equal(rec.kind, want.kind, `kind at ${i}`);
    assert.equal(rec.type, want.type, `type at ${i}`);
    assert.equal(rec.tick, want.tick, `tick at ${i}`);
    if (want.check) want.check(rec.payload);
  };

  // Drain the ring up to the first spilled sequence; the spill is still in flight.
  const ringCount = consumer.drain(verify);
  assert.equal(ringCount, spill1.firstSeq, 'ring held every record before the first spilled seq');
  assert.ok(ringCount > 0 && ringCount < expected.length, 'the turn really spilled past the ring');
  for (let i = 0; i < ringCount; i++) assert.equal(got[i].spilled, false);

  // Turn 2 fits the newly freed ring while spill 1 is in flight: those later ring records must
  // wait behind the missing spill gap rather than be delivered out of order.
  const turn2Events = [0, 1, 2].map((k) => (k % 2 === 0
    ? { t: 'toast', p: { tag: `t2-${k}`, pad: 'y'.repeat(30) } }
    : { t: 'entity:killed', p: { id: 3000 + k, pad: 'y'.repeat(30) } }));
  for (const ev of turn2Events) {
    if (ev.t === 'toast') {
      expectRecord(EVENT_KIND.BUS_EVENT, 'toast', 20, (p) => assert.equal(p.tag, ev.p.tag));
    } else {
      expectRecord(EVENT_KIND.KILL, 'entity:killed', 20, (p) => assert.equal(p.id, ev.p.id));
    }
  }
  expectRecord(EVENT_KIND.COMMAND_APPLIED, null, 20, (p) => assert.equal(p.sequence, 2));
  const turn2 = publisher.publish({
    lifecycleGeneration: 1, stateTick: 20, tick: 20,
    commandSequence: 2, events: turn2Events,
  }, false);
  assert.equal(turn2, null, 'turn 2 fit the ring and needed no spill or durable message');
  assert.equal(producer.hasSpill(), false);

  assert.equal(consumer.drain(verify), 0, 'later ring records wait for the earlier spill');
  assert.equal(consumer.diagnostics().waitingForSeq, spill1.firstSeq);
  assert.equal(got.length, spill1.firstSeq, 'no record ahead of the gap was delivered');

  // The spill arrives through the port; accept it and drain both sources in order.
  const arrivedMessage = await nextMessage();
  const arrived = arrivedMessage.spill;
  assert.ok(arrived.bytes instanceof ArrayBuffer, 'received spill bytes are a transferable ArrayBuffer');
  assert.equal(arrived.bytes.byteLength, spill1ByteLength);
  assert.equal(arrived.epoch, spill1.epoch);
  assert.equal(arrived.firstSeq, spill1.firstSeq);
  assert.equal(arrived.count, spill1.count);
  const decodedSpill = decodeSimEventRecords(arrived.bytes);
  assert.equal(decodedSpill.length, arrived.count, 'received spill count matches decoded records');
  decodedSpill.forEach((rec, k) => assert.equal(rec.seq, (arrived.firstSeq + k) >>> 0));

  const afterSpill = consumer.drain(verify);
  assert.equal(afterSpill, expected.length - spill1.firstSeq);
  assert.equal(got.length, expected.length);
  assert.equal(consumer.drainAll().length, 0, 'nothing left after the ordered drain');
  assert.equal(consumer.diagnostics().waitingForSeq, null);
  assert.equal(producer.unreadRecords(), 0);

  // Ring records and spilled records alternate exactly where the producer put them.
  got.forEach((rec, i) => {
    const inSpill = i >= spill1.firstSeq && i < spill1.firstSeq + spill1.count;
    assert.equal(rec.spilled, inSpill, `spilled flag at ${i}`);
  });
  const spilledRecords = got.filter((rec) => rec.spilled);
  assert.equal(spilledRecords.length, arrived.count);
  assert.equal(spilledRecords[0].seq, arrived.firstSeq);
  assert.ok(spilledRecords.length > 0 && spilledRecords.length < got.length, 'both ring and spill records');

  const diag = consumer.diagnostics();
  assert.equal(diag.tornReads, 0);
  assert.equal(diag.decodeFailures, 0);
  assert.equal(diag.duplicateDrops, 0);
  assert.equal(diag.staleSpillDrops, 0);
  assert.equal(diag.epochSkippedRecords, 0);
  assert.equal(receivedMessages.length, 1);
});
