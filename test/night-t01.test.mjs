// T01 (LIFE-27): a split drain must keep the already-consumed durable prefix of a turn intact.
// The live producer (writeLeanTurnRecords + buildLeanDurable, the worker's own publish functions)
// writes a turn whose head records fit the shared ring and whose tail spills; the consumer is the
// real SimEventRingConsumer behind createLeanTransport. Splitting the delivery at the missing
// spill (durable message in, spill still in flight) must produce exactly the callback stream of
// the unsplit delivery: one closeTurn, one completed tick, and no frame released ahead of the
// post record's outcomes. Before the fix the dry drain closed the prefix turn early, so the
// split stream gained a premature close (and the suffix minted a second turn).
import assert from 'node:assert/strict';
import test from 'node:test';

import { createLeanTransport } from '../src/core/leanTransport.js';
import {
  SimEventRingConsumer,
  SimEventRingProducer,
  createSimEventRingBuffer,
} from '../src/core/simEventRing.js';
import { buildLeanDurable, writeLeanTurnRecords } from '../src/core/leanTurnPublish.js';
import { LEAN_DURABLE_KIND } from '../src/core/simGameplayFactChannel.js';

function stubJournal() {
  let write = 0;
  return {
    applyPack(pack) { write = pack.end; },
    applyRebuildPack({ end }) { write = end; return []; },
    getWriteSequence: () => write,
    getRebuildGeneration: () => 1,
    visitRange() {},
  };
}

function makeRig(buffer) {
  const producer = new SimEventRingProducer(buffer);
  const consumer = new SimEventRingConsumer(buffer);
  const stream = [];
  const lane = {
    lifecycleGeneration: () => 0,
    applyOpen(d) { stream.push(['open', d.sequence]); },
    applySpawnInfo(info) { stream.push(['spawn', info.entityId]); },
    destroyEntities() {}, retireMissingFullRebuild() {}, applyWeaponVfx() {}, applyVitals() {},
    applyPre(d) { stream.push(['pre', d.sequence]); },
    reconcile() {}, takeEventBatch: () => ({ skip: null, stale: 0 }),
    beginEvents() { stream.push(['begin']); },
    endEvents() { stream.push(['end']); },
    replayEvent(ev) { stream.push(['event', ev.p.n]); },
    applyPost(d) { stream.push(['post', d.sequence ?? `cmd:${d.commandSequence}`]); },
    closeTurn(arg) { stream.push(['close', arg.durable?.sequence ?? null, arg.tick]); },
    pushCompletedTick(rec) { stream.push(['completed', rec.tick]); },
  };
  const transport = createLeanTransport({
    consumer, tableReader: null, journal: stubJournal(), entities: new Map(), lane, now: () => 0,
  });
  return { producer, consumer, stream, transport };
}

const drainAll = (transport) => {
  for (let guard = 0; transport.hasPendingWork() && guard < 50; guard++) transport.drain(Infinity);
};

// One durable turn: open + spawn + pre fit the ring, the big event and the post marker spill.
function durableTurnReply() {
  return {
    tick: 7, stateTick: 7, simTime: 7 / 60, lifecycleGeneration: 0, commandSequence: 3,
    spawnInfos: [{ entityId: 42, type: 'asteroid', x: 10, z: 0, alive: true }],
    events: [{ t: 'combat:fire', p: { n: 1, blob: 'x'.repeat(400) }, lane: 'sim', m: 'flight', es: 0, s: 7 / 60 }],
    rpcAcks: [{ id: 'a1' }],
  };
}

const DURABLE_STREAM = [
  ['open', 1], ['spawn', 42], ['pre', 1],
  ['begin'], ['event', 1], ['end'],
  ['post', 1], ['close', 1, 7], ['completed', 7],
];

function publishDurableTurn(rig) {
  const reply = durableTurnReply();
  const durable = buildLeanDurable(reply, { memory: {} });
  assert.ok(durable, 'the reply carries a durable message');
  durable.sequence = 1;
  writeLeanTurnRecords(rig.producer, reply, { boundaries: [], durableSequence: 1 });
  const spill = rig.producer.takeSpill();
  assert.ok(spill && spill.count >= 2, 'the big event and the post marker spilled');
  return { durable, spill };
}

test('split at the missing spill: the durable prefix stays in its turn until the post arrives', () => {
  // Unsplit reference: durable message (with its spill) delivered whole, one drain.
  const whole = makeRig(createSimEventRingBuffer({ capacity: 1024, shared: true }));
  const wholeTurn = publishDurableTurn(whole);
  whole.transport.receiveDurable({ ...wholeTurn.durable, spill: wholeTurn.spill });
  drainAll(whole.transport);
  assert.deepStrictEqual(whole.stream, DURABLE_STREAM, 'unsplit callback stream');
  assert.equal(whole.transport.diagnostics().turns, 1);

  // Split: the durable message arrives first, its spill is still in flight.
  const split = makeRig(createSimEventRingBuffer({ capacity: 1024, shared: true }));
  const splitTurn = publishDurableTurn(split);
  split.transport.receiveDurable({ ...splitTurn.durable });
  split.transport.drain(Infinity);
  assert.deepStrictEqual(split.stream, [['open', 1], ['spawn', 42], ['pre', 1]],
    'only the ring prefix applied; no closeTurn and no completed tick ahead of the missing spill');
  assert.equal(split.transport.hasPendingWork(), true, 'the prefix turn is still pending');
  assert.equal(split.transport.diagnostics().turns, 0, 'the prefix turn was not closed by the dry drain');

  // The spill lands; the same turn now completes with the identical stream.
  split.transport.receiveDurable({ kind: LEAN_DURABLE_KIND, sequence: 0, spill: splitTurn.spill });
  drainAll(split.transport);
  assert.deepStrictEqual(split.stream, DURABLE_STREAM, 'split delivery equals the unsplit stream');
  assert.equal(split.transport.diagnostics().turns, 1, 'exactly one turn closed');
  assert.equal(split.transport.diagnostics().durablesApplied, 1);
  assert.equal(split.transport.hasPendingWork(), false);
});

test('split at the missing spill on a command turn: the prefix is not minted as its own turn', () => {
  const rig = makeRig(createSimEventRingBuffer({ capacity: 1024, shared: true }));
  const reply = {
    tick: 8, stateTick: 8, simTime: 8 / 60, lifecycleGeneration: 0, commandSequence: 9,
    spawnInfos: [{ entityId: 43, type: 'asteroid', x: 20, z: 0, alive: true }],
    events: [{ t: 'combat:fire', p: { n: 2, blob: 'y'.repeat(400) }, lane: 'sim', m: 'flight', es: 0, s: 8 / 60 }],
  };
  writeLeanTurnRecords(rig.producer, reply, { boundaries: [], durableSequence: 0, commandAck: 9 });
  const spill = rig.producer.takeSpill();
  assert.ok(spill, 'the big event and the command record spilled');

  rig.transport.drain(Infinity);
  assert.deepStrictEqual(rig.stream, [['spawn', 43]],
    'only the ring spawn applied; the dry drain did not close the turn');
  assert.equal(rig.transport.hasPendingWork(), true);

  rig.transport.receiveDurable({ kind: LEAN_DURABLE_KIND, sequence: 0, spill });
  drainAll(rig.transport);
  assert.deepStrictEqual(rig.stream, [
    ['spawn', 43], ['begin'], ['event', 2], ['end'], ['post', 'cmd:9'], ['close', null, 8],
  ], 'one turn, events and the command ack before the single close');
  assert.equal(rig.transport.diagnostics().records, 3);
});

test('a held open marker waits across drains on its first classification, then applies once', () => {
  // The open marker is at the head of the ring; its durable message is delivered after it.
  const rig = makeRig(createSimEventRingBuffer({ capacity: 1024, shared: true }));
  const turn = publishDurableTurn(rig);
  rig.transport.receiveDurable({ kind: LEAN_DURABLE_KIND, sequence: 0, spill: turn.spill });
  rig.transport.drain(Infinity);
  rig.transport.drain(Infinity);
  assert.deepStrictEqual(rig.stream, [], 'the open marker waits for its durable message');
  assert.ok(rig.transport.diagnostics().heldForDurable >= 2, 'each waiting drain saw the held marker');

  rig.transport.receiveDurable({ ...turn.durable });
  drainAll(rig.transport);
  assert.deepStrictEqual(rig.stream, DURABLE_STREAM, 'the held turn applies exactly once, in order');
  assert.equal(rig.transport.diagnostics().turns, 1);
});

test('a canceled (already applied) durable turn still closes once when the consumer runs dry', () => {
  const rig = makeRig(createSimEventRingBuffer({ capacity: 1024, shared: true }));
  const turn = publishDurableTurn(rig);
  rig.transport.receiveDurable({ kind: LEAN_DURABLE_KIND, sequence: 0, spill: turn.spill });
  rig.transport.receiveDurable({ ...turn.durable });
  drainAll(rig.transport);
  assert.deepStrictEqual(rig.stream, DURABLE_STREAM);
  const base = rig.stream.length;

  // The same durable sequence again: its markers are stale and skipped, its records still apply
  // in one fresh turn that closes at the true dry read.
  const reply = {
    tick: 9, stateTick: 9, simTime: 9 / 60, lifecycleGeneration: 0, commandSequence: 4,
    spawnInfos: [{ entityId: 45, type: 'asteroid', x: 30, z: 0, alive: true }],
    events: [{ t: 'combat:fire', p: { n: 3 }, lane: 'sim', m: 'flight', es: 0, s: 9 / 60 }],
  };
  writeLeanTurnRecords(rig.producer, reply, { boundaries: [], durableSequence: 1 });
  rig.transport.receiveDurable({ kind: LEAN_DURABLE_KIND, sequence: 1, spill: rig.producer.takeSpill() });
  drainAll(rig.transport);
  assert.deepStrictEqual(rig.stream.slice(base), [
    ['spawn', 45], ['begin'], ['event', 3], ['end'], ['close', null, 9],
  ], 'no second open/pre/post for the canceled sequence; exactly one close');
});
