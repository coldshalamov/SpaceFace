// One event batch, taken once (sf19-events).
//
// The lean drain used to classify a batch through two lane hooks (coalescedSkips, then
// staleCosmeticSkips) that shared a module-level scan memoised on (array, length, first element,
// last element) — a guess at batch identity: the same buffer with the same first and last event
// and a different middle answered with the earlier scan. The lane now takes a batch once
// (takeLaneEventBatch: one reverse pass, no memo, no parallel arrays) and returns the exact skip
// set with the exact count dropped per class. The exported pass and the live lane share the code.
//
// Three layers, each driven through its own producer:
//   1. the pass and the take directly — identity reuse, ownership, counters, player ids, missing
//      sim time, and parity with a plain restatement of the two rules over seeded random batches;
//   2. the real drain (createLeanTransport) answering through the real take — one take per batch
//      across budget slices, exact transport counters;
//   3. the real lane (createSimLaneRuntime) through the real turn publisher (writeLeanTurnRecords).
//
// Field-read counts of the pass are pinned by test/night-t05.test.mjs (a); not repeated here.
// A stub lane for the drain now answers with `takeEventBatch` alone; the former coalescedSkips /
// staleCosmeticSkips / noteEvents hooks are gone.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import {
  classifyLaneReplyEvents,
  coalescedEventSkips,
  createSimLaneRuntime,
  takeLaneEventBatch,
} from '../src/core/simLaneMain.js';
import { createLeanTransport } from '../src/core/leanTransport.js';
import { writeLeanTurnRecords } from '../src/core/leanTurnPublish.js';
import { LEAN_DURABLE_KIND } from '../src/core/simGameplayFactChannel.js';
import { createSimEventRing, SimEventRingProducer } from '../src/core/simEventRing.js';
import { createRenderTableWriter } from '../src/core/renderTable.js';
import { buildSimInitParts } from '../src/runtime/simWorkerChannel.js';
import { COMBAT_DRAW_PACKET_SCHEMA } from '../src/runtime/combatDrawPacket.js';
import { defaultShipAppearance } from '../src/core/shipAppearance.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/ships.js';

const OLD = 10 / 60; // half a second behind the newest table tick
const FRESH = 40 / 60; // the newest table tick
const sorted = (set) => (set ? [...set].sort((a, b) => a - b) : null);
const unionOf = (...sets) => new Set(sets.flatMap((set) => (set ? [...set] : [])));
const sizeOf = (set) => (set ? set.size : 0);

// ---- fixtures ---------------------------------------------------------------------------------
// A batch of nine events: the same first event (head) and last event (tail) around a middle of
// three, with four fresh cues as load. Over eight, so the drain folds it.
const HEAD = () => ({ t: 'ship:appearanceChanged', p: { id: 7, n: 'head' }, s: OLD, shipAppearanceGeneration: 41 });
const TAIL = () => ({ t: 'audio:cue', p: { n: 'tail' }, s: FRESH });
const cues = (s, count = 4) => Array.from({ length: count }, (_, i) => ({ t: 'audio:cue', p: { n: `fill-${i}` }, s }));
const MIDDLE_FRESH = () => [
  { t: 'ship:statsChanged', p: { shipId: 9, n: 's1' }, s: FRESH },
  { t: 'ship:statsChanged', p: { shipId: 9, n: 's2' }, s: FRESH },
  { t: 'ship:appearanceChanged', p: { id: 7, n: 'mid' }, s: FRESH, shipAppearanceGeneration: 41 },
];
// Both stats copies half a second old: s1 folds under s2 AND is superseded by it (one event in
// both drop sets); the stale middle appearance is the newest copy for ship 7, so the head goes.
const MIDDLE_STALE = () => [
  { t: 'ship:statsChanged', p: { shipId: 9, n: 's1' }, s: OLD },
  { t: 'ship:statsChanged', p: { shipId: 9, n: 's2' }, s: OLD },
  { t: 'ship:appearanceChanged', p: { id: 7, n: 'mid' }, s: OLD, shipAppearanceGeneration: 41 },
];
// A stale middle for another ship: nothing folds, only the head is superseded.
const MIDDLE_STALE_OTHER_SHIP = () => [
  { t: 'ship:statsChanged', p: { shipId: 8, n: 's1' }, s: OLD },
  { t: 'ship:statsChanged', p: { shipId: 9, n: 's2' }, s: OLD },
  { t: 'ship:appearanceChanged', p: { id: 7, n: 'mid' }, s: OLD, shipAppearanceGeneration: 41 },
];
const batchWith = (middle) => [HEAD(), ...middle, ...cues(FRESH), TAIL()];

// ---- the reference ------------------------------------------------------------------------------
// The two rules as plain forward logic, written for this file alone and sharing nothing with the
// code under test: the oracle for every parity assertion. No fixture mixes an id with its own
// text form (7 and '7'), so a strict comparison stands in for the fold key.
const FOLDED_TYPES = ['ship:statsChanged', 'ship:cargoCapChanged', 'ship:slotsChanged'];
const SUPERSEDED_TYPES = ['ship:appearanceChanged', 'ship:livingHullChanged', 'ship:massChanged',
  ...FOLDED_TYPES];
const CUE_TYPES = ['audio:cue', 'presentation:vfxCue', 'presentation:cue'];
const namesPlayer = (ev) => !!(ev.p && (ev.p.playerInvolved === true || ev.p.playerId != null));
const shipOf = (ev, withEntityId = false) => ev.p && (withEntityId
  ? (ev.p.shipId ?? ev.p.id ?? ev.p.entityId) : (ev.p.shipId ?? ev.p.id));

function referenceDrops(events, { simTime = null, playerId = null, behind = false, coalesce = true } = {}) {
  const staleAt = (ev) => (Number.isFinite(ev.s) && simTime != null
    ? (simTime - ev.s) * 1000 >= 250 : behind);
  const coalesced = new Set();
  const stale = new Set();
  events.forEach((ev, i) => {
    if (!ev) return;
    if (coalesce && FOLDED_TYPES.includes(ev.t)) {
      const ship = shipOf(ev);
      if (ship != null && events.some((later, j) => j > i && later && later.t === ev.t && shipOf(later) === ship)) {
        coalesced.add(i);
      }
    }
    if (!staleAt(ev)) return;
    if (CUE_TYPES.includes(ev.t)) { stale.add(i); return; }
    if (ev.t === 'physics:impact') {
      if (!(ev.p && ev.p.playerInvolved === true)) stale.add(i);
      return;
    }
    if (!SUPERSEDED_TYPES.includes(ev.t) || namesPlayer(ev)) return;
    const ship = shipOf(ev, true);
    if (ship == null || (playerId != null && ship === playerId)) return;
    // A later copy of the same (type, ship, generation) that is stale and allowed to claim it.
    const claimed = events.some((later, j) => j > i && later && later.t === ev.t && staleAt(later)
      && !namesPlayer(later) && shipOf(later, true) === ship
      && (later.shipAppearanceGeneration ?? '') === (ev.shipAppearanceGeneration ?? '')
      && !(playerId != null && ship === playerId));
    if (claimed) stale.add(i);
  });
  return { coalesced: coalesced.size ? coalesced : null, stale: stale.size ? stale : null };
}

/** The pass gives the reference's two sets; the take gives their union and each size. */
function assertParity(events, options, label) {
  const reference = referenceDrops(events, options);
  const pass = classifyLaneReplyEvents(
    events, options.simTime, options.playerId ?? null, options.behind === true, options.coalesce !== false);
  assert.deepEqual(sorted(pass.coalesced), sorted(reference.coalesced), `${label}: coalesced drop set`);
  assert.deepEqual(sorted(pass.stale), sorted(reference.stale), `${label}: stale drop set`);
  if (options.behind) return; // the take has no behind-flag: it is the lane's, with a clock
  const taken = takeLaneEventBatch(events, options.simTime, options.coalesce !== false, options.playerId ?? null);
  assert.deepEqual(sorted(taken.skip) ?? [], sorted(unionOf(reference.coalesced, reference.stale)), `${label}: skip set`);
  assert.deepEqual([taken.coalesced, taken.stale],
    [sizeOf(reference.coalesced), sizeOf(reference.stale)], `${label}: exact counts`);
}

// ---- 1. the pass and the take directly ------------------------------------------------------------

test('a reused buffer with the same first and last event is classified again from its changed middle', () => {
  const head = HEAD();
  const tail = TAIL();
  const events = [head, ...MIDDLE_FRESH(), ...cues(FRESH), tail];
  const sameBatchIdentity = () => {
    assert.equal(events[0], head, 'the same first event object');
    assert.equal(events.at(-1), tail, 'the same last event object');
    assert.equal(events.length, 9, 'the same length, in the same array');
  };
  const fresh = classifyLaneReplyEvents(events, FRESH, 1);
  assert.deepEqual(sorted(fresh.coalesced), [1], 'the first stats copy folds under the second');
  assert.equal(fresh.stale, null, 'nothing else drops');

  events.splice(1, 3, ...MIDDLE_STALE_OTHER_SHIP());
  sameBatchIdentity();
  const otherShip = classifyLaneReplyEvents(events, FRESH, 1);
  assert.equal(otherShip.coalesced, null, 'another ship: nothing folds');
  assert.deepEqual(sorted(otherShip.stale), [0], 'and the changed middle now supersedes the head');

  events.splice(1, 3, ...MIDDLE_FRESH());
  sameBatchIdentity();
  const back = classifyLaneReplyEvents(events, FRESH, 1);
  assert.deepEqual(sorted(back.coalesced), [1]);
  assert.equal(back.stale, null, 'back to the first middle: the first answer, not a remembered one');

  events.splice(1, 3, ...MIDDLE_STALE());
  sameBatchIdentity();
  const stale = classifyLaneReplyEvents(events, FRESH, 1);
  assert.deepEqual(sorted(stale.coalesced), [1]);
  assert.deepEqual(sorted(stale.stale), [0, 1], 's1 is folded and superseded; the head is superseded');

  // What the lane answers the drain with follows the same batch, counts included.
  const taken = takeLaneEventBatch(events, FRESH, true, 1);
  assert.deepEqual(sorted(taken.skip), [0, 1], 'one index however many rules dropped it');
  assert.deepEqual([taken.coalesced, taken.stale], [1, 2], 'each rule counted for its own drops');
});

test('the answer belongs to the caller: fresh sets per call, the batch never written, no allocation when nothing drops', () => {
  const first = coalescedEventSkips([
    { t: 'ship:statsChanged', p: { shipId: 4 } },
    { t: 'ship:statsChanged', p: { shipId: 4 } },
  ]);
  const second = coalescedEventSkips([
    { t: 'credits:changed', p: {} },
    { t: 'ship:slotsChanged', p: { shipId: 8 } },
    { t: 'ship:slotsChanged', p: { shipId: 8 } },
  ]);
  assert.deepEqual([...first], [0], 'an earlier answer is not cleared or rewritten by a later call');
  assert.deepEqual([...second], [1]);
  assert.notEqual(first, second, 'each call answers with its own set');
  assert.equal(coalescedEventSkips([
    { t: 'ship:statsChanged', p: { shipId: 1 } },
    { t: 'ship:statsChanged', p: { shipId: 2 } },
  ]), null, 'one copy per ship folds nothing');
  assert.equal(coalescedEventSkips([
    { t: 'ship:statsChanged', p: {} },
    { t: 'ship:statsChanged', p: null },
  ]), null, 'a payload naming no ship never folds');

  // A frozen batch classifies without a write, at any depth.
  const deepFreeze = (value) => {
    if (value && typeof value === 'object') {
      Object.freeze(value);
      Object.values(value).forEach(deepFreeze);
    }
    return value;
  };
  const frozen = deepFreeze(batchWith(MIDDLE_STALE()));
  assertParity(frozen, { simTime: FRESH, playerId: 1 }, 'frozen batch');

  // Nothing to drop: one shared frozen answer, whatever the batch.
  const keepAll = takeLaneEventBatch([{ t: 'entity:killed', p: { id: 3 }, s: OLD }], FRESH, true, 1);
  assert.equal(keepAll, takeLaneEventBatch([{ t: 'audio:cue', p: {}, s: FRESH }], FRESH, true, 7));
  assert.equal(keepAll, takeLaneEventBatch(batchWith(MIDDLE_STALE()), NaN, false, 1),
    'no table time and a batch the drain does not fold: nothing can drop');
  assert.deepEqual(keepAll, { skip: null, coalesced: 0, stale: 0 });
  assert.ok(Object.isFrozen(keepAll));
});

test('the counts are exact through the merge: one event dropped by both rules skips once and counts twice', () => {
  const { coalesced, stale } = classifyLaneReplyEvents(batchWith(MIDDLE_STALE()), FRESH, 1);
  assert.deepEqual(sorted(coalesced), [1]);
  assert.deepEqual(sorted(stale), [0, 1]);
  const taken = takeLaneEventBatch(batchWith(MIDDLE_STALE()), FRESH, true, 1);
  assert.deepEqual(sorted(taken.skip), [0, 1], 'the replay skips index 1 once');
  assert.deepEqual([taken.coalesced, taken.stale], [1, 2]);
  assert.equal(9 - taken.skip.size, 7, 'seven events reach the listeners');
});

test('the fold is the caller\'s rule: a batch of eight never folds, however many copies repeat', () => {
  const repeated = (fillers) => [
    { t: 'ship:statsChanged', p: { shipId: 9, n: 's1' }, s: FRESH },
    { t: 'ship:statsChanged', p: { shipId: 9, n: 's2' }, s: FRESH },
    ...cues(FRESH, fillers),
  ];
  const eight = repeated(6);
  assert.equal(eight.length, 8);
  assert.deepEqual(takeLaneEventBatch(eight, FRESH, false, 1), { skip: null, coalesced: 0, stale: 0 },
    'fresh, and under the drain\'s fold threshold: every copy replays');
  const nine = repeated(7);
  const taken = takeLaneEventBatch(nine, FRESH, true, 1);
  assert.deepEqual(sorted(taken.skip), [0], 'the same copy in a batch of nine folds');
  assert.deepEqual([taken.coalesced, taken.stale], [1, 0], 'and it is a fold, not a shed');
});

test('missing sim time: age needs both a clock and an emit time; with either missing only the caller\'s behind-flag sheds', () => {
  const cue = (n, s) => (s === undefined ? { t: 'audio:cue', p: { n } } : { t: 'audio:cue', p: { n }, s });
  const events = [cue('no-emit-time'), cue('quarter', 0.75), cue('inside', 0.7501), cue('ahead', 1.5)];
  // No clock and not behind: nothing is stale. Behind without a clock: every cosmetic goes.
  assert.equal(classifyLaneReplyEvents(events, null, 1).stale, null);
  assert.deepEqual(sorted(classifyLaneReplyEvents(events, null, 1, true).stale), [0, 1, 2, 3]);
  // With the clock at one second: exactly a quarter second behind is stale, a hair less is not,
  // ahead of the clock is not; the behind-flag is ignored, and an event without an emit time
  // follows the behind-flag alone.
  assert.deepEqual(sorted(classifyLaneReplyEvents(events, 1, 1).stale), [1]);
  assert.deepEqual(sorted(classifyLaneReplyEvents(events, 1, 1, true).stale), [0, 1]);
  // The lane has no behind-flag: without a table time nothing is stale, however late the event,
  // and the fold still runs.
  const late = [...cues(OLD), ...MIDDLE_STALE().slice(0, 2)];
  for (const unknown of [NaN, undefined, null]) {
    const taken = takeLaneEventBatch(late, unknown, true, 1);
    assert.deepEqual(sorted(taken.skip), [4], `table time ${String(unknown)}: only the fold drops`);
    assert.deepEqual([taken.coalesced, taken.stale], [1, 0]);
  }
  const measured = takeLaneEventBatch(late, 1, true, 1);
  assert.deepEqual(sorted(measured.skip), [0, 1, 2, 3, 4]);
  assert.deepEqual([measured.coalesced, measured.stale], [1, 5]);
});

test('player ids of every kind: the player\'s hits always count and the player\'s own ship compares strictly', () => {
  const events = [
    { t: 'ship:appearanceChanged', p: { id: 0, n: 'zero-first' }, s: OLD, shipAppearanceGeneration: 3 },
    { t: 'ship:appearanceChanged', p: { id: 0, n: 'zero-last' }, s: OLD, shipAppearanceGeneration: 3 },
    { t: 'ship:livingHullChanged', p: { id: '1', n: 'text-one-first' }, s: OLD, shipAppearanceGeneration: 3 },
    { t: 'ship:livingHullChanged', p: { id: '1', n: 'text-one-last' }, s: OLD, shipAppearanceGeneration: 3 },
    { t: 'ship:massChanged', p: { id: 1, n: 'one-first' }, s: OLD, shipAppearanceGeneration: 3 },
    { t: 'ship:massChanged', p: { id: 1, n: 'one-last' }, s: OLD, shipAppearanceGeneration: 3 },
    { t: 'ship:massChanged', p: { id: 5, playerId: 0, n: 'names-player-zero' }, s: OLD },
    { t: 'ship:massChanged', p: { id: 5, playerInvolved: true, n: 'player-involved' }, s: OLD },
    { t: 'ship:massChanged', p: { id: 5, playerId: null, n: 'names-no-player' }, s: OLD },
    { t: 'physics:impact', p: { playerInvolved: true, n: 'player-hit' }, s: OLD },
    { t: 'physics:impact', p: { playerInvolved: false, n: 'ambient' }, s: OLD },
    { t: 'entity:killed', p: { id: 3, n: 'kill' }, s: OLD },
    { t: 'audio:cue', p: { n: 'no-emit-time' } },
  ];
  const indexOf = (n) => events.findIndex((ev) => ev.p.n === n);
  const PLAYER_IDS = [null, undefined, 0, 1, '1', 999, NaN];
  for (const playerId of PLAYER_IDS) {
    const label = `playerId ${String(playerId)}`;
    assertParity(events, { simTime: FRESH, playerId }, label);
    const { skip } = takeLaneEventBatch(events, FRESH, true, playerId);
    // Always replayed, whoever the player is: the player's hit, every payload naming a player,
    // gameplay, and an event with no emit time.
    for (const n of ['player-hit', 'names-player-zero', 'player-involved', 'kill', 'no-emit-time']) {
      assert.ok(!skip.has(indexOf(n)), `${label}: ${n} replays`);
    }
    assert.ok(skip.has(indexOf('ambient')), `${label}: an ambient stale impact is shed`);
    // The player's own ship keeps every stale copy — for exactly that id: 0 is a player id, and
    // null, 1 and '1' are not each other's ships.
    assert.equal(skip.has(indexOf('zero-first')), playerId !== 0, `${label}: first copy for ship 0`);
    assert.equal(skip.has(indexOf('text-one-first')), playerId !== '1', `${label}: first copy for ship '1'`);
    assert.equal(skip.has(indexOf('one-first')), playerId !== 1, `${label}: first copy for ship 1`);
  }
  const skippedFor = (playerId) => sorted(takeLaneEventBatch(events, FRESH, true, playerId).skip);
  assert.deepEqual(skippedFor(0), [2, 4, 10]);
  assert.deepEqual(skippedFor(1), [0, 2, 10]);
  assert.deepEqual(skippedFor('1'), [0, 4, 10]);
  assert.deepEqual(skippedFor(null), [0, 2, 4, 10]);
});

test('seeded random batches: the pass, the take and the reference agree on every drop and count', () => {
  let seed = 0x005f19e0;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const TYPES = [...FOLDED_TYPES, ...SUPERSEDED_TYPES, ...CUE_TYPES, 'physics:impact', 'entity:killed', 'credits:changed'];
  const IDS = [0, 1, 9, '7'];
  const TIMES = [OLD, FRESH, FRESH - 0.25, FRESH - 0.2, undefined, FRESH + 1];
  const randomBatch = () => {
    const events = [];
    const length = 1 + Math.floor(rand() * 24);
    for (let i = 0; i < length; i++) {
      if (rand() < 0.04) { events.push(null); continue; } // a hole in the buffer
      const roll = rand();
      let p;
      if (roll < 0.05) p = null;
      else if (roll < 0.08) p = false;
      else if (roll < 0.11) p = 0;
      else {
        p = {};
        if (rand() < 0.85) p[rand() < 0.5 ? 'shipId' : 'id'] = pick(IDS);
        if (rand() < 0.15) p.entityId = pick(IDS);
        if (rand() < 0.2) p.playerInvolved = rand() < 0.5;
        if (rand() < 0.2) p.playerId = pick([0, 1, 999, null]);
      }
      const ev = { t: pick(TYPES), p };
      if (rand() < 0.85) ev.s = pick(TIMES);
      if (rand() < 0.5) ev.shipAppearanceGeneration = pick([1, 41, 42]);
      events.push(ev);
    }
    return events;
  };
  const CASES = [
    { simTime: FRESH, playerId: 1 },
    { simTime: FRESH, playerId: 0, coalesce: false },
    { simTime: FRESH, playerId: '7' },
    { simTime: null, playerId: 999 },
    { simTime: null, behind: true },
  ];
  for (let batch = 0; batch < 250; batch++) {
    const events = randomBatch();
    for (const options of CASES) assertParity(events, options, `batch ${batch}`);
  }
});

// ---- 2. the real drain, answering through the real take ------------------------------------------

function stubJournal() {
  let write = 0;
  return {
    applyPack(pack) { write = pack.end; },
    applyRebuildPack({ end }) { write = end; return []; },
    getWriteSequence: () => write, getRebuildGeneration: () => 1, visitRange() {},
  };
}

/** A render table reader over a hand-moved slot: tick 40 publishes sim time 40/60. */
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

/** One turn of bus events written into the ring by the real turn publisher, plus the durable that opens it. */
function spillTurn(producer, events) {
  // The envelope the worker stamps on every event it publishes.
  const stamped = events.map((ev) => ({ lane: 'sim', m: 'flight', es: 0, ...ev }));
  writeLeanTurnRecords(producer, { tick: 10, stateTick: 10, simTime: OLD, lifecycleGeneration: 0,
    pack: { count: 0, start: 0, end: 0 }, events: stamped }, { boundaries: [], durableSequence: 0 });
  return { kind: LEAN_DURABLE_KIND, sequence: 0, spill: producer.takeSpill() };
}

/** The real drain over a stub lane whose only live hook is the real take. */
function drainRig({ table = null, listenerCostMs = 0 } = {}) {
  const takes = [];
  const heard = [];
  let now = 0;
  const { producer, consumer } = createSimEventRing({ capacity: 1 << 20, shared: false });
  const transport = createLeanTransport({
    consumer, tableReader: table ? table.reader : null,
    journal: stubJournal(), entities: new Map(),
    lane: {
      lifecycleGeneration: () => 0,
      applyOpen() {}, applySpawnInfo() {}, destroyEntities() {}, retireMissingFullRebuild() {}, applyWeaponVfx() {},
      applyVitals() {}, applyPre() {}, reconcile() {}, beginEvents() {}, endEvents() {}, applyPost() {},
      closeTurn() {}, pushCompletedTick() {},
      takeEventBatch(events, newestSimTime, coalesce) {
        takes.push({ events, newestSimTime, coalesce });
        return takeLaneEventBatch(events, newestSimTime, coalesce, 1);
      },
      replayEvent(ev) { heard.push(ev.p.n); now += listenerCostMs; },
    },
    now: () => now,
  });
  const drainIdle = (budgetMs) => {
    let guard = 0;
    do { transport.drain(budgetMs); } while (transport.hasPendingWork() && guard++ < 100);
    assert.equal(transport.hasPendingWork(), false, 'the drain ran idle');
  };
  const counters = () => {
    const { eventsReplayed, cosmeticShed } = transport.diagnostics();
    return [eventsReplayed, cosmeticShed];
  };
  return { transport, producer, takes, heard, drainIdle, counters };
}

test('the drain takes each batch once — across budget slices too — and its counters are exact', () => {
  const table = fakeTable();
  table.tick = 40;
  // 1 ms per listener against the 0.3 ms frame budget: every drain after the first event pauses.
  const rig = drainRig({ table, listenerCostMs: 1 });
  rig.transport.readTable();

  rig.transport.receiveDurable(spillTurn(rig.producer, batchWith(MIDDLE_FRESH())));
  rig.drainIdle(0.3);
  assert.equal(rig.takes.length, 1, 'one take for the whole batch');
  const [first] = rig.takes;
  assert.equal(first.newestSimTime, FRESH, 'age is measured against the newest table tick');
  assert.equal(first.coalesce, true, 'nine events: over the fold threshold');
  assert.equal(first.events.length, 0, 'the take got the drain\'s own buffer: cleared once the batch replayed');
  assert.ok(rig.transport.diagnostics().eventSlices > 0, 'and the replay paused between events on that one answer');
  assert.deepEqual(rig.heard, ['head', 's2', 'mid', 'fill-0', 'fill-1', 'fill-2', 'fill-3', 'tail'],
    'the first stats copy folded; everything else in buffer order');
  assert.deepEqual(rig.counters(), [8, 0]);

  // The next batch keeps the first and last event and changes the middle.
  rig.heard.length = 0;
  rig.transport.receiveDurable(spillTurn(rig.producer, batchWith(MIDDLE_STALE())));
  rig.drainIdle(0.3);
  assert.equal(rig.takes.length, 2, 'one take for the next batch');
  assert.equal(rig.takes[1].coalesce, true);
  assert.deepEqual(rig.heard, ['s2', 'mid', 'fill-0', 'fill-1', 'fill-2', 'fill-3', 'tail'],
    'the head is superseded and the first stats copy folded');
  assert.deepEqual(rig.counters(), [15, 2], 'events replayed 8 + 7; shed 0 + 2 (head, s1)');
});

test('the drain without a table: no clock to age against, and a batch of eight is not folded', () => {
  const rig = drainRig();
  rig.transport.receiveDurable(spillTurn(rig.producer, [...MIDDLE_STALE(), ...cues(FRESH, 4), TAIL()]));
  rig.drainIdle(Infinity);
  assert.equal(rig.takes.length, 1);
  assert.ok(Number.isNaN(rig.takes[0].newestSimTime), 'no table: no sim time to measure age against');
  assert.equal(rig.takes[0].coalesce, false, 'eight events: under the fold threshold');
  assert.deepEqual(rig.heard, ['s1', 's2', 'mid', 'fill-0', 'fill-1', 'fill-2', 'fill-3', 'tail'],
    'stale as they are, with no clock nothing is shed and nothing folds');
  assert.deepEqual(rig.counters(), [8, 0]);

  rig.heard.length = 0;
  rig.transport.receiveDurable(spillTurn(rig.producer, [...MIDDLE_STALE(), ...cues(FRESH, 5), TAIL()]));
  rig.drainIdle(Infinity);
  assert.equal(rig.takes.length, 2);
  assert.equal(rig.takes[1].coalesce, true, 'nine events: over the fold threshold');
  assert.deepEqual(rig.heard, ['s2', 'mid', 'fill-0', 'fill-1', 'fill-2', 'fill-3', 'fill-4', 'tail'],
    'the fold runs without a table; the stale shed does not');
  assert.deepEqual(rig.counters(), [16, 0]);
});

// ---- 3. the real lane, through the real turn publisher -------------------------------------------

// The lane harness of test/night-t05.test.mjs (fake port, the durable spill fed by hand, frames
// pumped with prepareWithoutAdvance), copied so this file owns its fixtures.
function makeLane(t, { combatDraw = false, initParts = null, leanTransport = null } = {}) {
  const posts = [];
  let receive = null;
  const state = {
    entities: new Map(),
    entityList: [],
    settings: { controls: { mouse: {} } }, mode: 'flight',
    render: {},
    meta: { seed: 1 }, input: {}, ui: { screenStack: [] },
    tick: 0, simTime: 0, accumulator: 0, timeScale: 1, world: {},
  };
  const bus = createBus();
  const lane = createSimLaneRuntime({
    state, registry: {}, bus,
    flags: { lane: 'worker', warnings: [], sab: false, sabEnvelope: false },
    clockMode: 'worker-local',
    channelFactory: () => ({
      ...(initParts ? { simInitParts: initParts } : {}),
      terminate() {},
      post(msg) { posts.push(msg); },
      onMessage(h) { receive = h; },
    }),
  });
  assert.ok(lane, 'worker lane runtime installed');
  t.after(() => {
    try { lane.close(); } catch (_) { /* teardown is best-effort */ }
  });
  receive({ kind: 'ready', seq: posts[0].seq,
    leanTransport: leanTransport ?? { enabled: true, renderTable: false },
    combatDrawPackets: combatDraw ? COMBAT_DRAW_PACKET_SCHEMA : undefined });
  return {
    state, bus, eventRing: posts[0].eventRing,
    pump: () => lane.runner.prepareWithoutAdvance(),
    diag: () => lane.getDiagnostics(),
    receive: (msg) => receive(msg),
  };
}

// A lane whose newest render-table tick is `tick`, so the lane ages cosmetics against tick/60.
function tableLane(t, tick = 40) {
  const parts = buildSimInitParts();
  const h = makeLane(t, {
    combatDraw: true, initParts: parts,
    leanTransport: { enabled: true, renderTable: true, renderRoster: true },
  });
  const actor = {
    ...makeShipEntitySpec('ship_kestrel', {
      isPlayer: true, factionId: 'faction_free', appearance: defaultShipAppearance('ship_kestrel'),
      fittings: fittingsFromDefaultModules('ship_kestrel', NEW_GAME.fittedModules),
    }),
    id: 1, occupantGeneration: 41, alive: true,
    flags: { boosting: true }, pitch: 0, bank: 0, vel: { x: 3, y: 0, z: 0 },
    pos: { x: 10, y: 0, z: 0 }, rot: 0, hull: 100, hullMax: 100, shield: 50, shieldMax: 50,
  };
  const source = { playerId: 1, entityList: [actor], entities: new Map([[1, actor]]), tick, simTime: tick / 60 };
  const writer = createRenderTableWriter(parts.renderTableDescriptor);
  h.state.playerId = 1;
  writer.writeTick(source, tick, tick / 60, 0, null,
    { lifecycleGeneration: 0, stepCount: tick, appliedCommandSequence: 0 });
  return h;
}

// Pump until the transport has nothing buffered, held or queued (each pump applies at least one
// waiting event, so the bound only turns a stuck drain into a failure instead of a hang).
function drainLeanIdle(h) {
  const pending = () => {
    const tr = h.diag().lean.transport;
    return tr.bufferedEvents > 0 || tr.held != null || tr.durablesQueued > 0
      || tr.ring.pendingSpillBatches > 0 || tr.openTurnRecords > 0;
  };
  let guard = 0;
  while (pending() && guard++ < 400) h.pump();
}

test('live lane: each published batch replays from its own events, in order, with exact counters', (t) => {
  const h = tableLane(t);
  const producer = new SimEventRingProducer(h.eventRing);
  const heard = [];
  for (const type of ['ship:appearanceChanged', 'ship:statsChanged', 'audio:cue']) {
    h.bus.on(type, (payload) => heard.push(payload?.n));
  }
  /** Publish one batch for `playerId`; return what the lane did beside what the rules say. */
  const play = (events, playerId) => {
    h.state.playerId = playerId;
    const before = h.diag().lean.transport;
    heard.length = 0;
    h.pump(); // frame boundary just served: the drain runs inside the frame budget
    h.receive(spillTurn(producer, events));
    drainLeanIdle(h);
    const after = h.diag().lean.transport;
    assert.equal(after.bufferedEvents, 0, 'the batch replayed whole');
    assert.equal(after.openTurnRecords, 0, 'and its turn closed');
    const reference = referenceDrops(events, { simTime: FRESH, playerId });
    const skip = unionOf(reference.coalesced, reference.stale);
    return {
      heard: [...heard],
      expected: events.filter((_, i) => !skip.has(i)).map((ev) => ev.p.n),
      replayed: after.eventsReplayed - before.eventsReplayed,
      expectedReplayed: events.length - skip.size,
      shed: after.cosmeticShed - before.cosmeticShed,
      expectedShed: sizeOf(reference.stale),
    };
  };
  const check = (result, label) => {
    assert.deepEqual(result.heard, result.expected, `${label}: kept events, in buffer order`);
    assert.equal(result.replayed, result.expectedReplayed, `${label}: events replayed`);
    assert.equal(result.shed, result.expectedShed, `${label}: events shed`);
  };

  // Four batches with the same first and last event. The middle changes, and with it what the
  // lane folds and what it sheds; the last of them is the first again.
  const fresh = play(batchWith(MIDDLE_FRESH()), 1);
  check(fresh, 'fresh middle');
  assert.deepEqual(fresh.heard, ['head', 's2', 'mid', 'fill-0', 'fill-1', 'fill-2', 'fill-3', 'tail']);
  assert.deepEqual([fresh.replayed, fresh.shed], [8, 0]);

  const stale = play(batchWith(MIDDLE_STALE()), 1);
  check(stale, 'stale middle');
  assert.deepEqual(stale.heard, ['s2', 'mid', 'fill-0', 'fill-1', 'fill-2', 'fill-3', 'tail']);
  assert.deepEqual([stale.replayed, stale.shed], [7, 2], 'head and s1 shed; s1 also folded, skipped once');

  const otherShip = play(batchWith(MIDDLE_STALE_OTHER_SHIP()), 1);
  check(otherShip, 'stale middle, another ship');
  assert.deepEqual(otherShip.heard, ['s1', 's2', 'mid', 'fill-0', 'fill-1', 'fill-2', 'fill-3', 'tail'],
    's1 folds under nothing now, so it replays; only the head is superseded');
  assert.deepEqual([otherShip.replayed, otherShip.shed], [8, 1]);

  const again = play(batchWith(MIDDLE_FRESH()), 1);
  check(again, 'fresh middle again');
  assert.deepEqual(again.heard, fresh.heard, 'the first answer again, not a remembered batch');

  // The player id is read when the batch is taken: for the player who owns ship 7 every copy for
  // that ship is the player's own and replays.
  const ownShip = play(batchWith(MIDDLE_STALE()), 7);
  check(ownShip, 'the player owns ship 7');
  assert.deepEqual(ownShip.heard, ['head', 's2', 'mid', 'fill-0', 'fill-1', 'fill-2', 'fill-3', 'tail']);
  assert.deepEqual([ownShip.replayed, ownShip.shed], [8, 1]);

  // Player id 0 is a player: for that player every copy for ship 0 is the player's own ship.
  const zeroBatch = () => [
    HEAD(), ...MIDDLE_STALE(),
    { t: 'ship:appearanceChanged', p: { id: 0, n: 'zero-first' }, s: OLD, shipAppearanceGeneration: 3 },
    { t: 'ship:appearanceChanged', p: { id: 0, n: 'zero-last' }, s: OLD, shipAppearanceGeneration: 3 },
    ...cues(FRESH), TAIL(),
  ];
  const zeroOther = play(zeroBatch(), 1);
  check(zeroOther, 'ship 0 belongs to nobody');
  assert.deepEqual(zeroOther.heard, ['s2', 'mid', 'zero-last', 'fill-0', 'fill-1', 'fill-2', 'fill-3', 'tail']);
  const zeroOwn = play(zeroBatch(), 0);
  check(zeroOwn, 'player 0 owns ship 0');
  assert.deepEqual(zeroOwn.heard, ['s2', 'mid', 'zero-first', 'zero-last', 'fill-0', 'fill-1', 'fill-2', 'fill-3', 'tail']);
});
