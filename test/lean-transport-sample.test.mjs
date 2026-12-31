import assert from 'node:assert/strict';
import test from 'node:test';
import { createLeanTransport } from '../src/core/leanTransport.js';
import { createLeanTurnPublisher } from '../src/core/leanTurnPublish.js';
import { createRenderTable, createRenderTableReader, createRenderTableWriter } from '../src/core/renderTable.js';
import { createSimEventRingBuffer, SimEventRingConsumer, SimEventRingProducer } from '../src/core/simEventRing.js';

// Exercise the actual publication fences without starting a simulation or a browser.
function rig({ capacity = 8192, initialSeq = 0 } = {}) {
  const ring = createSimEventRingBuffer({ shared: true, capacity, initialSeq });
  const publisher = createLeanTurnPublisher(new SimEventRingProducer(ring));
  const table = createRenderTable({ capacity: 8 });
  const writer = createRenderTableWriter(table);
  const reader = createRenderTableReader(table);
  const state = { entities: new Map(), playerId: 0, generation: 1 };
  const stream = [], samples = [];
  const lane = {
    lifecycleGeneration: () => state.generation,
    applyOpen: d => stream.push(['open', d.sequence, d.inputPublishCount]),
    applyPre: d => stream.push(['pre', d.sequence]),
    reconcile() {}, beginEvents() {}, endEvents() {},
    takeEventBatch: () => ({ skip: null, stale: 0 }),
    replayEvent: ev => stream.push(['event', ev.t, ev.p.id]),
    applyPost(d) {
      stream.push(['post', d.commandSequence, d.stateTick, d.simTime]);
      if (d.clockDiagnostics) this.applySample(d);
    },
    applySample: d => samples.push([d.sequence, d.clockDiagnostics.steps, d.work.workMs]),
    closeTurn() {},
    pushCompletedTick: d => stream.push(['completed', d.tick]),
  };
  const transport = createLeanTransport({
    consumer: new SimEventRingConsumer(ring), tableReader: reader, journal: { getWriteSequence: () => 0 },
    entities: state.entities, lane, now: () => 0,
  });
  reader.setPrefixReady(transport.prefixReady);
  function publish(tick, extra = {}, detail = true) {
    writer.beginTurn();
    writer.writeTick(state, tick, tick / 60, 0);
    const msg = publisher.publish({
      lifecycleGeneration: state.generation, tick: tick + 100, stateTick: tick, simTime: tick / 60,
      inputPublishCount: 1, commandSequence: 0, workMs: 2,
      clockDiagnostics: { periodic: true, steps: tick }, ...extra,
    }, detail);
    writer.sealTurn(publisher.stats.durableSequence, publisher.producer.seq);
    return msg;
  }
  return { state, stream, samples, transport, publish, drawn: () => reader.readFrameTicks({}).ticks[0]?.tick };
}

test('a late timer sample cannot hold a picture, replay a command or recount input', () => {
  const { stream, samples, transport, publish, drawn } = rig({ initialSeq: 0xffffffff });
  assert.equal(publish(1, { inputPublishCount: 3 }, false), null);
  assert.equal(drawn(), 1);
  const msg = publish(2, { commandSequence: 17, events: [{ t: 'flight:hit', p: { id: 7 } }] });
  assert.equal(msg.inlineSample, true);
  assert.equal(drawn(), 1, 'a staged picture still waits for its own records');
  transport.drain(Infinity);
  assert.equal(drawn(), 2, 'no postMessage delivered');
  assert.deepEqual(stream, [
    ['open', 1, 4], ['pre', 1], ['event', 'flight:hit', 7], ['post', 17, 2, 2 / 60], ['completed', 2],
  ]);
  assert.deepEqual(samples, []);
  transport.receiveDurable(structuredClone(msg));
  transport.receiveDurable(structuredClone(msg));
  transport.drain(Infinity);
  assert.equal(stream.length, 5);
  assert.deepEqual(samples, [[1, 2, 2]]);
  const d = transport.diagnostics();
  assert.equal(d.inlineSamples, 1);
  assert.equal(d.sampleWaitsAvoided, 1);
  assert.equal(d.heldForDurable, 0);
  assert.equal(d.lateSamples, 1);
  const next = publish(3, { rpcAcks: [{ id: 'next' }] });
  assert.equal(next.inputPublishCount, 1);
  assert.equal(next.sequence, 2);
});

test('a timing sample arriving before open or between open and post is heard once', () => {
  for (const midTurn of [false, true]) {
    const { stream, samples, transport, publish, drawn } = rig();
    const msg = publish(1);
    if (midTurn) transport.drain(0);
    transport.receiveDurable(msg);
    transport.drain(Infinity);
    assert.equal(drawn(), 1);
    assert.deepEqual(samples, [[1, 1, 2]]);
    assert.equal(stream.length, 4);
    assert.equal(transport.diagnostics().sampleWaitsAvoided, Number(midTurn));
    assert.equal(transport.diagnostics().lateSamples, 0);
  }
});

test('ordered payloads, changed time, restores and explicit turns still wait for delivery', () => {
  for (const extra of [
    { domainUpdates: [{ segs: ['run'], value: { wave: 1 } }] },
    { inputPublishes: [{ actualTick: 2, input: { fire: true } }] },
    { timeEffectsSnapshot: { generation: 1, revision: 1, requests: {} } },
    { events: [{ t: 'save:restoreCommitted', p: { id: 1 } }] },
    { journalFullRebuild: true }, { settingsAcks: [{}] }, { rpcAcks: [{}] },
    { spawnAcks: [{}] }, { commandAcks: [{}] }, { foldsApplied: 1 },
    { auxUpserts: [{}] }, { auxRemovals: [7] }, { warmStubs: [{}] },
    { systemProfile: {} }, { clockDiagnostics: { periodic: false, steps: 2 } },
  ]) {
    const { transport, publish, drawn } = rig();
    publish(1, {}, false);
    assert.equal(drawn(), 1);
    const msg = publish(2, extra);
    assert.equal(msg.inlineSample, undefined, Object.keys(extra)[0]);
    transport.drain(Infinity);
    assert.equal(transport.diagnostics().heldForDurable, 1);
    assert.equal(drawn(), 1);
  }
});

test('a delayed spill or older real payload still holds subsequent pictures and acknowledgements', () => {
  const { transport, stream, publish, drawn } = rig({ capacity: 1024 });
  publish(1, {}, false);
  assert.equal(drawn(), 1);
  const first = publish(2, { rpcAcks: [{ id: 'load' }] });
  const second = publish(3, { commandSequence: 23,
    events: [{ t: 'entity:killed', p: { id: 4, blob: 'x'.repeat(1800) } }] });
  assert.equal(second.inlineSample, true);
  assert.ok(second.spill);
  transport.drain(Infinity);
  assert.equal(stream.length, 0, 'no overtaking the first turn');
  transport.receiveDurable(first);
  transport.drain(Infinity);
  assert.equal(drawn(), 2);
  assert.equal(stream.some(row => row[0] === 'event' || row[1] === 23), false);
  transport.receiveDurable(second);
  transport.drain(Infinity);
  assert.equal(drawn(), 3);
  assert.deepEqual(stream.slice(-3), [['event', 'entity:killed', 4], ['post', 23, 3, 3 / 60], ['completed', 3]]);
});

test('a repeated clock request can use the ring, but a changed or cleared request must arrive first', () => {
  const { transport, publish, drawn } = rig();
  const snapshot = { generation: 1, revision: 2, requests: { crowd: { scale: 0.88 } } };
  transport.receiveDurable(publish(1, { timeEffectsSnapshot: snapshot }));
  transport.drain(Infinity);
  const sample = publish(2, { timeEffectsSnapshot: structuredClone(snapshot) });
  transport.drain(Infinity);
  assert.equal(drawn(), 2);
  transport.receiveDurable(sample);
  const changed = publish(3, { timeEffectsSnapshot: { ...snapshot, revision: 3, requests: {} } });
  transport.drain(Infinity);
  assert.equal(drawn(), 2);
  transport.receiveDurable(changed);
  transport.drain(Infinity);
  assert.equal(drawn(), 3);
  publish(4, { timeEffectsSnapshot: null });
  transport.drain(Infinity);
  assert.equal(drawn(), 3);
});

test('delayed diagnostics cannot overwrite newer samples or cross a lifecycle boundary', () => {
  const { state, transport, samples, publish } = rig();
  const first = publish(1);
  const second = publish(2);
  transport.drain(Infinity);
  transport.receiveDurable(second);
  transport.receiveDurable(first);
  const third = publish(3);
  transport.drain(Infinity);
  state.generation++;
  transport.receiveDurable(third);
  assert.deepEqual(samples, [[2, 2, 2]]);
  assert.equal(transport.diagnostics().durablesQueued, 0);
});
