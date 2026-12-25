// T02 (LIFE-27): hot ring records encode once, in place, at the producer cursor.
// Trial: spill between hot and unknown events, malformed record, full ring, wrapped payload and
// delayed consumer — compare bytes, sequence and decoded events.
//
// Failing-before, by construction: the byte/sequence/decoded preservation assertions below pass on
// the old scratch-copy producer too (that is the point — placement must not change). What fails
// before is every `directRingWrites` assertion: the counter does not exist on the old producer, and
// a silent fallback to the scratch path would freeze it below the exact counts asserted here for
// the ring, spill and wrap segments. The counter is producer diagnostics, so the counts pin which
// path each record took, not just that the stream survived.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MessageChannel } from 'node:worker_threads';

import {
  EVENT_KIND,
  RECORD_HEADER_BYTES,
  SIM_EVENT_RING_HEADER_BYTES,
  SIM_EVENT_RING_VERSION,
  SimEventRingConsumer,
  SimEventRingProducer,
  createSimEventRing,
  createSimEventRingBuffer,
  decodeSimEventRecords,
} from '../src/core/simEventRing.js';
import { createLeanTurnPublisher } from '../src/core/leanTurnPublish.js';
import { LEAN_ENVELOPE_KEY } from '../src/core/simGameplayFactChannel.js';
import { createSimulation } from '../src/core/sim.js';
import { runSession } from '../src/systems/runSession.js';
import { swarmFortify } from '../src/systems/swarmFortify.js';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';

const KILL = {
  id: 33, killerId: 9, type: 'ship', pos: { x: 5, z: 6 }, factionId: 'ash',
  claimId: 'c1', simTime: 1.5,
};
const KILL2 = { ...KILL, id: 55, claimId: 'c2' };
const VITALS = {
  entityId: 33, occupantGeneration: 7, hull: NaN, hullMax: 100, shield: -0,
  shieldMax: Infinity, alive: true,
};
const BUS = { text: 'héllo 🚀', nested: [1, { a: 'b' }] };
// `tick` is a schema field with an unsupported shape and `extraTail` is unknown: both ride the tail.
const DAMAGE_TAIL = {
  attackerId: 2, targetId: 33, amount: 5, hullDamage: 5, pos: { x: 1, z: 2 },
  tick: { odd: true }, extraTail: { flag: true },
};

function headerInts(buffer) { return new Int32Array(buffer, 0, 16); }

function splitSpillRecords(bytes) {
  const u8 = new Uint8Array(bytes);
  const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const records = [];
  let at = 0;
  while (at < u8.length) {
    const length = view.getUint32(at, true);
    records.push(u8.slice(at, at + length));
    at += length;
  }
  return records;
}

async function transferBatch(batch) {
  const { port1, port2 } = new MessageChannel();
  try {
    const arrived = new Promise((resolve) => port2.on('message', resolve));
    port2.start();
    port1.postMessage({ batch }, [batch.bytes]);
    return (await arrived).batch;
  } finally {
    port1.close();
    port2.close();
  }
}

/** The live bridge producer's fortify view, projected exactly as the worker projects it. */
function fortifyBridgeFlat() {
  const sim = createSimulation({ seed: 41, systems: [runSession, swarmFortify] });
  try {
    sim.registry.get('runSession').begin({ kind: 'survival', ruleset: 'swarm', seed: 41 });
    Object.assign(sim.state.run, { phase: 'draft', wave: 1, credits: 750 });
    const player = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 }, team: 0, radius: 8 });
    sim.state.playerId = player.id;
    sim.bus.emit('run:started', {});
    let view;
    sim.bus.on('swarm:fortifyState', (receipt) => { view = receipt; });
    sim.bus.emit('swarm:fortifyStateRequested', { requestId: 1 });
    const projected = projectBridgeEvent('swarm:fortifyState', view);
    assert.equal(projected.dropped, false, JSON.stringify(projected.hits));
    return structuredClone(projected.flat);
  } finally {
    sim.registry.get('swarmFortify').destroy();
    sim.dispose();
  }
}

test('T02 hot records encode in place byte-identically to the spill encode, unknown and malformed records keep their place', () => {
  assert.equal(SIM_EVENT_RING_VERSION, 1, 'wire version unchanged (old packets still decode)');

  const emits = [
    (p) => p.writeRecord(EVENT_KIND.KILL, 100, KILL),
    (p) => p.writeRecord(EVENT_KIND.VITALS, 101, VITALS),
    (p) => p.writeBusEvent('toast', 102, BUS),
    (p) => p.writeRecord(EVENT_KIND.DAMAGE, 103, DAMAGE_TAIL),
    (p) => p.writeRecord(EVENT_KIND.KILL, 104, { id: 44, big: 10n }),
    (p) => p.writeRecord(EVENT_KIND.KILL, 105, KILL2),
  ];

  // Ring side through the real producer, delayed consumer: nothing drains until all six are in.
  const ring = createSimEventRing({ capacity: 4096, shared: true });
  const header = headerInts(ring.buffer);
  const ringBytes = emits.map((emit) => {
    const before = header[0] >>> 0;
    emit(ring.producer);
    const pos = before & 4095;
    const length = new DataView(ring.buffer, SIM_EVENT_RING_HEADER_BYTES).getUint32(pos, true);
    assert.equal(pos + length <= 4096, true, 'test stream stays contiguous (no wrap)');
    return new Uint8Array(ring.buffer, SIM_EVENT_RING_HEADER_BYTES + pos, length).slice();
  });
  for (let i = 0; i < emits.length; i++) {
    assert.equal(ringBytes[i].byteLength > 0, true, `record ${i} captured`);
  }
  const pdiag = ring.producer.diagnostics();
  assert.equal(pdiag.directRingWrites, 4, 'hot records 0,1,3,5 encoded in place; bus and failed records did not');
  assert.equal(pdiag.recordsWritten, 6);
  assert.equal(pdiag.encodeFailures, 1, 'BigInt tail counted once');
  assert.equal(pdiag.spilledTotal, 0);
  assert.equal(ring.producer.hasSpill(), false);

  // Spill side: the same encodes through takeSpill. Bytes must match the ring records. An
  // oversized first record opens the sticky spill and takes seq -1, so the six number like the ring's.
  const spillProducer = new SimEventRingProducer(createSimEventRingBuffer({ capacity: 256, initialSeq: 0xffffffff }));
  spillProducer.writeBusEvent('fill', 0, { blob: 'x'.repeat(300) });
  for (const emit of emits) emit(spillProducer);
  const batch = spillProducer.takeSpill();
  assert.equal(batch.count, 7);
  const spillBytes = splitSpillRecords(batch.bytes).slice(1);
  assert.equal(spillBytes.length, 6);
  for (let i = 0; i < 6; i++) {
    assert.deepEqual(ringBytes[i], spillBytes[i], `record ${i} ring bytes identical to spill bytes`);
  }

  const got = ring.consumer.drainAll();
  assert.equal(got.length, 6, 'counts identical to input');
  assert.deepEqual(got.map((r) => r.seq), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(got.map((r) => r.kind), [
    EVENT_KIND.KILL, EVENT_KIND.VITALS, EVENT_KIND.BUS_EVENT, EVENT_KIND.DAMAGE,
    EVENT_KIND.ENCODE_FAILED, EVENT_KIND.KILL,
  ]);
  assert.deepEqual(got.map((r) => r.spilled), [false, false, false, false, false, false]);
  assert.deepEqual(got[0].payload, KILL);
  assert.deepEqual(got[2].payload, BUS);
  assert.deepEqual(got[3].payload, DAMAGE_TAIL, 'unknown tail and unsupported known slot survive');
  assert.equal(got[4].type, `kind:${EVENT_KIND.KILL}`);
  assert.match(got[4].payload.error, /BigInt/);
  assert.deepEqual(got[5].payload, KILL2, 'record after the malformed one delivers in place');
  const vitals = got[1].payload;
  assert.ok(Number.isNaN(vitals.hull));
  assert.ok(Object.is(vitals.shield, -0));
  assert.equal(vitals.shieldMax, Infinity);
  assert.equal(vitals.entityId, 33);
  assert.equal(vitals.occupantGeneration, 7);
  assert.equal(vitals.alive, true);
  const cdiag = ring.consumer.diagnostics();
  assert.equal(cdiag.delivered, 6);
  assert.equal(cdiag.tornReads, 0);
  assert.equal(cdiag.decodeFailures, 0);
  assert.equal(cdiag.waitingForSeq, null);

  // The live worker path (lean turn publisher) writing the same producer: its spawn and hot bus
  // event are hot records and take the same in-place path, in turn order.
  const publisher = createLeanTurnPublisher(ring.producer);
  const turn = publisher.publish({
    lifecycleGeneration: 1, stateTick: 106, tick: 106,
    spawnInfos: [{ v: 2, entityId: 501, type: 'ship' }],
    events: [{ t: 'entity:killed', p: { id: 5, killerId: 9 } }],
  }, false);
  assert.equal(turn, null, 'small turn fits the ring, no durable message or spill');
  assert.equal(ring.producer.diagnostics().directRingWrites, 6,
    'publisher spawn and kill encoded in place');
  const turnGot = ring.consumer.drainAll();
  assert.deepEqual(turnGot.map((r) => [r.seq, r.kind]), [[6, EVENT_KIND.SPAWN], [7, EVENT_KIND.KILL]]);
  assert.equal(turnGot[0].payload.entityId, 501);
  assert.equal(turnGot[0].payload.type, 'ship');
  // The publisher stamps lifecycle/admission/journal generations as the lean envelope
  // (leanPayload's second argument), which the raw ring consumer sees under LEAN_ENVELOPE_KEY;
  // there is no top-level `lg` on the decoded spawn payload.
  assert.deepEqual(turnGot[0].payload[LEAN_ENVELOPE_KEY], { lg: 1, ag: null, jg: null });
  assert.equal(turnGot[1].payload.id, 5);
  assert.equal(turnGot[1].type, 'entity:killed');
});

test('T02 full ring spills between hot and unknown events; delayed consumer, transfer ownership and post-take reuse keep exact order', async () => {
  const bridgeFlat = fortifyBridgeFlat();
  // Bus records ride the JSON tail, whose documented limits are JSON's; normalize the expectation.
  const bridgeExpected = JSON.parse(JSON.stringify(bridgeFlat));

  const { producer, consumer } = createSimEventRing({ capacity: 1024, shared: true });
  const expected = [];
  const emit = (fn, kind, type, payload) => {
    fn();
    expected.push({ kind, type, payload });
  };

  // 64-byte VITALS records: 16 fill the 1 KB ring exactly, the 17th opens the spill.
  let i = 0;
  while (!producer.hasSpill() && i < 200) {
    const payload = { entityId: i, hull: 50 };
    emit(() => producer.writeRecord(EVENT_KIND.VITALS, i, payload),
      EVENT_KIND.VITALS, null, payload);
    i++;
  }
  assert.equal(producer.hasSpill(), true, 'the ring really filled');
  assert.equal(i, 17, '16 ring records plus the opening spill record');
  assert.equal(producer.diagnostics().directRingWrites, 16);
  assert.equal(producer.diagnostics().ringBytesWritten, 1024);

  // Sticky spill: hot, bridge-unknown, bus and hot again — none may take the ring or re-encode-copy.
  const kill = { ...KILL, id: 77, claimId: 'spill-kill' };
  emit(() => producer.writeRecord(EVENT_KIND.KILL, 20, kill), EVENT_KIND.KILL, 'entity:killed', kill);
  emit(() => producer.writeBusEvent('swarm:fortifyState', 20, bridgeFlat),
    EVENT_KIND.BUS_EVENT, 'swarm:fortifyState', bridgeExpected);
  // The ring copied the bridge payload at emit time: mutating the borrowed clone now changes nothing.
  bridgeFlat.requestId = 999;
  bridgeFlat.sockets[0] = null;
  const toast = { text: 'gap', n: 1 };
  emit(() => producer.writeBusEvent('toast', 20, toast), EVENT_KIND.BUS_EVENT, 'toast', toast);
  const damage = { attackerId: 1, targetId: 2, amount: 3 };
  emit(() => producer.writeRecord(EVENT_KIND.DAMAGE, 20, damage),
    EVENT_KIND.DAMAGE, 'combat:damage', damage);
  assert.equal(producer.diagnostics().directRingWrites, 16, 'sticky spill records never touch the ring');
  assert.equal(producer.diagnostics().ringBytesWritten, 1024);
  assert.equal(producer.diagnostics().spillPending, 5);

  const batch = producer.takeSpill();
  assert.equal(batch.count, 5);
  assert.equal(batch.firstSeq, 16);
  const captured = batch.bytes.slice(0);
  assert.deepEqual(decodeSimEventRecords(captured).map((r) => r.seq), [16, 17, 18, 19, 20]);

  // Delayed consumer: only the ring prefix is deliverable while the spill is in flight.
  const prefix = consumer.drainAll();
  assert.equal(prefix.length, 16);
  assert.equal(consumer.diagnostics().waitingForSeq, 16);

  // After the take, a small hot record takes the (now drained) ring again ahead of the spill gap.
  const afterTake = { entityId: 999, hull: 51 };
  emit(() => producer.writeRecord(EVENT_KIND.VITALS, 21, afterTake),
    EVENT_KIND.VITALS, null, afterTake);
  assert.equal(producer.diagnostics().directRingWrites, 17);
  assert.equal(consumer.drainAll().length, 0, 'post-spill ring record waits behind the missing spill');

  // Transfer ownership: the sender buffer detaches, the received copy is independent, and the
  // producer reusing its spill writer since the take did not rewrite the taken bytes.
  const received = await transferBatch(batch);
  assert.equal(batch.bytes.byteLength, 0, 'transfer detaches the sender spill buffer');
  assert.ok(received.bytes instanceof ArrayBuffer);
  assert.deepEqual(new Uint8Array(received.bytes), new Uint8Array(captured),
    'taken spill bytes unchanged by later producer writes');
  assert.equal(decodeSimEventRecords(received.bytes).length, 5);

  consumer.acceptSpill(received);
  const rest = consumer.drainAll();
  const got = [...prefix, ...rest];
  assert.equal(got.length, expected.length, 'counts identical to input');
  got.forEach((rec, k) => {
    assert.equal(rec.seq, k, `record ${k} sequence`);
    assert.equal(rec.kind, expected[k].kind, `record ${k} kind`);
    assert.equal(rec.type, expected[k].type, `record ${k} type`);
    assert.deepEqual(rec.payload, expected[k].payload, `record ${k} payload`);
    assert.equal(rec.spilled, k >= 16 && k <= 20, `record ${k} spill placement`);
  });
  assert.equal(producer.diagnostics().recordsWritten, expected.length);
  assert.equal(producer.diagnostics().spilledTotal, 5);
  assert.equal(producer.diagnostics().encodeFailures, 0);
  const cdiag = consumer.diagnostics();
  assert.equal(cdiag.delivered, expected.length);
  assert.equal(cdiag.tornReads, 0);
  assert.equal(cdiag.decodeFailures, 0);
  assert.equal(cdiag.waitingForSeq, null);
});

test('T02 wrapped payloads fall back with exact placement, and a malformed published record is skipped not stalled', () => {
  for (const tail of [48, 8]) {
    const buffer = createSimEventRingBuffer({ capacity: 1024 });
    const header = headerInts(buffer);
    // Both byte counters sit `tail` bytes before the end, one lap in (monotonic u32 counters).
    header[0] = 2048 - tail;
    header[1] = 2048 - tail;
    const producer = new SimEventRingProducer(buffer);
    const consumer = new SimEventRingConsumer(buffer);
    producer.writeRecord(EVENT_KIND.KILL, 9, KILL);
    assert.equal(producer.hasSpill(), false, `tail ${tail}: wrapped record stays in the ring`);
    assert.equal(producer.diagnostics().directRingWrites, 0,
      `tail ${tail}: no contiguous span, scratch fallback wraps it`);
    const used = (header[0] >>> 0) - (header[1] >>> 0);
    assert.equal(used, tail + producer.diagnostics().ringBytesWritten, `tail ${tail}: pad + record`);
    const got = consumer.drainAll();
    assert.equal(got.length, 1, `tail ${tail}: wrapped payload delivered whole`);
    assert.equal(got[0].seq, 0);
    assert.deepEqual(got[0].payload, KILL);
    assert.equal(consumer.diagnostics().tornReads, 0, `tail ${tail}`);
  }

  // Malformed published record: corrupt the first field-tag byte after the record header.
  const { buffer, producer, consumer } = createSimEventRing({ capacity: 4096, shared: true });
  const header = headerInts(buffer);
  const view = new DataView(buffer, SIM_EVENT_RING_HEADER_BYTES);
  const pos = (header[0] >>> 0) & 4095;
  producer.writeRecord(EVENT_KIND.KILL, 1, KILL);
  view.setUint8(pos + RECORD_HEADER_BYTES + 2, 250);
  const vitals = { entityId: 9, hull: 1 };
  producer.writeRecord(EVENT_KIND.VITALS, 1, vitals);
  assert.equal(producer.diagnostics().directRingWrites, 2, 'both records were written in place');
  let got;
  assert.doesNotThrow(() => { got = consumer.drainAll(); });
  assert.equal(got.length, 1, 'malformed record skipped, stream does not stall');
  assert.equal(got[0].seq, 1);
  assert.deepEqual(got[0].payload, vitals);
  const diag = consumer.diagnostics();
  assert.equal(diag.decodeFailures, 1);
  assert.equal(diag.tornReads, 0);
  assert.equal(diag.delivered, 1);
});
