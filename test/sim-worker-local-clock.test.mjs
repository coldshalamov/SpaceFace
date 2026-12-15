import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { Worker } from 'node:worker_threads';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { SIM_DT } from '../src/core/clock.js';
import { createRenderTable, createRenderTableReader } from '../src/core/renderTable.js';
import { createLiveFlightStep } from '../src/runtime/liveFlightStep.js';
import {
  TELEKINESIS_TIME_SOURCE, TELEKINESIS_SCALE, TELEKINESIS_EASE_IN_MS, TELEKINESIS_EASE_OUT_MS,
} from '../src/data/telekinesis.js';
import { createTimeEffects, readLocalTimeEffectsSnapshot } from '../src/core/timeEffects.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { COMBAT_DRAW_PACKET_SCHEMA } from '../src/runtime/combatDrawPacket.js';
import { createPresentationPublisher } from '../src/render/presentationPublisher.js';
import { createPresentationWorld } from '../src/render/presentationWorld.js';
import {
  laneDomEvent,
  laneRpc,
  laneSetMode,
  laneWriteSetting,
} from '../src/core/simLaneCommands.js';
import { crucibleSetupFor } from '../src/ui/crucibleLaunch.js';
import { createSabJournalArena, SAB_JOURNAL_MAGIC } from '../scripts/lib/simWorkerHost.mjs';
import { createDomainDiffer } from '../src/sim/runtime/simReadModel.js';
import { bindSabEnvelopeChannel, decodeReplyFromSab, encodeReplyForSab, sabEnvelopeDrain, sabEnvelopePost,
  sabEnvelopePostReply, SAB_ENV_KIND, SAB_ENV_SEQ, SAB_ENV_STATUS, SAB_REPLY_SEQ_INDEX,
  SAB_REPLY_FREE_INDEX, SAB_ENV_JSON_LEN, SAB_ENV_BIN_LEN } from '../src/sim/runtime/simSabEnvelope.js';
import { SAB_V8_CODEC } from '../scripts/lib/simSabV8Codec.mjs';
import { getPromptDevice, setPromptDevice, getGamepadCaptureHandler, setGamepadCaptureHandler } from '../src/ui/bindings.js';
import { queryAsteroidField } from '../src/world/asteroidField.js';
import { resolveWorldPresentationEntity } from '../src/world/presentationSources.js';
import { getLoadSession } from '../src/core/loadSession.js';

function waitFor(predicate, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const poll = () => {
      if (predicate()) { resolve(); return; }
      if (Date.now() >= deadline) {
        reject(new Error('timed out waiting for worker-local clock condition'));
        return;
      }
      setTimeout(poll, 5);
    };
    poll();
  });
}

function emptyPack(start = 0, end = 0) {
  return {
    count: 0,
    scalars: new Float64Array(0),
    kinds: new Uint8Array(0),
    typeIndex: new Uint16Array(0),
    typeTable: [],
    spawnEntityIds: [],
    start,
    end,
    sab: false,
    sabSlot: null,
  };
}

function journalPack(start, rows) {
  const count = rows.length;
  const scalars = new Float64Array(count * 18);
  const kinds = new Uint8Array(count);
  const typeIndex = new Uint16Array(count);
  const typeTable = [];
  const typeIds = new Map();
  const spawnEntityIds = [];
  rows.forEach((row, i) => {
    const o = i * 18;
    scalars[o] = row.tick;
    scalars[o + 1] = start + i + 1;
    scalars[o + 2] = row.entityId;
    scalars[o + 3] = row.generation || 1;
    scalars[o + 4] = row.revision || i + 1;
    scalars[o + 5] = row.x || 0;
    scalars[o + 7] = row.z || 0;
    const type = row.type || '';
    let typeId = typeIds.get(type);
    if (typeId === undefined) {
      typeId = typeTable.length;
      typeTable.push(type);
      typeIds.set(type, typeId);
    }
    typeIndex[i] = typeId;
    kinds[i] = row.kind;
    if (row.kind === 1) spawnEntityIds.push(row.entityId);
  });
  return {
    count,
    scalars,
    kinds,
    typeIndex,
    typeTable,
    spawnEntityIds,
    start,
    end: start + count,
    sab: false,
    sabSlot: null,
  };
}

// A journal-only arena is deliberately smaller than the v2 envelope layout.
// The worker still binds its SAB journal slots (the seam under test), while
// bindSabEnvelopeChannel returns null and cannot start a parked command loop.
function journalOnlySabArena({ slotCount = 12, recordCap = 8 } = {}) {
  const slotBytes = recordCap * (18 * 8 + 1 + 2);
  const sab = new SharedArrayBuffer(64 + slotCount * slotBytes);
  const header = new Int32Array(sab, 0, 16);
  header[0] = SAB_JOURNAL_MAGIC;
  header[1] = 2;
  header[2] = slotCount;
  header[3] = recordCap;
  return { sab, header, slotCount, recordCap, slotBytes };
}

function sabJournalPack(arena, slot, start, rows) {
  assert.ok(rows.length <= arena.recordCap);
  const source = journalPack(start, rows);
  const base = 64 + slot * arena.slotBytes;
  const scalars = new Float64Array(arena.sab, base, arena.recordCap * 18);
  const kinds = new Uint8Array(arena.sab, base + arena.recordCap * 18 * 8, arena.recordCap);
  const typeIndex = new Uint16Array(
    arena.sab,
    base + arena.recordCap * (18 * 8 + 1),
    arena.recordCap,
  );
  scalars.fill(0);
  kinds.fill(0);
  typeIndex.fill(0);
  scalars.set(source.scalars);
  kinds.set(source.kinds);
  typeIndex.set(source.typeIndex);
  Atomics.store(arena.header, 4 + slot, 1);
  return {
    ...source,
    scalars: scalars.subarray(0, source.scalars.length),
    kinds: kinds.subarray(0, source.kinds.length),
    typeIndex: typeIndex.subarray(0, source.typeIndex.length),
    sab: true,
    sabSlot: slot,
  };
}

function makeFixture(t, { helpers, sab = false, onInputCommandSnapshot } = {}) {
  const posts = [];
  let receive = null;
  const bus = createBus();
  const state = {
    entities: new Map(), entityList: [],
    settings: { controls: { mouse: {} } },
    meta: { seed: 1 }, input: {}, ui: { screenStack: [] },
    tick: 0, simTime: 0, accumulator: 0, timeScale: 1,
  };
  const lane = createSimLaneRuntime({
    state, registry: {}, bus,
    flags: { lane: 'worker', warnings: [], sab, sabEnvelope: sab },
    // Explicit local mode exercises the browser protocol with a deterministic
    // channel while the default injected/manual path remains directive-driven.
    clockMode: 'worker-local',
    onInputCommandSnapshot,
    channelFactory: () => ({
      post(msg) { posts.push(msg); },
      onMessage(handler) { receive = handler; },
      terminate() {},
    }),
    helpers,
  });
  t.after(() => lane.close());
  receive({ kind: 'ready', seq: posts[0].seq, leanTransport: { enabled: true, ringMode: 'spill', renderTable: false } });
  return { lane, posts, state, receive, bus };
}

test('autonomous SAB replies coexist with ordered input bursts larger than the command ring', t => {
  const f = makeFixture(t, { sab: true });
  f.state.mode = 'flight';
  f.lane.runner.setClockActive(true);
  for (const code of ['KeyW', 'KeyD', 'KeyJ', 'KeyJ', 'KeyD', 'KeyW']) {
    laneDomEvent({ type: 'keydown', code });
  }
  assert.equal(f.lane.runner.isClosed(), false);
  assert.deepEqual(f.posts.filter(message => message.kind === 'clockCommand')
    .flatMap(message => message.commands.filter(command => command.p?.d?.type === 'keydown')
      .map(command => command.p.d.code)),
  ['KeyW', 'KeyD', 'KeyJ', 'KeyJ', 'KeyD', 'KeyW']);
});

function makeWatchdogFixture(t) {
  let clock = 0;
  const performanceDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'performance');
  Object.defineProperty(globalThis, 'performance', {
    configurable: true,
    value: { now: () => clock },
  });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  // Register restoration before makeFixture registers lane teardown so the
  // lane can still use the mocked clock while its close path runs.
  t.after(() => {
    if (performanceDescriptor) Object.defineProperty(globalThis, 'performance', performanceDescriptor);
    else delete globalThis.performance;
  });
  const fixture = makeFixture(t);
  fixture.state.mode = 'flight';
  return {
    ...fixture,
    advanceWall(ms) { clock += ms; },
    dispatch(ms = 100) {
      clock += ms;
      t.mock.timers.tick(ms);
    },
  };
}

function sendClockTick(fixture, clockSequence, commandSequence = 0, tick = clockSequence) {
  fixture.receive({
    kind: 'clockTick',
    seq: `clock-${clockSequence}`,
    clockSequence,
    commandSequence,
    stateTick: tick,
    simTime: tick / 60,
    clockAccumulator: 0.004,
    journalStart: 0,
    journalEnd: 0,
    pack: emptyPack(),
  });
}



test('SAB bounds JSON preparation and refuses a tail that cannot fit before serializing', () => {
  const envelope = bindSabEnvelopeChannel(createSabJournalArena({ slotCount: 1, recordCap: 1 }));
  envelope.layout.replyPayloadBytes = 16;
  let serialized = false;
  const oversized = { toJSON() { serialized = true; return {}; } };
  assert.throws(() => sabEnvelopePost(envelope, 'reply', oversized, SAB_ENV_KIND.TICK_DONE, new Uint8Array(17)),
    /binary tail 17 exceeds 16-byte cell/);
  assert.equal(serialized, false);
  const pack = { scalars: new Float64Array(2), kinds: new Uint8Array(1), typeIndex: new Uint16Array(1) };
  assert.throws(() => encodeReplyForSab({ pack }, 16), /binary tail 19 exceeds 16-byte cell/);
  const oversizedPack = { ...pack, scalars: {
    byteLength: 32 * 1024 * 1024 + 1,
    get buffer() { assert.fail('impossible tail must be rejected before reading its columns'); },
  } };
  // The production reply ring is 512 cells x 64 KiB = 32 MiB (sized from the worst reply with headroom).
  assert.throws(() => encodeReplyForSab({ pack: oversizedPack }), /exceeds 33554432-byte reply ring/);

  const row = { x: '☀☀' };
  assert.throws(() => sabEnvelopePost(envelope, 'reply', row, SAB_ENV_KIND.TICK_DONE, new Uint8Array(3)),
    /exceeds 13-byte cell/);
  assert.equal(sabEnvelopeDrain(envelope, 'reply', () => assert.fail('overflow marked a cell ready')), 0);
  assert.equal(sabEnvelopePost(envelope, 'reply', row, SAB_ENV_KIND.TICK_DONE, new Uint8Array([3, 4])), 1);
  assert.equal(sabEnvelopeDrain(envelope, 'reply', (value, _cell, tail) => {
    assert.deepEqual(value, row);
    assert.deepEqual(Array.from(tail), [3, 4]);
  }), 1);
});





test('a full SAB reply journal reports exhaustion immediately and retains the complete FIFO', () => {
  const envelope = bindSabEnvelopeChannel(createSabJournalArena({ slotCount: 1, recordCap: 1 }));
  const count = envelope.reply.cells.length;
  for (let i = 0; i < count; i++) sabEnvelopePostReply(envelope, { i }, SAB_ENV_KIND.TICK_DONE);
  assert.throws(() => sabEnvelopePostReply(envelope, { i: count }, SAB_ENV_KIND.TICK_DONE), /ring full/);
  assert.equal(envelope.reply.overflows, 1);
  const delivered = [];
  sabEnvelopeDrain(envelope, 'reply', msg => delivered.push(msg.i));
  assert.deepEqual(delivered, Array.from({ length: count }, (_, i) => i));
  assert.equal(sabEnvelopePostReply(envelope, { i: count }, SAB_ENV_KIND.TICK_DONE), count + 1);
});

test('SAB V8 replies hide incomplete spans and reject invalid continuations', () => {
  const arena = createSabJournalArena({ slotCount: 1, recordCap: 1 });
  const envelope = bindSabEnvelopeChannel(arena, SAB_V8_CODEC);
  envelope.layout.replyPayloadBytes = 64;
  const msg = { payload: 'x'.repeat(70), marker: 20n };
  const bin = new Uint8Array([5, 15]);
  assert.equal(sabEnvelopePostReply(envelope, msg, SAB_ENV_KIND.TICK_DONE, bin), 1);
  const [primary, continuation] = envelope.reply.cells;
  Atomics.store(primary.head, SAB_ENV_STATUS, 0);
  assert.equal(sabEnvelopeDrain(envelope, 'reply', () => assert.fail('a continuation is not a reply')), 0);
  Atomics.store(primary.head, SAB_ENV_STATUS, 1);
  continuation.head[SAB_ENV_SEQ] = 9;
  assert.throws(() => sabEnvelopeDrain(envelope, 'reply', () => assert.fail('a malformed span was delivered')),
    /invalid reply continuation/);
  assert.equal(Atomics.load(arena.header, SAB_REPLY_FREE_INDEX), 0);
  assert.equal(primary.head[SAB_ENV_STATUS], 1);
  assert.equal(continuation.head[SAB_ENV_STATUS], 2);
  continuation.head[SAB_ENV_SEQ] = 1;
  assert.equal(sabEnvelopeDrain(envelope, 'reply', (value, _cell, tail) => {
    assert.deepEqual(value, msg);
    assert.deepEqual(tail, bin);
  }), 1);
  assert.equal(Atomics.load(arena.header, SAB_REPLY_FREE_INDEX), 1);

  const original = new Uint8Array([7, 11, 19]);
  let retained;
  sabEnvelopePostReply(envelope, original, SAB_ENV_KIND.TICK_DONE);
  assert.equal(sabEnvelopeDrain(envelope, 'reply', (value) => { retained = value; }), 1);
  for (const _ of envelope.reply.cells) {
    sabEnvelopePostReply(envelope, new Uint8Array([2, 3, 5]), SAB_ENV_KIND.TICK_DONE);
    assert.equal(sabEnvelopeDrain(envelope, 'reply', () => {}), 1);
  }
  assert.deepEqual(retained, original, 'reusing a single cell cannot alter retained V8 typed arrays');
});



// Drive the worker's own handlers at controlled wake times. Only the world
// step is synthetic so the same three ships stay in range across both runs.
for (const transfer of [false, true]) test(`worker-local ${transfer ? 'transfer' : 'shared'} pace and deadlines follow committed flight`, async t => {
  const previousSelf = globalThis.self;
  const previousPerformance = Object.getOwnPropertyDescriptor(globalThis, 'performance');
  const table = transfer ? null : createRenderTable({ capacity: 8 });
  const reader = createRenderTableReader(table, { transfer });
  const posts = [];
  globalThis.self = { postMessage: msg => posts.push(msg) };
  t.after(() => {
    Object.defineProperty(globalThis, 'performance', previousPerformance);
    if (previousSelf === undefined) delete globalThis.self;
    else globalThis.self = previousSelf;
  });
  const url = new URL('../src/core/wholeSimBrowserWorker.js?pace-' + transfer, import.meta.url);
  const hook = registerHooks({ load(id, context, next) {
    const loaded = next(id, context);
    if (id !== url.href) return loaded;
    return { ...loaded, source: Buffer.from(loaded.source).toString() + `
      export { dispatchDirective, cancelLocalClockWake, runLocalClockTick, publishCombatDraw };
      export const host = new Proxy({}, {
        get(_, prop) { return simulation?.host?.[prop]; },
        set(_, prop, value) { if (simulation?.host) simulation.host[prop] = value; return true; },
      });
      export const effectiveTimeScale = () => simulation?.effectiveTimeScale();
    ` };
  } });
  let worker;
  try { worker = await import(url.href); } finally { hook.deregister(); }
  const page = {};
  const effects = createTimeEffects(page);
  const send = async msg => {
    await worker.dispatchDirective({ lifecycleGeneration: 0, timeEffectsSnapshot: readLocalTimeEffectsSnapshot(page), ...msg });
    worker.cancelLocalClockWake();
    assert.equal(posts.find(p => p.kind === 'error')?.message, undefined);
  };
  await send({ kind: 'init', profile: 'production', seed: 4242, clockMode: 'worker-local',
    timeScale: 1, renderTable: table, combatDrawTransport: transfer ? 'transfer' : 'shared',
    scenarioContract: JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url))) });
  try {
    const { host } = worker;
    const { state } = host;
    const origin = performance.timeOrigin;
    let now = 1000, scans = 0;
    Object.defineProperty(globalThis, 'performance', { configurable: true, value: { timeOrigin: origin, now: () => now } });
    const ships = [1, 2, 3, 4].map(id => ({ id, type: 'ship', alive: true, team: id === 1 ? 0 : 1,
      pos: { x: (id - 1) * 300, z: 0 }, data: { encounter: true } }));
    state.mode = 'flight';
    state.playerId = 1;
    for (const ship of ships) state.entities.set(ship.id, ship);
    state.entityIndex.shipLike = { [Symbol.iterator]() { scans++; return ships.values(); } };
    const startTick = state.tick;
    let stepCalls = 0, freezeAtCall = -1;
    host.liveStep = createLiveFlightStep({
      step(dt) {
        stepCalls++;
        if (stepCalls === freezeAtCall) return 'keepalive';
        state.tick++; state.simTime += dt; return 'gameplay';
      },
      currentTick: () => state.tick, nativeCompleted: () => true,
      publish: commits => worker.publishCombatDraw(state, commits),
    });
    const wake = async ms => {
      now += ms;
      await worker.runLocalClockTick();
      for (const msg of posts.splice(0)) {
        if (msg.kind !== 'poseTable') continue;
        assert.ok(reader.acceptTransfer(msg.buffer));
        self.onmessage({ data: { kind: 'poseTableAck', sequence: msg.sequence, buffer: msg.buffer } });
      }
      worker.effectiveTimeScale();
      worker.effectiveTimeScale();
      assert.equal(scans, state.tick - startTick, 'one crowd scan per commit including catch-up, none per query');
      return reader.latest().slot;
    };
    await send({ kind: 'clockControl', active: true });
    assert.equal(await wake(5), null);
    const close = (actual, expected, tolerance = 1e-7) =>
      assert.ok(Math.abs(actual - expected) < tolerance, `${actual} vs ${expected}`);
    const settle = async target => {
      const until = now + 500;
      let last = reader.latest().slot?.deadlineMs;
      while (now < until) {
        const slot = await wake(5);
        if (!slot || slot.deadlineMs === last) continue;
        if (last) close(slot.deadlineMs - last, SIM_DT * 1000 / slot.rate, 0.001);
        last = slot.deadlineMs;
        if (Math.abs(slot.rate - target) < 1e-8) return;
      }
      assert.fail(`no settled ${target} tick within 500 ms`);
    };
    await settle(0.88);
    ships[3].pos.x = 901;
    await settle(1);
    ships[3].pos.x = 900;
    await settle(0.88);

    effects.set(TELEKINESIS_TIME_SOURCE, { scale: TELEKINESIS_SCALE,
      easeMs: TELEKINESIS_EASE_IN_MS, releaseEaseMs: TELEKINESIS_EASE_OUT_MS });
    await send({ kind: 'clockCommand', commands: [] });
    for (let i = 0; i < 90; i++) await wake(10);
    const slow = await wake(560);
    close(slow.rate, 0.03);
    const before = slow.tick;
    await send({ kind: 'clockCommand', commands: [{ t: 'dom', seq: 1, p: { d: { type: 'mouseup', button: 0 } } }] });
    const early = await wake(0);
    assert.equal(early.tick, before + 1);
    close(early.deadlineMs, origin + now, 0.001);
    close(early.rate, 0.03);
    assert.equal((await wake(500)).tick, before + 1, 'early credit was spent exactly once');
    assert.equal((await wake(56)).tick, before + 2);
    effects.clear(TELEKINESIS_TIME_SOURCE);
    await send({ kind: 'clockCommand', commands: [] });
    await settle(0.88);
    ships[3].pos.x = 901;
    await settle(1);

    // A frozen keepalive step in the middle of a turn still consumes its
    // scheduled slot: the next gameplay slot reads its own stamp, two
    // crossings after the previous slot, not the frozen step's stamp.
    freezeAtCall = stepCalls + 2;
    const frozenBefore = reader.latest().slot;
    await wake(70);
    assert.ok(stepCalls >= freezeAtCall + 1, 'the turn ran past the frozen step');
    const frozenPair = reader.bracket(frozenBefore.simTime + 1.5 * SIM_DT);
    assert.equal(frozenPair.slotA.tick, frozenBefore.tick + 1);
    assert.equal(frozenPair.slotB.tick, frozenBefore.tick + 2);
    const frozenSpacing = frozenPair.slotB.deadlineMs - frozenPair.slotA.deadlineMs;
    assert.ok(frozenSpacing > SIM_DT * 1000 * 1.5 && frozenSpacing < SIM_DT * 1000 * 2.5,
      `the slot after the frozen step reads its own stamp (spacing ${frozenSpacing}ms)`);
    freezeAtCall = -1;

    await send({ kind: 'clockControl', active: false });
    const paused = state.tick;
    await wake(800);
    assert.equal(state.tick, paused);
    await send({ kind: 'clockControl', active: true });
    const resumed = await wake(17);
    assert.equal(resumed.tick, paused + 1);
    const base = resumed.deadlineMs;
    const late = await wake(250);
    // A work-budget yield can split the four steps across several tasks.
    for (let i = 0; i < 3 && state.tick < paused + 5; i++) await wake(0);
    assert.equal(state.tick, paused + 5);
    const newest = reader.latest().slot;
    close(newest.deadlineMs, base + 250, 0.001);
    assert.ok(late.wallStampMs >= late.deadlineMs);
    for (let i = 0; i < 3; i++) {
      const pair = reader.bracket(newest.simTime - (i + 0.5) * SIM_DT);
      close(pair.slotB.deadlineMs - pair.slotA.deadlineMs, SIM_DT * 1000, 0.001);
      assert.equal(pair.slotB.tick, newest.tick - i);
    }
  } finally {
    await worker.dispatchDirective({ kind: 'shutdown' });
  }
});

test('worker-local deadline scheduling keeps cadence across async tick work', async () => {
  const hadSelf = Object.prototype.hasOwnProperty.call(globalThis, 'self');
  const previousSelf = globalThis.self;
  globalThis.self = { postMessage() {} };
  try {
    const worker = await import(`../src/core/wholeSimBrowserWorker.js?clock-deadline-${Date.now()}`);
    const interval = 1000 / 60;
    let now = 0;
    let deadline = worker.nextLocalClockDeadline(0, now, interval);
    const timers = [];
    const arm = () => {
      deadline = worker.nextLocalClockDeadline(deadline, now, interval);
      timers.push({ at: now + Math.max(0, deadline - now) });
    };

    // The first deadline is one fixed step from activation. Firing it advances
    // the next deadline before the authoritative async work begins.
    assert.ok(Math.abs(deadline - interval) < 1e-9);
    now = deadline;
    deadline = worker.nextLocalClockDeadline(deadline, now, interval);
    assert.ok(Math.abs(deadline - interval * 2) < 1e-9);

    // Model the measured ~9.5 ms host tick. The next wake is the remaining
    // portion of the fixed interval, rather than another full 16.67 ms after
    // the tick completes.
    now += 9.5;
    arm();
    assert.ok(timers.at(-1).at - now < interval / 2,
      'work duration must shorten the next timer delay');
    assert.ok(Math.abs(timers.at(-1).at - interval * 2) < 1e-9);

    // A delayed callback skips missed deadlines once, preserving the bounded
    // hitch/shedding policy instead of creating a zero-delay timer spin.
    now = 100;
    deadline = worker.nextLocalClockDeadline(deadline, now, interval);
    assert.ok(deadline > now);
    assert.ok(deadline - now <= interval + 1e-9);
  } finally {
    if (hadSelf) globalThis.self = previousSelf;
    else delete globalThis.self;
  }
});



test('a production transferable worker acknowledges its combat packet schema at boot', async () => {
  const previousSelf = globalThis.self;
  const replies = [];
  globalThis.self = { postMessage: reply => replies.push(reply) };
  const send = data => globalThis.self.onmessage({ data });
  try {
    await import(`../src/core/wholeSimBrowserWorker.js?combat-ready-${Date.now()}`);
    send({
      kind: 'init', seq: 'combat-ready', profile: 'production', clockMode: 'worker-local',
      combatDrawTransport: 'transfer', timeScale: 0, seed: 4242, settings: {},
      scenarioContract: JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8')),
    });
    await waitFor(() => replies.some(reply => reply.seq === 'combat-ready'));
    const ready = replies.find(reply => reply.seq === 'combat-ready');
    assert.equal(ready.kind, 'ready', ready.message);
    assert.equal(ready.combatDrawPackets, COMBAT_DRAW_PACKET_SCHEMA);
  } finally {
    if (globalThis.self?.onmessage) {
      send({ kind: 'shutdown', seq: 'combat-ready-shutdown' });
      await waitFor(() => replies.some(reply => reply.seq === 'combat-ready-shutdown'));
    }
    if (previousSelf === undefined) delete globalThis.self;
    else globalThis.self = previousSelf;
  }
});



test('worker-local flight watches completed work even if the page was blocked', t => {
  const f = makeWatchdogFixture(t);
  f.lane.runner.setClockActive(true);
  laneDomEvent({ type: 'keydown', code: 'KeyW', key: 'w', repeat: false });
  assert.equal(f.lane.getDiagnostics().workerClockCommandInFlight, true);
  f.advanceWall(15000);
  f.dispatch(10000);
  assert.equal(f.lane.runner.isClosed(), false, 'a delayed timer cannot prove the worker is dead');
  const ping = f.posts.at(-1);
  assert.equal(ping.kind, 'lanePing');
  f.receive({ kind: 'lanePong', id: ping.id, progress: 0 });
  const diagnostics = f.lane.getDiagnostics();
  assert.equal(f.lane.runner.isClosed(), true);
  assert.match(diagnostics.error, /flight made no progress/);
  assert.equal(diagnostics.closeCauseMessage, diagnostics.error);
  assert.equal(diagnostics.closeCauseSite, diagnostics.errorSite);
  assert.throws(() => f.lane.runner.stepOnce(), /flight made no progress/);
});

test('active worker-local commands wait for the next timer tick', { timeout: 60000 }, async () => {
  // This is the bounded queue contract for the next worker-clock repair. An
  // active presentation command must join the next real fixed-step tick; it
  // must not force a second zero-step whole-host pack on the worker chain.
  // The assertion is intentionally red until that source change lands.
  const hadSelf = Object.prototype.hasOwnProperty.call(globalThis, 'self');
  const previousSelf = globalThis.self;
  const workerReplies = [];
  const mainPosts = [];
  let receive = null;
  const workerSelf = {
    postMessage(message) {
      workerReplies.push(message);
      queueMicrotask(() => { if (receive) receive(message); });
    },
  };
  globalThis.self = workerSelf;
  let lane = null;
  try {
    await import(`../src/core/wholeSimBrowserWorker.js?active-command-queue-${Date.now()}`);
    const workerOnMessage = workerSelf.onmessage;
    assert.equal(typeof workerOnMessage, 'function');
    const scenarioContract = JSON.parse(readFileSync(
      new URL('../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8',
    ));
    const state = createGameState(4242);
    state.timeScale = 0;
    lane = createSimLaneRuntime({
      state,
      registry: {},
      bus: createBus(),
      flags: { lane: 'worker', warnings: [], sab: false },
      clockMode: 'worker-local',
      helpers: {
        scenarioContract,
        scenarioContractPath: 'src/data/scenarios/47a.scenario.json',
        scenarioContractHash: 'active-command-queue-fixture',
        raycastToPlane(_ndc, hit) {
          hit.x = 42;
          hit.z = -7;
          return hit;
        },
      },
      channelFactory: () => ({
        post(message) {
          mainPosts.push(message);
          workerOnMessage({ data: message });
        },
        onMessage(handler) { receive = handler; },
        terminate() {},
      }),
    });
    await lane.readyPromise;
    const initialClockReplies = workerReplies.filter((reply) => reply.kind === 'clockTick').length;
    const generation = 1;
    workerOnMessage({ data: {
      kind: 'clockControl',
      seq: 'active-queue-control',
      active: true,
      generation,
      lifecycleGeneration: 0,
      timeScale: 1,
    } });
    workerOnMessage({ data: {
      kind: 'clockCommand',
      seq: 'active-queue-command',
      commandSequence: 1,
      commands: [{
        t: 'dom',
        seq: 1,
        p: { d: { type: 'cursorProjection', x: 42, z: -7 } },
      }],
      steps: 0,
      ackJournalEnd: 0,
      ackClockSequence: 0,
      generation,
      lifecycleGeneration: 0,
      timeScale: 1,
    } });
    // A microtask turn is enough for the forced command path to publish. The
    // worker timer is ~16.67 ms, so it cannot explain a reply in this window.
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(
      workerReplies.filter((reply) => reply.kind === 'clockTick').length,
      initialClockReplies,
      'active commands are queued for the next timer tick instead of forcing a zero-step host tick',
    );
    workerOnMessage({ data: {
      kind: 'clockControl',
      seq: 'active-queue-stop',
      active: false,
      generation: generation + 1,
      lifecycleGeneration: 0,
      timeScale: 1,
    } });
    await new Promise((resolve) => setTimeout(resolve, 5));
  } finally {
    try { lane?.close(); } catch (_) {}
    await new Promise((resolve) => setTimeout(resolve, 10));
    if (hadSelf) globalThis.self = previousSelf;
    else delete globalThis.self;
  }
});


