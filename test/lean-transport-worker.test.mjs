// Read back the real worker wire. Poses and dials share a table. Events,
// command watermarks and durable markers share a single FIFO sequence.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';

import {
  buildLeanDurable, createLeanTurnPublisher, LEAN_REPLY_CARRIERS, writeLeanTurnRecords,
} from '../src/core/leanTurnPublish.js';
import {
  createRenderTable, createRenderTableReader, RENDER_ROW, RENDER_ROW_STRIDE,
} from '../src/core/renderTable.js';
import {
  createSimEventRing, createSimEventRingBuffer, EVENT_KIND, SimEventRingConsumer, SimEventRingProducer,
} from '../src/core/simEventRing.js';
import {
  killFactClaimId, LEAN_DURABLE_KIND, LEAN_DURABLE_OPEN_KEYS, LEAN_DURABLE_POST_KEYS, LEAN_DURABLE_PRE_KEYS,
  LEAN_RECORD, leanPayload, restoreLeanPayload,
} from '../src/core/simGameplayFactChannel.js';

const SCENARIO = JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8'));
const WORKER = new URL('../src/core/wholeSimBrowserWorker.js', import.meta.url);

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
    if (record.kind === EVENT_KIND.COMMAND_APPLIED) {
      items.push({ k: 'lane:commandApplied', payload: record.payload, tick: record.tick });
    } else if (record.kind === EVENT_KIND.SPAWN) {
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
  const pack = reply.pack;
  // Clocked turns collect lifecycle facts directly. Explicit ticks retain the full journal.
  const dead = pack?.leanFacts?.dead ?? new Set();
  for (let i = 0; !pack?.leanFacts && i < (pack?.count || 0); i++) {
    if (pack.kinds[i] === 1) dead.delete(pack.scalars[i * 18 + 2]);
    if (pack.kinds[i] === 2) dead.add(pack.scalars[i * 18 + 2]);
  }
  for (const info of reply.spawnInfos || []) {
    if (dead.has(info.entityId)) continue;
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
  if (pack?.leanFacts) {
    const v = pack.leanFacts.visual;
    return v ? v.ids.map((id, i) => [id, v.generations[i], v.visualRevisions[i], v.ticks[i], v.types[i]]) : [];
  }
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

async function startWorker(tag, { tap = false, internals = false } = {}) {
  const previousSelf = globalThis.self;
  const posts = [];
  // Rapier reads the worker's high-resolution clock during native stepping.
  globalThis.self = { performance, postMessage(message) { posts.push(message); } };
  const url = new URL(`${WORKER.href}?${tag}-${Date.now()}`);
  const taps = [];
  let hook = null;
  if (tap || internals) {
    // Capture the exact reply each lean turn fans out (the same projection legacy would post).
    hook = registerHooks({
      load(moduleUrl, context, next) {
        const loaded = next(moduleUrl, context);
        if (moduleUrl !== url.href) return loaded;
        let source = Buffer.from(loaded.source).toString();
        if (tap) {
          const anchor = 'publishLeanTurn(reply, replyDetail);';
          assert.ok(source.includes(anchor), 'the lean publish call site exists');
          source = source.replace(anchor, `globalThis.__sfLeanTap?.(structuredClone(reply)); ${anchor}`);
        }
        if (internals) {
          source += '\nexport const __test = { localClock, renderTableOwner: () => renderTableWriter, '
            + 'candidateOwner: () => renderTableCandidate, publishRenderRoster };\n';
        }
        return { ...loaded, source };
      },
    });
    if (tap) globalThis.__sfLeanTap = (reply) => taps.push(reply);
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
  let shutDown = false;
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
    async turn(commands = [], steps = 0, extra = {}) {
      const beforeTaps = taps.length;
      send({ kind: 'clockCommand', commandSequence: ++commandSequence, lifecycleGeneration: 0,
        timeScale: 0, commands, steps, ...extra });
      await waitFor(() => taps.length > beforeTaps || posts.some(message => message.kind === 'error'));
      const error = posts.find((message) => message.kind === 'error');
      assert.equal(error, undefined, error?.message);
      return taps.at(-1);
    },
    async shutdown() {
      if (shutDown) return;
      shutDown = true;
      send({ kind: 'shutdown', seq: `${tag}-bye` });
      await waitFor(() => posts.some((message) => message.seq === `${tag}-bye`));
      delete globalThis.__sfLeanTap;
      if (previousSelf === undefined) delete globalThis.self;
      else globalThis.self = previousSelf;
    },
  };
  return worker;
}

/** Stable table stamps: seqlock sequence, newest publish, epoch and overflow count (not completedSteps). */
function tableStamps(descriptor) {
  const header = new Int32Array(descriptor.buffer, 0, 16);
  return {
    seq: Atomics.load(header, 4),
    newest: Atomics.load(header, 5),
    epoch: Atomics.load(header, 6),
    overflowed: Atomics.load(header, 7),
  };
}

function latestSlot(descriptor) {
  const slot = createRenderTableReader(descriptor).latest().slot;
  return slot ? { publish: slot.publish, epoch: slot.epoch, tick: slot.tick,
    rowCount: slot.rowCount, membership: slot.membership } : null;
}

function assertRowsMatchJournal(slot, journal) {
  const active = journal.activePoseEntities();
  let checked = 0;
  for (let r = 0, o = 0; r < slot.rowCount; r++, o += RENDER_ROW_STRIDE) {
    const id = slot.rows[o + RENDER_ROW.ID];
    if (!active.has(id)) continue;
    assert.equal(slot.rows[o + RENDER_ROW.GENERATION], journal.getActiveGeneration(id),
      `entity ${id} table generation matches the journal`);
    checked++;
  }
  assert.ok(checked > 0, 'checked at least one live row');
  return checked;
}

const BOOT = [{ t: 'rpc', seq: 1, p: { id: 'lean-boot', op: 'newGameBoot', payload: { opts: { seed: 4242 }, newGamePlus: null } } }];
const FLIGHT = [{ t: 'mode', seq: 2, p: { mode: 'flight' } }];

async function runScript(worker) {
  await worker.turn(BOOT, 0);
  await worker.turn(FLIGHT, 0);
  for (let i = 0; i < 5; i++) await worker.turn([], 3);
}

// ---- pure seams --------------------------------------------------------------------------------

const SPAWN_A = {
  v: 2, entityId: 31, occupantGeneration: 4, type: 'ship', alive: true, team: 1, factionId: null,
  x: 1.5, y: 0, z: -2, vx: 0, vz: 0, rot: 0.5, radius: 12, callsign: 'Kite', isPlayer: false,
  dressingSourceIdentity: undefined, flags: { elite: true }, bodyMassT: Infinity,
  data: { history: { values: new Array(12) } },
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

function packFromRows(rows) {
  // Same row shape as syntheticPack: [kind, tick, id, generation, type, visualRevision].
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
  const spawnEntityIds = [...new Set(rows.filter(([kind]) => kind === 1).map(([, , id]) => id))];
  return { count: rows.length, scalars, kinds, typeIndex, typeTable, spawnEntityIds, start: 0, end: rows.length };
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

/** One turn's ring ends. 'spill' opens the sticky spill first, as a full ring does. */
function turnRing(mode) {
  const { producer, consumer } = createSimEventRing({ capacity: 1 << 16 });
  if (mode === 'spill') producer.writeBusEvent('fill', 0, { blob: 'x'.repeat(1 << 15) });
  return { producer, consumer };
}

function drainTurn(mode, producer, consumer) {
  if (mode !== 'spill') return drainRing(consumer);
  consumer.acceptSpill(producer.takeSpill());
  return drainRing(consumer).slice(1);
}

test('one lean turn carries every spawn, vitals row and event of the reply, in order and losslessly', () => {
  for (const mode of ['ring', 'spill']) {
    const { producer, consumer } = turnRing(mode);
    const reply = syntheticReply();
    // Events 0-1 were queued during the first step (tick 10), event 2 during the second (tick 11).
    const stamps = writeLeanTurnRecords(producer, reply, { boundaries: [2, 10, 3, 11], durableSequence: 9 });
    assert.equal(stamps.skippedSpawns, 1, 'a body born and retired in the same turn is not resurrected');
    const records = drainTurn(mode, producer, consumer);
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

test('lean birth offsets resolve from the synchronous pack: first-row, respawn, final retirement, refresh, visual-only and empty rebuilds (ring and spill)', () => {
  const INFO90 = { v: 2, entityId: 90, occupantGeneration: 7, type: 'ship', alive: true };
  const INFO91 = { v: 2, entityId: 91, occupantGeneration: 5, type: 'asteroid', alive: true };
  const INFO92 = { v: 2, entityId: 92, occupantGeneration: 4, type: 'ship', alive: true };
  const INFO60 = { v: 2, entityId: 60, occupantGeneration: 6, type: 'asteroid', alive: true };
  for (const mode of ['ring', 'spill']) {
    const run = (reply, durableSequence = 0) => {
      const { producer, consumer } = turnRing(mode);
      const scalarsBefore = reply.pack.scalars.slice();
      const kindsBefore = reply.pack.kinds.slice();
      const stamps = writeLeanTurnRecords(producer, reply, { boundaries: [], durableSequence });
      assert.deepStrictEqual(reply.pack.scalars, scalarsBefore, `${mode}: publish never modifies pack scalars`);
      assert.deepStrictEqual(reply.pack.kinds, kindsBefore, `${mode}: publish never modifies pack kinds`);
      const records = drainTurn(mode, producer, consumer);
      assert.equal(records.length, stamps.endSeq - stamps.firstSeq, `${mode}: every record arrives`);
      return { stamps, items: legacyItems(records) };
    };

    // First-row birth (scalar offset 0), repeated id 91 after retirement (last birth wins,
    // first-birth insertion order kept), and 92's final retirement (spawn skipped, roster kept).
    const respawn = run({
      tick: 5, lifecycleGeneration: 3, stateTick: 23, simTime: 0.4, admissionGeneration: 8,
      journalFullRebuild: true, journalRebuildGeneration: 11,
      pack: packFromRows([
        [1, 20, 90, 7, 'ship', 0],
        [1, 20, 91, 3, 'asteroid', 0], [2, 21, 91, 3, 'asteroid', 0], [1, 22, 91, 5, 'asteroid', 0],
        [1, 22, 92, 4, 'ship', 0], [2, 23, 92, 4, 'ship', 0],
      ]),
      spawnInfos: [INFO90, INFO91, INFO92], events: [],
    }, 4);
    assert.equal(respawn.stamps.skippedSpawns, 1, `${mode}: a final retirement skips its spawn info`);
    assert.deepStrictEqual(respawn.items.map((item) => item.k), [
      LEAN_RECORD.DURABLE, LEAN_RECORD.JOURNAL_REBUILD, LEAN_RECORD.RETIRED, 'spawn', 'spawn',
      LEAN_RECORD.DURABLE, LEAN_RECORD.DURABLE,
    ], `${mode}: respawn record order`);
    assert.deepStrictEqual(respawn.items[0].payload, { sequence: 4, phase: 'open' });
    assert.deepStrictEqual(respawn.items[1].payload, {
      lifecycleGeneration: 3, generation: 11, ids: [90, 91, 92], generations: [7, 5, 4],
    }, `${mode}: rebuild roster keeps first-birth order with last-birth generations, final retirement included`);
    assert.deepStrictEqual(respawn.items[2].payload, {
      lifecycleGeneration: 3, ids: [91, 92], generations: [3, 4], types: ['asteroid', 'ship'], ticks: [21, 23],
    }, `${mode}: retirements in journal order with type strings`);
    assert.deepStrictEqual(respawn.items[3].info, INFO90);
    assert.deepStrictEqual(respawn.items[3].envelope, { lg: 3, ag: 8, jg: 7 });
    assert.equal(respawn.items[3].tick, 20, `${mode}: a first-row birth (offset 0) stamps its own tick, not the end tick`);
    assert.deepStrictEqual(respawn.items[4].info, INFO91);
    assert.deepStrictEqual(respawn.items[4].envelope, { lg: 3, ag: 8, jg: 5 });
    assert.equal(respawn.items[4].tick, 22, `${mode}: a respawned id stamps its last birth tick`);
    assert.deepStrictEqual(respawn.items[5].payload, { sequence: 4, phase: 'pre' });
    assert.deepStrictEqual(respawn.items[6].payload, { sequence: 4, phase: 'post' });

    // Visual-only pack: no structural records, and the live player's refresh (no birth) is jg null.
    const visualOnlyReply = {
      tick: 6, lifecycleGeneration: 3, stateTick: 35, simTime: 0.5, admissionGeneration: 8,
      journalFullRebuild: false,
      pack: packFromRows([
        [4, 30, 55, 8, 'ship', 3], [4, 31, 56, 2, 'asteroid', 1], [3, 31, 55, 8, 'ship', 3],
      ]),
      spawnInfos: [SPAWN_REFRESH], events: [],
    };
    const visualOnly = run(visualOnlyReply);
    assert.equal(visualOnly.stamps.skippedSpawns, 0);
    assert.deepStrictEqual(visualOnly.items.map((item) => item.k), ['spawn', LEAN_RECORD.VISUAL],
      `${mode}: a visual-only turn carries no rebuild, retirement or birth records`);
    assert.deepStrictEqual(visualOnly.items[0].info, SPAWN_REFRESH);
    assert.deepStrictEqual(visualOnly.items[0].envelope, { lg: 3, ag: 8, jg: null },
      `${mode}: a refresh without a birth is jg null, never a new life`);
    assert.equal(visualOnly.items[0].tick, 35, `${mode}: a refresh stamps the end tick`);
    assert.deepStrictEqual(visualOnly.items[1].payload, {
      lifecycleGeneration: 3, ids: [55, 56], generations: [8, 2], visualRevisions: [3, 1],
      types: ['ship', 'asteroid'], ticks: [30, 31],
    }, `${mode}: visual revisions and order preserved`);
    assert.deepStrictEqual(ringVisuals(visualOnly.items), packVisuals(visualOnlyReply),
      `${mode}: every VISUAL row of the pack is on the ring`);

    // Empty rebuild (count-zero pack): the roster is empty and a refresh is still not a birth.
    const empty = run({
      tick: 7, lifecycleGeneration: 3, stateTick: 40, simTime: 0.6, admissionGeneration: 8,
      journalFullRebuild: true, journalRebuildGeneration: 12,
      pack: packFromRows([]),
      spawnInfos: [SPAWN_REFRESH], events: [],
    });
    assert.equal(empty.stamps.skippedSpawns, 0);
    assert.deepStrictEqual(empty.items.map((item) => item.k), [LEAN_RECORD.JOURNAL_REBUILD, 'spawn'],
      `${mode}: an empty rebuild carries no retirements or visuals`);
    assert.deepStrictEqual(empty.items[0].payload, {
      lifecycleGeneration: 3, generation: 12, ids: [], generations: [],
    });
    assert.deepStrictEqual(empty.items[1].envelope, { lg: 3, ag: 8, jg: null });
    assert.equal(empty.items[1].tick, 40);

    // Destroy-only pack: births stay empty (the rebuild roster is empty) while the retirement
    // still lands and its spawn info is skipped by the independent last-structural check.
    const destroyOnly = run({
      tick: 8, lifecycleGeneration: 3, stateTick: 42, simTime: 0.7, admissionGeneration: 8,
      journalFullRebuild: true, journalRebuildGeneration: 13,
      pack: packFromRows([[2, 41, 60, 6, 'asteroid', 0]]),
      spawnInfos: [INFO60], events: [],
    });
    assert.equal(destroyOnly.stamps.skippedSpawns, 1, `${mode}: destroy-only final retirement skips its spawn`);
    assert.deepStrictEqual(destroyOnly.items.map((item) => item.k), [LEAN_RECORD.JOURNAL_REBUILD, LEAN_RECORD.RETIRED],
      `${mode}: a destroy-only turn carries no spawns or visuals`);
    assert.deepStrictEqual(destroyOnly.items[0].payload, {
      lifecycleGeneration: 3, generation: 13, ids: [], generations: [],
    }, `${mode}: no birth in the pack means an empty rebuild roster`);
    assert.deepStrictEqual(destroyOnly.items[1].payload, {
      lifecycleGeneration: 3, ids: [60], generations: [6], types: ['asteroid'], ticks: [41],
    });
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

test('leanPayload preserves sparse slots separately from explicit undefined and null', () => {
  const sparse = new Array(12);
  sparse[1] = undefined;
  sparse[2] = null;
  sparse[5] = [42, , NaN];
  for (const value of [sparse, { data: { history: { values: sparse } } }]) {
    const encoded = leanPayload(value);
    const { payload } = restoreLeanPayload(JSON.parse(JSON.stringify(encoded)));
    assert.deepStrictEqual(payload, value);
  }
});

test('leanPayload reads a plain getter once and keeps exact U+001F $nf paths through JSON', () => {
  let reads = 0;
  const vector = { x: 3, z: 4 };
  const payload = {
    get vector() { reads++; return vector; },
    arr: [Infinity, { deep: -Infinity }],
    obj: { nan: NaN, nested: { nothing: undefined } },
    finite: { label: 'ok', nested: { value: 2 } },
  };
  const encoded = leanPayload(payload, { m: 'flight' });
  assert.equal(reads, 1, 'the own enumerable getter is read once');
  assert.deepStrictEqual(Object.keys(encoded.$nf), [
    'arr\u001f0',
    'arr\u001f1\u001fdeep',
    'obj\u001fnan',
    'obj\u001fnested\u001fnothing',
  ]);
  assert.deepStrictEqual(Object.values(encoded.$nf), ['Infinity', '-Infinity', 'NaN', 'undefined']);
  assert.equal(Object.hasOwn(leanPayload({ finite: { nested: { value: 2 } } }), '$nf'), false,
    'a finite nested object has no $nf');
  const restored = restoreLeanPayload(JSON.parse(JSON.stringify(encoded)));
  assert.deepStrictEqual(restored, {
    payload: {
      vector,
      arr: [Infinity, { deep: -Infinity }],
      obj: { nan: NaN, nested: { nothing: undefined } },
      finite: { label: 'ok', nested: { value: 2 } },
    },
    envelope: { m: 'flight' },
  });
});

test('each durable key applies at exactly one marker, in the legacy apply order', () => {
  const phased = [...LEAN_DURABLE_OPEN_KEYS, ...LEAN_DURABLE_PRE_KEYS, ...LEAN_DURABLE_POST_KEYS];
  assert.equal(new Set(phased).size, phased.length, 'no key applies twice');
  // The message envelope scalars are not phase items.
  const envelope = new Set(['lifecycleGeneration', 'tick', 'stateTick', 'simTime', 'clockAccumulator']);
  const durable = Object.keys(LEAN_REPLY_CARRIERS).filter((key) => LEAN_REPLY_CARRIERS[key] === 'durable' && !envelope.has(key));
  assert.deepStrictEqual(durable.filter((key) => !phased.includes(key)), [], 'every durable key has a marker');
  // simLaneMain applyTickReply: input publishes, before the journal and spawns;
  // aux, domains and time effects after vitals and before events; acks after events.
  assert.deepStrictEqual([...LEAN_DURABLE_OPEN_KEYS], ['inputPublishes', 'inputPublishCount']);
  assert.deepStrictEqual(LEAN_DURABLE_PRE_KEYS.slice(0, 4), ['auxUpserts', 'auxRemovals', 'domainUpdates', 'timeEffectsSnapshot']);
  for (const key of ['rpcAcks', 'spawnAcks', 'commandAcks', 'commandSequence']) assert.ok(LEAN_DURABLE_POST_KEYS.includes(key), key);
});

test('the durable message carries lists in order, posts the watermark and time effects only on change', () => {
  const memory = {};
  const base = { lifecycleGeneration: 1, tick: 4, stateTick: 40, simTime: 0.6, commandSequence: 3, timeEffectsSnapshot: { generation: 1, revision: 1, requests: {} } };
  const first = buildLeanDurable({ ...base, inputPublishes: [{ key: 'a' }, { key: 'b' }], rpcAcks: [{ id: 'r' }] }, { memory });
  assert.equal(first.kind, LEAN_DURABLE_KIND);
  assert.deepStrictEqual(first.inputPublishes, [{ key: 'a' }, { key: 'b' }]);
  assert.deepStrictEqual(first.rpcAcks, [{ id: 'r' }]);
  assert.deepStrictEqual(first.timeEffectsSnapshot, base.timeEffectsSnapshot);
  assert.equal(first.commandSequence, 3);
  assert.equal(buildLeanDurable({ ...base, inputPublishes: [], domainUpdates: [] }, { memory }), null,
    'nothing new: no message');
  const watermark = buildLeanDurable({ ...base, commandSequence: 4 }, { memory });
  assert.equal(watermark, null, 'a hand-only turn has no marker triplet or durable payload');
  assert.equal(memory.commandAck, 4);
  const effects = buildLeanDurable({ ...base, commandSequence: 4, timeEffectsSnapshot: { generation: 1, revision: 2, requests: { a: 1 } } }, { memory });
  assert.deepStrictEqual(effects.timeEffectsSnapshot, { generation: 1, revision: 2, requests: { a: 1 } });
  const detail = buildLeanDurable({ ...base, commandSequence: 4, workMs: 2, stepsExecuted: 1, clockDiagnostics: { steps: 9 },
    timeEffectsSnapshot: { generation: 1, revision: 2, requests: { a: 1 } } }, { memory, detail: true });
  assert.deepStrictEqual(detail.clockDiagnostics, { steps: 9 });
  assert.equal(detail.work.workMs, 2);
  // revision is the content key: same generation and revision with different requests is not resent.
  const mem2 = {};
  const snap = (revision, requests) => ({ ...base, commandSequence: 3, timeEffectsSnapshot: revision === undefined ? { generation: 1, requests } : { generation: 1, revision, requests } });
  const realStringify = JSON.stringify;
  let sawSnapshot = 0;
  JSON.stringify = function (v, ...rest) { if (v && v.generation === 1 && 'requests' in v) sawSnapshot++; return realStringify.call(this, v, ...rest); };
  try {
    assert.ok(buildLeanDurable(snap(5, {}), { memory: mem2 }).timeEffectsSnapshot);
    assert.equal(buildLeanDurable(snap(5, { z: 1 }), { memory: mem2 }), null, 'same revision, different requests: not resent');
    assert.ok(buildLeanDurable(snap(6, { z: 1 }), { memory: mem2 }).timeEffectsSnapshot, 'bumped revision is resent');
    assert.ok(buildLeanDurable(snap(undefined, {}), { memory: mem2 }).timeEffectsSnapshot, 'no revision: sent');
    assert.ok(buildLeanDurable(snap(undefined, {}), { memory: mem2 }).timeEffectsSnapshot, 'no revision: sent every turn');
    assert.ok(buildLeanDurable({ ...snap(1, {}), timeEffectsSnapshot: null }, { memory: mem2 }) !== null, 'null sent once');
    assert.equal(buildLeanDurable({ ...snap(1, {}), timeEffectsSnapshot: null }, { memory: mem2 }), null, 'null not repeated');
  } finally { JSON.stringify = realStringify; }
  assert.equal(sawSnapshot, 0, 'the snapshot is never serialised to detect change');
});

test('a command watermark stays behind events across ring spill and before rich durable replies', () => {
  const ring = createSimEventRingBuffer({ capacity: 1024, shared: true });
  const producer = new SimEventRingProducer(ring);
  const consumer = new SimEventRingConsumer(ring);
  const publisher = createLeanTurnPublisher(producer);
  const base = { lifecycleGeneration: 8, tick: 10, stateTick: 50, simTime: 0.8, commandSequence: 40 };
  const events = Array.from({ length: 8 }, (_, id) => ({ t: 'flight:hit', p: { id, bytes: 'a'.repeat(124) } }));
  const turn = publisher.publish({ ...base, inputPublishCount: 2, events }, false);
  assert.equal(turn.sequence, 0);
  assert.ok(turn.spill.count > 1, 'a full ring spills events and the watermark together');
  const domainUpdates = [{ segs: ['gear'], value: new Map([['ids', new Set([1n])], ['flags', new Uint8Array([4])]]) }];
  const rpcAcks = [{ id: 'dock', ok: false, code: 'BUSY', reason: 'Port is busy' }];
  const rich = publisher.publish({ ...base, commandSequence: 41, domainUpdates, rpcAcks, inputPublishCount: 3 }, false);
  assert.equal(rich.sequence, 1);
  assert.equal(rich.commandSequence, 41);
  assert.equal(rich.inputPublishCount, 5);
  const received = structuredClone(rich, { transfer: rich.spill ? [rich.spill.bytes] : [] });
  assert.deepEqual(received.domainUpdates, domainUpdates);
  assert.deepEqual(received.rpcAcks, rpcAcks);
  const early = drainRing(consumer);
  assert.equal(early.length, events.length + 1 - turn.spill.count, 'later markers wait for the missing spill');
  assert.ok(early.length > 0, 'first events fit');
  consumer.acceptSpill(structuredClone(turn.spill, { transfer: [turn.spill.bytes] }));
  if (received.spill) consumer.acceptSpill(received.spill);
  const records = early.concat(drainRing(consumer));
  assert.deepEqual(records.slice(0, events.length).map(r => r.payload.id), events.map(ev => ev.p.id));
  assert.equal(records[events.length].kind, EVENT_KIND.COMMAND_APPLIED);
  assert.deepEqual(records[events.length].payload, { sequence: 40, lifecycleGeneration: 8, tick: 50 });
  assert.deepEqual(records.slice(events.length + 1).map(r => r.payload.phase), ['open', 'pre', 'post']);
  assert.equal(publisher.publish({ ...base, commandSequence: 41 }, false), null);
  assert.deepEqual(drainRing(consumer), []);
});

// ---- the real worker ---------------------------------------------------------------------------

test('new-game boot rebuilds the journal once and publishes rows with the post-rebuild generation', { timeout: 120000 }, async () => {
  const table = createRenderTable({ capacity: 1024, shared: true });
  const ring = createSimEventRingBuffer({ capacity: 1 << 22, shared: true });
  const worker = await startWorker('boot-rebuild', { tap: true });
  try {
    await worker.init({ renderTable: table, eventRing: ring, combatDrawTransport: true });
    const host = worker.module.currentWorkerHost();
    assert.ok(host.liveStep, 'the live flight step owns the production table publication');
    const initialStamps = tableStamps(table);
    assert.deepStrictEqual(initialStamps, { seq: 0, newest: 0, epoch: 1, overflowed: 0 });
    // Main forwards game:new before its newGameBoot RPC; both belong to one boot.
    const prelude = await worker.turn([{ t: 'bus', seq: 0, p: { emit: 'game:new', payload: { seed: 4242 } } }], 0);
    assert.equal(prelude.journalFullRebuild, false);
    assert.equal(prelude.journalValid, false);
    assert.equal(prelude.journalStart, prelude.journalEnd);
    assert.equal(prelude.pack?.count ?? 0, 0, 'the held prelude ships an empty range');
    assert.equal(prelude.clockDiagnostics.lean.table.writes, 0, 'the held prelude writes no table slot');
    assert.deepStrictEqual(tableStamps(table), initialStamps, 'the held prelude advances no table sequence');
    assert.equal(createRenderTableReader(table).latest().slot, null,
      'the held prelude writes no old-world table rows');
    await worker.turn(BOOT, 0);
    const bootReply = worker.taps.at(-1);
    assert.equal(bootReply.journalFullRebuild, true, 'the boot rebuild is reported');
    const afterBoot = host.journalRebuildCount;
    assert.equal(afterBoot, 1, 'the prelude game:new coalesces into the boot rebuild');
    const bootSlot = createRenderTableReader(table).latest().slot;
    assert.ok(bootSlot && bootSlot.rowCount > 50, 'the boot rebuild publishes the new roster');
    assert.ok(assertRowsMatchJournal(bootSlot, host.journal) > 50, 'boot rows carry the rebuilt generations');
    await worker.turn(FLIGHT, 0);
    const flightReply = worker.taps.at(-1);
    assert.equal(flightReply.journalFullRebuild, false, 'game:started does not repeat the boot rebuild');
    assert.equal(host.gameStartedEmits, 1, 'the flight transition emitted game:started once');
    assert.equal(host.journalRebuildCount, afterBoot, 'the flight transition adds no rebuild');
    assert.equal(host.rebuildReasons['game-started'], undefined, 'the boot supplies the only new-game rebuild');
    assert.equal(worker.taps.filter((reply) => reply.journalFullRebuild).length, 1, 'one full rebuild for the boot');

    // The first stepped turn may materialize its scenario in the same turn; rows must carry the
    // generation of the journal after that turn's rebuild, never the pre-rebuild generation.
    await worker.turn([], 1);
    const journal = host.journal;
    const active = journal.activePoseEntities();
    const slot = createRenderTableReader(table).latest().slot;
    assert.ok(slot && slot.rowCount > 50, 'the stepped turn published the rendered roster');
    let checked = 0;
    for (let r = 0, o = 0; r < slot.rowCount; r++, o += RENDER_ROW_STRIDE) {
      const id = slot.rows[o + RENDER_ROW.ID];
      if (!active.has(id)) continue;
      assert.equal(slot.rows[o + RENDER_ROW.GENERATION], journal.getActiveGeneration(id),
        `entity ${id} table generation matches the post-rebuild journal`);
      checked++;
    }
    assert.ok(checked > 50, `rows carried the post-rebuild generation (${checked})`);

    // New Game from active flight can batch the forwarded game:new with a gameplay step. The
    // prelude still waits for newGameBoot instead of rebuilding the old roster first.
    const beforeSecondBoot = host.journalRebuildCount;
    const preludeReader = createRenderTableReader(table);
    const preludeSlot = preludeReader.latest().slot;
    const heldStamps = tableStamps(table);
    const heldStats = { ...worker.taps.at(-1).clockDiagnostics.lean.table };
    const heldWriteSequence = host.journal.getWriteSequence();
    const steppedPrelude = await worker.turn([{ t: 'bus', seq: 3, p: { emit: 'game:new', payload: { seed: 4243 } } }], 1);
    assert.equal(steppedPrelude.stepsExecuted, 1, 'the held prelude still steps the old world');
    assert.equal(steppedPrelude.journalValid, false);
    assert.equal(steppedPrelude.journalFullRebuild, false);
    assert.equal(steppedPrelude.journalStart, steppedPrelude.journalEnd);
    assert.equal(steppedPrelude.pack?.count ?? 0, 0, 'the stepped prelude ships an empty range');
    assert.equal(preludeReader.latest().slot?.publish, preludeSlot.publish,
      'the held prelude leaves the prior table picture intact');
    assert.equal(preludeReader.latest().slot?.tick, preludeSlot.tick);
    assert.deepStrictEqual(tableStamps(table), heldStamps, 'the held prelude advances no table sequence');
    for (const key of ['writes', 'published', 'rows', 'membership', 'overflowHeld']) {
      assert.equal(steppedPrelude.clockDiagnostics.lean.table[key], heldStats[key],
        `the held prelude keeps ${key}`);
    }
    assert.equal(host.journalRebuildCount, beforeSecondBoot, 'the stepped prelude does not rebuild the old roster');
    assert.equal(host.journal.getWriteSequence(), heldWriteSequence, 'the held prelude appends no journal records');
    assert.equal(host.journal.needsRebuild(), true, 'the prelude rebuild waits for the boot');
    await worker.turn(BOOT, 0);
    const secondBoot = worker.taps.at(-1);
    assert.equal(secondBoot.journalFullRebuild, true, 'the second boot rebuilds the new roster');
    assert.equal(host.journalRebuildCount, beforeSecondBoot + 1, 'one boot rebuild after a stepped prelude');
    const bootAfterHoldStamps = tableStamps(table);
    assert.equal(bootAfterHoldStamps.seq, heldStamps.seq + 2, 'the boot publishes one new table sequence');
    const bootAfterHoldSlot = createRenderTableReader(table).latest().slot;
    assert.ok(bootAfterHoldSlot && bootAfterHoldSlot.rowCount > 50, 'the boot publishes the new roster');
    assert.ok(assertRowsMatchJournal(bootAfterHoldSlot, host.journal) > 50,
      'the boot replaces the held old-world picture with rebuilt rows');
    await worker.turn(FLIGHT, 0);
    assert.equal(host.journalRebuildCount, beforeSecondBoot + 1, 'game:started still adds no rebuild');
    await worker.turn([], 1);
    const secondJournal = host.journal;
    const secondActive = secondJournal.activePoseEntities();
    const secondSlot = createRenderTableReader(table).latest().slot;
    let secondChecked = 0;
    for (let r = 0, o = 0; r < secondSlot.rowCount; r++, o += RENDER_ROW_STRIDE) {
      const id = secondSlot.rows[o + RENDER_ROW.ID];
      if (!secondActive.has(id)) continue;
      assert.equal(secondSlot.rows[o + RENDER_ROW.GENERATION], secondJournal.getActiveGeneration(id),
        `entity ${id} second-boot row generation matches its journal`);
      secondChecked++;
    }
    assert.ok(secondChecked > 50, `second boot rows carried the post-rebuild generation (${secondChecked})`);
  } finally {
    await worker.shutdown();
  }
});

test('a non-flight step holds a pending rebuild before touching the table and recovers once with the rebuilt range', { timeout: 120000 }, async () => {
  const table = createRenderTable({ capacity: 1024, shared: true });
  const ring = createSimEventRingBuffer({ capacity: 1 << 22, shared: true });
  const worker = await startWorker('pending-step', { tap: true, internals: true });
  try {
    await worker.init({ renderTable: table, eventRing: ring });
    const host = worker.module.currentWorkerHost();
    assert.equal(host.liveStep, null, 'the non-flight step caller publishes its own roster');
    await worker.turn(BOOT, 0);
    await worker.turn(FLIGHT, 0);
    const first = await worker.turn([], 1);
    const journal = host.journal;
    const rebuild = journal.rebuildFrom;
    const before = {
      stamps: tableStamps(table),
      slot: latestSlot(table),
      stats: first.clockDiagnostics.lean.table,
      writeSequence: journal.getWriteSequence(),
      rebuilds: host.journalRebuildCount,
    };
    assert.ok(before.slot && before.slot.rowCount > 50, 'the stepped turn published the roster');
    assert.equal(before.slot.tick, host.state.tick);
    journal.requestRebuild('non-flight-pending');
    journal.rebuildFrom = () => rebuild(null, 0);
    const held = await worker.turn([], 1);
    assert.equal(held.stepsExecuted, 1);
    assert.equal(held.journalValid, false);
    assert.equal(held.journalFullRebuild, false);
    assert.equal(held.journalStart, held.journalEnd);
    assert.equal(held.pack?.count ?? 0, 0, 'the held turn ships no stale range');
    assert.deepStrictEqual(tableStamps(table), before.stamps, 'no new table sequence while held');
    assert.deepStrictEqual(latestSlot(table), before.slot, 'readers keep the prior usable picture');
    const heldStats = held.clockDiagnostics.lean.table;
    for (const key of ['writes', 'published', 'rows', 'membership', 'overflowHeld', 'maxRows']) {
      assert.equal(heldStats[key], before.stats[key], `${key} unchanged while held`);
    }
    assert.equal(journal.needsRebuild(), true);
    assert.equal(journal.getWriteSequence(), before.writeSequence, 'the held step appends no journal records');
    assert.equal(host.journalRebuildCount, before.rebuilds);
    journal.rebuildFrom = rebuild;
    const recovered = await worker.turn([], 1);
    assert.equal(recovered.stepsExecuted, 1);
    assert.equal(recovered.journalFullRebuild, true);
    assert.equal(recovered.journalValid, true);
    assert.equal(journal.needsRebuild(), false);
    assert.equal(host.journalRebuildCount, before.rebuilds + 1);
    assert.equal(recovered.journalStart, journal.getLastRebuildStart());
    assert.equal(recovered.journalEnd, journal.getWriteSequence());
    assert.ok(recovered.journalStart < recovered.journalEnd);
    assert.equal(recovered.pack?.start, recovered.journalStart);
    assert.equal(recovered.pack?.end, recovered.journalEnd);
    const afterStats = recovered.clockDiagnostics.lean.table;
    assert.equal(afterStats.writes, before.stats.writes + 1, 'recovery writes the table once');
    assert.equal(afterStats.published, before.stats.published + 1, 'exactly one usable publication');
    const afterStamps = tableStamps(table);
    assert.equal(afterStamps.seq, before.stamps.seq + 2, 'one seqlock publication');
    assert.equal(afterStamps.epoch, before.stamps.epoch, 'recovery keeps the table epoch');
    assert.notEqual(afterStamps.newest, before.stamps.newest);
    const slot = createRenderTableReader(table).latest().slot;
    assert.ok(slot && slot.rowCount > 50);
    assert.equal(slot.tick, host.state.tick, 'the recovered picture is the current tick');
    assert.ok(assertRowsMatchJournal(slot, journal) > 50);
  } finally { await worker.shutdown(); }
});

test('a zero-step detail turn rejects a pending roster before any table write and publishes once after recovery', { timeout: 120000 }, async () => {
  const table = createRenderTable({ capacity: 1024, shared: true });
  const ring = createSimEventRingBuffer({ capacity: 1 << 22, shared: true });
  const worker = await startWorker('zero-step-detail', { tap: true });
  try {
    await worker.init({ renderTable: table, eventRing: ring, combatDrawTransport: true });
    const host = worker.module.currentWorkerHost();
    assert.ok(host.tableVitals, 'the detail turn owns the table gauges');
    await worker.turn(BOOT, 0);
    await worker.turn(FLIGHT, 0);
    const first = await worker.turn([], 1);
    const journal = host.journal;
    const rebuild = journal.rebuildFrom;
    const before = {
      stamps: tableStamps(table),
      slot: latestSlot(table),
      stats: first.clockDiagnostics.lean.table,
      tick: host.state.tick,
      writeSequence: journal.getWriteSequence(),
      rebuilds: host.journalRebuildCount,
    };
    assert.ok(before.slot && before.slot.rowCount > 50);
    const spawn = [{ t: 'spawn', seq: 40, p: { token: 'repair-finish', spec: { type: 'asteroid', pos: { x: 24, z: 12 } } } }];
    const retrySpawn = [{ t: 'spawn', seq: 41, p: { token: 'repair-finish-retry', spec: { type: 'asteroid', pos: { x: -28, z: 16 } } } }];
    journal.requestRebuild('zero-step-pending');
    journal.rebuildFrom = () => rebuild(null, 0);
    const held = await worker.turn(spawn, 0);
    const ack = held.spawnAcks?.find((row) => row.token === 'repair-finish');
    assert.ok(ack?.ok && Number.isSafeInteger(ack.id), 'the zero-step repair spawn applied');
    assert.equal(held.stepsExecuted, 0, 'the repair turn runs no physics step');
    assert.equal(host.state.entities.has(ack.id), true);
    assert.equal(held.journalValid, false);
    assert.equal(held.journalFullRebuild, false);
    assert.equal(held.journalStart, held.journalEnd);
    assert.equal(held.pack?.count ?? 0, 0);
    assert.deepStrictEqual(tableStamps(table), before.stamps, 'no zero-step table sequence while held');
    assert.deepStrictEqual(latestSlot(table), before.slot, 'the prior picture is untouched');
    const heldStats = held.clockDiagnostics.lean.table;
    for (const key of ['writes', 'published', 'rows', 'membership', 'overflowHeld']) {
      assert.equal(heldStats[key], before.stats[key], `${key} unchanged while held`);
    }
    assert.equal(host.state.tick, before.tick);
    assert.equal(journal.getWriteSequence(), before.writeSequence, 'the held repair writes no journal rows');
    assert.equal(journal.needsRebuild(), true);
    assert.equal(host.journalRebuildCount, before.rebuilds);
    journal.rebuildFrom = rebuild;
    const recovered = await worker.turn(retrySpawn, 0);
    const retryAck = recovered.spawnAcks?.find((row) => row.token === 'repair-finish-retry');
    assert.ok(retryAck?.ok && Number.isSafeInteger(retryAck.id), 'the recovered detail turn applied its spawn');
    assert.equal(recovered.stepsExecuted, 0);
    assert.equal(recovered.journalFullRebuild, true);
    assert.equal(recovered.journalValid, true);
    assert.equal(journal.needsRebuild(), false);
    assert.equal(host.journalRebuildCount, before.rebuilds + 1);
    assert.equal(recovered.journalStart, journal.getLastRebuildStart());
    assert.equal(recovered.journalEnd, journal.getWriteSequence());
    assert.ok(recovered.journalStart < recovered.journalEnd);
    assert.equal(recovered.pack?.start, recovered.journalStart);
    assert.equal(recovered.pack?.end, recovered.journalEnd);
    const afterStats = recovered.clockDiagnostics.lean.table;
    assert.equal(afterStats.writes, before.stats.writes + 1, 'the recovered detail turn writes one slot');
    assert.equal(afterStats.published, before.stats.published + 1, 'and makes exactly one usable publication');
    const afterStamps = tableStamps(table);
    assert.equal(afterStamps.seq, before.stamps.seq + 2);
    assert.equal(afterStamps.epoch, before.stamps.epoch);
    const slot = createRenderTableReader(table).latest().slot;
    assert.ok(slot && slot.rowCount > before.slot.rowCount, 'the rebuilt roster includes the repaired bodies');
    assert.equal(slot.tick, host.state.tick);
    assert.ok(assertRowsMatchJournal(slot, journal) > 50);
    for (const id of [ack.id, retryAck.id]) {
      let found = false;
      for (let r = 0, o = 0; r < slot.rowCount; r++, o += RENDER_ROW_STRIDE) {
        if (slot.rows[o + RENDER_ROW.ID] !== id) continue;
        assert.equal(slot.rows[o + RENDER_ROW.GENERATION], journal.getActiveGeneration(id));
        found = true;
      }
      assert.equal(found, true, `the repaired body ${id} is in the published roster`);
    }
  } finally { await worker.shutdown(); }
});

test('a table being enlarged is waited for, but a writer that fails behind it still ends the lane', { timeout: 120000 }, async () => {
  const active = createRenderTable({ capacity: 8, shared: true });
  const ring = createSimEventRingBuffer({ capacity: 1 << 22, shared: true });
  const worker = await startWorker('candidate-dead', { tap: true, internals: true });
  try {
    await worker.init({ renderTable: active, eventRing: ring, combatDrawTransport: true });
    const host = worker.module.currentWorkerHost();
    await worker.turn(BOOT, 0);
    await worker.turn(FLIGHT, 0);
    for (let i = 0; i < 17; i++) await worker.turn([], 4);
    assert.equal(host.authorityFault, null, 'over a second without room, while the larger table is on its way');
    const request = worker.posts.find((message) => message.kind === 'renderTableExpansionRequest');
    worker.send({ kind: 'renderTableExpansionReady', generation: request.generation,
      incarnation: request.incarnation, attemptId: request.attemptId,
      descriptor: createRenderTable({ capacity: Math.max(request.needed.rows + 8, 256), shared: true }) });
    await worker.turn([], 1);
    worker.module.__test.candidateOwner().writer.writeTick = (...args) => {
      args[7].error = new Error('beam rows unreadable');
      return 0;
    };
    await assert.rejects(async () => { for (let i = 0; i < 17; i++) await worker.turn([], 4); },
      /beam rows unreadable/);
    assert.match(host.authorityFault.message, /No picture reached the page for 60 steps/);
  } finally { await worker.shutdown().catch(() => {}); }
});

test('a pending rebuild leaves the active and expansion candidate tables untouched, then recovery publishes once to the candidate', { timeout: 120000 }, async () => {
  const active = createRenderTable({ capacity: 8, shared: true });
  const ring = createSimEventRingBuffer({ capacity: 1 << 22, shared: true });
  const worker = await startWorker('candidate-hold', { tap: true, internals: true });
  try {
    await worker.init({ renderTable: active, eventRing: ring, combatDrawTransport: true });
    const host = worker.module.currentWorkerHost();
    await worker.turn(BOOT, 0);
    const request = worker.posts.find((message) => message.kind === 'renderTableExpansionRequest');
    assert.ok(request, 'the small active table requested a larger candidate');
    const candidate = createRenderTable({ capacity: Math.max(request.needed.rows + 8, 256), shared: true });
    worker.send({ kind: 'renderTableExpansionReady', generation: request.generation,
      incarnation: request.incarnation, attemptId: request.attemptId, descriptor: candidate });
    await worker.turn(FLIGHT, 0);
    const first = await worker.turn([], 1);
    assert.ok(first.clockDiagnostics.lean.renderExpansion.candidateGeneration > 0, 'a candidate owns the next writes');
    assert.equal(first.clockDiagnostics.lean.renderExpansion.activations, 0, 'the candidate is not activated yet');
    assert.ok(worker.posts.some((message) => message.kind === 'renderTableExpansionCandidate'),
      'the fitted candidate acknowledged its first picture');
    const journal = host.journal;
    const rebuild = journal.rebuildFrom;
    const activeOwner = worker.module.__test.renderTableOwner();
    const candidateWriter = worker.module.__test.candidateOwner()?.writer;
    assert.ok(activeOwner && candidateWriter && activeOwner !== candidateWriter);
    assert.equal(latestSlot(active), null, 'the overflowing active writer never published a partial roster');
    assert.ok(latestSlot(candidate), 'the fitted candidate published');
    const before = {
      activeStamps: tableStamps(active), activeSlot: latestSlot(active), activeStats: activeOwner.getStats(),
      candidateStamps: tableStamps(candidate), candidateSlot: latestSlot(candidate),
      candidateStats: candidateWriter.getStats(),
      expansion: first.clockDiagnostics.lean.renderExpansion,
      tableWriteFailures: first.clockDiagnostics.lean.tableWriteFailures,
      posts: worker.posts.length,
      diagnostics: host.liveStep.diagnostics(),
    };
    journal.requestRebuild('candidate-pending');
    journal.rebuildFrom = () => rebuild(null, 0);
    const held = await worker.turn([], 1);
    assert.equal(held.stepsExecuted, 1);
    assert.equal(held.journalValid, false);
    assert.equal(held.journalFullRebuild, false);
    assert.equal(held.journalStart, held.journalEnd);
    assert.equal(held.pack?.count ?? 0, 0);
    assert.deepStrictEqual(tableStamps(active), before.activeStamps, 'the active table keeps its sequence');
    assert.deepStrictEqual(latestSlot(active), before.activeSlot, 'the active picture is untouched');
    assert.deepStrictEqual(activeOwner.getStats(), before.activeStats, 'the active writer advances nothing');
    assert.deepStrictEqual(tableStamps(candidate), before.candidateStamps, 'the candidate table keeps its sequence');
    assert.deepStrictEqual(latestSlot(candidate), before.candidateSlot, 'the candidate picture is untouched');
    assert.deepStrictEqual(candidateWriter.getStats(), before.candidateStats, 'the candidate writer advances nothing');
    assert.deepStrictEqual(held.clockDiagnostics.lean.renderExpansion, before.expansion, 'no expansion state moved');
    assert.equal(held.clockDiagnostics.lean.tableWriteFailures, before.tableWriteFailures);
    assert.deepStrictEqual(worker.posts.slice(before.posts)
      .filter((message) => message.kind?.startsWith('renderTableExpansion')), []);
    const heldDiag = host.liveStep.diagnostics();
    assert.equal(heldDiag.publication, before.diagnostics.publication);
    assert.equal(heldDiag.publicationFailures, before.diagnostics.publicationFailures);
    assert.equal(heldDiag.gameplay, before.diagnostics.gameplay + 1);
    journal.rebuildFrom = rebuild;
    const recovered = await worker.turn([], 0);
    assert.equal(recovered.journalFullRebuild, true);
    assert.equal(recovered.journalValid, true);
    assert.equal(recovered.journalStart, journal.getLastRebuildStart());
    assert.equal(recovered.journalEnd, journal.getWriteSequence());
    assert.ok(recovered.journalStart < recovered.journalEnd);
    assert.deepStrictEqual(tableStamps(active), before.activeStamps, 'recovery leaves the active writer alone');
    assert.deepStrictEqual(activeOwner.getStats(), before.activeStats, 'recovery writes no active slot');
    const afterCandidate = candidateWriter.getStats();
    assert.equal(afterCandidate.writes, before.candidateStats.writes + 1, 'recovery writes the candidate once');
    assert.equal(afterCandidate.published, before.candidateStats.published + 1, 'exactly one usable publication');
    const afterStamps = tableStamps(candidate);
    assert.equal(afterStamps.seq, before.candidateStamps.seq + 2);
    assert.equal(afterStamps.newest, before.candidateStamps.newest + 1);
    assert.equal(afterStamps.epoch, before.candidateStamps.epoch);
    const slot = createRenderTableReader(candidate).latest().slot;
    assert.ok(slot && slot.rowCount > 50);
    assert.equal(slot.tick, host.state.tick);
    assert.ok(assertRowsMatchJournal(slot, journal) > 50);
    const recoveredDiag = host.liveStep.diagnostics();
    assert.equal(recoveredDiag.publication, before.diagnostics.publication + 1);
    assert.equal(recoveredDiag.publicationFailures, before.diagnostics.publicationFailures);
    assert.deepStrictEqual(worker.posts.slice(before.posts)
      .filter((message) => message.kind?.startsWith('renderTableExpansion')), []);
  } finally { await worker.shutdown(); }
});

test('a sealed Continue restore publishes while a late rebuild stays pending, and recovery keeps the sealed picture', { timeout: 120000 }, async () => {
  const table = createRenderTable({ capacity: 1024, shared: true });
  const ring = createSimEventRingBuffer({ capacity: 1 << 22, shared: true });
  const worker = await startWorker('sealed-restore', { tap: true });
  try {
    await worker.init({ renderTable: table, eventRing: ring, combatDrawTransport: true, bridgeAll: true,
      attemptId: 'restore-attempt', incarnation: 3 });
    const host = worker.module.currentWorkerHost();
    await worker.turn(BOOT, 0);
    await worker.turn(FLIGHT, 0);
    const first = await worker.turn([], 1);
    const journal = host.journal;
    const realRebuild = journal.rebuildFrom;
    const world = host.state.world;
    const originalSector = world.currentSectorId;
    const sectorDescriptor = Object.getOwnPropertyDescriptor(world, 'currentSectorId');
    const before = {
      stamps: tableStamps(table), slot: latestSlot(table), stats: first.clockDiagnostics.lean.table,
      tick: host.state.tick, rebuilds: host.journalRebuildCount,
    };
    assert.ok(before.slot && before.slot.rowCount > 50);
    // Trigger a late rebuild request from the world read inside restore world preparation,
    // after the restore flushed its first rebuild and before the roster write.
    let lateTriggered = false;
    Object.defineProperty(world, 'currentSectorId', {
      configurable: true, enumerable: true,
      get() {
        if (!lateTriggered && !journal.needsRebuild()) {
          lateTriggered = true;
          journal.requestRebuild('late-restore');
        }
        return originalSector;
      },
      set() { /* the restore read never writes the sector */ },
    });
    try {
      journal.rebuildFrom = (entities, tick) => (lateTriggered ? realRebuild(null, 0) : realRebuild(entities, tick));
      const save = host.registry.get('save');
      save._restoreSequence = 0;
      save.load = async (slot) => {
        save._restoreSequence++;
        host.bus.emit('save:loaded', { slot: slot || 'latest' });
        host.bus.emit('save:restoreCommitted', { slot: slot || 'latest', restoredMotion: { tick: host.state.tick } });
        return true;
      };
      const reply = await worker.turn([{ t: 'rpc', seq: 4, p: { id: 'continue-load', op: 'saveLoad',
        payload: { slot: 'latest', continueAdmission: 7, attemptId: 'restore-attempt', incarnation: 3 } } }], 0,
      { admissionGeneration: 7 });
      assert.equal(lateTriggered, true, 'world preparation requested a late rebuild');
      assert.equal(reply.stepsExecuted, 0);
      assert.equal(reply.journalValid, false, 'the late rebuild stays pending');
      assert.equal(reply.journalFullRebuild, false);
      assert.equal(reply.journalStart, reply.journalEnd);
      assert.equal(reply.pack?.count ?? 0, 0);
      assert.equal(journal.needsRebuild(), true);
      assert.equal(host.journalRebuildCount, before.rebuilds + 1, 'only the restore rebuild committed');
      const restoredEvent = reply.events.find((event) => event.t === 'save:restoreCommitted');
      assert.ok(restoredEvent, 'the restore receipt shipped in the reply');
      assert.equal(restoredEvent.p?.continueAdmission, 7);
      const staged = worker.posts.filter((message) => message.kind === 'continuePictureStaged');
      assert.equal(staged.length, 1, 'the sealed Continue picture was staged');
      const receipt = staged[0];
      assert.equal(receipt.admission, 7);
      const stamps = tableStamps(table);
      assert.equal(stamps.seq, before.stamps.seq + 2, 'the restore wrote the active table once');
      const stats = worker.taps.at(-1).clockDiagnostics.lean.table;
      assert.equal(stats.writes, before.stats.writes + 1);
      assert.equal(stats.published, before.stats.published + 1);
      const slot = createRenderTableReader(table).latest().slot;
      assert.ok(slot && slot.rowCount > 50);
      assert.equal(slot.tick, host.state.tick);
      assert.equal(slot.publish, receipt.tablePublish, 'the receipt names the restored active slot');
      assert.equal(slot.epoch, receipt.tableEpoch);
      assert.equal(slot.rows[RENDER_ROW.ID], host.state.playerId, 'the restored player heads the roster');
      assert.ok(assertRowsMatchJournal(slot, journal) > 50);
      if (sectorDescriptor) Object.defineProperty(world, 'currentSectorId', sectorDescriptor);
      else delete world.currentSectorId;
      journal.rebuildFrom = realRebuild;
      const recovered = await worker.turn([], 0);
      assert.equal(recovered.journalFullRebuild, true);
      assert.equal(recovered.journalValid, true);
      assert.equal(journal.needsRebuild(), false);
      assert.equal(recovered.journalStart, journal.getLastRebuildStart());
      assert.equal(recovered.journalEnd, journal.getWriteSequence());
      assert.deepStrictEqual(tableStamps(table), stamps, 'recovery does not overwrite the sealed picture');
      assert.deepStrictEqual(latestSlot(table), { publish: slot.publish, epoch: slot.epoch,
        tick: slot.tick, rowCount: slot.rowCount, membership: slot.membership });
    } finally {
      Object.defineProperty(world, 'currentSectorId', sectorDescriptor ?? { configurable: true, enumerable: true, writable: true, value: originalSector });
    }
  } finally { await worker.shutdown(); }
});

test('a pending rebuild keeps the scheduled clock stepping within its step cap while holding the picture, and pause still stops it', { timeout: 120000 }, async () => {
  const table = createRenderTable({ capacity: 1024, shared: true });
  const ring = createSimEventRingBuffer({ capacity: 1 << 22, shared: true });
  const worker = await startWorker('clock-hold', { tap: true, internals: true });
  try {
    await worker.init({ renderTable: table, eventRing: ring, combatDrawTransport: true });
    const host = worker.module.currentWorkerHost();
    await worker.turn(BOOT, 0);
    await worker.turn(FLIGHT, 0);
    const first = await worker.turn([], 1);
    const journal = host.journal;
    const rebuild = journal.rebuildFrom;
    const before = {
      tick: host.state.tick, stamps: tableStamps(table), slot: latestSlot(table),
      stats: first.clockDiagnostics.lean.table, taps: worker.taps.length,
      diagnostics: host.liveStep.diagnostics(),
      rate: worker.module.__test.localClock.rate,
      ringSeq: worker.module.__test.localClock.ringSeq,
      durable: worker.module.__test.localClock.requiredDurableSequence,
    };
    journal.requestRebuild('clock-pending');
    journal.rebuildFrom = () => rebuild(null, 0);
    worker.send({ kind: 'clockControl', active: true, timeScale: 1, lifecycleGeneration: 0, generation: 1 });
    await waitFor(() => host.state.tick >= before.tick + 6, 20000);
    const heldTaps = worker.taps.slice(before.taps);
    assert.ok(heldTaps.length > 0, 'the scheduled turns keep replying while the journal is pending');
    for (const reply of heldTaps) {
      assert.equal(reply.journalValid, false);
      assert.equal(reply.journalFullRebuild, false);
      assert.equal(reply.journalStart, reply.journalEnd);
      assert.equal(reply.pack?.count ?? 0, 0);
      assert.ok(reply.stepsExecuted <= 4, 'scheduled steps stay capped at four per wake');
      if (reply.clockDiagnostics) {
        assert.equal(reply.clockDiagnostics.lean.table.writes, before.stats.writes, 'no table writes while held');
        assert.equal(reply.clockDiagnostics.lean.table.published, before.stats.published);
        assert.equal(reply.clockDiagnostics.lean.table.membership, before.stats.membership);
      }
    }
    assert.equal(worker.module.__test.localClock.scheduledSteps, 0, 'every scheduled slot was consumed');
    assert.equal(worker.module.__test.localClock.stopped, false);
    assert.equal(worker.module.__test.localClock.rate, before.rate, 'held turns do not rewrite the clock stamp');
    assert.equal(worker.module.__test.localClock.ringSeq, before.ringSeq, 'held turns do not advance the ring stamp');
    assert.equal(worker.module.__test.localClock.requiredDurableSequence, before.durable,
      'held turns do not advance the durable stamp');
    assert.deepStrictEqual(tableStamps(table), before.stamps, 'the held clock writes no table sequence');
    assert.deepStrictEqual(latestSlot(table), before.slot, 'readers keep the prior picture while stepping');
    const heldDiag = host.liveStep.diagnostics();
    assert.equal(heldDiag.publication, before.diagnostics.publication);
    assert.equal(heldDiag.publicationFailures, before.diagnostics.publicationFailures);
    assert.ok(heldDiag.gameplay > before.diagnostics.gameplay, 'the world still steps while the picture is held');
    worker.send({ kind: 'clockControl', active: false, timeScale: 0, lifecycleGeneration: 0, generation: 2 });
    await sleep(120);
    const pausedTick = host.state.tick;
    const pausedTaps = worker.taps.length;
    await sleep(150);
    assert.equal(host.state.tick, pausedTick, 'pause stops scheduled steps');
    assert.equal(worker.taps.length, pausedTaps, 'pause posts no further turns');
    assert.equal(worker.module.__test.localClock.scheduledSteps, 0);
    journal.rebuildFrom = rebuild;
    const recovered = await worker.turn([], 0);
    assert.equal(recovered.journalFullRebuild, true);
    assert.equal(recovered.journalValid, true);
    assert.equal(journal.needsRebuild(), false);
    assert.equal(recovered.journalStart, journal.getLastRebuildStart());
    assert.equal(recovered.journalEnd, journal.getWriteSequence());
    assert.equal(worker.module.__test.localClock.scheduledSteps, 0);
    const recoveredStats = worker.module.__test.renderTableOwner().getStats();
    assert.equal(recoveredStats.writes, before.stats.writes + 1, 'recovery publishes exactly once');
    assert.equal(recoveredStats.published, before.stats.published + 1);
    const stamps = tableStamps(table);
    assert.equal(stamps.seq, before.stamps.seq + 2);
    assert.equal(stamps.epoch, before.stamps.epoch);
    const slot = createRenderTableReader(table).latest().slot;
    assert.ok(slot);
    assert.equal(slot.tick, pausedTick, 'the recovered picture is the frozen current tick');
    assert.ok(assertRowsMatchJournal(slot, journal) > 50);
    const recoveredDiag = host.liveStep.diagnostics();
    assert.equal(recoveredDiag.publication, before.diagnostics.publication + 1);
    assert.equal(recoveredDiag.publicationFailures, before.diagnostics.publicationFailures);
    worker.send({ kind: 'clockControl', active: true, timeScale: 1, lifecycleGeneration: 0, generation: 3 });
    await waitFor(() => createRenderTableReader(table).latest().slot?.tick >= pausedTick + 3, 20000);
    worker.send({ kind: 'clockControl', active: false, timeScale: 0, lifecycleGeneration: 0, generation: 4 });
    await sleep(100);
    const resumedSlot = createRenderTableReader(table).latest().slot;
    assert.ok(resumedSlot.tick >= pausedTick + 3, 'scheduled stepping and publication resume after recovery');
    assert.ok(resumedSlot.rate > 0, 'scheduled publications carry a live clock stamp');
    assert.equal(worker.module.__test.localClock.scheduledSteps, 0);
  } finally { await worker.shutdown(); }
});

test('a stopped clock rejects roster and sealed restore publication before touching the table', { timeout: 120000 }, async () => {
  const table = createRenderTable({ capacity: 1024, shared: true });
  const ring = createSimEventRingBuffer({ capacity: 1 << 22, shared: true });
  const worker = await startWorker('stopped-clock', { tap: true, internals: true });
  let shutDown = false;
  try {
    await worker.init({ renderTable: table, eventRing: ring, combatDrawTransport: true });
    const host = worker.module.currentWorkerHost();
    await worker.turn(BOOT, 0);
    await worker.turn(FLIGHT, 0);
    await worker.turn([], 1);
    const state = host.state;
    const journal = host.journal;
    const before = { stamps: tableStamps(table), slot: latestSlot(table),
      stats: { ...worker.module.__test.renderTableOwner().getStats() } };
    await worker.shutdown();
    shutDown = true;
    assert.equal(worker.module.__test.localClock.stopped, true);
    assert.equal(worker.module.__test.publishRenderRoster(state, journal), false,
      'a stopped clock rejects the roster');
    assert.equal(worker.module.__test.publishRenderRoster(state, journal, { admission: 0 }), false,
      'a stopped clock rejects even a sealed restore');
    assert.deepStrictEqual(tableStamps(table), before.stamps, 'the stopped rejection leaves the table alone');
    assert.deepStrictEqual(latestSlot(table), before.slot);
    assert.deepStrictEqual({ ...worker.module.__test.renderTableOwner().getStats() }, before.stats);
  } finally {
    if (!shutDown) await worker.shutdown();
  }
});

test('idle lean turns ship no aux rows; a dirty row and its removal reach the wire once', { timeout: 120000 }, async () => {
  const { insertAsteroidFieldRock, dropAsteroidFieldSector } = await import('../src/world/asteroidField.js');
  const table = createRenderTable({ capacity: 1024, shared: true });
  const ring = createSimEventRingBuffer({ capacity: 1 << 22, shared: true });
  const consumer = new SimEventRingConsumer(ring);
  const worker = await startWorker('aux-rows', { tap: true });
  const auxWireBytes = (message) => (message && (message.auxUpserts || message.auxRemovals)
    ? Buffer.byteLength(JSON.stringify({ u: message.auxUpserts || [], r: message.auxRemovals || [] })) : 0);
  const newDurables = (before) => worker.durables().slice(before);
  try {
    await worker.init({ renderTable: table, eventRing: ring });
    const host = worker.module.currentWorkerHost();
    await worker.turn(BOOT, 0);
    await worker.turn(FLIGHT, 0);
    const beforeIdle = { durables: worker.durables().length, upserts: host.auxUpsertsTotal, removals: host.auxRemovalsTotal };
    const idle = await worker.turn([], 0);
    assert.equal(idle.auxUpserts.length, 0);
    assert.equal(idle.auxRemovals.length, 0);
    const idleDurables = newDurables(beforeIdle.durables);
    assert.equal(idleDurables.length, 1, 'an idle detail turn still posts one durable message');
    assert.equal(idleDurables[0].auxUpserts, undefined, 'the idle durable message carries no aux upserts');
    assert.equal(idleDurables[0].auxRemovals, undefined, 'the idle durable message carries no aux removals');
    assert.equal(auxWireBytes(idleDurables[0]), 0, 'idle turn emits zero aux bytes');
    assert.equal(host.auxUpsertsTotal, beforeIdle.upserts, 'idle turn emits no aux upserts');
    assert.equal(host.auxRemovalsTotal, beforeIdle.removals, 'idle turn emits no aux removals');
    const sectorId = 'sector_f05_aux_wire';
    const row = insertAsteroidFieldRock(host.state, {
      homeSectorId: sectorId, pos: { x: 24, z: 18 }, radius: 7,
    });
    const beforeAdded = { durables: worker.durables().length, upserts: host.auxUpsertsTotal, removals: host.auxRemovalsTotal };
    const added = await worker.turn([], 0);
    assert.equal(added.auxUpserts.filter((entry) => entry.id === row.id).length, 1);
    assert.equal(added.auxUpserts.filter((entry) => entry.id === row.id)[0].kind, 'rock');
    const addedDurables = newDurables(beforeAdded.durables);
    assert.equal(addedDurables.length, 1);
    assert.deepStrictEqual(addedDurables[0].auxUpserts?.map((entry) => entry.id), [row.id]);
    assert.equal(addedDurables[0].auxUpserts[0].kind, 'rock');
    assert.equal(addedDurables[0].auxRemovals, undefined);
    assert.ok(auxWireBytes(addedDurables[0]) > 0, 'the changed row ships bytes once');
    assert.equal(host.auxUpsertsTotal, beforeAdded.upserts + 1, 'one changed row emits one aux upsert');
    assert.equal(host.auxRemovalsTotal, beforeAdded.removals);
    const beforeQuiet = { durables: worker.durables().length, upserts: host.auxUpsertsTotal, removals: host.auxRemovalsTotal };
    const quiet = await worker.turn([], 0);
    assert.equal(quiet.auxUpserts.length, 0, 'an unchanged row is not re-emitted');
    const quietDurables = newDurables(beforeQuiet.durables);
    assert.equal(quietDurables.length, 1);
    assert.equal(quietDurables[0].auxUpserts, undefined);
    assert.equal(quietDurables[0].auxRemovals, undefined);
    assert.equal(auxWireBytes(quietDurables[0]), 0, 'an unchanged row emits no aux bytes');
    assert.equal(host.auxUpsertsTotal, beforeQuiet.upserts);
    assert.equal(host.auxRemovalsTotal, beforeQuiet.removals);
    assert.equal(dropAsteroidFieldSector(host.state, sectorId), 1, 'the isolated test sector drops its one rock');
    const beforeRemoved = { durables: worker.durables().length, upserts: host.auxUpsertsTotal, removals: host.auxRemovalsTotal };
    const removed = await worker.turn([], 0);
    assert.ok(removed.auxRemovals.includes(row.id));
    const removedDurables = newDurables(beforeRemoved.durables);
    assert.equal(removedDurables.length, 1);
    assert.deepStrictEqual(removedDurables[0].auxRemovals, [row.id]);
    assert.equal(removedDurables[0].auxUpserts, undefined);
    assert.ok(auxWireBytes(removedDurables[0]) > 0, 'the removal ships bytes once');
    assert.equal(host.auxUpsertsTotal, beforeRemoved.upserts);
    assert.equal(host.auxRemovalsTotal, beforeRemoved.removals + 1, 'one removed row emits one aux removal');
    const beforeSettled = { durables: worker.durables().length, upserts: host.auxUpsertsTotal, removals: host.auxRemovalsTotal };
    const settled = await worker.turn([], 0);
    assert.equal(settled.auxRemovals.length, 0, 'the removal retires once');
    const settledDurables = newDurables(beforeSettled.durables);
    assert.equal(settledDurables.length, 1);
    assert.equal(settledDurables[0].auxUpserts, undefined);
    assert.equal(settledDurables[0].auxRemovals, undefined);
    assert.equal(auxWireBytes(settledDurables[0]), 0);
    assert.equal(host.auxUpsertsTotal, beforeSettled.upserts);
    assert.equal(host.auxRemovalsTotal, beforeSettled.removals);

    // The actual durable channel and ring carry every aux row and reliable record in reply order.
    const durables = worker.durables();
    assert.deepStrictEqual(durables.map((message) => message.sequence), durables.map((_, i) => i + 1));
    for (const message of durables) if (message.spill) consumer.acceptSpill(message.spill);
    const items = legacyItems(drainRing(consumer));
    const expected = worker.taps.flatMap(expectedItems);
    assert.ok(expected.length > 300, `the boot alone carries a full script (${expected.length})`);
    assertItemsEqual(stripControl(items), expected, 'lean ring');
    for (const key of ['auxUpserts', 'auxRemovals', 'rpcAcks', 'spawnAcks', 'domainUpdates', 'inputPublishes']) {
      assert.deepStrictEqual(durables.flatMap((message) => message[key] || []),
        worker.taps.flatMap((reply) => reply[key] || []), `${key} reach main once and in order`);
    }
    const markers = items.filter((item) => item.k === LEAN_RECORD.DURABLE).map((item) => item.payload);
    assert.deepStrictEqual(markers, durables.flatMap((message) => [
      { sequence: message.sequence, phase: 'open' }, { sequence: message.sequence, phase: 'pre' },
      { sequence: message.sequence, phase: 'post' }]), 'ring carries one ordered marker triplet per durable');
    assert.equal(worker.ticks().length, 0, 'lean turns still post no clockTick replies');
  } finally {
    await worker.shutdown();
  }
});

test('a light replyDetail:false turn with table gauges active skips aux diffs and the next detail turn catches up dirty rows', { timeout: 120000 }, async () => {
  const { insertAsteroidFieldRock } = await import('../src/world/asteroidField.js');
  const { refreshAsteroidFieldRow, removeFieldRecord } = await import('../src/world/asteroidFieldRows.js');
  const table = createRenderTable({ capacity: 1024, shared: true });
  const ring = createSimEventRingBuffer({ capacity: 1 << 22, shared: true });
  const worker = await startWorker('aux-light', { tap: true, internals: true });
  try {
    await worker.init({ renderTable: table, eventRing: ring, combatDrawTransport: true });
    const host = worker.module.currentWorkerHost();
    assert.ok(host.tableVitals, 'the table gauge owner is active');
    await worker.turn(BOOT, 0);
    await worker.turn(FLIGHT, 0);
    await worker.turn([], 1);
    const sectorId = 'sector_f05_light';
    const keep = insertAsteroidFieldRock(host.state, {
      homeSectorId: sectorId, pos: { x: 24, z: 18 }, radius: 7,
    });
    const gone = insertAsteroidFieldRock(host.state, {
      homeSectorId: sectorId, pos: { x: -24, z: 18 }, radius: 7,
    });
    const baseline = await worker.turn([], 0);
    const baselineDurable = worker.durables().at(-1);
    assert.equal(baselineDurable.auxUpserts?.filter((entry) => entry.id === keep.id).length, 1);
    assert.equal(baselineDurable.auxUpserts?.filter((entry) => entry.id === gone.id).length, 1);
    assert.ok(baseline.auxUpserts.some((entry) => entry.id === keep.id));
    const field = host.state.world.asteroidField;
    keep.pos.x = 40;
    assert.equal(refreshAsteroidFieldRow(host.state, keep), true);
    assert.equal(removeFieldRecord(field, gone), true);
    assert.equal(field._auxJournal.dirty.has(keep.id), true);
    assert.equal(field._auxJournal.removed.has(gone.id), true);
    const before = {
      upserts: host.auxUpsertsTotal, removals: host.auxRemovalsTotal,
      dirtyAdds: host.auxJournalDirtyAdds, armed: host.auxJournalArmed,
      durables: worker.durables().length, taps: worker.taps.length,
    };
    const clock = worker.module.__test.localClock;
    // Pin the detail interval open so the free-running timer turn is deterministically light.
    clock.lastDetailAtMs = performance.now() + 60000;
    worker.send({ kind: 'clockControl', active: true, timeScale: 1, lifecycleGeneration: 0, generation: 1 });
    await waitFor(() => worker.taps.slice(before.taps).some((reply) =>
      reply.clockDiagnostics === undefined && reply.stepsExecuted > 0), 20000);
    worker.send({ kind: 'clockControl', active: false, timeScale: 0, lifecycleGeneration: 0, generation: 2 });
    await waitFor(() => clock.scale === 0 && clock.active === false, 5000);
    const lightTaps = worker.taps.slice(before.taps);
    assert.ok(lightTaps.length > 0, 'at least one free-running light turn replied');
    for (const reply of lightTaps) {
      assert.equal(reply.clockDiagnostics, undefined, 'free-running interval turns are light (replyDetail:false)');
      assert.ok(reply.stepsExecuted > 0, 'the light turn stepped the world without explicit steps');
      assert.equal(reply.auxUpserts.length, 0, 'the light reply carries no aux upserts');
      assert.equal(reply.auxRemovals.length, 0, 'the light reply carries no aux removals');
    }
    const lightDurables = worker.durables().slice(before.durables);
    for (const message of lightDurables) {
      assert.equal(message.auxUpserts, undefined, 'a light turn ships no aux upserts');
      assert.equal(message.auxRemovals, undefined, 'a light turn ships no aux removals');
    }
    assert.equal(host.auxUpsertsTotal, before.upserts, 'a light turn runs no aux upserts');
    assert.equal(host.auxRemovalsTotal, before.removals, 'a light turn runs no aux removals');
    assert.equal(host.auxJournalDirtyAdds, before.dirtyAdds, 'diffAuxTables did not run on the light turn');
    assert.equal(host.auxJournalArmed, before.armed, 'a light turn does not arm a fresh diff pass');
    assert.equal(field._auxJournal.dirty.has(keep.id), true, 'the dirty update waits for a detail turn');
    assert.equal(field._auxJournal.removed.has(gone.id), true, 'the removal waits for a detail turn');

    const detailDurablesBefore = worker.durables().length;
    const detail = await worker.turn([], 0);
    assert.ok(detail.clockDiagnostics, 'an explicit turn is a detail turn');
    const detailDurables = worker.durables().slice(detailDurablesBefore);
    assert.equal(detailDurables.length, 1);
    assert.deepStrictEqual(detailDurables[0].auxUpserts?.filter((entry) => entry.id === keep.id).map((entry) => entry.x), [40]);
    assert.deepStrictEqual(detailDurables[0].auxRemovals, [gone.id]);
    assert.equal(detail.auxUpserts.filter((entry) => entry.id === keep.id).length, 1);
    assert.equal(detail.auxRemovals.filter((id) => id === gone.id).length, 1);
    assert.equal(host.auxUpsertsTotal, before.upserts + detail.auxUpserts.length);
    assert.equal(host.auxRemovalsTotal, before.removals + detail.auxRemovals.length);
    assert.equal(field._auxJournal.dirty.size, 0);
    assert.equal(field._auxJournal.removed.size, 0);
    const settledDurablesBefore = worker.durables().length;
    const settled = await worker.turn([], 0);
    assert.equal(settled.auxUpserts.length, 0);
    assert.equal(settled.auxRemovals.length, 0);
    const settledDurable = worker.durables().slice(settledDurablesBefore)[0];
    assert.equal(settledDurable.auxUpserts, undefined);
    assert.equal(settledDurable.auxRemovals, undefined);
  } finally {
    await worker.shutdown();
  }
});

test('aux rows reach durable and ring intact across a spilled non-shared transport', { timeout: 120000 }, async () => {
  const { insertAsteroidFieldRock, dropAsteroidFieldSector } = await import('../src/world/asteroidField.js');
  const table = createRenderTable({ capacity: 1024, shared: false });
  const ring = createSimEventRingBuffer({ capacity: 256, shared: false });
  assert.equal(table.shared, false, 'the render table uses the plain-buffer fallback');
  assert.ok(table.buffer instanceof ArrayBuffer);
  assert.ok(ring instanceof ArrayBuffer, 'the event ring uses the plain-buffer fallback');
  const consumer = new SimEventRingConsumer(ring);
  const worker = await startWorker('aux-spill', { tap: true });
  try {
    const ready = await worker.init({ renderTable: table, eventRing: ring });
    assert.equal(ready.leanTransport.enabled, true);
    assert.equal(ready.leanTransport.renderTable, true);
    await worker.turn(BOOT, 0);
    await worker.turn(FLIGHT, 0);
    const host = worker.module.currentWorkerHost();
    const sectorId = 'sector_f05_spill';
    const row = insertAsteroidFieldRock(host.state, {
      homeSectorId: sectorId, pos: { x: 24, z: 18 }, radius: 7,
    });
    const rowB = insertAsteroidFieldRock(host.state, {
      homeSectorId: sectorId, pos: { x: -24, z: 18 }, radius: 6,
    });
    const added = await worker.turn([], 0);
    const addedDurable = worker.durables().at(-1);
    assert.ok(addedDurable.spill, 'the tiny ring spilled the aux turn onto its durable message');
    assert.deepStrictEqual(addedDurable.auxUpserts?.map((entry) => entry.id), [row.id, rowB.id]);
    assert.equal(added.auxUpserts.filter((entry) => entry.id === row.id).length, 1);
    assert.equal(added.auxUpserts.filter((entry) => entry.id === rowB.id).length, 1);
    assert.equal(dropAsteroidFieldSector(host.state, sectorId), 2);
    const removed = await worker.turn([], 0);
    const removedDurable = worker.durables().at(-1);
    assert.ok(removedDurable.spill, 'the removal turn also spilled onto its durable message');
    assert.deepStrictEqual(removedDurable.auxRemovals, [rowB.id, row.id],
      'both removals ride the durable message once in their producer order');
    assert.deepStrictEqual(removedDurable.auxRemovals, removed.auxRemovals);
    let acceptedSpills = 0;
    for (const message of worker.durables()) {
      if (!message.spill) continue;
      consumer.acceptSpill(message.spill);
      acceptedSpills++;
    }
    assert.ok(acceptedSpills >= 2, `accepted ${acceptedSpills} durable spill batches`);
    const items = legacyItems(drainRing(consumer));
    const expected = worker.taps.flatMap(expectedItems);
    assertItemsEqual(stripControl(items), expected, 'spilled ring records stay complete and ordered');
    const durables = worker.durables();
    for (const key of ['auxUpserts', 'auxRemovals']) {
      assert.deepStrictEqual(durables.flatMap((message) => message[key] || []),
        worker.taps.flatMap((reply) => reply[key] || []), `${key} reach main in order across spills`);
    }
    assert.ok(createRenderTableReader(table), 'the plain-buffer table reader binds successfully');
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
    const ready = await worker.init({ renderTable: table, eventRing: ring });
    assert.deepStrictEqual(ready.leanTransport, { enabled: true, renderTable: true,
      renderRoster: true, initError: null, tableError: null });
    await runScript(worker);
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
    for (const key of ['rpcAcks', 'settingsAcks', 'spawnAcks', 'commandAcks', 'domainUpdates', 'auxUpserts', 'auxRemovals', 'inputPublishes']) {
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
    const withLean = worker.taps.filter((reply) => reply.clockDiagnostics?.lean !== undefined).length;
    const shipped = worker.durables().filter((message) => message.clockDiagnostics);
    assert.equal(withLean, shipped.length, 'the lean block is built exactly on the turns that ship it');
    assert.ok(shipped.every((message) => message.clockDiagnostics.lean?.enabled === true));
  } finally {
    await worker.shutdown();
  }
});

test('an unpaired new-game prelude falls back after 60 deferred non-idle turns and publishes one roster', { timeout: 120000 }, async () => {
  const table = createRenderTable({ capacity: 1024, shared: true });
  const ring = createSimEventRingBuffer({ capacity: 1 << 22, shared: true });
  const worker = await startWorker('prelude-fallback', { tap: true });
  try {
    await worker.init({ renderTable: table, eventRing: ring, combatDrawTransport: true });
    const host = worker.module.currentWorkerHost();
    await worker.turn(BOOT, 0);
    await worker.turn(FLIGHT, 0);
    const stepped = await worker.turn([], 1);
    const journal = host.journal;
    const before = {
      rebuilds: host.journalRebuildCount,
      writeSequence: journal.getWriteSequence(),
      stamps: tableStamps(table),
      slot: latestSlot(table),
      stats: { ...stepped.clockDiagnostics.lean.table },
    };
    assert.ok(before.slot && before.slot.rowCount > 50, 'the new game has a published roster before the prelude');
    const prelude = await worker.turn([{ t: 'bus', seq: 10, p: { emit: 'game:new', payload: { seed: 4242 } } }], 0);
    assert.equal(prelude.journalFullRebuild, false);
    assert.equal(prelude.journalValid, false);
    assert.equal(prelude.journalStart, prelude.journalEnd);
    assert.equal(prelude.pack?.count ?? 0, 0, 'the held prelude ships an empty range');
    assert.equal(journal.needsRebuild(), true);
    assert.equal(journal.getRebuildReason(), 'game-new');
    assert.equal(host.journalRebuildCount, before.rebuilds);
    assert.deepStrictEqual(tableStamps(table), before.stamps, 'the prelude turn writes no table sequence');
    for (const key of ['writes', 'published', 'rows', 'membership']) {
      assert.equal(prelude.clockDiagnostics.lean.table[key], before.stats[key], `the prelude keeps table ${key}`);
    }
    // The prelude turn is deferred turn 1. 58 further non-idle command-only turns
    // stay held without a table write or sequence; the 59th further (turn 60) falls back.
    for (let i = 1; i <= 58; i++) {
      const held = await worker.turn([{ t: 'rpc', seq: 10 + i, p: { id: `prelude-noop-${i}`, op: 'noop' } }], 0);
      assert.equal(held.journalFullRebuild, false, `deferred turn ${i + 1} stays held`);
      assert.equal(held.journalValid, false);
      assert.equal(held.journalStart, held.journalEnd);
      assert.equal(held.pack?.count ?? 0, 0);
      assert.equal(journal.needsRebuild(), true);
      assert.equal(journal.getRebuildReason(), 'game-new');
      assert.equal(host.journalRebuildCount, before.rebuilds);
      assert.equal(journal.getWriteSequence(), before.writeSequence, `deferred turn ${i + 1} appends no journal records`);
      assert.deepStrictEqual(tableStamps(table), before.stamps, `deferred turn ${i + 1} leaves table stamps unchanged`);
      assert.deepStrictEqual(latestSlot(table), before.slot, `deferred turn ${i + 1} leaves the prior picture`);
      for (const key of ['writes', 'published', 'rows', 'membership']) {
        assert.equal(held.clockDiagnostics.lean.table[key], before.stats[key],
          `deferred turn ${i + 1} keeps table ${key}`);
      }
    }
    const fallback = await worker.turn([{ t: 'rpc', seq: 80, p: { id: 'prelude-noop-fallback', op: 'noop' } }], 0);
    assert.equal(fallback.journalFullRebuild, true, 'the 60th deferred turn falls back to the prelude rebuild');
    assert.equal(fallback.journalValid, true);
    assert.equal(journal.needsRebuild(), false);
    assert.equal(journal.getRebuildReason(), null);
    assert.equal(journal.getWriteSequence() > before.writeSequence, true);
    assert.equal(host.journalRebuildCount, before.rebuilds + 1, 'the fallback rebuilds once');
    assert.equal(fallback.journalStart, journal.getLastRebuildStart());
    assert.equal(fallback.journalEnd, journal.getWriteSequence());
    assert.ok(fallback.journalStart < fallback.journalEnd);
    assert.equal(fallback.pack?.start, fallback.journalStart);
    assert.equal(fallback.pack?.end, fallback.journalEnd);
    assert.equal(fallback.clockDiagnostics.lean.table.writes, before.stats.writes + 1, 'the fallback writes the table once');
    assert.equal(fallback.clockDiagnostics.lean.table.published, before.stats.published + 1,
      'the fallback publishes one usable picture');
    const after = tableStamps(table);
    assert.equal(after.seq, before.stamps.seq + 2, 'one seqlock publication');
    assert.equal(after.epoch, before.stamps.epoch);
    const slot = createRenderTableReader(table).latest().slot;
    assert.ok(slot && slot.rowCount > 50);
    assert.ok(assertRowsMatchJournal(slot, journal) > 50);
  } finally { await worker.shutdown(); }
});

test('a failed boot rebuild retries on game:started and publishes one usable roster with the latest range', { timeout: 120000 }, async () => {
  const table = createRenderTable({ capacity: 1024, shared: true });
  const ring = createSimEventRingBuffer({ capacity: 1 << 22, shared: true });
  const worker = await startWorker('failed-boot-retry', { tap: true });
  try {
    await worker.init({ renderTable: table, eventRing: ring, combatDrawTransport: true });
    const host = worker.module.currentWorkerHost();
    const journal = host.journal;
    const realRebuild = journal.rebuildFrom;
    journal.rebuildFrom = () => realRebuild(null, 0);
    const boot = await worker.turn(BOOT, 0);
    assert.equal(boot.journalFullRebuild, false, 'the failed boot rebuild ships no roster');
    assert.equal(boot.journalValid, false);
    assert.equal(boot.journalStart, boot.journalEnd);
    assert.equal(boot.pack?.count ?? 0, 0);
    assert.equal(journal.needsRebuild(), true);
    assert.ok(journal.getRebuildFailureCount() > 0, 'the boot rebuild failure is counted');
    assert.equal(host.journalRebuildCount, 0, 'no successful rebuild committed');
    assert.deepStrictEqual(tableStamps(table), { seq: 0, newest: 0, epoch: 1, overflowed: 0 },
      'the failed boot touches no table sequence');
    assert.equal(createRenderTableReader(table).latest().slot, null, 'no stale or partial boot roster');
    for (const key of ['writes', 'published']) {
      assert.equal(boot.clockDiagnostics.lean.table[key], 0, `failed boot keeps table ${key}`);
    }
    const failuresAfterBoot = journal.getRebuildFailureCount();
    journal.rebuildFrom = realRebuild;
    const flight = await worker.turn(FLIGHT, 0);
    assert.equal(host.gameStartedEmits, 1);
    assert.equal(flight.journalFullRebuild, true, 'game:started retries the failed boot rebuild');
    assert.equal(flight.journalValid, true);
    assert.equal(journal.needsRebuild(), false);
    assert.equal(journal.getRebuildReason(), null);
    assert.equal(host.journalRebuildCount, 1, 'exactly one successful rebuild');
    assert.equal(host.rebuildReasons['game-started'], 1);
    assert.equal(journal.getRebuildFailureCount(), failuresAfterBoot, 'the successful retry is not another failure');
    assert.equal(flight.journalStart, journal.getLastRebuildStart());
    assert.equal(flight.journalEnd, journal.getWriteSequence());
    assert.ok(flight.journalStart < flight.journalEnd);
    assert.equal(flight.pack?.start, flight.journalStart);
    assert.equal(flight.pack?.end, flight.journalEnd);
    assert.equal(journal.hasRange(flight.journalStart, flight.journalEnd), true);
    assert.equal(flight.clockDiagnostics.lean.table.writes, 1, 'the retry writes the table once');
    assert.equal(flight.clockDiagnostics.lean.table.published, 1, 'the retry publishes one usable roster');
    const after = tableStamps(table);
    assert.equal(after.seq, 2);
    assert.equal(after.epoch, 1);
    const slot = createRenderTableReader(table).latest().slot;
    assert.ok(slot && slot.rowCount > 50, 'the retry publishes the usable new-game roster');
    assert.equal(slot.tick, host.state.tick);
    assert.ok(assertRowsMatchJournal(slot, journal) > 50);
  } finally { await worker.shutdown(); }
});

test('an unrelated rebuild after a successful boot makes game:started publish the later roster with its latest range', { timeout: 120000 }, async () => {
  const table = createRenderTable({ capacity: 1024, shared: true });
  const ring = createSimEventRingBuffer({ capacity: 1 << 22, shared: true });
  const worker = await startWorker('unrelated-rebuild', { tap: true });
  try {
    await worker.init({ renderTable: table, eventRing: ring, combatDrawTransport: true });
    const host = worker.module.currentWorkerHost();
    const journal = host.journal;
    const boot = await worker.turn(BOOT, 0);
    assert.equal(boot.journalFullRebuild, true);
    assert.equal(host.journalRebuildCount, 1);
    const bootSlot = createRenderTableReader(table).latest().slot;
    assert.ok(bootSlot && bootSlot.rowCount > 50);
    const bootGeneration = journal.getRebuildGeneration();
    const unrelated = await worker.turn(
      [{ t: 'bus', seq: 20, p: { emit: 'world:playerRelocated', payload: {} } }], 0);
    assert.equal(unrelated.journalFullRebuild, true);
    assert.equal(journal.getRebuildGeneration(), bootGeneration + 1);
    assert.equal(host.journalRebuildCount, 2);
    assert.equal(host.rebuildReasons['player-relocated'], 1);
    const flight = await worker.turn(FLIGHT, 0);
    assert.equal(host.gameStartedEmits, 1);
    assert.equal(flight.journalFullRebuild, true, 'game:started does not suppress the unrelated rebuild');
    assert.equal(flight.journalValid, true);
    assert.equal(journal.getRebuildGeneration(), bootGeneration + 2);
    assert.equal(host.journalRebuildCount, 3, 'game:started adds exactly one rebuild');
    assert.equal(host.rebuildReasons['game-started'], 1);
    assert.equal(flight.journalStart, journal.getLastRebuildStart());
    assert.equal(flight.journalEnd, journal.getWriteSequence());
    assert.ok(flight.journalStart < flight.journalEnd);
    assert.equal(flight.pack?.start, flight.journalStart);
    assert.equal(flight.pack?.end, flight.journalEnd);
    assert.equal(journal.hasRange(flight.journalStart, flight.journalEnd), true);
    const slot = createRenderTableReader(table).latest().slot;
    assert.ok(slot && slot.rowCount > 50, 'the later game:started roster is published');
    assert.ok(assertRowsMatchJournal(slot, journal) > 50);
  } finally { await worker.shutdown(); }
});
