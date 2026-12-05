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
import { createLeanTransport, LEAN_FRAME_BUDGET_MS } from '../src/core/leanTransport.js';
import { SimEventRingConsumer } from '../src/core/simEventRing.js';
import { resetRenderPathForTests } from '../src/runtime/renderPath.js';
import { applyFacadeHotFields } from '../scripts/lib/simReadModel.mjs';

const SCENARIO = JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8'));
const WORKER = new URL('../src/core/wholeSimBrowserWorker.js', import.meta.url);
delete process.env.SF_RENDER_PATH;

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
  process.env.SF_RENDER_PATH = path;
  resetRenderPathForTests();
  const posts = [];
  let receive = null;
  const state = {
    entities: new Map(), entityList: [],
    settings: { controls: { mouse: {} } }, mode: 'flight',
    render: {}, meta: { seed: 1 }, input: {}, ui: { screenStack: [] },
    tick: 0, simTime: 0, accumulator: 0, timeScale: 1, world: {},
  };
  const { bus, log, windows } = recordingBus();
  let lane;
  try {
    lane = createSimLaneRuntime({
      state, registry: {}, bus,
      flags: { lane: 'worker', warnings: [] },
      clockMode: 'worker-local',
      channelFactory: () => ({
        terminate() {},
        post(msg) { posts.push(msg); forward?.(msg); },
        onMessage(h) { receive = h; },
      }),
    });
  } finally {
    // The switch is read once, when the lane is made; the in-realm worker's init must decide alone.
    delete process.env.SF_RENDER_PATH;
    resetRenderPathForTests();
  }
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
  globalThis.self = { postMessage(message) { posts.push(message); for (const fn of listeners) fn(message); } };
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
        seed: 4242, settings: {}, scenarioContract: SCENARIO, renderPath: 'lean', ...extra });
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
  assert.equal(init.renderPath, 'lean', 'the lean lane asks the worker for lean');
  assert.ok(init.renderTable, 'the lean lane hands the worker its render table');
  assert.ok(init.eventRing instanceof SharedArrayBuffer, 'and its shared event ring');
  const legacyInit = legacyLane.posts[0];
  assert.equal(legacyInit.renderPath, undefined, 'a legacy lane never asks for lean');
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

test('one recorded run, legacy replies vs the lean ring + table: same facade, same bus sequence', { timeout: 300000 }, async (t) => {
  const { leanLane, legacyLane } = await runParity(t, { ringMode: 'ring', tag: 'facade-ring', script: CHURN });
  assertParity(leanLane, legacyLane, 'ring');
  const lean = leanLane.diag().lean;
  assert.equal(lean.transport.lastPostApplied, lean.transport.lastDurableArrived, 'every durable applied');
  assert.equal(lean.transport.held, null);
  assert.ok(lean.transport.lives > 50, 'the journal presents every live body');
  assert.ok(lean.transport.retiredRecords > 0 && lean.transport.journalDestroys > 0, 'removed bodies left through lane:retired');
  assert.ok(lean.transport.journalRebuilds > 0, 'the run crossed a journal rebuild');
  // No ACK ever left the lean lane.
  const acks = (posts) => posts.filter((msg) => msg.kind === 'clockCommand'
    && (msg.ackClockSequence > 0 || msg.ackJournalEnd > 0)).length;
  assert.equal(acks(leanLane.posts), 0, 'lean sends no ACKs');
});

test('the same run with every record on the durable channel (no shared ring)', { timeout: 300000 }, async (t) => {
  const { leanLane, legacyLane } = await runParity(t, { ringMode: 'spill', tag: 'facade-spill' });
  assertParity(leanLane, legacyLane, 'spill');
});

// The recorded replies, re-published through the worker's own lean functions after injecting what a
// short boot never produces: a kill, a burst of coalescible notifications, a spawn-info refresh of a
// live body (jg: null on the ring) and save writes on consecutive turns.
test('recorded replies with an injected kill, a coalesced burst and a refresh: same facade, same bus', { timeout: 300000 }, async (t) => {
  const worker = await startWorker('facade-inject');
  t.after(() => worker.shutdown());
  const ready = await worker.init({ eventRing: { spillOnly: true } });
  for (const entry of CHURN) {
    const [commands, steps] = typeof entry === 'function' ? entry(worker) : entry;
    await worker.turn(commands, steps);
  }
  const taps = worker.taps.map((reply) => structuredClone(reply));
  const flight = taps.findIndex((reply, i) => i > 8 && (reply.stepsExecuted ?? 1) > 0 && reply.events?.length >= 0);
  assert.ok(flight > 0);
  const player = taps.flatMap((reply) => reply.spawnInfos || []).find((info) => info.isPlayer === true);
  const rocks = [...new Map(taps.flatMap((reply) => reply.spawnInfos || [])
    .filter((info) => info.type === 'asteroid').map((info) => [info.entityId, info])).values()];
  const victim = rocks[0];
  assert.ok(player && victim, 'the run has a player and a rock');
  assert.ok(rocks.length >= 4, `four distinct rocks to kill (${rocks.length})`);
  const at = taps[flight];
  const envelope = { lane: 'sim', m: 'flight', es: 0, s: at.simTime };
  // Kill credit exactly once when the early gameplay fact (the shared fact ring beside the pose
  // table) and the ordered copy both carry a kill: a non-round emit time, as the real lane stamps.
  const killedAt = at.simTime + 0.0123456;
  const killPayload = (rock) => ({ id: rock.entityId, occupantGeneration: rock.occupantGeneration, simTime: killedAt,
    killerId: player.entityId, pos: { x: rock.x, y: 0, z: rock.z } });
  // K2: early fact first, ordered copy uncaptured -> the copy still owes the explosion (presentation only).
  // K3: early fact first, ordered copy captured -> the copy emits nothing.
  // K4: ordered copy first (it takes the credit), the early fact afterwards is a duplicate.
  const [, k2, k3, k4] = rocks;
  at.events = [...(at.events || []),
    ...Array.from({ length: 10 }, (_, n) => ({ t: 'ship:statsChanged', p: { id: player.entityId, revision: n }, ...envelope })),
    { t: 'entity:killed', p: { id: victim.entityId, occupantGeneration: victim.occupantGeneration, simTime: at.simTime,
      killerId: player.entityId, pos: { x: victim.x, y: 0, z: victim.z } }, ...envelope, pictureCaptured: true },
    { t: 'entity:killed', p: killPayload(k2), ...envelope, pictureCaptured: false },
    { t: 'entity:killed', p: killPayload(k3), ...envelope, pictureCaptured: true },
    { t: 'entity:killed', p: killPayload(k4), ...envelope, pictureCaptured: true },
    { t: 'physics:impact', p: { aId: player.entityId, bId: victim.entityId, dp: 2, pos: { x: 1, z: 2 }, playerInvolved: true },
      ...envelope, nativeImpact: true, presentationOnly: true },
  ];
  // A refresh: the live player's spawn info again, with no birth in this turn's pack.
  at.spawnInfos = [...(at.spawnInfos || []), { ...player, sectorId: 'sector_refit_probe' }];
  at.storageOps = [...(at.storageOps || []), { op: 'set', key: 'sf.leanFacade.a', value: '1' }];
  taps[flight + 1].storageOps = [...(taps[flight + 1].storageOps || []), { op: 'set', key: 'sf.leanFacade.a', value: '2' }];

  const leanLane = makeLane(t, 'lean');
  const legacyLane = makeLane(t, 'legacy');
  const leanReady = { ...structuredClone(ready), seq: leanLane.posts[0].seq,
    leanTransport: { enabled: true, ringMode: 'spill', renderTable: false, initError: null, tableError: null } };
  leanLane.receive(leanReady);
  legacyLane.receive({ ...structuredClone(ready), seq: legacyLane.posts[0].seq });
  assert.equal(leanLane.diag().lean.active, true);

  const { writeLeanTurnRecords, buildLeanDurable } = worker.module;
  const { SimEventRingProducer } = await import('../src/core/simEventRing.js');
  const { createGameplayFactWriter } = await import('../src/core/simGameplayFactChannel.js');
  const factWriters = [leanLane, legacyLane].map((lane) => {
    const writer = createGameplayFactWriter(lane.posts[0].gameplayFactChannel);
    assert.ok(writer, `${lane.path}: the lane shares a gameplay fact ring`);
    return writer;
  });
  // The early kill fact exactly as the worker writes it (captureRequiredCombatOutcome), into both
  // lanes; a frame boundary reads it.
  const earlyFact = (rock) => {
    for (const writer of factWriters) {
      assert.ok(writer.write({ kind: 'requiredGameplayFact', factKind: 'entity:killed', epoch: 1e6,
        lifecycleGeneration: at.lifecycleGeneration ?? 0, admissionGeneration: 0, tick: at.stateTick,
        mode: 'flight', enterSerial: 0, payload: killPayload(rock) }));
    }
    settle(legacyLane);
    settle(leanLane);
  };
  const producer = new SimEventRingProducer(null);
  const memory = {};
  let durableSequence = 0;
  taps.forEach((tap, i) => {
    if (i === flight) { earlyFact(k2); earlyFact(k3); }
    legacyLane.receive({ ...structuredClone(tap), kind: 'clockTick', clockSequence: i + 1, seq: `clock-${i + 1}` });
    const reply = structuredClone(tap);
    const durable = buildLeanDurable(reply, { memory });
    if (durable) durable.sequence = ++durableSequence;
    const stamps = writeLeanTurnRecords(producer, reply, { boundaries: [], durableSequence: durable ? durable.sequence : 0 });
    const spill = producer.takeSpill();
    const message = durable || { kind: LEAN_DURABLE_KIND, sequence: 0, lifecycleGeneration: reply.lifecycleGeneration ?? 0,
      tick: reply.tick, stateTick: reply.stateTick, simTime: reply.simTime };
    Object.assign(message, { ringEpoch: producer.epoch, ringSeqStart: stamps.firstSeq, ringSeqEvents: stamps.eventsSeq,
      ringSeqEnd: stamps.endSeq, ...(spill ? { spill } : {}) });
    leanLane.receive(message);
    settle(legacyLane);
    settle(leanLane);
    if (i === flight) earlyFact(k4);
  });
  for (const lane of [legacyLane, leanLane]) {
    const killRows = (rock) => lane.log.filter((row) => row[1] === 'entity:killed' && row[2]?.id === rock.entityId);
    const credits = (rock) => killRows(rock).filter((row) => row[0] === 'emit' || row[0] === 'emitGameplayFact');
    const paint = (rock) => killRows(rock).filter((row) => row[0] === 'emitPresentationOnly');
    for (const rock of [victim, k2, k3, k4]) {
      assert.equal(credits(rock).length, 1, `${lane.path}: kill ${rock.entityId} is credited exactly once`);
    }
    assert.equal(credits(victim)[0][0], 'emitGameplayFact', `${lane.path}: a lone captured ordered kill is the gameplay fact`);
    assert.notEqual(credits(victim)[0][2].earlyGameplayFact, true, `${lane.path}: and it came from the ordered copy`);
    for (const rock of [k2, k3]) {
      assert.equal(credits(rock)[0][2].earlyGameplayFact, true, `${lane.path}: kill ${rock.entityId} credited by the early fact`);
    }
    assert.equal(paint(k2).length, 1, `${lane.path}: the uncaptured ordered copy after the early fact still paints`);
    assert.equal(paint(k3).length, 0, `${lane.path}: a captured ordered copy after the early fact emits nothing`);
    assert.equal(killRows(k3).length, 1);
    assert.notEqual(credits(k4)[0][2].earlyGameplayFact, true, `${lane.path}: the ordered copy took K4's credit first`);
    assert.equal(killRows(k4).length, 1, `${lane.path}: the late early fact for K4 is a duplicate`);
    assert.equal(lane.log.filter((row) => row[1] === 'entity:killed').length, 5, `${lane.path}: five kill emissions in all`);
  }
  const combat = (lane) => lane.diag().combatDrawPackets;
  if (combat(leanLane)) {
    assert.equal(combat(leanLane).earlyKillFactsEmitted, 2, 'lean: two early facts ran');
    assert.equal(combat(leanLane).earlyKillFactDuplicates, 1, 'lean: one early fact was a duplicate');
  }
  const stats = (lane) => lane.log.filter((row) => row[1] === 'ship:statsChanged').length;
  assert.equal(stats(legacyLane), 1, 'legacy coalesces the burst to its newest');
  assert.equal(stats(leanLane), 1, 'lean coalesces the burst to its newest');
  assert.equal(legacyLane.state.entities.get(player.entityId)?.sectorId, 'sector_refit_probe', 'legacy applied the refresh to the live player');
  assert.equal(leanLane.state.entities.get(player.entityId)?.sectorId, 'sector_refit_probe', 'lean applied the refresh (jg: null) to the live player');
  assertParity(leanLane, legacyLane, 'injected');
});

// ---- the frame budget ---------------------------------------------------------------------------

test('a drain never blocks: one event per frame at a spent budget, in order, markers after their records', async (t) => {
  const previousSelf = globalThis.self;
  globalThis.self = { postMessage() {} };
  t.after(() => { if (previousSelf === undefined) delete globalThis.self; else globalThis.self = previousSelf; });
  const { writeLeanTurnRecords, buildLeanDurable } = await import(`${WORKER.href}?budget-${Date.now()}`);
  const { SimEventRingProducer } = await import('../src/core/simEventRing.js');
  const producer = new SimEventRingProducer(null);
  const consumer = new SimEventRingConsumer(null);
  let now = 0;
  const applied = [];
  const lane = {
    lifecycleGeneration: () => 0,
    applyOpen(d) { applied.push(['open', d.sequence, d.storageOps?.length ?? 0]); },
    applySpawnInfo() {}, destroyEntities() {}, retireMissingFullRebuild() {}, applyWeaponVfx() {}, applyVitals() {},
    applyPre(d) { applied.push(['pre', d.sequence]); },
    reconcile() {}, coalescedSkips: () => null, noteEvents() {},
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
    storageOps: [{ op: 'set', key: 'slot', value: 'x' }], rpcAcks: [{ id: 'buy', ok: true }],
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
  ], 'save bytes first, events in order, acks and the watermark after the events');
  const begins = applied.filter((row) => row[0] === 'begin').length;
  assert.equal(begins, applied.filter((row) => row[0] === 'end').length, 'every window closes');
  assert.ok(begins >= 2, 'a parked slice closes its window and the next frame opens a fresh one');
  assert.equal(transport.diagnostics().lastPostApplied, 1);
  assert.equal(transport.takeUnappliedStorage().length, 0, 'applied save bytes are never written twice');

  // Two more turns on a shared ring: their records land before either durable message arrives;
  // each turn's save writes apply at its own open marker, in turn order, once its message is in.
  const { createSimEventRingBuffer } = await import('../src/core/simEventRing.js');
  const ring = createSimEventRingBuffer({ capacity: 1 << 16, shared: true });
  const ringProducer = new SimEventRingProducer(ring);
  const ringApplied = [];
  const ringLane = { ...lane,
    applyOpen(d) { ringApplied.push(['open', d.sequence, d.storageOps.map((op) => op.value).join()]); },
    replayEvent(ev) { ringApplied.push(['event', ev.p.n]); } };
  const ringTransport = createLeanTransport({ consumer: new SimEventRingConsumer(ring), tableReader: null, journal,
    entities: new Map(), lane: ringLane, now: () => now });
  const memory = {};
  const turns = [2, 3].map((sequence) => {
    const next = { ...reply, tick: sequence, stateTick: sequence * 5, events: [events[sequence]], commandSequence: sequence + 1,
      storageOps: [{ op: 'set', key: 'slot', value: `v${sequence}` }], rpcAcks: [] };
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
    'saves are written in turn order, each before its own events');
  assert.equal(ringTransport.diagnostics().lastPostApplied, 2);
});

// ---- the transport alone: catch-up, stale cues, torn turns, the table copy -----------------------

function stubLane(overrides = {}) {
  return {
    lifecycleGeneration: () => 0,
    applyOpen() {}, applySpawnInfo() {}, destroyEntities() {}, retireMissingFullRebuild() {}, applyWeaponVfx() {},
    applyVitals() {}, applyPre() {}, reconcile() {}, coalescedSkips: () => null, noteEvents() {},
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
  globalThis.self = { postMessage() {} };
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
      coalescedSkips: (events) => new Set([events.findIndex((ev) => ev.p.n === 'superseded')]),
      // The lane's rule (simLaneMain staleCosmeticDrops) stands in here: impacts not involving the
      // player and audio cues a quarter second older than the newest table tick.
      staleCosmeticSkips(events, newest) {
        offered = events.slice(); // the turn's buffer is cleared once it has replayed
        const drop = new Set();
        events.forEach((ev, i) => {
          if (!(newest - ev.s >= 0.25)) return;
          if (ev.t === 'audio:cue' || (ev.t === 'physics:impact' && ev.p.playerInvolved !== true)) drop.add(i);
        });
        return drop.size ? drop : null;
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
  const toWorker = [];
  // Messages cross realms asynchronously in the game: never deliver inside the sender's call.
  const h = makeLane(t, 'lean', { forward: (msg) => { if (msg.kind !== 'init') setTimeout(() => worker?.send(msg), 0); else toWorker.push(msg); } });
  const init = h.posts[0];
  worker = await startWorker('facade-live');
  t.after(() => worker.shutdown());
  worker.listen((message) => { if (message.kind !== 'ready') setTimeout(() => h.receive(message), 0); });
  const ready = await worker.init({
    seq: init.seq, renderTable: init.renderTable, eventRing: init.eventRing,
    gameplayFactChannel: init.gameplayFactChannel,
  });
  h.receive(ready);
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
  assert.equal(h.diag().poseTable.active, false, 'the pose feed never ran');

  // A second new game on the same lane (a lifecycle change): the transport keeps up, the facade
  // repopulates from the new world and the table still drives it.
  const copiesBefore = h.diag().lean.transport.tableCopies;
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
  assert.ok(after.lean.transport.tableCopies > copiesBefore, 'the table keeps landing on the facade');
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
