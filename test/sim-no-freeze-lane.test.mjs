// NO-FREEZE (owner bug 2026-11-21: "it freezes for 3 straight seconds… the locations of the objects
// are frozen while the game is running"). These pin the structural rules that make a frozen picture
// over a live simulation impossible:
//   1. the worker's clock never waits for ACKs or a dense retained reply;
//   2. poses reach the main thread through the shared RTB2 render roster, which advances while the
//      reliable reply journal is stalled, and the renderer's world takes those poses for bodies it holds.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createPresentationJournal } from '../src/core/presentationJournal.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import {
  RENDER_ROW, RENDER_ROW_STRIDE, createRenderTable, createRenderTableReader, createRenderTableWriter,
} from '../src/core/renderTable.js';
import { buildSimInitParts, buildSimInitPayload } from '../src/runtime/simWorkerChannel.js';
import { createPresentationWorld } from '../src/render/presentationWorld.js';

function waitFor(predicate, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const poll = () => {
      if (predicate()) { resolve(); return; }
      if (Date.now() >= deadline) { reject(new Error('timed out')); return; }
      setTimeout(poll, 5);
    };
    poll();
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const scenarioContract = JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8'));

async function bootWorker(t, tag, extraInit = {}, initPayload = null) {
  const previousSelf = globalThis.self;
  const replies = [];
  const transfers = [];
  const workerSelf = {
    performance: globalThis.performance,
    postMessage(message, transfer = []) {
      replies.push(message);
      if (Array.isArray(transfer) && transfer.length) transfers.push(...transfer);
    },
  };
  globalThis.self = workerSelf;
  await import(`../src/core/wholeSimBrowserWorker.js?${tag}-${Date.now()}`);
  const send = (data) => workerSelf.onmessage({ data });
  t.after(async () => {
    try { send({ kind: 'shutdown', seq: `${tag}-shutdown` }); } catch (_) {}
    await sleep(30);
    if (previousSelf === undefined) delete globalThis.self;
    else globalThis.self = previousSelf;
  });
  send(initPayload ?? {
    kind: 'init', seq: `${tag}-init`, profile: 'production', clockMode: 'worker-local',
    timeScale: 0, seed: 4242, settings: {}, domainMirroring: {}, bridgeAll: false, tacticalAI: false,
    viewport: { w: 800, h: 600 },
    scenarioContract,
    scenarioContractPath: 'src/data/scenarios/47a.scenario.json', scenarioContractHash: tag,
    ...extraInit,
  });
  await waitFor(() => replies.some((r) => r.kind === 'ready'), 30000);
  return { replies, transfers, send };
}

const lastClock = (replies) => replies.filter((r) => r.kind === 'clockTick').at(-1);

function poseRow(id, generation, occupant, x, z = 0) {
  const row = new Float64Array(RENDER_ROW_STRIDE);
  row[RENDER_ROW.ID] = id;
  row[RENDER_ROW.GENERATION] = generation;
  row[RENDER_ROW.OCCUPANT] = occupant;
  row[RENDER_ROW.X] = x;
  row[RENDER_ROW.Z] = z;
  return row;
}

function rowsSnapshot(records, extra = {}) {
  const rows = new Float64Array(records.length * RENDER_ROW_STRIDE);
  records.forEach((record, index) => {
    rows.set(record, index * RENDER_ROW_STRIDE);
  });
  return { count: records.length, stride: RENDER_ROW_STRIDE, rows, ...extra };
}

test('a blocked transferable render roster retains one newest transfer while the worker steps', { timeout: 60000 }, async (t) => {
  const isolation = Object.getOwnPropertyDescriptor(globalThis, 'crossOriginIsolated');
  Object.defineProperty(globalThis, 'crossOriginIsolated', { configurable: true, value: false });
  let init;
  try {
    const parts = buildSimInitParts();
    assert.equal(parts.renderTableDescriptor, null, 'a hosted page ships no shared table');
    init = buildSimInitPayload({
      parts, seq: 'transfer-backpressure-init', profile: 'production', clockMode: 'worker-local',
      timeScale: 0, seed: 4242, settings: {}, domainMirroring: {}, bridgeAll: false, tacticalAI: false,
      viewport: { w: 800, h: 600 }, scenarioContract,
      scenarioContractPath: 'src/data/scenarios/47a.scenario.json', scenarioContractHash: 'transfer-backpressure',
    });
    assert.equal(init.combatDrawTransport, 'transfer');
    assert.deepEqual(init.eventRing, { spillOnly: true });
  } finally {
    if (isolation) Object.defineProperty(globalThis, 'crossOriginIsolated', isolation);
    else delete globalThis.crossOriginIsolated;
  }
  const { replies, send } = await bootWorker(t, 'transfer-backpressure', {}, init);
  const ready = replies.find((r) => r.kind === 'ready');
  assert.deepEqual(
    { enabled: ready.leanTransport.enabled, ringMode: ready.leanTransport.ringMode,
      renderTable: ready.leanTransport.renderTable, renderRoster: ready.leanTransport.renderRoster,
      transferRoster: ready.leanTransport.transferRoster },
    { enabled: true, ringMode: 'spill', renderTable: true, renderRoster: true, transferRoster: true },
    'hosted workers publish the transferable RTB2 roster through the lean transport',
  );
  send({ kind: 'clockCommand', seq: 'transfer-backpressure-boot',
    commands: [{ t: 'rpc', seq: 1, p: { id: 'transfer-boot', op: 'newGameBoot', payload: { opts: { seed: 4242 }, newGamePlus: null } } }],
    steps: 0, commandSequence: 1, lifecycleGeneration: 0 });
  const rosterMessages = () => replies.filter((r) => r.kind === 'poseTable');
  await waitFor(() => rosterMessages().length === 1);
  const reader = createRenderTableReader(null, { transfer: true });
  const first = rosterMessages()[0];
  assert.equal(reader.acceptTransfer(first.buffer), true);
  const firstTick = reader.read().snapshot.tick;
  send({ kind: 'clockCommand', seq: 'transfer-backpressure-fly',
    commands: [{ t: 'mode', seq: 2, p: { mode: 'flight' } }],
    steps: 0, commandSequence: 2, lifecycleGeneration: 0 });
  send({ kind: 'clockControl', seq: 'transfer-backpressure-control', active: true, generation: 1, lifecycleGeneration: 0, timeScale: 1 });

  await sleep(250);
  assert.equal(rosterMessages().length, 1, 'there is never a queue of old roster transfers');
  let acknowledged = first;
  let newestTick = firstTick;
  for (let round = 0; round < 5 && newestTick <= firstTick + 1; round++) {
    const before = rosterMessages().length;
    send({ kind: 'poseTableAck', sequence: acknowledged.sequence, buffer: acknowledged.buffer });
    await waitFor(() => rosterMessages().length > before, 10000);
    acknowledged = rosterMessages().at(-1);
    assert.equal(reader.acceptTransfer(acknowledged.buffer), true);
    newestTick = reader.read().snapshot.tick;
  }
  assert.ok(newestTick > firstTick + 1,
    `the next delivery skips to the newest completed step (${firstTick} -> ${newestTick})`);
});

test('the main lane serves poses from the table while the reply journal is stalled', (t) => {
  const posts = [];
  let receive = null;
  const state = {
    entities: new Map(), entityList: [], settings: { controls: { mouse: {} } },
    meta: { seed: 1 }, input: {}, ui: { screenStack: [] }, tick: 0, simTime: 0, accumulator: 0, timeScale: 1,
  };
  const lane = createSimLaneRuntime({
    state, registry: {}, bus: createBus(),
    flags: { lane: 'worker', warnings: [], sab: false, sabEnvelope: false },
    clockMode: 'worker-local',
    channelFactory: () => ({ post(msg) { posts.push(msg); }, onMessage(h) { receive = h; }, terminate() {} }),
  });
  t.after(() => lane.close());
  receive({ kind: 'ready', seq: posts[0].seq,
    leanTransport: { enabled: true, ringMode: 'spill', renderTable: true, renderRoster: true } });
  const descriptor = posts[0].renderTable;
  assert.ok(descriptor?.shared, 'init ships a shared render roster');

  // A facade row the journal delivered earlier; then the journal stalls (no more replies).
  const row = { id: 7, type: 'ship', alive: true, occupantGeneration: 3, pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0 };
  state.entities.set(7, row);
  state.playerId = 7;
  const writer = createRenderTableWriter(descriptor);
  const accepted = createRenderTableReader(descriptor);
  const journal = { getActiveGeneration: () => 1, getWriteSequence: () => 33 };
  const sim = { entityList: [{ id: 7, alive: true, occupantGeneration: 3, pos: { x: 0, y: 0, z: 0 }, vel: { x: 120, z: 0 }, rot: 0.5, hull: 80 }],
    entities: new Map(), tick: 0, simTime: 0, playerId: 7 };
  // Player in the second row catches any reader that still assumes a compact transfer stride.
  sim.entities.set(6, { id: 6, occupantGeneration: 2, pos: { x: -100, y: 0, z: 4 } });
  sim.entities.set(7, sim.entityList[0]);
  journal.activePoseEntities = () => sim.entities.values();

  const world = createPresentationWorld();
  world.allocateRecord({ entityId: 7, generation: 1, x: 0, y: 0, z: 0 }, row);

  for (let frame = 1; frame <= 5; frame++) {
    sim.tick = frame; sim.simTime = frame / 60; sim.entityList[0].pos.x = frame * 2;
    writer.writeTick(sim, frame, sim.simTime, frame * 16, journal,
      { lifecycleGeneration: 0, stepCount: frame, appliedCommandSequence: 11 });
    lane.runner.prepareWithoutAdvance();
    const { snapshot: feed, advanced } = accepted.read(0);
    assert.equal(advanced, true, 'the shared roster advanced');
    assert.equal(lane.getDiagnostics().poseTable.active, true, 'the frame reads a live pose feed');
    assert.equal(lane.getDiagnostics().poseTable.rows, 2);
    assert.equal(feed.journalEnd, 33);
    assert.equal(feed.appliedCommandSequence, 11);
    assert.equal(feed.steps, frame);
    assert.equal(row.pos.x, frame * 2, `frame ${frame}: the facade row moved with no reply applied`);
    world.applySharedPoseTable(feed);
    const slot = world.getSlotForEntityId(7);
    assert.equal(world.x[slot], frame * 2, `frame ${frame}: the drawn world moved with no journal record`);
  }
  assert.equal(row.hull, 80, 'the HUD vitals ride the table too');
  lane.runner.prepareWithoutAdvance();
  assert.equal(accepted.read(0).advanced, false, 'a frame with no new table publish does not advance');
  sim.entityList[0].occupantGeneration = 4;
  sim.entityList[0].pos.x = 999;
  sim.entityList[0].hull = 1;
  writer.writeTick(sim, 6, 0.1, 100, journal, { lifecycleGeneration: 0 });
  lane.runner.prepareWithoutAdvance();
  assert.equal(row.hull, 80, 'a delayed facade never takes the next occupant’s vitals');
  assert.equal(row.pos.x, 10, 'a delayed facade never takes the next occupant’s position');
  world.applySharedPoseTable(accepted.read(0).snapshot, false);
  assert.equal(world.x[world.getSlotForEntityId(7)], 10);
  assert.equal(lane.getDiagnostics().replyCount, 0, 'no reply was ever applied');

  // A body whose spawn the journal has not delivered is simply not drawn.
  assert.equal(world.applySharedPoseTable(rowsSnapshot([poseRow(99, 1, 0, 50, 50)]), false), 0);
  // A recycled id (different generation and occupant) never takes the old body's pose.
  assert.equal(world.applySharedPoseTable(rowsSnapshot([poseRow(7, 2, 4, 50, 50)]), false), 0);
  assert.equal(world.applySharedPoseTable(rowsSnapshot([poseRow(7, 1, 4, 50, 50)]), false), 0);
});

test('held input is state: pointer motion and key repeats mint no transport post of their own', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { laneDomEvent } = await import('../src/core/simLaneCommands.js');
  const posts = [];
  let receive = null;
  const state = {
    entities: new Map(), entityList: [], settings: { controls: { mouse: {} } }, mode: 'flight',
    meta: { seed: 1 }, input: {}, ui: { screenStack: [] }, tick: 0, simTime: 0, accumulator: 0, timeScale: 1,
  };
  const lane = createSimLaneRuntime({
    state, registry: {}, bus: createBus(),
    flags: { lane: 'worker', warnings: [], sab: false, sabEnvelope: false },
    clockMode: 'worker-local',
    channelFactory: () => ({
      post(msg) { posts.push(msg); },
      onMessage(h) { receive = h; },
      terminate() {},
    }),
  });
  t.after(() => lane.close());
  receive({ kind: 'ready', seq: posts[0].seq, leanTransport: { enabled: true, ringMode: 'spill', renderTable: false } });
  lane.runner.setClockActive(true);
  lane.runner.prepareWithoutAdvance();
  const commandsBefore = posts.filter((m) => m.kind === 'clockCommand').length;
  // A hand on a 1000 Hz mouse with two keys auto-repeating, for one 16 ms frame.
  for (let i = 0; i < 16; i++) {
    laneDomEvent({ type: 'mousemove', clientX: 100 + i, clientY: 50, movementX: 1, movementY: 0 });
    laneDomEvent({ type: 'pointermove', clientX: 100 + i, clientY: 50, movementX: 1, movementY: 0 });
  }
  laneDomEvent({ type: 'keydown', code: 'KeyW', pressed: true, repeat: true });
  assert.equal(posts.filter((m) => m.kind === 'clockCommand').length, commandsBefore,
    'pointer motion and auto-repeat never post between frames');
  // A reply is deliberately still outstanding through the next display frame.
  lane.runner.prepareWithoutAdvance();
  const batch = posts.filter((m) => m.kind === 'clockCommand').at(-1);
  const moves = batch.commands.filter((env) => env.t === 'dom' && /move$/.test(env.p?.d?.type || ''));
  assert.equal(moves.length, 1, 'pointer and compatibility mouse movement use one sample');
  assert.equal(moves[0].p.d.movementX, 16, 'relative motion is summed, not lost');
  assert.equal(lane.getDiagnostics().coalescedPointerEvents, 32);
});

for (const shared of [true, false]) {
  test(`a partial ${shared ? 'shared' : 'transferred'} RTB2 write preserves the latest complete roster`, () => {
    const parts = shared ? buildSimInitParts() : null;
    const table = shared ? parts.renderTableDescriptor : createRenderTable({ capacity: 16, transfer: true });
    const writer = createRenderTableWriter(table);
    const reader = shared
      ? createRenderTableReader(table)
      : createRenderTableReader(null, { transfer: true });
    const first = { id: 3, alive: true, occupantGeneration: 1, pos: { x: 1, y: 0, z: 2 }, rot: 0 };
    const second = { id: 4, alive: true, occupantGeneration: 1, pos: { x: 3, y: 0, z: 4 }, rot: 0 };
    const state = { entities: new Map([[3, first], [4, second]]), tick: 1, simTime: 0.1 };
    const goodJournal = { getActiveGeneration: () => 1 };
    const read = (now) => {
      if (!shared) {
        const buffer = writer.takeTransfer();
        if (buffer) reader.acceptTransfer(buffer);
      }
      return reader.read(now);
    };

    assert.equal(read(0).snapshot.valid, false, 'an empty table has no completed physics step');
    writer.writeTick(state, 1, 0.1, 0, goodJournal);

    // The reader has not seen the last successful write yet. A sequence check
    // against its previous reads cannot detect this partial write on its own.
    first.pos.x = 99;
    state.tick = 2;
    state.simTime = 0.2;
    writer.writeTick(state, 2, 0.2, 0, {
      getActiveGeneration(id) {
        if (id === second.id) throw new Error('failed after the first row');
        return 1;
      },
    });
    const retained = read(1).snapshot;
    assert.equal(retained.tick, 1);
    assert.equal(retained.count, 2);
    assert.equal(retained.rows[reader.rowOf(retained, 3) * RENDER_ROW_STRIDE + RENDER_ROW.X], 1,
      'the partial first row is never published');
    assert.equal(writer.getStats().writeErrors, 1, 'the producer reports the failed attempt');

    writer.writeTick(state, 3, 0.3, 0, goodJournal);
    const { snapshot, advanced } = read(2);
    assert.equal(advanced, true);
    assert.equal(snapshot.tick, 3);
    assert.equal(snapshot.rows[reader.rowOf(snapshot, 3) * RENDER_ROW_STRIDE + RENDER_ROW.X], 99);
  });
}

test('the RTB2 roster reports whether the current roster is incomplete', () => {
  const parts = buildSimInitParts({ renderTableCapacity: 1 });
  const writer = createRenderTableWriter(parts.renderTableDescriptor);
  const reader = createRenderTableReader(parts.renderTableDescriptor);
  const state = {
    entities: new Map([
      [1, { id: 1, alive: true, occupantGeneration: 1, pos: { x: 0, y: 0, z: 0 } }],
      [2, { id: 2, alive: true, occupantGeneration: 1, pos: { x: 0, y: 0, z: 0 } }],
    ]),
    tick: 1, simTime: 0,
  };
  const journal = { getActiveGeneration: () => 1 };
  writer.writeTick(state, 1, 0, 0, journal);
  assert.equal(reader.read(0).snapshot.overflow, true);
  state.entities.delete(2);
  writer.writeTick(state, 2, 1 / 60, 0, journal);
  assert.equal(reader.read(0).snapshot.overflow, false);
  assert.equal(reader.read(0).snapshot.truncated, 1, 'historical overflow count is independent of current completeness');
});

test('the RTB2 writer visits journaled lives and never takes pose from a replacement awaiting spawn', () => {
  const journal = createPresentationJournal(16);
  const parts = buildSimInitParts();
  const writer = createRenderTableWriter(parts.renderTableDescriptor);
  const reader = createRenderTableReader(parts.renderTableDescriptor);
  const previous = { id: 1, alive: true, occupantGeneration: 5, pos: { x: 20, y: 0, z: 0 }, rot: 0 };
  const replacement = { id: 1, alive: true, occupantGeneration: 6, pos: { x: 90, y: 0, z: 0 }, rot: 0 };
  const state = { tick: 1, simTime: 1 / 60, entities: new Map([[1, previous]]),
    get entityList() { throw new Error('the writer must not scan unrelated world records'); } };
  let tick = 0;
  const publish = () => {
    tick++;
    writer.writeTick(state, tick, tick / 60, 0, journal);
    return reader.read(0).snapshot;
  };
  journal.recordSpawn(1, previous);
  const first = publish();
  assert.equal(first.rows[reader.rowOf(first, 1) * RENDER_ROW_STRIDE + RENDER_ROW.X], 20);
  state.entities.set(1, replacement);
  assert.equal(publish().count, 0);
  journal.recordDestroy(1, previous);
  journal.recordSpawn(1, replacement);
  const snapshot = publish();
  assert.equal(snapshot.count, 1);
  const row = reader.rowOf(snapshot, 1) * RENDER_ROW_STRIDE;
  assert.equal(snapshot.rows[row + RENDER_ROW.OCCUPANT], 6);
  assert.equal(snapshot.rows[row + RENDER_ROW.X], 90);
  assert.equal(journal.getActiveGenerationFor(previous), 0);
});

test('a drawn row whose life the simulation no longer has is hidden at once; a rebuilt same body is not', () => {
  const world = createPresentationWorld();
  world.allocateRecord({ entityId: 5, generation: 1, x: 0, z: 0 }, { id: 5, occupantGeneration: 50 });
  world.allocateRecord({ entityId: 6, generation: 1, x: 0, z: 0 }, { id: 6, occupantGeneration: 60 });
  world.allocateRecord({ entityId: 7, generation: 1, sequence: 9, x: 0, z: 0 }, { id: 7, occupantGeneration: 70 });
  world.allocateRecord({ entityId: 8, generation: 1, sequence: 12, x: 0, z: 0 }, { id: 8, occupantGeneration: 80 });
  // The structural reader already has spawn 12 while the roster covers only through 11.
  // RTB2 rows (RENDER_ROW): ID, GENERATION, OCCUPANT, X, ..., attitude cells zero for planar bodies.
  const snapshot = rowsSnapshot([poseRow(5, 2, 51, 40), poseRow(6, 2, 60, 50)], { journalEnd: 11 });
  assert.equal(world.applySharedPoseTable({ ...snapshot, overflow: true }), 1);
  assert.equal(world.doomed[world.getSlotForEntityId(7)], 0, 'a truncated roster cannot hide a missing row');
  world.applySharedPoseTable(snapshot);
  assert.equal(world.doomed[world.getSlotForEntityId(5)], 1, 'recycled id: the old life is hidden');
  assert.equal(world.doomed[world.getSlotForEntityId(6)], 0, 'rebuilt same body stays drawn');
  assert.equal(world.doomed[world.getSlotForEntityId(7)], 1, 'retired body is hidden');
  assert.equal(world.doomed[world.getSlotForEntityId(8)], 0, 'a fresh spawn stays visible across a lagging table');
  assert.equal(world.getDiagnostics().tableRetiredHidden, 2);
});
