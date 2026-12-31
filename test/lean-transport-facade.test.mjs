// Track A step A4: main consumes lean. The lane's drain over the event ring and the durable
// channel (budgets, shedding, torn rebuild turns), and one live run against the real worker in this
// realm (a stub `self`), where the facade follows the render table.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { createLeanTransport, LEAN_FRAME_BUDGET_MS, LEAN_PICTURE_BUDGET_MS } from '../src/core/leanTransport.js';
import { createSimEventRing, EVENT_KIND, SimEventRingConsumer, SimEventRingProducer } from '../src/core/simEventRing.js';
import { LEAN_DURABLE_KIND, leanPayload } from '../src/core/simGameplayFactChannel.js';
import {
  createRenderTable, createRenderTableReader, createRenderTableWriter, RENDER_ROW, RENDER_ROW_STRIDE,
  renderRowMatchesLife,
} from '../src/core/renderTable.js';
import { POSE_ROW_STRIDE } from '../src/core/simPoseTable.js';
import { buildSimInitParts } from '../src/runtime/simWorkerChannel.js';
import { applyFacadePose, applyRenderTableRow } from '../src/sim/runtime/simFacade.js';
import './helpers/f05-lean-aux-wire.mjs';

const SCENARIO = JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8'));
const WORKER = new URL('../src/core/wholeSimBrowserWorker.js', import.meta.url);

function waitFor(predicate, timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const poll = () => {
      let ok = false;
      try { ok = predicate(); } catch (error) { reject(error); return; }
      if (ok) { resolve(); return; }
      if (Date.now() >= deadline) { reject(new Error('timed out waiting')); return; }
      setTimeout(poll, 5);
    };
    poll();
  });
}

// ---- the lane ------------------------------------------------------------------------------------

function makeLane(t, { forward = null } = {}) {
  const posts = [];
  let receive = null;
  const state = {
    entities: new Map(), entityList: [],
    settings: { controls: { mouse: {} } }, mode: 'flight',
    render: {}, meta: { seed: 1 }, input: {}, ui: { screenStack: [] },
    tick: 0, simTime: 0, accumulator: 0, timeScale: 1, world: {},
  };
  const bus = createBus();
  const lane = createSimLaneRuntime({
    state, registry: {}, bus,
    flags: { lane: 'worker', warnings: [] },
    clockMode: 'worker-local',
    channelFactory: () => ({
      terminate() {},
      post(msg) { posts.push(msg); forward?.(msg); },
      onMessage(h) { receive = h; },
    }),
  });
  assert.ok(lane, 'lane installed');
  t.after(() => { try { lane.close(); } catch (_) { /* best-effort teardown */ } });
  const diag = () => lane.getDiagnostics();
  const pump = () => lane.runner.prepareWithoutAdvance();
  return { posts, lane, state, bus, diag, pump, receive: (msg) => receive(msg) };
}

// ---- the real worker ----------------------------------------------------------------------------

async function startWorker(tag) {
  const previousSelf = globalThis.self;
  const posts = [];
  const listeners = [];
  // Rapier reads self.performance on its first solve, just as it does in a browser worker.
  globalThis.self = { performance, postMessage(message) { posts.push(message); for (const fn of listeners) fn(message); } };
  const url = new URL(`${WORKER.href}?${tag}-${Date.now()}`);
  await import(url.href);
  const onmessage = globalThis.self.onmessage;
  const send = (data) => onmessage({ data });
  const check = () => {
    const error = posts.find((message) => message.kind === 'error');
    assert.equal(error, undefined, error?.message);
  };
  return {
    posts, send, listen: (fn) => listeners.push(fn),
    durables: () => posts.filter((message) => message.kind === LEAN_DURABLE_KIND),
    async init(extra) {
      send({ kind: 'init', seq: `${tag}-init`, profile: 'production', clockMode: 'worker-local', timeScale: 0,
        seed: 4242, settings: {}, scenarioContract: SCENARIO, ...extra });
      await waitFor(() => posts.some((message) => message.kind === 'ready' || message.kind === 'error'));
      check();
      return posts.find((message) => message.kind === 'ready');
    },
    async shutdown() {
      send({ kind: 'shutdown', seq: `${tag}-bye` });
      await waitFor(() => posts.some((message) => message.seq === `${tag}-bye`));
      if (previousSelf === undefined) delete globalThis.self;
      else globalThis.self = previousSelf;
    },
  };
}

// ---- the frame budget ---------------------------------------------------------------------------

test('a drain never blocks: one event per frame at a spent budget, in order, markers after their records', async (t) => {
  const previousSelf = globalThis.self;
  globalThis.self = { performance, postMessage() {} };
  t.after(() => { if (previousSelf === undefined) delete globalThis.self; else globalThis.self = previousSelf; });
  const { writeLeanTurnRecords, buildLeanDurable } = await import(`${WORKER.href}?budget-${Date.now()}`);
  const { producer, consumer } = createSimEventRing({ capacity: 1 << 20, shared: false });
  let now = 0;
  const applied = [];
  const lane = {
    lifecycleGeneration: () => 0,
    applyOpen(d) { applied.push(['open', d.sequence, d.inputPublishes?.length ?? 0]); },
    applySpawnInfo() {}, destroyEntities() {}, retireMissingFullRebuild() {}, applyWeaponVfx() {}, applyVitals() {},
    applyPre(d) { applied.push(['pre', d.sequence]); },
    reconcile() {}, takeEventBatch: () => ({ skip: null, stale: 0 }),
    beginEvents() { applied.push(['begin']); }, endEvents() { applied.push(['end']); },
    replayEvent(ev) { applied.push(['event', ev.p.n]); now += 1; },
    applyPost(d) { applied.push(['post', d.sequence, d.rpcAcks?.[0]?.id]); },
    closeTurn() { applied.push(['close']); }, pushCompletedTick() {},
  };
  const journal = {
    applyPack() {}, applyRebuildPack() { return []; }, getWriteSequence: () => 0, getRebuildGeneration: () => 0, visitRange() {},
  };
  const transport = createLeanTransport({ consumer, tableReader: null, journal, entities: new Map(), lane, now: () => now });
  assert.equal(transport.drain(LEAN_FRAME_BUDGET_MS), 0, 'nothing to do costs nothing');

  const events = Array.from({ length: 5 }, (_, n) => ({ t: 'combat:fire', p: { n }, lane: 'sim', m: 'flight', es: 0, s: n / 60 }));
  const reply = {
    tick: 1, lifecycleGeneration: 0, stateTick: 5, simTime: 5 / 60, commandSequence: 2,
    pack: { count: 0, start: 0, end: 0 }, events,
    inputPublishes: [{ value: 'x' }], rpcAcks: [{ id: 'buy', ok: true }],
  };
  const durable = buildLeanDurable(reply, { memory: {} });
  durable.sequence = 1;
  writeLeanTurnRecords(producer, reply, { boundaries: [], durableSequence: 1 });

  // The records alone: the turn opens only when its durable message has arrived.
  transport.drain(LEAN_FRAME_BUDGET_MS);
  assert.deepStrictEqual(applied, [], 'a marker waits for its durable message');
  assert.equal(transport.hasPendingWork(), true);
  transport.receiveDurable(durable);

  let frames = 0;
  while (transport.hasPendingWork() && frames < 50) { transport.drain(LEAN_FRAME_BUDGET_MS); frames++; }
  assert.equal(transport.hasPendingWork(), false);
  assert.ok(frames >= 5, `each 1 ms event spent the 0.3 ms budget: one per frame (${frames} frames)`);
  const order = applied.filter((row) => row[0] !== 'begin' && row[0] !== 'end');
  assert.deepStrictEqual(order, [
    ['open', 1, 1], ['pre', 1], ['event', 0], ['event', 1], ['event', 2], ['event', 3], ['event', 4],
    ['post', 1, 'buy'], ['close'],
  ], 'input first, events in order, acks and the watermark after the events');
  const begins = applied.filter((row) => row[0] === 'begin').length;
  assert.equal(begins, applied.filter((row) => row[0] === 'end').length, 'every window closes');
  assert.ok(begins >= 2, 'a parked slice closes its window and the next frame opens a fresh one');
  assert.equal(transport.diagnostics().lastPostApplied, 1);

  // Two more turns on a shared ring: their records land before either durable message arrives;
  // each turn's input publishes apply at its own open marker, in turn order, once its message is in.
  const ring = createSimEventRing({ capacity: 1 << 16 }).buffer;
  const ringProducer = new SimEventRingProducer(ring);
  const ringApplied = [];
  const ringLane = { ...lane,
    applyOpen(d) { ringApplied.push(['open', d.sequence, d.inputPublishes.map((op) => op.value).join()]); },
    replayEvent(ev) { ringApplied.push(['event', ev.p.n]); } };
  const ringTransport = createLeanTransport({ consumer: new SimEventRingConsumer(ring), tableReader: null, journal,
    entities: new Map(), lane: ringLane, now: () => now });
  const memory = {};
  const turns = [2, 3].map((sequence) => {
    const next = { ...reply, tick: sequence, stateTick: sequence * 5, events: [events[sequence]], commandSequence: sequence + 1,
      inputPublishes: [{ value: `v${sequence}` }], rpcAcks: [] };
    const message = buildLeanDurable(next, { memory });
    message.sequence = sequence - 1;
    writeLeanTurnRecords(ringProducer, next, { boundaries: [], durableSequence: sequence - 1 });
    return message;
  });
  ringTransport.drain(Infinity);
  assert.deepStrictEqual(ringApplied, [], 'records wait for their durable message');
  for (const message of turns) ringTransport.receiveDurable(message);
  for (let guard = 0; guard < 20 && ringTransport.hasPendingWork(); guard++) ringTransport.drain(Infinity);
  assert.equal(ringTransport.hasPendingWork(), false);
  assert.deepStrictEqual(ringApplied, [['open', 1, 'v2'], ['event', 2], ['open', 2, 'v3'], ['event', 3]],
    'inputs are published in turn order, each before its own events');
  assert.equal(ringTransport.diagnostics().lastPostApplied, 2);
});

// ---- the transport alone: catch-up, stale cues, torn turns, the table copy -----------------------

function stubLane(overrides = {}) {
  return {
    lifecycleGeneration: () => 0,
    applyOpen() {}, applySpawnInfo() {}, destroyEntities() {}, retireMissingFullRebuild() {}, applyWeaponVfx() {},
    applyVitals() {}, applyPre() {}, reconcile() {}, takeEventBatch: () => ({ skip: null, stale: 0 }),
    beginEvents() {}, endEvents() {}, replayEvent() {}, applyPost() {}, closeTurn() {}, pushCompletedTick() {},
    ...overrides,
  };
}

function stubJournal() {
  let write = 0;
  const packs = [];
  return {
    packs,
    applyPack(pack) { packs.push(pack); write = pack.end; },
    applyRebuildPack({ end, pack }) { packs.push(pack); write = end; return []; },
    getWriteSequence: () => write, getRebuildGeneration: () => 1, visitRange() {},
  };
}

/** A render table reader over a hand-moved slot (tick, publish, rows). */
function fakeTable() {
  const table = { tick: 0, publish: 0, rows: new Float64Array(0), rowCount: 0 };
  table.reader = {
    latest(out) {
      out.slot = { valid: true, tick: table.tick, simTime: table.tick / 60, publish: table.publish, epoch: 1,
        rowCount: table.rowCount, rows: table.rows };
      out.advanced = true;
      return out;
    },
    getStats: () => ({}),
  };
  return table;
}

/** Build one real accepted render-table row through the production writer. */
function publishedRow(entity) {
  const table = createRenderTable({ capacity: 1, shared: false });
  const writer = createRenderTableWriter(table);
  writer.writeTick({ entities: new Map([[entity.id, entity]]) }, 1, 1 / 60, 0);
  return createRenderTableReader(table).latest({}).slot;
}

async function leanWorkerModule(t, tag) {
  const previousSelf = globalThis.self;
  globalThis.self = { performance, postMessage() {} };
  t.after(() => { if (previousSelf === undefined) delete globalThis.self; else globalThis.self = previousSelf; });
  return import(`${WORKER.href}?${tag}-${Date.now()}`);
}

test('catch-up: listeners costlier than the base budget keep the presented stream a few ticks behind, never drifting', async (t) => {
  const { writeLeanTurnRecords } = await leanWorkerModule(t, 'catchup');
  // [events per tick, wall cost per listener call (ms), worst lag allowed (ticks)]
  for (const [perTick, costMs, bound] of [[1, 0.6, 1], [3, 0.5, 4], [5, 0.5, 6]]) {
    const table = fakeTable();
    let now = 0;
    const heard = [];
    const { producer, consumer } = createSimEventRing({ capacity: 1 << 20, shared: false });
    const transport = createLeanTransport({
      consumer, tableReader: table.reader, journal: stubJournal(), entities: new Map(),
      lane: stubLane({ replayEvent(ev) { heard.push(table.tick - ev.p.tick); now += costMs; } }), now: () => now,
    });
    for (let frame = 1; frame <= 600; frame++) {
      // The worker steps one tick per frame and publishes the table and that tick's events.
      table.tick = frame;
      table.publish = frame;
      const events = Array.from({ length: perTick }, (_, n) => ({ t: 'combat:fire', p: { tick: frame, n },
        lane: 'sim', m: 'flight', es: 0, s: frame / 60 }));
      writeLeanTurnRecords(producer, { tick: frame, stateTick: frame, simTime: frame / 60, lifecycleGeneration: 0,
        pack: { count: 0, start: 0, end: 0 }, events }, { boundaries: [], durableSequence: 0 });
      transport.receiveDurable({ kind: LEAN_DURABLE_KIND, sequence: 0, spill: producer.takeSpill() });
      transport.readTable();
      transport.drain(transport.frameBudgetMs());
      now += 16;
    }
    assert.equal(heard.length >= 600 * perTick - perTick * (bound + 1), true, `${perTick}x${costMs} ms: every event is heard`);
    const worst = Math.max(...heard);
    assert.ok(worst <= bound, `${perTick} events of ${costMs} ms per tick: the stream stays within ${bound} ticks (worst ${worst})`);
    const lastHalf = Math.max(...heard.slice(heard.length >> 1));
    assert.ok(lastHalf <= bound, `${perTick}x${costMs} ms: no drift over ten seconds (worst late ${lastHalf})`);
  }
});

test('a big hit never holds the picture still: the messages it brings are heard within two drawn frames', async (t) => {
  const { writeLeanTurnRecords } = await leanWorkerModule(t, 'bighit');
  // The page can draw any of the four newest ticks whose whole turn has been heard (renderTable.js).
  const HISTORY = 4;
  for (const [label, frameMs, costMs] of [['a busy laptop', 1000 / 14, 0.8], ['a half-speed screen', 1000 / 30, 0.5], ['a full-speed screen', 1000 / 60, 0.25]]) {
    const table = fakeTable();
    const { producer, consumer } = createSimEventRing({ capacity: 1 << 20, shared: false });
    let now = 0;
    const transport = createLeanTransport({
      consumer, tableReader: table.reader, journal: stubJournal(), entities: new Map(),
      lane: stubLane({ replayEvent() { now += costMs; } }), now: () => now,
    });
    const ends = new Map();
    let shown = 0, still = 0, worstStill = 0, worstDrain = 0;
    while (now < 4000) {
      const frameStart = now;
      for (const due = Math.floor(now * 60 / 1000); table.tick < due;) {
        const tick = ++table.tick;
        table.publish = tick;
        // Two events a tick in a fight; the hit at tick 120 brings fifty.
        const events = Array.from({ length: tick === 120 ? 50 : 2 }, (_, n) => ({ t: 'combat:fire', p: { tick, n },
          lane: 'sim', m: 'flight', es: 0, s: tick / 60 }));
        writeLeanTurnRecords(producer, { tick, stateTick: tick, simTime: tick / 60, lifecycleGeneration: 0,
          pack: { count: 0, start: 0, end: 0 }, events }, { boundaries: [], durableSequence: 0 });
        ends.set(tick, producer.seq);
      }
      transport.receiveDurable({ kind: LEAN_DURABLE_KIND, sequence: 0, spill: producer.takeSpill() });
      transport.readTable();
      worstDrain = Math.max(worstDrain, transport.drain(transport.frameBudgetMs()));
      let drawn = 0;
      for (let back = 0; back < HISTORY && !drawn; back++) {
        const tick = table.tick - back;
        if (ends.has(tick) && transport.prefixReady(0, ends.get(tick))) drawn = tick;
      }
      if (drawn > shown) { shown = drawn; still = 0; } else if (table.tick) worstStill = Math.max(worstStill, ++still);
      now = Math.max(now, frameStart + frameMs);
    }
    assert.ok(worstStill <= 2, `${label}: the picture stood still for ${worstStill} frames`);
    assert.ok(worstDrain <= LEAN_PICTURE_BUDGET_MS + 1, `${label}: one frame never pays for all of it (${worstDrain.toFixed(1)} ms)`);
  }
});

test('stale cosmetic cues are shed by index against the newest table tick; hot records keep their envelope', async (t) => {
  const { writeLeanTurnRecords } = await leanWorkerModule(t, 'shed');
  const table = fakeTable();
  const heard = [];
  let offered = null;
  const { producer, consumer } = createSimEventRing({ capacity: 1 << 20, shared: false });
  const transport = createLeanTransport({
    consumer, tableReader: table.reader, journal: stubJournal(), entities: new Map(),
    lane: stubLane({
      replayEvent(ev) { heard.push(ev.p.n ?? ev.t); },
      takeEventBatch(events, newest, coalesce) {
        assert.equal(coalesce, true);
        offered = events.slice(); // the turn's buffer is cleared once it has replayed
        const drop = new Set();
        events.forEach((ev, i) => {
          if (!(newest - ev.s >= 0.25)) return;
          if (ev.t === 'audio:cue' || (ev.t === 'physics:impact' && ev.p.playerInvolved !== true)) drop.add(i);
        });
        const stale = drop.size;
        drop.add(events.findIndex(ev => ev.p.n === 'superseded'));
        return { skip: drop, stale };
      },
    }),
    now: () => 0,
  });
  const old = 10 / 60;
  const events = [
    { t: 'audio:cue', p: { n: 'old-cue' }, s: old },
    { t: 'physics:impact', p: { aId: 1, bId: 2, dp: 1, playerInvolved: false, pos: { x: 0, z: 0 } }, s: old, nativeImpact: true },
    { t: 'physics:impact', p: { aId: 3, bId: 4, dp: 1, playerInvolved: true, pos: { x: 0, z: 0 } }, s: old, nativeImpact: true },
    { t: 'ship:statsChanged', p: { n: 'superseded' }, s: old },
    ...Array.from({ length: 8 }, (_, n) => ({ t: 'combat:fire', p: { n }, s: old })),
    { t: 'audio:cue', p: { n: 'fresh-cue' }, s: 40 / 60 },
  ].map((ev) => ({ lane: 'sim', m: 'flight', es: 0, ...ev }));
  writeLeanTurnRecords(producer, { tick: 10, stateTick: 10, simTime: old, lifecycleGeneration: 0,
    pack: { count: 0, start: 0, end: 0 }, events }, { boundaries: [], durableSequence: 0 });
  transport.receiveDurable({ kind: LEAN_DURABLE_KIND, sequence: 0, spill: producer.takeSpill() });
  table.tick = 40;
  transport.readTable();
  transport.drain(Infinity);
  const impacts = offered.filter((ev) => ev.t === 'physics:impact');
  assert.equal(impacts.length, 2);
  for (const ev of impacts) {
    assert.equal(ev.s, old, 'a hot IMPACT record keeps its emit sim time');
    assert.equal(typeof ev.p.playerInvolved, 'boolean', 'and its playerInvolved flag');
  }
  assert.deepStrictEqual(heard, ['physics:impact', 0, 1, 2, 3, 4, 5, 6, 7, 'fresh-cue'],
    'the stale cue and the stale non-player impact are dropped, the coalesced copy skipped, the rest in order');
  assert.equal(transport.diagnostics().cosmeticShed, 2);
});

test('a rebuild turn is not closed on a torn read; the newest table slot goes back on top after vitals', async (t) => {
  const { LEAN_RECORD, leanPayload } = await import('../src/core/simGameplayFactChannel.js');
  const { RENDER_ROW, RENDER_ROW_STRIDE } = await import('../src/core/renderTable.js');
  const { LEAN_TORN_TURN_HOLD_MS } = await import('../src/core/leanTransport.js');
  let now = 0;
  const journal = stubJournal();
  const entities = new Map();
  const table = fakeTable();
  const spawned = [];
  const lane = stubLane({
    applySpawnInfo(info) {
      spawned.push(info.entityId);
      entities.set(info.entityId, { id: info.entityId, type: info.type, alive: true, occupantGeneration: 1,
        pos: { x: info.x, y: 0, z: info.z }, prevPos: { x: info.x, y: 0, z: info.z },
        rot: 0, prevRot: 0, vel: { x: 0, y: 0, z: 0 }, hull: 100, hullMax: 100, shield: 0, shieldMax: 0 });
    },
    applyVitals(rows) { for (const [id, patch] of rows) Object.assign(entities.get(id), patch); },
  });
  const { producer, consumer } = createSimEventRing({ capacity: 1 << 20, shared: false });
  const transport = createLeanTransport({ consumer, tableReader: table.reader,
    journal, entities, lane, now: () => now });
  // The worker wrote the rebuild and the first spawn; the second spawn is not readable yet.
  producer.writeBusEvent(LEAN_RECORD.JOURNAL_REBUILD, 5, { lifecycleGeneration: 0, generation: 1, ids: [1, 2], generations: [1, 1] });
  const spawn = (id) => producer.writeRecord(EVENT_KIND.SPAWN, 5,
    leanPayload({ entityId: id, type: 'asteroid', x: id * 10, z: 0, alive: true }, { lg: 0, ag: null, jg: 1 }));
  spawn(1);
  transport.receiveDurable({ kind: LEAN_DURABLE_KIND, sequence: 0, spill: producer.takeSpill() });
  transport.drain(Infinity);
  assert.equal(journal.packs.length, 0, 'the rebuild is not minted while its spawn run may be mid-write');
  assert.equal(transport.hasPendingWork(), true, 'the held turn keeps a drain coming');
  spawn(2);
  transport.receiveDurable({ kind: LEAN_DURABLE_KIND, sequence: 0, spill: producer.takeSpill() });
  now += 1;
  transport.drain(Infinity);
  now += LEAN_TORN_TURN_HOLD_MS;
  transport.drain(Infinity);
  assert.equal(journal.packs.length, 1, 'the rebuild is minted once, after the hold');
  const pack = journal.packs[0];
  assert.deepStrictEqual([...pack.typeIndex.slice(0, pack.count)].map((i) => pack.typeTable[i]), ['asteroid', 'asteroid'],
    'every rebuilt body has its type (none minted before its spawn record)');
  assert.equal(pack.scalars[1 * 18 + 5], 20, 'and its spawn pose');
  assert.equal(transport.hasPendingWork(), false);

  // The table: one accepted row applied through the live routine; an older vitals record drained
  // after it applies, then the newest accepted row goes back on top when applied again.
  const accepted = publishedRow({
    id: 1, type: 'asteroid', alive: true, occupantGeneration: 1,
    pos: { x: 50, y: 0, z: 0 }, rot: 0, vel: { x: 0, y: 0, z: 0 },
    hull: 50, hullMax: 100, shield: 0, shieldMax: 0,
  });
  table.rowCount = 1;
  table.rows = accepted.rows.slice(0, RENDER_ROW_STRIDE);
  table.tick = 6;
  table.publish = 6;
  transport.readTable();
  assert.equal(applyRenderTableRow(entities.get(1), table.rows, 0), true);
  assert.equal(entities.get(1).hull, 50);
  producer.writeRecord(EVENT_KIND.VITALS, 5, leanPayload({ hull: 90, hullMax: 100 }, null, { entityId: 1 }));
  transport.receiveDurable({ kind: LEAN_DURABLE_KIND, sequence: 0, spill: producer.takeSpill() });
  transport.drain(Infinity);
  assert.equal(entities.get(1).hull, 90, 'the older vitals record applied');
  transport.readTable();
  assert.equal(applyRenderTableRow(entities.get(1), table.rows, 0), true);
  assert.equal(entities.get(1).hull, 50, 'the newest accepted row goes back on top after vitals');
  assert.equal(entities.get(1).pos.x, 50);
});

test('lean journal records keep exact previous bank and pitch history', async () => {
  const { LEAN_RECORD, leanPayload } = await import('../src/core/simGameplayFactChannel.js');
  const { LEAN_TORN_TURN_HOLD_MS } = await import('../src/core/leanTransport.js');
  let now = 0;
  const journal = stubJournal();
  const entities = new Map();
  const table = fakeTable();
  const lane = stubLane({
    applySpawnInfo(info) {
      const zeroHistory = info.entityId === 2;
      entities.set(info.entityId, {
        id: info.entityId, type: info.type, alive: true, occupantGeneration: 1,
        pos: { x: info.x, y: 0, z: info.z }, prevPos: { x: info.x + 1, y: 0, z: info.z },
        rot: 0.4, prevRot: 0.25,
        bank: zeroHistory ? 0.5 : 0.7, prevBank: zeroHistory ? 0 : 0.2,
        pitch: zeroHistory ? 0.4 : -0.3, prevPitch: zeroHistory ? 0 : 0.1,
      });
    },
  });
  const { producer, consumer } = createSimEventRing({ capacity: 1 << 16, shared: false });
  const transport = createLeanTransport({ consumer, tableReader: table.reader,
    journal, entities, lane, now: () => now });
  producer.writeBusEvent(LEAN_RECORD.JOURNAL_REBUILD, 5,
    { lifecycleGeneration: 0, generation: 1, ids: [1, 2], generations: [1, 1] });
  producer.writeRecord(EVENT_KIND.SPAWN, 5,
    leanPayload({ entityId: 1, type: 'ship', x: 10, z: -2, alive: true }, { lg: 0, ag: null, jg: 1 }));
  producer.writeRecord(EVENT_KIND.SPAWN, 5,
    leanPayload({ entityId: 2, type: 'ship', x: 20, z: -2, alive: true }, { lg: 0, ag: null, jg: 1 }));
  transport.receiveDurable({ kind: LEAN_DURABLE_KIND, sequence: 0, spill: producer.takeSpill() });
  transport.drain(Infinity);
  now += LEAN_TORN_TURN_HOLD_MS;
  transport.drain(Infinity);
  assert.equal(journal.packs.length, 1);
  const pack = journal.packs[0];
  assert.equal(pack.count, 2);
  assert.deepStrictEqual(
    [pack.scalars[11], pack.scalars[12], pack.scalars[13], pack.scalars[14], pack.scalars[15], pack.scalars[16]],
    [0.4, 0.7, -0.3, 0.25, 0.2, 0.1],
    'the journal carries current and previous bank/pitch independently',
  );
  assert.deepStrictEqual(
    [pack.scalars[18 + 15], pack.scalars[18 + 16]],
    [0, 0],
    'a real zero previous bank/pitch is preserved',
  );
});

test('reused turn scratch: torn-rebuild timing, sliced lag and delivered packs stay put', async (t) => {
  const { LEAN_RECORD, leanPayload } = await import('../src/core/simGameplayFactChannel.js');
  const { LEAN_TORN_TURN_HOLD_MS } = await import('../src/core/leanTransport.js');
  let now = 0;
  let clockCalls = 0;
  const journal = stubJournal();
  const entities = new Map();
  const table = fakeTable();
  const heard = [];
  const closes = [];
  const vitalsSeen = [];
  const completed = [];
  const destroyCalls = [];
  const posts = [];
  const opens = [];
  const lane = stubLane({
    applySpawnInfo(info) {
      entities.set(info.entityId, { id: info.entityId, type: info.type, alive: true, pos: { x: info.x, y: 0, z: info.z },
        rot: 0, vel: { x: 0, z: 0 }, hull: 100, hullMax: 100, shield: 0, shieldMax: 0 });
    },
    applyVitals(rows) { for (const [id, patch] of rows) Object.assign(entities.get(id), patch); },
    replayEvent(ev) { heard.push(ev.p.n); now += 1; },
    applyOpen(d) { opens.push(d); },
    applyPost(d) { posts.push(d); },
    destroyEntities(ids) { destroyCalls.push(ids); },
    closeTurn(arg) { closes.push(arg); vitalsSeen.push(arg.vitals); },
    pushCompletedTick(rec) { completed.push(rec); },
  });
  const { producer, consumer } = createSimEventRing({ capacity: 1 << 20, shared: false });
  const transport = createLeanTransport({ consumer, tableReader: table.reader,
    journal, entities, lane, now: () => { clockCalls++; return now; } });
  const deliverSpill = () => transport.receiveDurable({ kind: LEAN_DURABLE_KIND, sequence: 0, spill: producer.takeSpill() });
  const spawn = (id, tick, gen, x) => producer.writeRecord(EVENT_KIND.SPAWN, tick,
    leanPayload({ entityId: id, type: 'asteroid', x, z: 0, alive: true }, { lg: 0, ag: null, jg: gen }));
  const fire = (tick, n) => producer.writeBusEvent('combat:fire', tick, { n });

  // Torn rebuild: rebuild, a retirement, then two spawns split across drains. The hold must run
  // from the latest structural record read, never from the rebuild record alone.
  producer.writeBusEvent(LEAN_RECORD.JOURNAL_REBUILD, 5, { lifecycleGeneration: 0, generation: 1, ids: [1, 2], generations: [1, 1] });
  deliverSpill();
  transport.drain(Infinity);
  assert.equal(journal.packs.length, 0, 'rebuild held while its spawn run may be mid-write');
  assert.equal(transport.hasPendingWork(), true);
  now = 40;
  producer.writeBusEvent(LEAN_RECORD.RETIRED, 5, { lifecycleGeneration: 0, ids: [9], generations: [1], types: ['asteroid'], ticks: [5] });
  deliverSpill();
  transport.drain(Infinity);
  now = 89;
  transport.drain(Infinity);
  assert.equal(journal.packs.length, 0, 'the hold runs from the retired record (40 + 49 < 50), not the rebuild');
  spawn(1, 5, 1, 10);
  deliverSpill();
  transport.drain(Infinity);
  assert.equal(journal.packs.length, 0, 'first spawn read on a later drain: still held');
  now = 140;
  spawn(2, 5, 1, 20);
  deliverSpill();
  transport.drain(Infinity);
  assert.equal(journal.packs.length, 0, 'the hold runs from the latest spawn (140), past first spawn + 50');
  now = 189;
  transport.drain(Infinity);
  assert.equal(journal.packs.length, 0, 'one millisecond short of the latest structural record + hold');
  now = 190;
  transport.drain(Infinity);
  assert.equal(journal.packs.length, 1, 'the rebuild mints once the hold from the latest spawn expires');
  const pack1 = journal.packs[0];
  const pack1Scalars = Array.from(pack1.scalars);
  assert.equal(pack1.count, 2);
  assert.deepEqual([...pack1.typeIndex], [0, 0]);
  assert.deepEqual(pack1.typeTable, ['asteroid']);
  assert.equal(pack1.scalars[5], 10);
  assert.equal(pack1.scalars[18 + 5], 20);
  assert.deepEqual(destroyCalls, [[9]], 'the retirement is consumed exactly once, at the mint');
  assert.deepEqual(transport.lifeOf(1), { gen: 1, rev: 1 });
  assert.equal(completed.length, 1);
  assert.equal(completed[0].tick, 5);
  assert.equal(completed[0].fullRebuild, true);
  assert.equal(completed[0].journalStart, 0);
  assert.equal(completed[0].journalEnd, 2);
  assert.equal(completed[0].rebuildGeneration, 1);
  assert.equal(completed[0].fullRebuildStart, 0);
  assert.equal(transport.hasPendingWork(), false);

  // Ordinary event burst: no torn-rebuild clock samples ride along with the records. One
  // Infinity drain of 20 events pays the drain/replay deadline checks only (2 per record plus
  // constants); sampling per record in applyRecord would add one call per event on top.
  for (let i = 0; i < 20; i++) fire(10 + i, 100 + i);
  deliverSpill();
  const callsBefore = clockCalls;
  transport.drain(Infinity);
  assert.ok(clockCalls - callsBefore <= 2 * 20 + 8,
    `event burst sampled the clock per record (${clockCalls - callsBefore} calls for 20 events)`);
  assert.deepEqual(heard, Array.from({ length: 20 }, (_, i) => 100 + i));

  // Sliced replay: lag is measured at the next event still buffered.
  table.tick = 30;
  table.publish = 1;
  transport.readTable();
  for (let i = 0; i < 4; i++) fire(20 + i, i);
  deliverSpill();
  transport.drain(LEAN_FRAME_BUDGET_MS);
  assert.deepEqual(heard.slice(20), [0], 'the spent budget slices the replay after one event');
  assert.equal(transport.lagTicks(), 9, 'next buffered event is tick 21, table is at 30');
  transport.drain(Infinity);
  assert.deepEqual(heard.slice(20), [0, 1, 2, 3], 'the sliced remainder replays next drain, in order');
  assert.equal(transport.hasPendingWork(), false);

  // Command-only turns mint nothing structural, and their vitals arrays are independently owned.
  for (const [seq, tick] of [[101, 24], [102, 25]]) {
    producer.writeRecord(EVENT_KIND.COMMAND_APPLIED, tick, { sequence: seq, tick, lifecycleGeneration: 0 });
    deliverSpill();
    transport.drain(Infinity);
  }
  assert.deepEqual(posts, [{ commandSequence: 101 }, { commandSequence: 102 }]);
  assert.equal(journal.packs.length, 1, 'no stale births or retirements mint on command-only turns');
  assert.deepEqual(destroyCalls, [[9]]);
  assert.equal(completed.length, 1, 'a command-only turn pushes no completed tick');
  assert.notStrictEqual(vitalsSeen[3], vitalsSeen[4], 'each turn hands its own vitals array');
  assert.equal(vitalsSeen[3].length, 0);
  assert.equal(vitalsSeen[4].length, 0);

  // A vitals turn: its array is delivered to closeTurn and must never grow afterwards.
  producer.writeRecord(EVENT_KIND.VITALS, 26, leanPayload({ hull: 42 }, null, { entityId: 1 }));
  deliverSpill();
  transport.drain(Infinity);
  assert.equal(entities.get(1).hull, 42);
  const vitalsTurn = vitalsSeen[5];
  assert.deepEqual(vitalsTurn, [[1, { hull: 42 }]]);

  // A held durable: the open marker waits for its message, and the spawn behind it stays
  // buffered (never cleared, never applied early) until the message lands.
  const durable7 = { kind: LEAN_DURABLE_KIND, sequence: 7, lifecycleGeneration: 0, simTime: 27 / 60 };
  producer.writeBusEvent(LEAN_RECORD.DURABLE, 27, { sequence: 7, phase: 'open' });
  spawn(3, 27, 1, 30);
  producer.writeBusEvent(LEAN_RECORD.DURABLE, 27, { sequence: 7, phase: 'post' });
  deliverSpill();
  transport.drain(Infinity);
  assert.equal(opens.length, 0, 'the open marker waits for its durable message');
  assert.equal(journal.packs.length, 1, 'the buffered spawn is not applied early');
  assert.equal(transport.hasPendingWork(), true);
  transport.receiveDurable(durable7);
  transport.drain(Infinity);
  assert.strictEqual(opens[0], durable7);
  assert.strictEqual(posts.at(-1), durable7);
  assert.strictEqual(closes.at(-1).durable, durable7);
  assert.equal(journal.packs.length, 2, 'the held spawn mints once, after its durable lands');
  const pack2 = journal.packs[1];
  const pack2Scalars = Array.from(pack2.scalars);
  assert.equal(pack2.count, 1);
  assert.equal(pack2.scalars[2], 3);
  assert.equal(pack2.typeTable[0], 'asteroid');
  assert.equal(completed.length, 2);
  assert.equal(completed[1].tick, 27);
  assert.equal(completed[1].journalStart, 2);
  assert.equal(completed[1].journalEnd, 3);
  assert.equal(completed[1].fullRebuild, false);
  assert.equal(transport.hasPendingWork(), false);

  // Second rebuild reusing ids 1 and 2 at generation 2: the first rebuild's pack and completed
  // record were delivered by reference and must not move.
  const rebuild2At = now;
  producer.writeBusEvent(LEAN_RECORD.JOURNAL_REBUILD, 30, { lifecycleGeneration: 0, generation: 2, ids: [1, 2], generations: [2, 2] });
  spawn(1, 30, 2, 110);
  spawn(2, 30, 2, 120);
  deliverSpill();
  transport.drain(Infinity);
  assert.equal(journal.packs.length, 2, 'second rebuild held for its spawn run');
  now = rebuild2At + LEAN_TORN_TURN_HOLD_MS - 1;
  transport.drain(Infinity);
  assert.equal(journal.packs.length, 2);
  now = rebuild2At + LEAN_TORN_TURN_HOLD_MS;
  transport.drain(Infinity);
  assert.equal(journal.packs.length, 3, 'second rebuild mints after the hold');
  const pack3 = journal.packs[2];
  const pack3Scalars = Array.from(pack3.scalars);
  assert.equal(pack3.count, 2);
  assert.equal(pack3.scalars[3], 2);
  assert.equal(pack3.scalars[18 + 3], 2);
  assert.equal(pack3.scalars[5], 110);
  assert.equal(pack3.scalars[18 + 5], 120);
  assert.deepEqual(transport.lifeOf(1), { gen: 2, rev: 1 });
  assert.equal(transport.lifeOf(3), null, 'entity 3 is not in the second rebuild');
  assert.equal(completed.length, 3);
  assert.equal(completed[2].fullRebuild, true);
  assert.equal(completed[2].journalStart, 3);
  assert.equal(completed[2].journalEnd, 5);

  // A second sliced burst: lagTicks reads this turn's event ticks, never a previous turn's.
  table.tick = 50;
  table.publish = 2;
  transport.readTable();
  for (let i = 0; i < 4; i++) fire(40 + i, 10 + i);
  deliverSpill();
  transport.drain(LEAN_FRAME_BUDGET_MS);
  assert.equal(transport.lagTicks(), 9, 'next buffered event is tick 41, table is at 50');
  transport.drain(Infinity);
  assert.deepEqual(heard.slice(-4), [10, 11, 12, 13]);
  assert.equal(transport.lagTicks(), 0);
  assert.equal(transport.hasPendingWork(), false);

  // Everything delivered earlier still reads exactly as delivered.
  assert.equal(journal.packs.length, 3);
  assert.deepEqual(Array.from(pack1.scalars), pack1Scalars);
  assert.deepEqual(pack1.typeTable, ['asteroid']);
  assert.deepEqual(Array.from(pack2.scalars), pack2Scalars);
  assert.deepEqual(Array.from(pack3.scalars), pack3Scalars);
  assert.deepEqual(destroyCalls, [[9]], 'no stale retirement re-destroys on a later turn');
  assert.equal(vitalsSeen.length, 9);
  assert.equal(vitalsSeen[3].length, 0);
  assert.deepEqual(vitalsTurn, [[1, { hull: 42 }]], 'a delivered vitals array never grows afterwards');
  assert.deepEqual(durable7, { kind: LEAN_DURABLE_KIND, sequence: 7, lifecycleGeneration: 0, simTime: 27 / 60 });
  assert.equal(completed[0].journalEnd, 2);
  assert.equal(completed[0].fullRebuild, true);
  assert.equal(completed[1].journalStart, 2);
  assert.equal(completed[2].journalStart, 3);
  assert.deepEqual(heard, [...Array.from({ length: 20 }, (_, i) => 100 + i), 0, 1, 2, 3, 10, 11, 12, 13]);
  assert.ok(transport.diagnostics().tornTurnHolds >= 6, 'torn holds were taken on the split rebuild drains');

  // Throw retention: a lane hook throwing in closeTurn (after flushStructural minted the pack)
  // must leave the old turn and its scratch in place — no tail clear, no turn replacement, no
  // completed tick — so the retry drain closes the same turn without minting a second pack.
  now = 1000;
  const packsBeforeThrow = journal.packs.length;
  const completedBeforeThrow = completed.length;
  const closesBeforeThrow = closes.length;
  const vitalsBeforeThrow = vitalsSeen.length;
  let closeAttempts = 0;
  const workingCloseTurn = lane.closeTurn;
  lane.closeTurn = (arg) => {
    closeAttempts++;
    if (closeAttempts === 1) throw new Error('tx10 closeTurn boom');
    workingCloseTurn(arg);
  };
  spawn(4, 44, 1, 400);
  deliverSpill();
  assert.throws(() => transport.drain(Infinity), /tx10 closeTurn boom/);
  assert.equal(closeAttempts, 1);
  assert.equal(journal.packs.length, packsBeforeThrow + 1,
    'flushStructural minted the spawn pack before lane.closeTurn threw');
  const pack4 = journal.packs.at(-1);
  assert.equal(pack4.count, 1);
  assert.equal(pack4.scalars[2], 4);
  assert.deepEqual(pack4.typeTable, ['asteroid']);
  assert.deepEqual(transport.lifeOf(4), { gen: 1, rev: 1 });
  assert.equal(completed.length, completedBeforeThrow, 'no completed tick is pushed when closeTurn throws');
  assert.equal(closes.length, closesBeforeThrow);
  assert.equal(vitalsSeen.length, vitalsBeforeThrow);
  assert.equal(transport.diagnostics().openTurnRecords, 1,
    'the throwing turn is retained, not replaced by a fresh one');
  assert.deepEqual(destroyCalls, [[9]]);

  transport.drain(Infinity);
  assert.equal(closeAttempts, 2);
  assert.equal(journal.packs.length, packsBeforeThrow + 1,
    'the retry mints nothing: the pack minted exactly once across throw and retry');
  assert.equal(completed.length, completedBeforeThrow + 1);
  assert.equal(completed.at(-1).tick, 44);
  assert.equal(completed.at(-1).fullRebuild, false);
  assert.equal(completed.at(-1).journalStart, 5);
  assert.equal(completed.at(-1).journalEnd, 6);
  assert.equal(closes.length, closesBeforeThrow + 1);
  assert.equal(closes.at(-1).tick, 44);
  assert.equal(vitalsSeen.length, vitalsBeforeThrow + 1);
  assert.equal(vitalsSeen.at(-1).length, 0);
  assert.equal(transport.diagnostics().openTurnRecords, 0, 'the completed retry replaces the turn');
  assert.deepEqual(transport.lifeOf(4), { gen: 1, rev: 1 });
  assert.deepEqual(Array.from(pack1.scalars), pack1Scalars, 'previously delivered packs unchanged');
  assert.deepEqual(Array.from(pack3.scalars), pack3Scalars);
  assert.equal(completed[0].journalEnd, 2);
  assert.equal(completed[2].journalStart, 3);
  assert.deepEqual(destroyCalls, [[9]]);
});

test('the live row routine writes exact pose, motion, vertical velocity, throttle and vitals, and short pose rows stay partial', () => {
  const accepted = publishedRow({
    id: 7, type: 'ship', alive: true, occupantGeneration: 3,
    pos: { x: 5, y: 2, z: -3 }, rot: 1.25, bank: 0.1, pitch: -0.2, angVel: 0.5,
    vel: { x: 2, y: -1.5, z: -0.5 }, hull: 37, hullMax: 120, shield: 9, shieldMax: 40,
    flags: {}, _flightFrame: { throttle: 0.4 },
  });
  const row = {
    id: 7, alive: true, occupantGeneration: 3,
    pos: { x: 0, y: 0, z: 0 }, prevPos: { x: 0, y: 0, z: 0 }, rot: 0, prevRot: 0, bank: 0, pitch: 0,
    vel: { x: 0, y: 0, z: 0 }, angVel: 0, hull: 37, hullMax: 120, shield: 0, shieldMax: 40,
  };
  assert.equal(applyRenderTableRow(row, accepted.rows, 0), true);
  assert.deepStrictEqual([row.pos.x, row.pos.y, row.pos.z], [5, 2, -3]);
  assert.deepStrictEqual([row.prevPos.x, row.prevPos.y, row.prevPos.z], [0, 0, 0], 'previous position is kept');
  assert.equal(row.rot, 1.25);
  assert.equal(row.prevRot, 0, 'previous rotation is kept');
  assert.deepStrictEqual([row.bank, row.pitch, row.angVel], [0.1, -0.2, 0.5]);
  assert.deepStrictEqual([row.vel.x, row.vel.y, row.vel.z], [2, -1.5, -0.5], 'vertical velocity rides the full row');
  assert.equal(row.presentationThrottle, 0.4);
  assert.deepStrictEqual([row.hull, row.hullMax, row.shield, row.shieldMax], [37, 120, 9, 40]);

  applyFacadePose(null, row.id, { bank: 0.7, pitch: -0.5, prevBank: 0, prevPitch: 0.3 }, row);
  assert.deepEqual([row.prevBank, row.prevPitch], [0, 0.3], 'journal fallback carries explicit history');
  const beforeTruncation = structuredClone(row);
  assert.equal(applyRenderTableRow(row, accepted.rows.subarray(0, 9), 0), false);
  assert.deepEqual(row, beforeTruncation, 'a truncated full row cannot partly overwrite a pose');

  const short = new Float64Array(POSE_ROW_STRIDE * 4);
  short[RENDER_ROW.ID] = 8;
  short[RENDER_ROW.GENERATION] = 4;
  short[RENDER_ROW.OCCUPANT] = 2;
  short[RENDER_ROW.X] = 9;
  short[RENDER_ROW.Y] = 1;
  short[RENDER_ROW.Z] = -4;
  short[RENDER_ROW.ROT] = 0.5;
  short[RENDER_ROW.BANK] = 0.2;
  short[RENDER_ROW.PITCH] = -0.1;
  short[RENDER_ROW.VX] = 3;
  short[RENDER_ROW.VZ] = 4;
  short[RENDER_ROW.ANG] = 0.25;
  // Columns past the pose are other rows of the short table; never read them as vitals/flags.
  short[RENDER_ROW.FLAGS] = 0;
  short[RENDER_ROW.THROTTLE] = 0.9;
  short[RENDER_ROW.VY] = 7;
  short[RENDER_ROW.VITALS] = 0xffff;
  short[RENDER_ROW.HULL_VALUE] = 999;
  const poseOnly = {
    id: 8, alive: true, occupantGeneration: 2,
    pos: { x: 0, y: 0, z: 0 }, prevPos: { x: 0, y: 0, z: 0 }, rot: 0, prevRot: 0,
    vel: { x: 0, z: 0 }, hull: 77, hullMax: 100, shield: 33, shieldMax: 50,
  };
  assert.equal(applyRenderTableRow(poseOnly, short, 0, POSE_ROW_STRIDE), true);
  assert.deepStrictEqual([poseOnly.pos.x, poseOnly.pos.y, poseOnly.pos.z], [9, 1, -4]);
  assert.deepStrictEqual([poseOnly.prevPos.x, poseOnly.prevPos.y, poseOnly.prevPos.z], [0, 0, 0]);
  assert.deepStrictEqual([poseOnly.rot, poseOnly.bank, poseOnly.pitch, poseOnly.angVel], [0.5, 0.2, -0.1, 0.25]);
  assert.deepStrictEqual([poseOnly.vel.x, poseOnly.vel.z], [3, 4]);
  assert.equal(poseOnly.vel.y, undefined, 'a short pose row does not invent vertical velocity');
  assert.deepStrictEqual([poseOnly.hull, poseOnly.hullMax, poseOnly.shield, poseOnly.shieldMax], [77, 100, 33, 50]);
  assert.equal(Object.hasOwn(poseOnly, 'presentationThrottle'), false, 'no throttle column in a short pose row');
  assert.equal(poseOnly.alive, true, 'short rows never apply flags or vitals');

  const noVel = { id: 8, alive: true, occupantGeneration: 2, pos: { x: 0, y: 0, z: 0 }, rot: 0, hull: 1, hullMax: 1 };
  assert.equal(applyRenderTableRow(noVel, short, 0, POSE_ROW_STRIDE), true);
  assert.equal(noVel.vel, undefined, 'a short row without a velocity gets none');

  const acceptedNoVel = publishedRow({
    id: 10, type: 'ship', alive: true, occupantGeneration: 4,
    pos: { x: 2, y: 3, z: 4 }, rot: 0.5, vel: { x: 5, y: 6, z: 7 },
    hull: 8, hullMax: 10, shield: 2, shieldMax: 4,
  });
  const noVelFull = { id: 10, alive: true, occupantGeneration: 4,
    pos: { x: 0, y: 0, z: 0 }, rot: 0, hull: 1, hullMax: 1 };
  assert.equal(applyRenderTableRow(noVelFull, acceptedNoVel.rows, 0), true);
  assert.equal(noVelFull.vel, undefined, 'a full row does not add velocity to a row without one');
  assert.deepStrictEqual([noVelFull.pos.x, noVelFull.pos.y, noVelFull.pos.z], [2, 3, 4]);
  assert.deepStrictEqual([noVelFull.hull, noVelFull.hullMax, noVelFull.shield, noVelFull.shieldMax], [8, 10, 2, 4]);
});

test('render-row life matching lets an exact occupant beat a reminted journal generation and rejects stale lives', () => {
  assert.equal(renderRowMatchesLife(5, 3, 5, 4), true, 'same occupant applies after a journal rebuild remints generation');
  assert.equal(renderRowMatchesLife(4, 3, 5, 4), false, 'stale occupant is rejected even when the table generation is older');
  assert.equal(renderRowMatchesLife(4, 4, 5, 4), false, 'stale occupant is rejected even when the journal generation matches');
  assert.equal(renderRowMatchesLife(0, 4, 0, 3), false, 'journal fallback rejects an older generation without occupants');
  assert.equal(renderRowMatchesLife(0, 4, 0, 4), true, 'journal fallback accepts the matching generation without occupants');
  assert.equal(renderRowMatchesLife(0, 1, 2, 0), false, 'an unstamped source never accepts a different occupant');
});

// ---- a compact live table lane ------------------------------------------------------------------

function livePoseLane(t, { playerId = 0 } = {}) {
  const parts = buildSimInitParts({ renderTableCapacity: 8 });
  const writer = createRenderTableWriter(parts.renderTableDescriptor);
  const source = { entities: new Map(), tick: 0, simTime: 0, playerId };
  const state = {
    entities: new Map(), entityList: [],
    settings: { controls: { mouse: {} }, video: {} }, mode: 'flight', render: {},
    meta: { seed: 1 }, input: {}, ui: { screenStack: [] },
    tick: 0, simTime: 0, accumulator: 0, timeScale: 1, world: {},
  };
  let receive = null;
  let init = null;
  const lane = createSimLaneRuntime({
    state, registry: {}, bus: createBus(),
    flags: { lane: 'worker', warnings: [], sab: true, sabEnvelope: true },
    clockMode: 'worker-local',
    channelFactory: () => ({
      simInitParts: parts, terminate() {},
      post(msg) { init ??= msg; },
      onMessage(handler) { receive = handler; },
    }),
  });
  t.after(() => { try { lane.close(); } catch (_) { /* best-effort teardown */ } });
  receive({ kind: 'ready', seq: init.seq,
    leanTransport: { enabled: true, renderTable: true, renderRoster: true } });
  const lifecycleGeneration = lane.runner.getLifecycleGeneration();
  const publish = (tick, entities, advance = true) => {
    if (advance) {
      source.entities = new Map(entities.map((e) => [e.id, e]));
      source.tick = tick;
      source.simTime = tick / 60;
      writer.writeTick(source, tick, tick / 60, 0, null,
        { lifecycleGeneration, rate: 1, stepCount: tick });
      writer.completeSteps(tick);
    }
    lane.runner.prepareWithoutAdvance();
  };
  return { state, lane, parts, receive, publish };
}

test('a late clock sample updates the live lane measurements without moving its clock or controls again', async t => {
  const { createLeanTurnPublisher } = await import('../src/core/leanTurnPublish.js');
  const { lane, state, parts, receive } = livePoseLane(t);
  const writer = createLeanTurnPublisher(new SimEventRingProducer(parts.leanRingBuffer));
  const samples = [];
  state.frameTruth = { noteWorkerReply: work => samples.push(work.workMs) };
  const lifecycleGeneration = lane.runner.getLifecycleGeneration();
  const msg = writer.publish({
    lifecycleGeneration, stateTick: 7, tick: 20, simTime: 7 / 60,
    commandSequence: 12, inputPublishCount: 5, workMs: 2,
    clockDiagnostics: { periodic: true, appliedCommandSequence: 12, steps: 7 },
  }, true);
  for (let i = 0; i < 6 && !lane.getDiagnostics().replyCount; i++) lane.runner.prepareWithoutAdvance();
  const before = lane.getDiagnostics();
  assert.equal(before.replyCount, 1);
  assert.equal(before.workerClockLastAppliedCommandSequence, 12);
  assert.equal(before.boundaryCaptureCount, 5);
  assert.equal(state.tick, 7);
  assert.deepEqual(samples, []);
  state.tick = 10;
  state.simTime = 10 / 60;
  receive(structuredClone(msg));
  const after = lane.getDiagnostics();
  assert.deepEqual(samples, [2]);
  assert.equal(after.workerClockLastDiagnostics.steps, 7);
  assert.equal(after.replyCount, 1);
  assert.equal(after.boundaryCaptureCount, 5);
  assert.equal(state.tick, 10);
  assert.equal(state.simTime, 10 / 60);
});

test('a live table row owns pose, motion history, vertical velocity, throttle and exact vitals; unchanged rows and stale occupants do not rewrite it', (t) => {
  const h = livePoseLane(t);
  const row = {
    id: 7, type: 'ship', alive: true, occupantGeneration: 5,
    pos: { x: 1, y: 2, z: 3 }, prevPos: { x: 1, y: 2, z: 3 }, rot: 0.1, prevRot: 0.1,
    bank: 0, pitch: 0, vel: { x: 0.1, y: 0.2, z: 0.3 }, angVel: 0.2,
    hull: 100, hullMax: 100, shield: 50, shieldMax: 50, flags: {},
  };
  h.state.entities.set(row.id, row);
  const ship = (over = {}) => ({
    id: 7, type: 'ship', alive: true, occupantGeneration: 5,
    pos: { x: 10, y: 4, z: -6 }, vel: { x: 2, y: 3, z: -1 }, rot: 0.75, bank: 0.1, pitch: -0.2, angVel: 0.4,
    hull: 73, hullMax: 100, shield: 12, shieldMax: 30, flags: {}, _flightFrame: { throttle: 0.65 }, ...over,
  });
  h.publish(1, [ship()]);
  assert.deepStrictEqual([row.pos.x, row.pos.y, row.pos.z], [10, 4, -6]);
  assert.deepStrictEqual([row.prevPos.x, row.prevPos.y, row.prevPos.z], [1, 2, 3], 'previous pose kept');
  assert.equal(row.rot, 0.75);
  assert.equal(row.prevRot, 0.1, 'previous rotation kept');
  assert.deepEqual([row.prevBank, row.prevPitch], [0, 0], 'a level attitude is valid history');
  assert.deepStrictEqual([row.bank, row.pitch, row.angVel], [0.1, -0.2, 0.4]);
  assert.deepStrictEqual([row.vel.x, row.vel.y, row.vel.z], [2, 3, -1]);
  assert.equal(row.presentationThrottle, 0.65);
  assert.deepStrictEqual([row.hull, row.hullMax, row.shield, row.shieldMax], [73, 100, 12, 30]);

  row.pos.x = -999;
  h.publish(1, [], false);
  assert.equal(row.pos.x, -999, 'an unchanged publication does not rewrite the pose');
  row.pos.x = 10;

  const ring = new SimEventRingProducer(h.parts.leanRingBuffer);
  ring.writeRecord(EVENT_KIND.VITALS, 2, leanPayload({ hull: 91, shield: 7 }, null, { entityId: 7, occupantGeneration: 5 }));
  h.receive({ kind: LEAN_DURABLE_KIND, sequence: 0, spill: ring.takeSpill() });
  for (let i = 0; i < 20 && !(row.hull === 91 && row.shield === 7); i++) h.lane.runner.prepareWithoutAdvance();
  assert.deepStrictEqual([row.hull, row.shield], [91, 7], 'a late vital update applies exactly');
  assert.equal(row.pos.x, 10, 'late vitals do not rewrite the pose');

  h.publish(2, [ship({ bank: -0.6, pitch: 0.4, hull: 91, shield: 7 })]);
  assert.deepEqual([row.prevBank, row.prevPitch], [0.1, -0.2], 'the last displayed angles feed the journal');
  // Same entity id, new occupant: the old row cannot overwrite the new occupant.
  row.occupantGeneration = 6;
  h.publish(3, [ship({ pos: { x: 99, y: 0, z: 0 }, hull: 50, shield: 3 })]);
  assert.deepStrictEqual([row.pos.x, row.pos.y, row.pos.z], [10, 4, -6], 'stale occupant row ignored');
  assert.deepStrictEqual([row.hull, row.shield], [91, 7], 'stale occupant vitals ignored');

  // The accepted row for the new occupant applies and keeps the displayed pose as history.
  h.publish(4, [ship({
    occupantGeneration: 6, pos: { x: 20, y: 5, z: -7 }, rot: 1.1, angVel: 0.9,
    hull: 60, shield: 5, _flightFrame: { throttle: 0.2 },
  })]);
  assert.deepStrictEqual([row.pos.x, row.pos.y, row.pos.z], [20, 5, -7]);
  assert.deepStrictEqual([row.prevPos.x, row.prevPos.y, row.prevPos.z], [10, 4, -6]);
  assert.deepStrictEqual([row.rot, row.prevRot, row.angVel, row.presentationThrottle], [1.1, 0.75, 0.9, 0.2]);
  assert.deepStrictEqual([row.vel.x, row.vel.y, row.vel.z], [2, 3, -1]);
  assert.deepStrictEqual([row.hull, row.hullMax, row.shield, row.shieldMax], [60, 100, 5, 30]);

  // A stale generation row after the new occupant stays out too.
  h.publish(5, [ship({ pos: { x: 123, y: 0, z: 0 }, hull: 1, shield: 1 })]);
  assert.deepStrictEqual([row.pos.x, row.pos.y, row.pos.z], [20, 5, -7]);
  assert.deepStrictEqual([row.hull, row.shield], [60, 5]);
});

test('the full render-table player row is the sole writer of displayed player vitals', (t) => {
  const h = livePoseLane(t, { playerId: 7 });
  let hull = 100, shield = 50, hullWrites = 0, shieldWrites = 0;
  const row = {
    id: 7, type: 'ship', alive: true, occupantGeneration: 5, isPlayer: true,
    pos: { x: 0, y: 0, z: 0 }, prevPos: { x: 0, y: 0, z: 0 }, rot: 0, prevRot: 0,
    bank: 0, pitch: 0, vel: { x: 0, y: 0, z: 0 }, angVel: 0,
    boost: { energy: 0, max: 0 }, flags: {},
  };
  Object.defineProperty(row, 'hull', {
    enumerable: true, configurable: true,
    get: () => hull, set: (value) => { hullWrites++; hull = value; },
  });
  Object.defineProperty(row, 'shield', {
    enumerable: true, configurable: true,
    get: () => shield, set: (value) => { shieldWrites++; shield = value; },
  });
  h.state.playerId = 7;
  h.state.entities.set(7, row);
  const player = {
    id: 7, type: 'ship', alive: true, occupantGeneration: 5, isPlayer: true,
    pos: { x: 4, y: 1, z: -2 }, vel: { x: 0, y: 0, z: 0 }, rot: 0.25,
    hull: 73, hullMax: 100, shield: 12, shieldMax: 30,
    cap: 45, capMax: 60, fuel: 6, fuelMax: 8, heat: 0.3, heatMax: 1,
    boost: { energy: 8, max: 11 }, flags: {},
  };
  h.publish(1, [player]);
  assert.equal(hullWrites, 1, 'one accepted full player row writes hull once');
  assert.equal(shieldWrites, 1, 'one accepted full player row writes shield once');
  assert.deepStrictEqual([row.pos.x, row.pos.y, row.pos.z], [4, 1, -2]);
  assert.deepStrictEqual([row.hull, row.hullMax, row.shield, row.shieldMax], [73, 100, 12, 30]);
  assert.deepStrictEqual([row.cap, row.fuel, row.heat], [45, 6, 0.3]);
  assert.deepStrictEqual([row.boost.energy, row.boost.max], [8, 11]);

  h.publish(1, [], false);
  assert.equal(hullWrites, 1, 'an unchanged publication does not rewrite player vitals');
  assert.equal(shieldWrites, 1);
});

// ---- a live lean lane ---------------------------------------------------------------------------

test('a live lean lane: rpc, mode and steps complete with no ACKs, the facade follows the table', { timeout: 300000 }, async (t) => {
  const { laneRpc, laneSetMode } = await import('../src/core/simLaneCommands.js');
  const { createRenderTableReader, RENDER_ROW, RENDER_ROW_STRIDE } = await import('../src/core/renderTable.js');
  let worker = null;
  // Messages cross realms asynchronously in the game: never deliver inside the sender's call.
  const h = makeLane(t, { forward: (msg) => {
    if (msg.kind !== 'init') setTimeout(() => worker?.send(msg), 0);
  } });
  const init = h.posts[0];
  assert.equal(init.kind, 'init');
  assert.equal(init.incarnation, h.lane.incarnation);
  worker = await startWorker('facade-live');
  t.after(() => worker.shutdown());
  worker.listen((message) => { if (message.kind !== 'ready') setTimeout(() => h.receive(message), 0); });
  // Forward the lane's complete handoff. The channel matches the attempt and
  // incarnation on both ready and the later native boot RPC acknowledgements.
  const ready = await worker.init({ ...init, seed: 4242, scenarioContract: SCENARIO, timeScale: 0 });
  assert.deepEqual(ready.nativeReceipt, { attemptId: init.attemptId, incarnation: init.incarnation });
  h.receive(ready);
  await h.lane.readyPromise;
  assert.equal(h.diag().lean.active, true);
  // No pose table is shared with this worker: only the render table can move the facade.

  const pumpUntil = async (predicate, label, timeoutMs = 90000) => {
    const deadline = Date.now() + timeoutMs;
    while (!predicate()) {
      if (Date.now() > deadline) {
        const d = h.diag();
        throw new Error(`timed out: ${label} ${JSON.stringify({ tick: h.state.tick, mode: h.state.mode, seq: d.workerClockCommandSequence,
          applied: d.workerClockLastAppliedCommandSequence, wall: d.workerClockCommandWallMs, lean: { ...d.lean.transport, ring: undefined },
          sent: h.posts.filter((m) => m.kind === 'clockCommand').map((m) => [m.commandSequence, m.steps, m.commands.map((c) => c.t)]),
          durables: worker.durables().map((m) => [m.sequence, m.commandSequence, m.stateTick]) })}`);
      }
      h.pump();
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
  };
  const unchangedPublicationDoesNotRewritePose = (label) => {
    h.pump();
    const probe = [...h.state.entities.values()].find((e) => e?.alive !== false && e?.pos
      && e.pos.x !== undefined && e.id !== h.state.playerId);
    assert.ok(probe, `${label}: a facade row to probe`);
    assert.ok(probe.prevPos, `${label}: a table-applied facade row keeps previous pose`);
    const before = probe.pos.x;
    const prevBefore = probe.prevPos.x;
    probe.pos.x = before + 123.456;
    h.pump();
    assert.equal(probe.pos.x, before + 123.456, label);
    assert.equal(probe.prevPos.x, prevBefore, `${label}: previous pose untouched`);
    probe.pos.x = before;
  };
  let booted = null;
  laneRpc('newGameBoot', { opts: { seed: 4242 }, newGamePlus: null }).then((result) => { booted = result; },
    (error) => { booted = { ok: false, error: String(error) }; });
  await pumpUntil(() => booted !== null, 'the boot rpc resolves');
  assert.notEqual(booted.ok, false, `boot rpc: ${booted.error}`);
  assert.ok(h.state.entities.size > 50, `the boot populated the facade (${h.state.entities.size})`);

  laneSetMode(h.state, h.bus, 'flight');
  h.pump();
  const startTick = h.state.tick;
  // The worker runs at most LOCAL_MAX_STEPS (4) explicit steps per command, in either mode.
  for (let i = 0; i < 3; i++) h.lane.runner.stepOnce();
  await pumpUntil(() => h.state.tick >= startTick + 3 && h.diag().workerClockCommandWallMs === null
    && h.diag().workerClockLastAppliedCommandSequence === h.diag().workerClockCommandSequence
    // The clock can move one frame before the pose feed reads the same slot.
    && h.diag().poseTable.tick === h.state.tick, 'the steps apply');

  const d = h.diag();
  assert.equal(d.lean.transport.held, null);
  assert.equal(d.lean.transport.lastPostApplied, d.lean.transport.lastDurableArrived, 'every durable applied');
  assert.equal(h.posts.filter((msg) => msg.kind === 'clockCommand' && (msg.ackClockSequence > 0 || msg.ackJournalEnd > 0)).length, 0,
    'a lean lane never ACKs');
  assert.equal(worker.posts.filter((message) => message.kind === 'clockTick').length, 0, 'and the worker never replies');
  assert.ok(d.workerClockCommandSequence >= 3, 'boot, mode and steps went out as commands');

  // The newest table slot is on the facade: every presented body sits where the table says.
  const { slot } = createRenderTableReader(init.renderTable).latest();
  assert.equal(slot.tick, h.state.tick, 'main tick follows the table');
  let checked = 0;
  for (let r = 0; r < slot.rowCount; r++) {
    const o = r * RENDER_ROW_STRIDE;
    const id = slot.rows[o + RENDER_ROW.ID];
    const e = h.state.entities.get(id);
    if (!e?.pos || e.alive === false) continue;
    assert.equal(e.pos.x, slot.rows[o + RENDER_ROW.X], `entity ${id} x`);
    assert.equal(e.pos.z, slot.rows[o + RENDER_ROW.Z], `entity ${id} z`);
    checked++;
  }
  assert.ok(checked > 50, `the table drove the facade (${checked} bodies)`);
  assert.equal(d.poseTable.active, true);
  assert.equal(d.poseTable.mode, 'shared');
  assert.equal(d.poseTable.tick, slot.tick, 'the shared roster is the live pose feed');
  unchangedPublicationDoesNotRewritePose('an unchanged publication does not rewrite the pose');

  // A second new game on the same lane (a lifecycle change): the transport keeps up, the facade
  // repopulates from the new world and the table still drives it.
  const framesBefore = d.poseTable.frames;
  let rebooted = null;
  laneRpc('newGameBoot', { opts: { seed: 777 }, newGamePlus: null }).then((result) => { rebooted = result; },
    (error) => { rebooted = { ok: false, error: String(error) }; });
  await pumpUntil(() => rebooted !== null, 'the second boot rpc resolves');
  assert.notEqual(rebooted.ok, false, `second boot rpc: ${rebooted.error}`);
  laneSetMode(h.state, h.bus, 'flight');
  h.pump();
  const rebootTick = h.state.tick;
  for (let i = 0; i < 2; i++) h.lane.runner.stepOnce();
  await pumpUntil(() => h.state.tick >= rebootTick + 2 && h.diag().workerClockCommandWallMs === null
    && h.diag().workerClockLastAppliedCommandSequence === h.diag().workerClockCommandSequence, 'steps after the second boot');
  const after = h.diag();
  assert.equal(after.closed, false, 'the lane stays open');
  assert.equal(after.lean.transport.held, null);
  assert.equal(after.lean.transport.lastPostApplied, after.lean.transport.lastDurableArrived);
  assert.ok(h.state.entities.size > 50, `the new world is on the facade (${h.state.entities.size})`);
  assert.ok(after.poseTable.frames > framesBefore, 'the pose feed survives the world change');
  assert.ok(after.poseTable.facadeRows > 0, 'table rows apply after the reboot remints journal generations');
  unchangedPublicationDoesNotRewritePose('an unchanged publication after a reboot does not rewrite the pose');
  const second = createRenderTableReader(init.renderTable).latest().slot;
  let moved = 0;
  for (let r = 0; r < second.rowCount; r++) {
    const o = r * RENDER_ROW_STRIDE;
    const e = h.state.entities.get(second.rows[o + RENDER_ROW.ID]);
    if (!e?.pos || e.alive === false) continue;
    assert.equal(e.pos.x, second.rows[o + RENDER_ROW.X]);
    assert.equal(e.pos.z, second.rows[o + RENDER_ROW.Z]);
    moved++;
  }
  assert.ok(moved > 50, `the table drove the new world (${moved} bodies)`);
  assert.equal(h.posts.filter((msg) => msg.kind === 'clockCommand' && (msg.ackClockSequence > 0 || msg.ackJournalEnd > 0)).length, 0,
    'still no ACKs');
});

// ---- F05: aux rows through the real lane and facade consumer -----------------------

test('F05: aux upserts and removals apply on the main facade through a real lane while ordered events stay intact', { timeout: 120000 }, async () => {
  const { createSimHost, createLeanWorkerHarness, pumpLane } = await import('../scripts/lib/simWorkerHost.mjs');
  const { createGameState } = await import('../src/core/gameState.js');
  const { insertAsteroidFieldRock, dropAsteroidFieldSector } = await import('../src/world/asteroidField.js');
  const { insertDressingRow, dropDressingRow } = await import('../src/world/dressingTable.js');
  const { createReadModel, applyAuxUpserts, applyAuxRemovals } = await import('../src/sim/runtime/simReadModel.js');
  const { createSimEventRingBuffer } = await import('../src/core/simEventRing.js');
  // Plain descriptors: this exercises the no-shared-memory fallback shape through the
  // same worker harness/publisher/lane consumer (the producer and consumer share a realm).
  const parts = {
    renderTableDescriptor: createRenderTable({ capacity: 1024, shared: false }),
    leanRingBuffer: createSimEventRingBuffer({ capacity: 1 << 16, shared: false }),
    progressWord: null, poseChannel: null, extendedFlightTiming: false,
  };
  assert.equal(parts.renderTableDescriptor.shared, false);
  assert.ok(parts.leanRingBuffer instanceof ArrayBuffer);
  const stepHook = { fn: null };
  const worker = createSimHost({ onStep: (state) => stepHook.fn?.(state) });
  const main = createGameState(4242);
  const bus = createBus();
  const heard = [];
  bus.on('comms:log', (payload) => heard.push(payload?.text));
  let receive = null;
  let initRequest = null;
  let lane = null;
  try {
    lane = createSimLaneRuntime({
      state: main, bus, registry: {}, helpers: {},
      flags: { lane: 'worker', warnings: [], sab: false }, clockMode: 'worker-local',
      channelFactory: () => ({
        simInitParts: parts,
        terminate() {},
        post(message) { if (message.kind === 'init') initRequest = message; },
        onMessage(handler) { receive = handler; },
      }),
    });
    assert.ok(lane, 'lane installed');
    const leanH = createLeanWorkerHarness({ init: initRequest, host: worker.host });
    stepHook.fn = leanH.onStep;
    const init = await worker.init({ ...initRequest, scenarioContract: SCENARIO });
    assert.equal(initRequest.renderTable.shared, false, 'the lane handed the worker a plain render table');
    assert.ok(initRequest.eventRing instanceof ArrayBuffer, 'the lane handed the worker a plain event ring');
    receive(structuredClone({ kind: 'ready', seq: initRequest.seq, ...init, leanTransport: leanH.ready }));
    await lane.readyPromise;
    assert.equal(lane.runner.isClosed(), false);
    let directiveTick = 0;
    const step = async (commands = [], steps = 0) => {
      const reply = await worker.tick({ tick: ++directiveTick, steps, commands, generation: 0 });
      reply.commandSequence = 0;
      const message = leanH.publish(reply, { detail: true, deliver: (wire) => receive(structuredClone(wire)) });
      await pumpLane(lane);
      return { reply, message };
    };
    const BOOT = [{ t: 'rpc', seq: 1, p: { id: 'f05-lane-boot', op: 'newGameBoot', payload: { opts: { seed: 4242 }, newGamePlus: null } } }];
    const FLIGHT = [{ t: 'mode', seq: 2, p: { mode: 'flight' } }];
    const boot = await step(BOOT, 0);
    assert.equal(boot.reply.rpcAcks.find((ack) => ack.id === 'f05-lane-boot')?.ok, true);
    await step(FLIGHT, 0);
    assert.equal(main.mode, 'flight');

    worker.host.bus.emit('comms:log', { speaker: 'F05', text: 'reliable-one' });
    worker.host.bus.emit('comms:log', { speaker: 'F05', text: 'reliable-two' });
    const sectorId = 'sector_f05_lane';
    const rock = insertAsteroidFieldRock(worker.host.state, {
      homeSectorId: sectorId, pos: { x: 24, z: 18 }, radius: 7,
    });
    // A presentation dressing facade on main proves the lane's own applyAuxUpserts updates the
    // readModel entity (the bounded host-pose branch), not only the presentation asteroid field.
    const facadeId = 900030;
    main.entities.set(facadeId, {
      id: facadeId, type: 'fx', alive: true, occupantGeneration: 1,
      pos: { x: 0, y: 0, z: 0 }, prevPos: { x: 0, y: 0, z: 0 }, rot: 0, prevRot: 0,
      data: {
        warmFreighterHostMarkerId: 'f05-marker',
        warmFreighterVisualPose: { height: 0, bank: 0, pitch: 0, localYaw: 0 },
      },
    });
    insertDressingRow(worker.host.state, {
      id: facadeId, pos: { x: 55, z: 66 }, rot: 0.4, radius: 5,
      data: {
        homeSectorId: sectorId, warmFreighterHostMarkerId: 'f05-marker',
        warmFreighterVisualPose: { height: 5, bank: 0.1, pitch: 0.2, localYaw: 0.3 },
      },
    });
    const added = await step([], 0);
    assert.deepStrictEqual(heard, ['reliable-one', 'reliable-two'],
      'the ordered reliable events replay unchanged with the aux upsert');
    assert.ok(added.message?.auxUpserts?.some((entry) => entry.id === rock.id && entry.kind === 'rock'),
      'the durable message carries the rock aux upsert');
    assert.ok(added.message?.auxUpserts?.some((entry) => entry.id === facadeId && entry.kind === 'dressing'),
      'the durable message carries the dressing aux upsert');
    const mainRock = main.world.asteroidField?.byId.get(rock.id);
    assert.ok(mainRock, 'the lane applied the aux upsert to the main presentation field');
    assert.deepStrictEqual([mainRock.pos.x, mainRock.pos.z], [24, 18]);
    const mainFacade = main.entities.get(facadeId);
    assert.ok(mainFacade, 'the main readModel entity survived the dressing upsert');
    assert.deepStrictEqual([mainFacade.pos.x, mainFacade.pos.z, mainFacade.rot], [55, 66, 0.4],
      'the lane applyAuxUpserts updated the main readModel dressing facade');
    assert.deepStrictEqual(mainFacade.data.warmFreighterVisualPose,
      { height: 5, bank: 0.1, pitch: 0.2, localYaw: 0.3 });

    // The main facade readModel consumer applies the same durable payload through its own functions.
    const model = createReadModel();
    applyAuxUpserts(model, added.message.auxUpserts);
    const auxRow = model.aux.get(rock.id);
    assert.ok(auxRow, 'applyAuxUpserts installs the main readModel aux row');
    assert.equal(auxRow.kind, 'rock');
    assert.deepStrictEqual([auxRow.pos.x, auxRow.pos.z], [24, 18]);
    assert.equal(model.auxCells.get(auxRow.cell)?.has(rock.id), true, 'the spatial cell index points at the row');
    assert.equal(model.aux.get(facadeId)?.kind, 'dressing');
    const auxCell = auxRow.cell;

    worker.host.bus.emit('comms:log', { speaker: 'F05', text: 'reliable-three' });
    assert.equal(dropAsteroidFieldSector(worker.host.state, sectorId), 1);
    assert.equal(dropDressingRow(worker.host.state, facadeId), true);
    const removed = await step([], 0);
    assert.deepStrictEqual(heard, ['reliable-one', 'reliable-two', 'reliable-three'],
      'events after the aux removal keep exact order');
    assert.deepStrictEqual(removed.message?.auxRemovals, [rock.id, facadeId],
      'the durable message carries both removals in family order');
    assert.equal(main.world.asteroidField?.byId.has(rock.id), false,
      'the lane applied the aux removal to the main presentation field');
    assert.equal(main.entities.has(facadeId), false,
      'the lane applyAuxRemovals retired the main readModel dressing facade');
    applyAuxRemovals(model, removed.message.auxRemovals);
    assert.equal(model.aux.has(rock.id), false, 'applyAuxRemovals retires the main readModel aux row');
    assert.equal(model.aux.has(facadeId), false, 'applyAuxRemovals retires the dressing aux row');
    assert.equal(model.auxCells.get(auxCell)?.has(rock.id) ?? false, false, 'the cell index is cleaned');
    assert.equal(lane.getDiagnostics().error, null);

    // A replacement ring incarnation (newer ring epoch, durable numbering restarted) drives the
    // same lane. While its durable message is still missing, marker records wait and nothing
    // applies; after it arrives, the aux upsert and event apply once in order.
    const { createLeanTurnPublisher } = await import('../src/core/leanTurnPublish.js');
    const epochBefore = lane.getDiagnostics().lean.transport.durablesEpoch;
    const producer2 = new SimEventRingProducer(parts.leanRingBuffer);
    assert.ok(producer2.epoch > epochBefore, 'the replacement producer bumps the ring epoch');
    const publisher2 = createLeanTurnPublisher(producer2);
    const epochId = 900040;
    const nextTick = (Number.isFinite(main.tick) ? main.tick : 0) + 1;
    const reply2 = {
      lifecycleGeneration: lane.runner.getLifecycleGeneration(),
      tick: nextTick, stateTick: nextTick, simTime: nextTick / 60, commandSequence: 0,
      pack: { count: 0, start: 0, end: 0 },
      auxUpserts: [{
        v: 1, kind: 'rock', id: epochId, type: 'asteroid', alive: true,
        x: 71, z: 72, vx: 0, vz: 0, rot: 0, radius: 4, lastExactT: null,
        liveEntityId: null, noMesh: false, sectorId: 'sector_f05_epoch',
      }],
      auxRemovals: [],
      events: [{
        t: 'comms:log', p: { speaker: 'F05', text: 'reliable-epoch' },
        lane: 'sim', m: 'flight', es: 0, s: nextTick / 60,
      }],
    };
    const msg2 = publisher2.publish(reply2, true);
    assert.equal(msg2.sequence, 1, 'the replacement epoch restarts durable numbering');
    assert.equal(msg2.ringEpoch, producer2.epoch);
    for (let i = 0; i < 4 && !lane.getDiagnostics().lean.transport.held; i++) {
      lane.runner.prepareWithoutAdvance();
    }
    assert.ok(lane.getDiagnostics().lean.transport.held, 'the new epoch marker waits for its durable');
    assert.equal(main.world.asteroidField?.byId.has(epochId), false,
      'no aux row applies while the new epoch durable is missing');
    assert.deepStrictEqual(heard, ['reliable-one', 'reliable-two', 'reliable-three'],
      'no reliable event replays before its durable');
    receive(structuredClone(msg2));
    await pumpLane(lane);
    assert.equal(main.world.asteroidField?.byId.get(epochId)?.pos.x, 71,
      'the new epoch aux upsert applied on the main facade');
    assert.deepStrictEqual(heard, ['reliable-one', 'reliable-two', 'reliable-three', 'reliable-epoch'],
      'the ordered event after the epoch change replayed once and in order');
    assert.equal(lane.getDiagnostics().lean.transport.durablesEpoch, producer2.epoch);
    assert.equal(lane.getDiagnostics().lean.transport.lastPostApplied, 1);
  } finally {
    try { lane?.close(); } catch (_) { /* best-effort teardown */ }
    try { worker.shutdown(); } catch (_) { /* best-effort teardown */ }
  }
});

test('F05: a held durable and a replacement ring epoch keep aux rows exact on the facade consumer', async () => {
  const { createLeanTurnPublisher } = await import('../src/core/leanTurnPublish.js');
  const { createReadModel, applyAuxUpserts, applyAuxRemovals } = await import('../src/sim/runtime/simReadModel.js');
  const { buffer, producer, consumer } = createSimEventRing({ capacity: 1 << 16, shared: false });
  const model = createReadModel();
  const order = [];
  const lane = stubLane({
    applyOpen(d) { order.push(['open', d.sequence]); },
    applyPre(d) {
      if (d) {
        applyAuxUpserts(model, d.auxUpserts || []);
        applyAuxRemovals(model, d.auxRemovals || []);
        order.push(['pre', d.sequence]);
      }
    },
    replayEvent(ev) { order.push(['event', ev.t, ev.p?.n]); },
    applyPost(d) { order.push(['post', d.sequence]); },
  });
  const transport = createLeanTransport({
    consumer, tableReader: null, journal: stubJournal(), entities: model.entities, lane, now: () => 0,
  });
  const publisher = createLeanTurnPublisher(producer);
  const auxRow = (id, x) => ({
    v: 1, kind: 'rock', id, type: 'asteroid', alive: true, x, z: 6, vx: 0, vz: 0,
    rot: 0, radius: 3, lastExactT: null, liveEntityId: null, noMesh: false, sectorId: 'sector_f05_epoch',
  });
  const reply1 = {
    lifecycleGeneration: 0, tick: 1, stateTick: 1, simTime: 1 / 60, commandSequence: 0,
    pack: { count: 0, start: 0, end: 0 },
    auxUpserts: [auxRow(7101, 5)], auxRemovals: [],
    events: [{ t: 'toast', p: { n: 1 }, lane: 'sim', m: 'flight', es: 0, s: 1 / 60 }],
  };
  const msg1 = publisher.publish(reply1, true);
  assert.equal(msg1.sequence, 1);
  assert.equal(msg1.ringEpoch, producer.epoch);
  // A torn read before the durable message arrives: markers wait, so nothing applies early or twice.
  transport.drain(Infinity);
  transport.drain(Infinity);
  assert.deepStrictEqual(order, [], 'ring markers wait for their durable message');
  assert.ok(transport.diagnostics().held, 'the open marker is parked until its durable arrives');
  assert.equal(model.aux.has(7101), false, 'no aux row applies before the durable arrives');
  transport.receiveDurable(msg1);
  transport.drain(Infinity);
  assert.deepStrictEqual(order, [['open', 1], ['pre', 1], ['event', 'toast', 1], ['post', 1]]);
  assert.equal(model.aux.get(7101)?.pos.x, 5);
  assert.equal(transport.diagnostics().lastPostApplied, 1);

  // Replacement incarnation on the same used ring: epoch bumps, durable numbering restarts at one.
  const producer2 = new SimEventRingProducer(buffer);
  assert.ok(producer2.epoch > producer.epoch);
  const publisher2 = createLeanTurnPublisher(producer2);
  const reply2 = {
    lifecycleGeneration: 0, tick: 2, stateTick: 2, simTime: 2 / 60, commandSequence: 0,
    pack: { count: 0, start: 0, end: 0 },
    auxUpserts: [auxRow(7102, 9)], auxRemovals: [7101],
    events: [{ t: 'toast', p: { n: 2 }, lane: 'sim', m: 'flight', es: 0, s: 2 / 60 }],
  };
  const msg2 = publisher2.publish(reply2, true);
  assert.equal(msg2.sequence, 1, 'the replacement incarnation restarts durable numbering');
  assert.equal(msg2.ringEpoch, producer2.epoch);
  transport.drain(Infinity);
  transport.drain(Infinity);
  assert.equal(transport.diagnostics().durablesEpoch, producer.epoch, 'the durable epoch has not switched yet');
  assert.ok(transport.diagnostics().held, 'the new epoch marker waits for its durable message');
  assert.equal(model.aux.has(7101), true, 'old aux row stays until the new durable applies');
  assert.equal(model.aux.has(7102), false, 'new aux row does not apply before its durable');
  assert.deepStrictEqual(order, [['open', 1], ['pre', 1], ['event', 'toast', 1], ['post', 1]]);
  transport.receiveDurable(msg2);
  transport.drain(Infinity);
  assert.deepStrictEqual(order, [
    ['open', 1], ['pre', 1], ['event', 'toast', 1], ['post', 1],
    ['open', 1], ['pre', 1], ['event', 'toast', 2], ['post', 1],
  ], 'each incarnation applies its ordered stream exactly once');
  assert.equal(model.aux.has(7101), false, 'the removal applied through applyAuxRemovals');
  assert.equal(model.aux.get(7102)?.pos.x, 9, 'the upsert applied through applyAuxUpserts');
  assert.equal(transport.diagnostics().durablesEpoch, producer2.epoch);
  assert.equal(transport.diagnostics().lastPostApplied, 1);
  const recordsAfter = transport.diagnostics().records;
  const orderAfter = order.slice();
  transport.drain(Infinity);
  assert.equal(transport.diagnostics().records, recordsAfter, 'a repeated drain applies no duplicate');
  assert.deepStrictEqual(order, orderAfter);
});
