// Track A step A4: main consumes lean. One recorded worker run is delivered to two lanes: a legacy
// lane gets the run as the clockTick replies the worker would have posted (applyTickReply), a lean
// lane gets the same run as the render table, the event ring and the durable channel. Both must end
// with the same facade and must have emitted the same bus sequence on the way.
//
// The worker runs in this realm (a stub `self`), in lean mode, with a load hook that copies each
// turn's projected reply (the exact reply legacy would have posted) before it fans out to the ring.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';

import { createBus } from '../src/core/eventBus.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { LEAN_DURABLE_KIND } from '../src/core/simGameplayFactChannel.js';
import { createLeanTransport, LEAN_FRAME_BUDGET_MS, LEAN_PICTURE_BUDGET_MS } from '../src/core/leanTransport.js';
import { SimEventRingConsumer } from '../src/core/simEventRing.js';
import { applyFacadeHotFields } from '../src/sim/runtime/simReadModel.js';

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

// ---- what the lanes did ------------------------------------------------------------------------

/** A JSON-safe, depth-bounded picture of a value (entity references are cyclic). */
function summarize(value, depth = 0) {
  if (value === null || value === undefined) return value === null ? null : '<undefined>';
  if (typeof value === 'number') return Number.isFinite(value) ? value : String(value);
  if (typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'function') return '<fn>';
  if (typeof value !== 'object') return String(value);
  if (depth >= 3) return Array.isArray(value) ? `<array ${value.length}>` : '<object>';
  if (ArrayBuffer.isView(value)) return `<${value.constructor.name} ${value.length}>`;
  if (value instanceof Map) return { '<map>': [...value.keys()].map((key) => summarize(key, depth + 1)) };
  if (value instanceof Set) return { '<set>': [...value].map((key) => summarize(key, depth + 1)) };
  if (Array.isArray(value)) return value.map((item) => summarize(item, depth + 1));
  const out = {};
  for (const key of Object.keys(value).sort()) {
    // Interpolation history: written by whichever frame's pose writer touched the row first (the
    // pose feed on legacy, the table copy on lean), so it depends on frame slicing, not transport.
    if (key === 'prevPos' || key === 'prevRot') continue;
    out[key] = summarize(value[key], depth + 1);
  }
  return out;
}

const RECORDED = ['emit', 'emitPresentationOnly', 'emitGameplayFact', 'emitCommittedPresentation',
  'beginSpawnedBatchWindow', 'endSpawnedBatchWindow'];

/**
 * A bus whose externally called emitters log (method, type, payload, inside a spawned-batch window)
 * as they are called. Where a window closes and reopens depends on where a frame's apply budget ran
 * out (both paths slice the same way, under different budgets), so the window markers themselves
 * are counted rather than logged: each emission records whether it fell inside one.
 */
function recordingBus() {
  const bus = createBus();
  const log = [];
  const windows = { depth: 0, opened: 0, maxDepth: 0 };
  for (const name of RECORDED) {
    const original = bus[name];
    if (typeof original !== 'function') continue;
    bus[name] = function recorded(type, payload, ...rest) {
      if (name === 'beginSpawnedBatchWindow') {
        windows.depth++;
        windows.opened++;
        windows.maxDepth = Math.max(windows.maxDepth, windows.depth);
      } else if (name === 'endSpawnedBatchWindow') {
        windows.depth--;
      } else {
        log.push([name, type, summarize(payload), windows.depth > 0]);
      }
      return original.call(this, type, payload, ...rest);
    };
  }
  return { bus, log, windows };
}

const vec = (v) => (v ? [v.x, v.y ?? 0, v.z] : null);

/** Everything the UI and the renderer read off a facade entity. */
function facadeOf(state) {
  const rows = [];
  for (const [id, e] of state.entities) {
    rows.push({
      id, type: e.type, alive: e.alive, occupantGeneration: e.occupantGeneration, team: e.team ?? null,
      isPlayer: e.isPlayer ?? null, callsign: e.callsign ?? null,
      pos: vec(e.pos), rot: e.rot ?? null, vel: vec(e.vel),
      hull: e.hull ?? null, hullMax: e.hullMax ?? null, shield: e.shield ?? null, shieldMax: e.shieldMax ?? null,
    });
  }
  return rows;
}

// ---- the two lanes -----------------------------------------------------------------------------

function makeLane(t, path, { forward = null } = {}) {
  const posts = [];
  let receive = null;
  const state = {
    entities: new Map(), entityList: [],
    settings: { controls: { mouse: {} } }, mode: 'flight',
    render: {}, meta: { seed: 1 }, input: {}, ui: { screenStack: [] },
    tick: 0, simTime: 0, accumulator: 0, timeScale: 1, world: {},
  };
  const { bus, log, windows } = recordingBus();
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
  assert.ok(lane, `${path} lane installed`);
  t.after(() => { try { lane.close(); } catch (_) { /* best-effort teardown */ } });
  const diag = () => lane.getDiagnostics();
  const pump = () => lane.runner.prepareWithoutAdvance();
  return { path, posts, lane, state, bus, log, windows, diag, pump, receive: (msg) => receive(msg) };
}

// ---- the recorded worker -----------------------------------------------------------------------

async function startWorker(tag) {
  const previousSelf = globalThis.self;
  const posts = [];
  const listeners = [];
  // Rapier reads self.performance on its first solve, just as it does in a browser worker.
  globalThis.self = { performance, postMessage(message) { posts.push(message); for (const fn of listeners) fn(message); } };
  const url = new URL(`${WORKER.href}?${tag}-${Date.now()}`);
  const taps = [];
  const hook = registerHooks({
    load(moduleUrl, context, next) {
      const loaded = next(moduleUrl, context);
      if (moduleUrl !== url.href) return loaded;
      const source = Buffer.from(loaded.source).toString();
      const anchor = 'publishLeanTurn(reply, replyDetail);';
      assert.ok(source.includes(anchor), 'the lean publish call site exists');
      return { ...loaded, source: source.replace(anchor, `globalThis.__sfLeanTap?.(structuredClone(reply)); ${anchor}`) };
    },
  });
  globalThis.__sfLeanTap = (reply) => taps.push(reply);
  let module;
  try { module = await import(url.href); } finally { hook.deregister(); }
  const onmessage = globalThis.self.onmessage;
  const send = (data) => onmessage({ data });
  let commandSequence = 0;
  const check = () => {
    const error = posts.find((message) => message.kind === 'error');
    assert.equal(error, undefined, error?.message);
  };
  return {
    module, posts, taps, send, listen: (fn) => listeners.push(fn),
    durables: () => posts.filter((message) => message.kind === LEAN_DURABLE_KIND),
    async init(extra) {
      send({ kind: 'init', seq: `${tag}-init`, profile: 'production', clockMode: 'worker-local', timeScale: 0,
        seed: 4242, settings: {}, scenarioContract: SCENARIO, ...extra });
      await waitFor(() => posts.some((message) => message.kind === 'ready' || message.kind === 'error'));
      check();
      return posts.find((message) => message.kind === 'ready');
    },
    async turn(commands, steps) {
      const before = taps.length;
      commandSequence++;
      send({ kind: 'clockCommand', commandSequence, lifecycleGeneration: 0, timeScale: 0, commands, steps });
      await waitFor(() => taps.length > before);
      check();
    },
    async shutdown() {
      send({ kind: 'shutdown', seq: `${tag}-bye` });
      await waitFor(() => posts.some((message) => message.seq === `${tag}-bye`));
      delete globalThis.__sfLeanTap;
      if (previousSelf === undefined) delete globalThis.self;
      else globalThis.self = previousSelf;
    },
  };
}

const BOOT = [{ t: 'rpc', seq: 1, p: { id: 'facade-boot', op: 'newGameBoot', payload: { opts: { seed: 4242 }, newGamePlus: null } } }];
const FLIGHT = [{ t: 'mode', seq: 2, p: { mode: 'flight' } }];
const SCRIPT = [[BOOT, 0], [FLIGHT, 0], [[], 3], [[], 3], [[], 3], [[], 3], [[], 3]];

// Bodies leave and arrive: removals (DESTROY, lane:retired, entity:destroyed), fresh spawns (new
// lives, recycled slots), a body spawned and removed inside one turn, then a stretch of flight.
const rock = (n) => ({ type: 'asteroid', pos: { x: 1200 + n * 40, z: -500 }, vel: { x: 0.5, z: 0 }, radius: 12,
  collides: false, data: { typeId: 'ast_common_rock' } });
const spawnCmd = (seq, n) => ({ t: 'spawn', seq, p: { token: `churn-spawn-${n}`, spec: rock(n), meta: null } });
const removeCmd = (seq, id, n) => ({ t: 'remove', seq, p: { token: `churn-remove-${n}`, id, opts: null } });
function spawnedIds(worker, type = null) {
  const ids = [];
  for (const reply of worker.taps) for (const info of reply.spawnInfos || []) {
    if (!type || info.type === type) ids.push(info.entityId);
  }
  return ids;
}
function ackedIds(worker, prefix) {
  return worker.taps.flatMap((reply) => reply.spawnAcks || [])
    .filter((ack) => String(ack.token).startsWith(prefix) && ack.ok).map((ack) => ack.id);
}
const CHURN = [
  ...SCRIPT,
  () => [[spawnCmd(10, 1), spawnCmd(11, 2), spawnCmd(12, 3)], 2],
  (worker) => {
    const rocks = [...new Set(spawnedIds(worker, 'asteroid'))].slice(0, 2);
    const fresh = ackedIds(worker, 'churn-spawn-1');
    return [[...rocks, ...fresh].map((id, i) => removeCmd(20 + i, id, i)), 2];
  },
  (worker) => {
    // Spawn and remove the same body in one turn: the next id the sim hands out.
    const next = Math.max(...spawnedIds(worker)) + 1;
    return [[spawnCmd(30, 4), removeCmd(31, next, 9), spawnCmd(32, 5)], 1];
  },
  ...Array.from({ length: 10 }, () => [[], 4]),
];

/** Pump until nothing is left to apply (each pump is one frame boundary). */
function settle(h, frames = 4000) {
  for (let i = 0; i < frames; i++) {
    h.pump();
    const d = h.diag();
    if (h.path === 'lean') {
      const tr = d.lean.transport;
      if (!tr.held && tr.durablesQueued === 0 && tr.bufferedEvents === 0 && tr.openTurnRecords === 0
        && tr.ring.recordsBehind === 0 && tr.ring.pendingSpillBatches === 0) return i;
    } else if (!d.replySlices?.open && !(d.replyQueue?.pending > 0)) {
      return i;
    }
  }
  return frames;
}

/**
 * One recorded run, delivered to a legacy and a lean lane turn by turn.
 * ringMode 'ring' shares the lean lane's ring; 'spill' makes the worker carry every record on the
 * durable channel. Both lanes are pumped as frames in flight, so both slice by their frame budget.
 */
async function runParity(t, { ringMode, tag, script = SCRIPT }) {
  const leanLane = makeLane(t, 'lean');
  const legacyLane = makeLane(t, 'legacy');
  const init = leanLane.posts[0];
  assert.equal(init.kind, 'init');
  assert.ok(init.renderTable, 'the lean lane hands the worker its render table');
  assert.ok(init.eventRing instanceof SharedArrayBuffer, 'and its shared event ring');
  const legacyInit = legacyLane.posts[0];
  assert.equal(legacyInit.eventRing, undefined, 'a legacy lane has no ring');
  assert.ok(legacyInit.renderTable, 'a legacy lane still sends its render table');

  const worker = await startWorker(tag);
  t.after(() => worker.shutdown());
  // The worker writes the legacy lane's shared pose table (legacy positions come from it, as in
  // the game) and the lean lane's render table; the lean lane gets no pose feed at all.
  assert.ok(legacyInit.poseTable, 'the legacy lane shares a pose table');
  const ready = await worker.init({
    poseTable: legacyInit.poseTable,
    renderTable: init.renderTable,
    eventRing: ringMode === 'ring' ? init.eventRing : { spillOnly: true },
  });
  assert.equal(ready.leanTransport?.enabled, true, 'the worker went lean');
  assert.equal(ready.leanTransport.ringMode, ringMode);
  leanLane.receive({ ...structuredClone(ready), seq: init.seq });
  legacyLane.receive({ ...structuredClone(ready), seq: legacyInit.seq });
  assert.equal(leanLane.diag().lean.active, true, 'the lean lane consumes lean');
  assert.equal(legacyLane.diag().lean.active, false, 'the legacy lane stays on replies');

  let deliveredDurables = 0;
  let deliveredTaps = 0;
  let clockSequence = 0;
  for (const entry of script) {
    const [commands, steps] = typeof entry === 'function' ? entry(worker) : entry;
    await worker.turn(commands, steps);
    for (const reply of worker.taps.slice(deliveredTaps)) {
      clockSequence++;
      legacyLane.receive({ ...reply, kind: 'clockTick', clockSequence, seq: `clock-${clockSequence}` });
    }
    deliveredTaps = worker.taps.length;
    for (const message of worker.durables().slice(deliveredDurables)) leanLane.receive(structuredClone(message));
    deliveredDurables = worker.durables().length;
    settle(legacyLane);
    settle(leanLane);
  }
  assert.equal(worker.posts.filter((message) => message.kind === 'clockTick').length, 0, 'lean never replies');
  return { leanLane, legacyLane, worker };
}

// Wall-clock and frame bookkeeping main keeps per lane, not transported state.
const STATE_TIMING_KEYS = new Set([]);

function assertParity(leanLane, legacyLane, label) {
  const legacyFacade = facadeOf(legacyLane.state);
  const leanFacade = facadeOf(leanLane.state);
  assert.ok(legacyFacade.length > 50, `${label}: a real boot populates the facade (${legacyFacade.length})`);
  assert.deepStrictEqual(leanFacade.map((row) => row.id), legacyFacade.map((row) => row.id), `${label}: same entities, same order`);
  for (let i = 0; i < legacyFacade.length; i++) {
    assert.deepStrictEqual(leanFacade[i], legacyFacade[i], `${label}: facade entity ${legacyFacade[i].id}`);
  }
  // Every field of every entity (the UI reads far more than the pose and vitals above).
  for (const [id, legacyEntity] of legacyLane.state.entities) {
    assert.deepStrictEqual(summarize(leanLane.state.entities.get(id)), summarize(legacyEntity), `${label}: entity ${id} fields`);
  }
  // The rest of main's state: domains, aux, time effects, world, ui, mode, player.
  const keys = new Set([...Object.keys(legacyLane.state), ...Object.keys(leanLane.state)]);
  for (const key of keys) {
    if (key === 'entities' || key === 'entityList' || STATE_TIMING_KEYS.has(key)) continue;
    assert.deepStrictEqual(summarize(leanLane.state[key]), summarize(legacyLane.state[key]), `${label}: state.${key}`);
  }
  assert.ok(legacyLane.log.length > 100, `${label}: the run emitted plenty (${legacyLane.log.length})`);
  const n = Math.min(leanLane.log.length, legacyLane.log.length);
  for (let i = 0; i < n; i++) {
    if (process.env.DEBUG_FACADE && !isDeepStrictEqual(leanLane.log[i], legacyLane.log[i])) {
      const brief = (row) => [row[0], row[1], row[2]?.id ?? row[2]?.entityId ?? '', row[3]];
      console.log('LEAN  ', JSON.stringify(leanLane.log.slice(Math.max(0, i - 12), i + 6).map(brief)));
      console.log('LEGACY', JSON.stringify(legacyLane.log.slice(Math.max(0, i - 12), i + 6).map(brief)));
    }
    assert.deepStrictEqual(leanLane.log[i], legacyLane.log[i], `${label}: bus emission ${i}`);
  }
  assert.equal(leanLane.log.length, legacyLane.log.length, `${label}: same number of bus emissions`);
  for (const lane of [leanLane, legacyLane]) {
    assert.equal(lane.windows.depth, 0, `${label} ${lane.path}: every spawned-batch window closed`);
    assert.equal(lane.windows.maxDepth, 1, `${label} ${lane.path}: windows never nest`);
  }
  assert.equal(leanLane.state.tick, legacyLane.state.tick, `${label}: same main tick`);
  assert.equal(leanLane.state.simTime, legacyLane.state.simTime, `${label}: same main sim time`);
}





// The recorded replies, re-published through the worker's own lean functions after injecting what a
// short boot never produces: a kill, a burst of coalescible notifications, a spawn-info refresh of a
// live body (jg: null on the ring) and save writes on consecutive turns.


// ---- the frame budget ---------------------------------------------------------------------------

test('a drain never blocks: one event per frame at a spent budget, in order, markers after their records', async (t) => {
  const previousSelf = globalThis.self;
  globalThis.self = { performance, postMessage() {} };
  t.after(() => { if (previousSelf === undefined) delete globalThis.self; else globalThis.self = previousSelf; });
  const { writeLeanTurnRecords, buildLeanDurable } = await import(`${WORKER.href}?budget-${Date.now()}`);
  const { SimEventRingProducer } = await import('../src/core/simEventRing.js');
  const producer = new SimEventRingProducer(null);
  const consumer = new SimEventRingConsumer(null);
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
  const spill = producer.takeSpill();

  // The records alone: the turn opens only when its durable message has arrived.
  consumer.acceptSpill(spill);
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
  const { createSimEventRingBuffer } = await import('../src/core/simEventRing.js');
  const ring = createSimEventRingBuffer({ capacity: 1 << 16, shared: true });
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

async function leanWorkerModule(t, tag) {
  const previousSelf = globalThis.self;
  globalThis.self = { performance, postMessage() {} };
  t.after(() => { if (previousSelf === undefined) delete globalThis.self; else globalThis.self = previousSelf; });
  return import(`${WORKER.href}?${tag}-${Date.now()}`);
}

test('catch-up: listeners costlier than the base budget keep the presented stream a few ticks behind, never drifting', async (t) => {
  const { writeLeanTurnRecords } = await leanWorkerModule(t, 'catchup');
  const { SimEventRingProducer } = await import('../src/core/simEventRing.js');
  // [events per tick, wall cost per listener call (ms), worst lag allowed (ticks)]
  for (const [perTick, costMs, bound] of [[1, 0.6, 1], [3, 0.5, 4], [5, 0.5, 6]]) {
    const table = fakeTable();
    let now = 0;
    const heard = [];
    const producer = new SimEventRingProducer(null);
    const transport = createLeanTransport({
      consumer: new SimEventRingConsumer(null), tableReader: table.reader, journal: stubJournal(), entities: new Map(),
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
  const { SimEventRingProducer } = await import('../src/core/simEventRing.js');
  // The page can draw any of the four newest ticks whose whole turn has been heard (renderTable.js).
  const HISTORY = 4;
  for (const [label, frameMs, costMs] of [['a busy laptop', 1000 / 14, 0.8], ['a half-speed screen', 1000 / 30, 0.5], ['a full-speed screen', 1000 / 60, 0.25]]) {
    const table = fakeTable();
    const producer = new SimEventRingProducer(null);
    let now = 0;
    const transport = createLeanTransport({
      consumer: new SimEventRingConsumer(null), tableReader: table.reader, journal: stubJournal(), entities: new Map(),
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
  const { SimEventRingProducer } = await import('../src/core/simEventRing.js');
  const table = fakeTable();
  const heard = [];
  let offered = null;
  const transport = createLeanTransport({
    consumer: new SimEventRingConsumer(null), tableReader: table.reader, journal: stubJournal(), entities: new Map(),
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
  const producer = new SimEventRingProducer(null);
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
  const { SimEventRingProducer, EVENT_KIND } = await import('../src/core/simEventRing.js');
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
      entities.set(info.entityId, { id: info.entityId, type: info.type, alive: true, pos: { x: info.x, y: 0, z: info.z },
        rot: 0, vel: { x: 0, z: 0 }, hull: 100, hullMax: 100, shield: 0, shieldMax: 0 });
    },
    applyVitals(rows) { for (const [id, patch] of rows) Object.assign(entities.get(id), patch); },
  });
  const producer = new SimEventRingProducer(null);
  const transport = createLeanTransport({ consumer: new SimEventRingConsumer(null), tableReader: table.reader,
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

  // The table: one slot copied; an older vitals record drained after it does not stick.
  table.rowCount = 1;
  table.rows = new Float64Array(RENDER_ROW_STRIDE);
  table.rows[RENDER_ROW.ID] = 1;
  table.rows[RENDER_ROW.GENERATION] = 1;
  table.rows[RENDER_ROW.X] = 50;
  table.rows[RENDER_ROW.HULL] = 0.5;
  table.tick = 6;
  table.publish = 6;
  transport.readTable();
  transport.copyTableToFacade();
  assert.equal(entities.get(1).hull, 50);
  producer.writeRecord(EVENT_KIND.VITALS, 5, leanPayload({ hull: 90, hullMax: 100 }, null, { entityId: 1 }));
  transport.receiveDurable({ kind: LEAN_DURABLE_KIND, sequence: 0, spill: producer.takeSpill() });
  transport.drain(Infinity);
  assert.equal(entities.get(1).hull, 90, 'the older vitals record applied');
  transport.readTable();
  transport.copyTableToFacade();
  assert.equal(entities.get(1).hull, 50, 'the same slot is copied again on top of it');
  assert.equal(entities.get(1).pos.x, 50);
});

test('reused turn scratch: torn-rebuild timing, sliced lag and delivered packs stay put', async (t) => {
  const { SimEventRingProducer, EVENT_KIND } = await import('../src/core/simEventRing.js');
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
  const producer = new SimEventRingProducer(null);
  const transport = createLeanTransport({ consumer: new SimEventRingConsumer(null), tableReader: table.reader,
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

test('applyFacadeHotFields writes pose like the pose feed and keeps exact vitals unless they moved', () => {
  const row = {
    pos: { x: 0, y: 0, z: 0 }, prevPos: { x: 0, y: 0, z: 0 }, rot: 0, prevRot: 0,
    vel: { x: 0, z: 0 }, hull: 37, hullMax: 120, shield: 0, shieldMax: 0,
  };
  applyFacadeHotFields(row, 5, 0, -3, 1.25, 0.1, 0.2, 2, -1, 0.5, 37 / 120, 0);
  assert.deepStrictEqual([row.pos.x, row.pos.z, row.rot], [5, -3, 1.25]);
  assert.deepStrictEqual([row.vel.x, row.vel.z], [2, -1]);
  assert.equal(row.hull, 37, 'an unchanged fraction never rewrites the exact hull');
  assert.equal(row.shield, 0, 'no shield max: the shield is left alone');
  applyFacadeHotFields(row, 5, 0, -3, 1.25, 0.1, 0.2, 2, -1, 0.5, 0.5, 0);
  assert.equal(row.hull, 60, 'a moved fraction writes hull from the max');
  const noVel = { pos: { x: 0, y: 0, z: 0 }, rot: 0, hull: 1, hullMax: 1 };
  applyFacadeHotFields(noVel, 1, 0, 1, 0, 0, 0, 9, 9, 0, 1, 0);
  assert.equal(noVel.vel, undefined, 'a row without a velocity gets none');
});

// ---- a live lean lane ---------------------------------------------------------------------------

test('a live lean lane: rpc, mode and steps complete with no ACKs, the facade follows the table', { timeout: 300000 }, async (t) => {
  const { laneRpc, laneSetMode } = await import('../src/core/simLaneCommands.js');
  const { createRenderTableReader, RENDER_ROW, RENDER_ROW_STRIDE } = await import('../src/core/renderTable.js');
  let worker = null;
  // Messages cross realms asynchronously in the game: never deliver inside the sender's call.
  const h = makeLane(t, 'lean', { forward: (msg) => {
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
    && h.diag().workerClockLastAppliedCommandSequence === h.diag().workerClockCommandSequence, 'the steps apply');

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
  assert.equal(d.lean.transport.tableCopies, 0, 'no second facade copy');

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
  assert.equal(after.lean.transport.tableCopies, 0);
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
