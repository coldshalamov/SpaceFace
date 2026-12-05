// Track A step A3: the sim worker publishes lean when asked.
// The render table is written after every fixed step in both modes; under SF_RENDER_PATH=lean plus
// an event ring the worker stops replying and fans each turn out to ring records and one ordered
// durable message. These tests drive the worker's publish functions over replies the real worker
// projected, and run the real worker module in this realm (a stub `self`) in both modes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { Worker } from 'node:worker_threads';

import {
  createRenderTable, createRenderTableReader, RENDER_ROW, RENDER_ROW_STRIDE,
} from '../src/core/renderTable.js';
import {
  createSimEventRingBuffer, EVENT_KIND, SimEventRingConsumer, SimEventRingProducer,
} from '../src/core/simEventRing.js';
import {
  killFactClaimId, LEAN_DURABLE_KIND, LEAN_DURABLE_OPEN_KEYS, LEAN_DURABLE_POST_KEYS, LEAN_DURABLE_PRE_KEYS,
  LEAN_RECORD, leanPayload, restoreLeanPayload,
} from '../src/core/simGameplayFactChannel.js';

const SCENARIO = JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8'));
const WORKER = new URL('../src/core/wholeSimBrowserWorker.js', import.meta.url);
// The init's renderPath must decide; a developer shell's SF_RENDER_PATH would override it.
delete process.env.SF_RENDER_PATH;

function waitFor(predicate, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const poll = () => {
      let ok = false;
      try { ok = predicate(); } catch (error) { reject(error); return; }
      if (ok) { resolve(); return; }
      if (Date.now() >= deadline) { reject(new Error('timed out waiting for the worker')); return; }
      setTimeout(poll, 5);
    };
    poll();
  });
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---- reading the lean wire back -----------------------------------------------------------------

function drainRing(consumer) {
  const out = [];
  consumer.drain((record) => out.push(record));
  return out;
}

/** Decoded ring records -> the legacy reply items they carry, in ring order. */
function legacyItems(records) {
  const items = [];
  for (const record of records) {
    if (record.kind === EVENT_KIND.SPAWN) {
      const { payload, envelope } = restoreLeanPayload(record.payload);
      items.push({ k: 'spawn', info: payload, envelope, tick: record.tick });
    } else if (record.kind === EVENT_KIND.VITALS) {
      const { payload, envelope } = restoreLeanPayload(record.payload, ['entityId']);
      items.push({ k: 'vitals', row: [envelope.entityId, payload] });
    } else if (typeof record.type === 'string' && record.type.startsWith('lane:')) {
      items.push({ k: record.type, payload: record.payload, tick: record.tick });
    } else {
      const { payload, envelope } = restoreLeanPayload(record.payload, ['claimId']);
      const { claimId, w, ...rest } = envelope || {};
      items.push({ k: 'event', event: { t: record.type, p: payload, ...rest }, claimId, tick: record.tick });
    }
  }
  return items;
}

/** What one legacy reply carried, in the order main applied it (the lean record order). */
function expectedItems(reply) {
  const items = [];
  const destroyedLast = new Map();
  const pack = reply.pack;
  for (let i = 0; i < (pack?.count || 0); i++) {
    if (pack.kinds[i] === 1) destroyedLast.set(pack.scalars[i * 18 + 2], false);
    if (pack.kinds[i] === 2) destroyedLast.set(pack.scalars[i * 18 + 2], true);
  }
  for (const info of reply.spawnInfos || []) {
    if (destroyedLast.get(info.entityId) === true) continue;
    items.push({ k: 'spawn', info });
  }
  for (const row of reply.entityVitals || []) items.push({ k: 'vitals', row });
  for (const event of reply.events || []) items.push({ k: 'event', event });
  return items;
}

function stripControl(items) {
  return items.filter((item) => !item.k.startsWith('lane:'));
}

/** Every VISUAL record of a reply's pack, in journal order: [id, generation, visualRevision, tick, type]. */
function packVisuals(reply) {
  const pack = reply?.pack;
  const out = [];
  for (let i = 0; i < (pack?.count || 0); i++) {
    if (pack.kinds[i] !== 4) continue;
    const o = i * 18;
    const type = pack.typeTable?.[pack.typeIndex[i]];
    out.push([pack.scalars[o + 2], pack.scalars[o + 3], pack.scalars[o + 17], pack.scalars[o], typeof type === 'string' ? type : '']);
  }
  return out;
}

/** The lane:visual records of a decoded ring, flattened the same way. */
function ringVisuals(items) {
  const out = [];
  for (const item of items) {
    if (item.k !== LEAN_RECORD.VISUAL) continue;
    const v = item.payload;
    for (let i = 0; i < v.ids.length; i++) out.push([v.ids[i], v.generations[i], v.visualRevisions[i], v.ticks[i], v.types[i]]);
  }
  return out;
}

function assertItemsEqual(actual, expected, label) {
  assert.equal(actual.length, expected.length, `${label}: item count`);
  for (let i = 0; i < expected.length; i++) {
    const a = actual[i];
    const e = expected[i];
    assert.equal(a.k, e.k, `${label}: item ${i} kind`);
    if (e.k === 'spawn') assert.deepStrictEqual(a.info, e.info, `${label}: spawn ${i}`);
    else if (e.k === 'vitals') assert.deepStrictEqual(a.row, e.row, `${label}: vitals ${i}`);
    else assert.deepStrictEqual(a.event, e.event, `${label}: event ${i} (${e.event.t})`);
  }
}

// ---- a worker module instance in this realm -----------------------------------------------------

async function startWorker(tag, { tap = false } = {}) {
  const previousSelf = globalThis.self;
  const posts = [];
  globalThis.self = { postMessage(message) { posts.push(message); } };
  const url = new URL(`${WORKER.href}?${tag}-${Date.now()}`);
  const taps = [];
  let hook = null;
  if (tap) {
    // Capture the exact reply each lean turn fans out (the same projection legacy would post).
    hook = registerHooks({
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
  }
  let module;
  try {
    module = await import(url.href);
  } finally {
    hook?.deregister();
  }
  const onmessage = globalThis.self.onmessage;
  const send = (data) => onmessage({ data });
  let commandSequence = 0;
  let lastReply = null;
  const ticks = () => posts.filter((message) => message.kind === 'clockTick');
  const durables = () => posts.filter((message) => message.kind === LEAN_DURABLE_KIND);
  const worker = {
    module, posts, taps, send, ticks, durables,
    async init(extra = {}) {
      send({ kind: 'init', seq: `${tag}-init`, profile: 'production', clockMode: 'worker-local', timeScale: 0,
        seed: 4242, settings: {}, scenarioContract: SCENARIO, ...extra });
      await waitFor(() => posts.some((message) => message.kind === 'ready' || message.kind === 'error'));
      const error = posts.find((message) => message.kind === 'error');
      assert.equal(error, undefined, error?.message);
      return posts.find((message) => message.kind === 'ready');
    },
    /** One paused turn: commands + explicit steps. Legacy ACKs the previous reply on the command. */
    async turn(commands = [], steps = 0, lean = false) {
      const beforeTicks = ticks().length;
      const beforeTaps = taps.length;
      commandSequence++;
      const ack = lastReply ? { ackClockSequence: lastReply.clockSequence, ackJournalEnd: lastReply.journalEnd } : {};
      send({ kind: 'clockCommand', commandSequence, lifecycleGeneration: 0, timeScale: 0, commands, steps, ...ack });
      if (lean) await waitFor(() => taps.length > beforeTaps);
      else {
        await waitFor(() => ticks().length > beforeTicks);
        lastReply = ticks().at(-1);
      }
      const error = posts.find((message) => message.kind === 'error');
      assert.equal(error, undefined, error?.message);
    },
    async shutdown() {
      send({ kind: 'shutdown', seq: `${tag}-bye` });
      await waitFor(() => posts.some((message) => message.seq === `${tag}-bye`));
      delete globalThis.__sfLeanTap;
      if (previousSelf === undefined) delete globalThis.self;
      else globalThis.self = previousSelf;
    },
  };
  return worker;
}

const BOOT = [{ t: 'rpc', seq: 1, p: { id: 'lean-boot', op: 'newGameBoot', payload: { opts: { seed: 4242 }, newGamePlus: null } } }];
const FLIGHT = [{ t: 'mode', seq: 2, p: { mode: 'flight' } }];

async function runScript(worker, lean) {
  await worker.turn(BOOT, 0, lean);
  await worker.turn(FLIGHT, 0, lean);
  for (let i = 0; i < 5; i++) await worker.turn([], 3, lean);
}

// ---- pure seams --------------------------------------------------------------------------------

const SPAWN_A = {
  v: 2, entityId: 31, occupantGeneration: 4, type: 'ship', alive: true, team: 1, factionId: null,
  x: 1.5, y: 0, z: -2, vx: 0, vz: 0, rot: 0.5, radius: 12, callsign: 'Kite', isPlayer: false,
  dressingSourceIdentity: undefined, flags: { elite: true }, bodyMassT: Infinity,
};
const SPAWN_GONE = { v: 2, entityId: 77, occupantGeneration: 9, type: 'asteroid', alive: true };
// The player after a fit change: no birth this turn, only a VISUAL record and a spawn-info refresh.
const SPAWN_REFRESH = { v: 2, entityId: 55, occupantGeneration: 8, type: 'ship', alive: true, isPlayer: true };

function syntheticPack() {
  // spawn 31 (gen 5), destroy 40 (gen 2), spawn 77 (gen 3), visual 31 and 77, destroy 77 (gen 3),
  // transform 31, visual 55 (gen 8, the live player: no spawn this turn).
  const rows = [
    [1, 10, 31, 5, 'ship', 0], [2, 10, 40, 2, 'asteroid', 0], [1, 11, 77, 3, 'asteroid', 0],
    [4, 11, 31, 5, 'ship', 7], [4, 11, 77, 3, 'asteroid', 1],
    [2, 12, 77, 3, 'asteroid', 0], [3, 12, 31, 5, 'ship', 7], [4, 12, 55, 8, 'ship', 2],
  ];
  const scalars = new Float64Array(rows.length * 18);
  const kinds = new Uint8Array(rows.length);
  const typeIndex = new Uint16Array(rows.length);
  const typeTable = ['ship', 'asteroid'];
  rows.forEach(([kind, tick, id, generation, type, visualRevision], i) => {
    scalars[i * 18] = tick;
    scalars[i * 18 + 2] = id;
    scalars[i * 18 + 3] = generation;
    scalars[i * 18 + 17] = visualRevision;
    kinds[i] = kind;
    typeIndex[i] = typeTable.indexOf(type);
  });
  return { count: rows.length, scalars, kinds, typeIndex, typeTable, spawnEntityIds: [31, 77, 55], start: 0, end: rows.length };
}

function syntheticReply() {
  return {
    tick: 3, lifecycleGeneration: 2, stateTick: 12, simTime: 0.2, admissionGeneration: 6,
    journalFullRebuild: true, journalRebuildGeneration: 3, journalEnd: 5,
    pack: syntheticPack(),
    spawnInfos: [SPAWN_A, SPAWN_GONE, SPAWN_REFRESH],
    weaponVfxProjectiles: [[1, 2, 3]],
    entityVitals: [[31, { hull: NaN, hullMax: 100, ttl: Infinity, heat: -Infinity, shield: -0, alive: true }], [40, null]],
    events: [
      { t: 'entity:spawned', p: { id: 31, type: 'ship' }, lane: 'sim', m: 'flight', es: 4, s: 0.18 },
      { t: 'physics:impact', p: { aId: 31, bId: undefined, dp: 3, pos: { x: 1, z: 2 }, playerInvolved: false },
        lane: 'sim', m: 'flight', es: 4, s: 0.19, nativeImpact: true, presentationOnly: true },
      { t: 'entity:killed', p: { id: 40, occupantGeneration: 2, simTime: 0.19, killerId: 31, pos: { x: 4, y: 0, z: 5 } },
        lane: 'sim', m: 'flight', es: 4, s: 0.19, pictureCaptured: true },
      { t: 'cinderglassJob:servicePrompt', p: null, lane: 'sim', m: 'flight', es: 4, s: 0.2 },
      { t: 'ui:list', p: [1, 'two', { three: 3 }], lane: 'ui', m: 'flight', es: 4, s: 0.2 },
      { t: 'ship:appearanceChanged', p: { id: 31, nested: { ok: true } }, lane: 'sim', m: 'flight', es: 4, s: 0.2,
        shipAppearanceGeneration: 4 },
    ],
  };
}

test('one lean turn carries every spawn, vitals row and event of the reply, in order and losslessly', async (t) => {
  const previousSelf = globalThis.self;
  globalThis.self = { postMessage() {} };
  const { writeLeanTurnRecords } = await import(`${WORKER.href}?records-${Date.now()}`);
  t.after(() => { if (previousSelf === undefined) delete globalThis.self; else globalThis.self = previousSelf; });
  for (const mode of ['ring', 'spill']) {
    const buffer = mode === 'ring' ? createSimEventRingBuffer({ capacity: 1 << 16, shared: true }) : null;
    const producer = new SimEventRingProducer(buffer);
    const consumer = new SimEventRingConsumer(buffer);
    const reply = syntheticReply();
    // Events 0-1 were queued during the first step (tick 10), event 2 during the second (tick 11).
    const stamps = writeLeanTurnRecords(producer, reply, { boundaries: [2, 10, 3, 11], durableSequence: 9 });
    assert.equal(stamps.skippedSpawns, 1, 'a body born and retired in the same turn is not resurrected');
    if (mode === 'spill') consumer.acceptSpill(producer.takeSpill());
    const records = drainRing(consumer);
    assert.equal(records.length, stamps.endSeq - stamps.firstSeq, `${mode}: every record arrives`);
    const items = legacyItems(records);
    assert.deepStrictEqual(items.map((item) => item.k), [
      LEAN_RECORD.DURABLE, LEAN_RECORD.JOURNAL_REBUILD, LEAN_RECORD.RETIRED, 'spawn', 'spawn', LEAN_RECORD.VISUAL,
      LEAN_RECORD.WEAPON_VFX, 'vitals', 'vitals',
      LEAN_RECORD.DURABLE, 'event', 'event', 'event', 'event', 'event', 'event', LEAN_RECORD.DURABLE,
    ], `${mode}: record order`);
    assertItemsEqual(stripControl(items), expectedItems(reply), mode);
    assert.deepStrictEqual(items[0].payload, { sequence: 9, phase: 'open' },
      'save bytes and input publishes apply first, as the legacy reply did');
    const rebuild = items[1].payload;
    assert.deepStrictEqual({ ids: rebuild.ids, generations: rebuild.generations, generation: rebuild.generation },
      { ids: [31, 77], generations: [5, 3], generation: 3 });
    assert.deepStrictEqual(items[2].payload, {
      lifecycleGeneration: 2, ids: [40, 77], generations: [2, 3], types: ['asteroid', 'asteroid'], ticks: [10, 12],
    });
    assert.deepStrictEqual(items[3].envelope, { lg: 2, ag: 6, jg: 5 }, 'the spawn carries its journal generation');
    assert.equal(items[3].tick, 10, 'a spawn is stamped with its birth tick');
    assert.deepStrictEqual(items[4].info, SPAWN_REFRESH);
    assert.deepStrictEqual(items[4].envelope, { lg: 2, ag: 6, jg: null },
      'a spawn-info refresh of a live body (no birth in the pack) is jg: null, never a new life');
    assert.equal(items[4].tick, 12, 'a refresh is stamped with the end tick');
    // Every VISUAL record of the pack, in journal order, after the spawns: appearance changes keep showing.
    assert.deepStrictEqual(items[5].payload, {
      lifecycleGeneration: 2, ids: [31, 77, 55], generations: [5, 3, 8], visualRevisions: [7, 1, 2],
      types: ['ship', 'asteroid', 'ship'], ticks: [11, 11, 12],
    });
    assert.deepStrictEqual(ringVisuals(items), packVisuals(reply), `${mode}: the pack's VISUAL records are on the ring`);
    assert.deepStrictEqual(items[6].payload, { rows: [[1, 2, 3]], simTime: 0.2 });
    assert.deepStrictEqual(items[9].payload, { sequence: 9, phase: 'pre' });
    assert.deepStrictEqual(items.at(-1).payload, { sequence: 9, phase: 'post' });
    assert.deepStrictEqual(items.filter((item) => item.k === 'event').map((item) => item.tick), [10, 10, 11, 12, 12, 12],
      'each event carries the tick of the step that queued it');
    const kill = items.find((item) => item.event?.t === 'entity:killed');
    assert.equal(kill.claimId, killFactClaimId(2, reply.events[2].p));
    assert.equal(kill.claimId, '2|40|2|0.1900');
    const impactRecord = records.find((record) => record.type === 'physics:impact');
    assert.equal(impactRecord.kind, EVENT_KIND.IMPACT, 'hot events keep their binary layout');
    assert.ok(Object.hasOwn(items.find((item) => item.event?.t === 'physics:impact').event.p, 'bId'), 'a hole stays a hole');
  }
});

test('leanPayload never mutates the legacy value and restores wrapped values', () => {
  const value = { a: 1, b: NaN };
  const copy = leanPayload(value, { m: 'flight' }, { claimId: 'x' });
  assert.deepStrictEqual(value, { a: 1, b: NaN });
  assert.deepStrictEqual(copy, { a: 1, b: NaN, claimId: 'x', $nf: { b: 'NaN' }, $e: { m: 'flight' } });
  const restored = restoreLeanPayload(JSON.parse(JSON.stringify(copy)), ['claimId']);
  assert.deepStrictEqual(restored, { payload: { a: 1, b: NaN }, envelope: { m: 'flight', claimId: 'x' } });
  assert.deepStrictEqual(restoreLeanPayload(JSON.parse(JSON.stringify(leanPayload([1, null], { m: 'menu' })))),
    { payload: [1, null], envelope: { m: 'menu', w: 1 } });
  assert.equal(restoreLeanPayload(JSON.parse(JSON.stringify(leanPayload(undefined)))).payload, undefined);
  assert.ok(Number.isNaN(restoreLeanPayload(JSON.parse(JSON.stringify(leanPayload(NaN)))).payload));
  const nested = { vitals: { ttl: Infinity, list: [1, -Infinity, undefined], gone: undefined }, ok: 'yes' };
  const back = restoreLeanPayload(JSON.parse(JSON.stringify(leanPayload(nested, null, { entityId: 4 }))), ['entityId']);
  assert.deepStrictEqual(back, { payload: nested, envelope: { entityId: 4 } }, 'nested values JSON drops come back');
  const wrappedVitals = restoreLeanPayload(JSON.parse(JSON.stringify(leanPayload(null, null, { entityId: 9 }))), ['entityId']);
  assert.deepStrictEqual(wrappedVitals, { payload: null, envelope: { w: 1, entityId: 9 } });
});

test('each durable key applies at exactly one marker, in the legacy apply order', async (t) => {
  const previousSelf = globalThis.self;
  globalThis.self = { postMessage() {} };
  const { LEAN_REPLY_CARRIERS } = await import(`${WORKER.href}?phases-${Date.now()}`);
  t.after(() => { if (previousSelf === undefined) delete globalThis.self; else globalThis.self = previousSelf; });
  const phased = [...LEAN_DURABLE_OPEN_KEYS, ...LEAN_DURABLE_PRE_KEYS, ...LEAN_DURABLE_POST_KEYS];
  assert.equal(new Set(phased).size, phased.length, 'no key applies twice');
  // The message envelope scalars are not phase items.
  const envelope = new Set(['lifecycleGeneration', 'tick', 'stateTick', 'simTime', 'clockAccumulator']);
  const durable = Object.keys(LEAN_REPLY_CARRIERS).filter((key) => LEAN_REPLY_CARRIERS[key] === 'durable' && !envelope.has(key));
  assert.deepStrictEqual(durable.filter((key) => !phased.includes(key)), [], 'every durable key has a marker');
  // simLaneMain applyTickReply: storage ops, then input publishes, before the journal and spawns;
  // aux, domains and time effects after vitals and before events; acks after events.
  assert.deepStrictEqual([...LEAN_DURABLE_OPEN_KEYS], ['storageOps', 'inputPublishes', 'inputPublishCount']);
  assert.deepStrictEqual(LEAN_DURABLE_PRE_KEYS.slice(0, 4), ['auxUpserts', 'auxRemovals', 'domainUpdates', 'timeEffectsSnapshot']);
  for (const key of ['rpcAcks', 'spawnAcks', 'commandAcks', 'commandSequence']) assert.ok(LEAN_DURABLE_POST_KEYS.includes(key), key);
});

test('the durable message carries lists in order, posts the watermark and time effects only on change', async (t) => {
  const previousSelf = globalThis.self;
  globalThis.self = { postMessage() {} };
  const { buildLeanDurable } = await import(`${WORKER.href}?durable-${Date.now()}`);
  t.after(() => { if (previousSelf === undefined) delete globalThis.self; else globalThis.self = previousSelf; });
  const memory = {};
  const base = { lifecycleGeneration: 1, tick: 4, stateTick: 40, simTime: 0.6, commandSequence: 3, timeEffectsSnapshot: { generation: 1, requests: {} } };
  const first = buildLeanDurable({ ...base, storageOps: [{ op: 'set', key: 'a' }, { op: 'remove', key: 'b' }], rpcAcks: [{ id: 'r' }] }, { memory });
  assert.equal(first.kind, LEAN_DURABLE_KIND);
  assert.deepStrictEqual(first.storageOps, [{ op: 'set', key: 'a' }, { op: 'remove', key: 'b' }]);
  assert.deepStrictEqual(first.rpcAcks, [{ id: 'r' }]);
  assert.deepStrictEqual(first.timeEffectsSnapshot, base.timeEffectsSnapshot);
  assert.equal(first.commandSequence, 3);
  assert.equal(buildLeanDurable({ ...base, storageOps: [], domainUpdates: [] }, { memory }), null,
    'nothing new: no message');
  const watermark = buildLeanDurable({ ...base, commandSequence: 4 }, { memory });
  assert.equal(watermark.commandSequence, 4);
  assert.equal(watermark.timeEffectsSnapshot, undefined, 'unchanged time effects are not repeated');
  const effects = buildLeanDurable({ ...base, commandSequence: 4, timeEffectsSnapshot: { generation: 1, requests: { a: 1 } } }, { memory });
  assert.deepStrictEqual(effects.timeEffectsSnapshot, { generation: 1, requests: { a: 1 } });
  const detail = buildLeanDurable({ ...base, commandSequence: 4, workMs: 2, stepsExecuted: 1, clockDiagnostics: { steps: 9 },
    timeEffectsSnapshot: { generation: 1, requests: { a: 1 } } }, { memory, detail: true });
  assert.deepStrictEqual(detail.clockDiagnostics, { steps: 9 });
  assert.equal(detail.work.workMs, 2);
});

// ---- the real worker ---------------------------------------------------------------------------

test('every key of a real clock reply has a lean carrier', { timeout: 120000 }, async () => {
  const worker = await startWorker('carriers');
  try {
    await worker.init();
    await runScript(worker, false);
    const keys = new Set();
    for (const reply of worker.ticks()) for (const key of Object.keys(reply)) keys.add(key);
    const { LEAN_REPLY_CARRIERS } = worker.module;
    const missing = [...keys].filter((key) => !Object.hasOwn(LEAN_REPLY_CARRIERS, key));
    assert.deepStrictEqual(missing, [], 'a new reply key needs a lean carrier');
  } finally {
    await worker.shutdown();
  }
});

test('legacy with a table descriptor keeps replying and also writes the render table after every step', { timeout: 120000 }, async () => {
  const table = createRenderTable({ capacity: 4096, shared: true });
  const worker = await startWorker('legacy-table');
  try {
    const ready = await worker.init({ renderTable: table, renderPath: 'legacy' });
    assert.deepStrictEqual(ready.leanTransport, { enabled: false, ringMode: null, renderTable: true, initError: null, tableError: null });
    await runScript(worker, false);
    const replies = worker.ticks();
    assert.ok(replies.length >= 7, 'every turn still replies');
    assert.equal(worker.durables().length, 0, 'legacy posts no lean messages');
    const last = replies.at(-1);
    const reader = createRenderTableReader(table);
    const { slot } = reader.latest();
    assert.ok(slot?.valid, 'the table holds a published tick');
    assert.equal(slot.tick, last.stateTick, 'the newest slot is the newest step');
    assert.ok(slot.rowCount > 100, `the table carries the scene (${slot.rowCount} rows)`);
    const spawned = new Set(replies.flatMap((reply) => (reply.spawnInfos || []).map((info) => info.entityId)));
    for (let row = 0; row < slot.rowCount; row++) {
      const o = row * RENDER_ROW_STRIDE;
      assert.ok(spawned.has(slot.rows[o + RENDER_ROW.ID]), 'every row is a body main was told about');
      assert.ok(slot.rows[o + RENDER_ROW.GENERATION] > 0, 'rows carry the journal generation');
    }
    // 15 explicit steps after flight: the writer published one slot per step.
    assert.ok(reader.peekPublish() >= 15);
    assert.equal(last.clockDiagnostics.lean, undefined, 'legacy diagnostics are unchanged');
  } finally {
    await worker.shutdown();
  }
});

test('lean publishes table + ring + durable channel: the ring equals what the reply carried, no replies, no ACKs', { timeout: 120000 }, async () => {
  const table = createRenderTable({ capacity: 4096, shared: true });
  const ring = createSimEventRingBuffer({ capacity: 1 << 22, shared: true });
  const consumer = new SimEventRingConsumer(ring);
  const worker = await startWorker('lean', { tap: true });
  try {
    const ready = await worker.init({ renderTable: table, eventRing: ring, renderPath: 'lean' });
    assert.deepStrictEqual(ready.leanTransport, { enabled: true, ringMode: 'ring', renderTable: true, initError: null, tableError: null });
    await runScript(worker, true);
    assert.equal(worker.ticks().length, 0, 'lean never posts a tick reply');
    assert.equal(worker.taps.length, 7, 'one fan-out per turn');

    // The ring, read back, is every reply's spawns, vitals and events in order.
    for (const message of worker.durables()) if (message.spill) consumer.acceptSpill(message.spill);
    const items = legacyItems(drainRing(consumer));
    const expected = worker.taps.flatMap(expectedItems);
    assert.ok(expected.length > 300, `a real boot carries a lot (${expected.length})`);
    assertItemsEqual(stripControl(items), expected, 'lean ring');
    assert.deepStrictEqual(ringVisuals(items), worker.taps.flatMap(packVisuals), 'every VISUAL journal record is on the ring');
    const kills = items.filter((item) => item.event?.t === 'entity:killed');
    for (const kill of kills) assert.equal(kill.claimId, killFactClaimId(0, kill.event.p));

    // Durable: sequences in order, one open/pre/post marker triple each, carrying the ordered items.
    const durables = worker.durables().filter((message) => message.sequence > 0);
    assert.deepStrictEqual(durables.map((message) => message.sequence), durables.map((_, i) => i + 1));
    const markers = items.filter((item) => item.k === LEAN_RECORD.DURABLE).map((item) => item.payload);
    assert.deepStrictEqual(markers, durables.flatMap((message) => [
      { sequence: message.sequence, phase: 'open' }, { sequence: message.sequence, phase: 'pre' },
      { sequence: message.sequence, phase: 'post' }]));
    for (const key of ['storageOps', 'rpcAcks', 'settingsAcks', 'spawnAcks', 'commandAcks', 'domainUpdates', 'auxUpserts', 'inputPublishes']) {
      assert.deepStrictEqual(durables.flatMap((message) => message[key] || []),
        worker.taps.flatMap((reply) => reply[key] || []), `${key} reach main in order`);
    }
    assert.ok(durables.flatMap((message) => message.rpcAcks || []).some((ack) => ack.id === 'lean-boot' && ack.ok !== false));
    assert.equal(durables.at(-1).commandSequence, 7, 'the applied command watermark rides the durable channel');
    for (const message of durables) {
      assert.ok(message.ringSeqStart <= message.ringSeqEvents && message.ringSeqEvents <= message.ringSeqEnd);
    }

    // The journal trims itself: no ACK ever arrived, yet the worker discarded what the ring carried.
    const lastDiag = worker.taps.at(-1).clockDiagnostics;
    assert.equal(lastDiag.unacked, 0);
    assert.equal(lastDiag.awaitingAck, false);
    assert.equal(lastDiag.backpressured, false);
    assert.equal(lastDiag.lean.enabled, true);
    assert.ok(lastDiag.lean.records > 300);

    // The table carries the newest step.
    const reader = createRenderTableReader(table);
    assert.equal(reader.latest().slot.tick, worker.taps.at(-1).stateTick);

    // The clock runs free: no ACK ever, steps keep coming, pause stops them.
    worker.send({ kind: 'clockControl', active: true, timeScale: 1, lifecycleGeneration: 0, generation: 1 });
    const startTick = reader.latest().slot.tick;
    await waitFor(() => reader.latest().slot.tick >= startTick + 20, 20000);
    assert.equal(worker.ticks().length, 0, 'still no replies while running free');
    worker.send({ kind: 'clockControl', active: false, timeScale: 0, lifecycleGeneration: 0, generation: 2 });
    await sleep(100);
    const pausedTick = reader.latest().slot.tick;
    await sleep(150);
    assert.equal(reader.latest().slot.tick, pausedTick, 'pause stops the steps');
    // A hidden tab resumes with a fresh interval: the time away is never replayed as a burst.
    await sleep(400);
    const resumeTap = worker.taps.length;
    worker.send({ kind: 'clockControl', active: true, timeScale: 1, lifecycleGeneration: 0, generation: 3 });
    await waitFor(() => reader.latest().slot.tick >= pausedTick + 10, 20000);
    const resumed = worker.taps.slice(resumeTap);
    assert.ok(resumed.length > 0 && resumed.every((reply) => reply.stepsExecuted <= 4),
      'resume after a hidden interval steps again, at most four steps per wake');
    worker.send({ kind: 'clockControl', active: false, timeScale: 0, lifecycleGeneration: 0, generation: 4 });
    await sleep(150);
    const freeTurns = worker.taps.slice(7);
    assert.ok(freeTurns.length > 0);
    assert.ok(freeTurns.every((reply) => reply.stepsExecuted <= 4), 'at most four catch-up steps per wake');
    // Everything those free turns produced is on the ring too.
    for (const message of worker.durables()) if (message.spill && message.sequence > durables.length) consumer.acceptSpill(message.spill);
    const moreItems = legacyItems(drainRing(consumer));
    assertItemsEqual(stripControl(moreItems), freeTurns.flatMap(expectedItems), 'free-running ring');
    assert.deepStrictEqual(ringVisuals(moreItems), freeTurns.flatMap(packVisuals), 'free-running visual changes');
    // The lean diagnostics block is built only on detail turns, the only turns that ship clockDiagnostics.
    const withLean = worker.taps.filter((reply) => reply.clockDiagnostics.lean !== undefined).length;
    const shipped = worker.durables().filter((message) => message.clockDiagnostics);
    assert.equal(withLean, shipped.length, 'the lean block is built exactly on the turns that ship it');
    assert.ok(shipped.every((message) => message.clockDiagnostics.lean?.enabled === true));
  } finally {
    await worker.shutdown();
  }
});

test('lean without shared memory: every record rides the spill on the durable channel', { timeout: 120000 }, async () => {
  const worker = await startWorker('lean-spill', { tap: true });
  const consumer = new SimEventRingConsumer(null);
  try {
    const ready = await worker.init({ eventRing: { spillOnly: true }, renderPath: 'lean' });
    assert.equal(ready.leanTransport.ringMode, 'spill');
    assert.equal(ready.leanTransport.renderTable, false);
    await worker.turn(BOOT, 0, true);
    await worker.turn(FLIGHT, 0, true);
    await worker.turn([], 2, true);
    for (const message of worker.durables()) if (message.spill) consumer.acceptSpill(message.spill);
    assertItemsEqual(stripControl(legacyItems(drainRing(consumer))), worker.taps.flatMap(expectedItems), 'spill');
    assert.equal(worker.ticks().length, 0);
  } finally {
    await worker.shutdown();
  }
});

// Two real worker threads (separate realms, so no module state is shared between the runs), the
// same commands: lean's ring must carry exactly the spawns, vitals and events legacy's replies did,
// and the simulation must end in the same state.
async function runThread(mode, ring = null) {
  const worker = new Worker(new URL('./fixtures/whole-sim-browser-worker-thread.mjs', import.meta.url), { type: 'module' });
  const posts = [];
  worker.on('message', (message) => posts.push(message));
  let failure = null;
  worker.on('error', (error) => { failure = error; });
  const check = () => {
    if (failure) throw failure;
    const error = posts.find((message) => message.kind === 'error');
    if (error) throw new Error(error.message);
  };
  try {
    worker.postMessage({ kind: 'init', seq: 'init', profile: 'production', clockMode: 'worker-local', timeScale: 0,
      seed: 4242, settings: {}, scenarioContract: SCENARIO, renderPath: mode,
      ...(ring ? { eventRing: ring } : {}) });
    // A cold worker boot takes 30-60 s on a busy shared machine: the ready wait allows three minutes.
    await waitFor(() => { check(); return posts.some((message) => message.kind === 'ready'); }, 180000);
    let last = null;
    let sequence = 0;
    const turn = async (commands, steps) => {
      sequence++;
      const ack = last ? { ackClockSequence: last.clockSequence, ackJournalEnd: last.journalEnd } : {};
      worker.postMessage({ kind: 'clockCommand', commandSequence: sequence, lifecycleGeneration: 0, timeScale: 0,
        commands, steps, ...ack });
      // Every turn moves the applied command watermark: legacy replies with it, lean posts it durable.
      const kind = mode === 'lean' ? LEAN_DURABLE_KIND : 'clockTick';
      await waitFor(() => {
        check();
        return posts.some((message) => message.kind === kind && message.commandSequence === sequence);
      }, 60000);
      last = posts.filter((message) => message.kind === 'clockTick').at(-1) || null;
    };
    await turn(BOOT, 0);
    await turn(FLIGHT, 0);
    for (let i = 0; i < 5; i++) await turn([], 3);
    worker.postMessage({ kind: 'finalize', seq: 'final' });
    await waitFor(() => { check(); return posts.some((message) => message.seq === 'final'); }, 60000);
    const done = posts.find((message) => message.seq === 'final');
    worker.postMessage({ kind: 'shutdown', seq: 'bye' });
    await waitFor(() => posts.some((message) => message.seq === 'bye'), 30000);
    return { posts, sha256: done.sha256, stateTick: done.stateTick };
  } finally {
    await worker.terminate();
  }
}

test('legacy and lean, same commands in separate realms: same records, same simulation', { timeout: 600000 }, async () => {
  const legacy = await runThread('legacy');
  const replies = legacy.posts.filter((message) => message.kind === 'clockTick');
  assert.equal(replies.length, 7, 'legacy replied once per turn');
  const ring = createSimEventRingBuffer({ capacity: 1 << 22, shared: true });
  const consumer = new SimEventRingConsumer(ring);
  const lean = await runThread('lean', ring);
  assert.equal(lean.posts.filter((message) => message.kind === 'clockTick').length, 0, 'lean never replies');
  for (const message of lean.posts) if (message.kind === LEAN_DURABLE_KIND && message.spill) consumer.acceptSpill(message.spill);
  const unwall = (item) => {
    // Wall-clock receipt stamps differ run to run; nothing else may.
    if (item.k !== 'event' || !item.event.p || typeof item.event.p !== 'object' || Array.isArray(item.event.p)) return item;
    const p = { ...item.event.p };
    delete p.emitWallMs;
    return { ...item, event: { ...item.event, p } };
  };
  const leanAll = legacyItems(drainRing(consumer));
  assert.deepStrictEqual(ringVisuals(leanAll), replies.flatMap(packVisuals),
    'the ring carries every VISUAL record legacy packs carried');
  const leanItems = stripControl(leanAll).map(unwall);
  const legacyExpected = replies.flatMap(expectedItems).map(unwall);
  assert.ok(legacyExpected.length > 300);
  assertItemsEqual(leanItems, legacyExpected, 'legacy vs lean');
  assert.equal(lean.stateTick, legacy.stateTick, 'same number of steps');
  assert.equal(lean.sha256, legacy.sha256, 'the simulation itself is untouched');
  const leanDurables = lean.posts.filter((message) => message.kind === LEAN_DURABLE_KIND);
  for (const key of ['storageOps', 'rpcAcks', 'settingsAcks', 'spawnAcks', 'domainUpdates']) {
    assert.deepStrictEqual(leanDurables.flatMap((message) => message[key] || []),
      replies.flatMap((reply) => reply[key] || []), `${key}: the durable channel carries what the replies did, in order`);
  }
});
