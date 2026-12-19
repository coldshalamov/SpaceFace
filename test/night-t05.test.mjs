// T05 (LIFE-27): one reply's events were classified by two full reverse passes in
// simLaneMain.js before replay — coalescedEventSkips (newest stats/cargo/slots per
// ship wins) and staleCosmeticDrops (quarter-second stale cosmetic shed) — plus a
// dev-only forward noteEvents pass. Fusion target: ONE record traversal per reply
// batch feeding both predicates, with identical drop sets, identical emission
// order, no new drop predicate, and unchanged budget-slice behaviour.
//
// Before counts on the 12-event fixture in (a), traced event-by-event through
// the pre-fusion code (base 6bcb89e8 simLaneMain.js):
//   coalescedEventSkips: 12 record visits; ev.t x12 (one has() per event) + x3
//     more ev.t reads building keys for the coalesced-type events with ids
//     (indices 0, 5, 11); ev.p x6 (before:144 reads ev.p TWICE per coalesced
//     event — condition plus inner operand — x3 events). Last stats copy per
//     ship wins, so drops = {0, 5}.
//   staleCosmeticDrops: 12 record visits; ev.s x24 (before:1571 condition
//     read + before:1572 arithmetic read, x12 — every fixture s is finite and
//     authoritativeSim is set, so the branch read always runs). Only the 9
//     OLD events read ev.t further: superseded has() x9, impact === x4
//     (indices 4, 6, 7, 10), stale-cue has() x2 (indices 7, 10), key-build
//     re-reads x3 (before:1582 at indices 11, 3, 2) = 18; ev.p x7 (superseded
//     path x5 at indices
//     11, 9, 8, 3, 2 + impact path ev.p?.playerInvolved x2 at 4, 6);
//     shipAppearanceGeneration x3 (key builds only where the stale gate,
//     player-directed check and player-own-ship check all pass: 11, 3, 2).
//     Drops = {2, 6, 7}: 3 claims the appearance key for id 7/gen 41, 2 is
//     superseded; 6 is an ambient stale impact; 7 is a stale cue. Index 8
//     (player's own ship) and 9 (payload names playerId 999) replay; 4 is
//     player-involved; 11 claims the stats key for ship 9 (0 and 5 are fresh,
//     so they never reach the key set).
//   Before totals (classifier only): 24 visits, ev.t=33 (15 + 18), ev.s=24,
//     ev.p=13 (6 + 7), gen=3 — 73 event-field reads over two traversals.
// After (one scanReplyEvents traversal): 12 visits, ev.t=12, ev.s=12.
//   ev.p x9 in the scan: one shared read per event passing the sup/coa/impact
//   gate (indices 0, 2, 3, 4, 5, 6, 8, 9, 11); the fresh cue (1) and the kill
//   (10) continue before any p read, and player flags/id come from the local
//   p, not fresh reads. The stale phase then reads only scan arrays.
//   gen x6 in the scan: stale keys are built for every superseded event with
//   an id that is not player-directed, before staleness and before the
//   player-own-ship check (the scan takes no playerId): fresh stats 0, 5,
//   stale stats 11, appearances 2, 3, and player-own 8 (its key is built,
//   then discarded by id === playerId in the stale phase). Index 9 is
//   player-directed, so no key/gen read. Gen honestly rises 3 -> 6.
//   Classifier-only totals after: 12 visits, t=12, s=12, p=9, gen=6 (39
//   field reads, down from 73; p moves 13 -> 9, s halves 24 -> 12, gen rises).
// The (a) assertion below measures AFTER its kept-payload projection, whose
// ev.p.n reads charge the counted getters x7 more (kept indices 1, 3, 4, 8,
// 9, 10, 11; the projection reads no t/s/gen). Measured at that point the
// frozen counts are p=16 (9 scan + 7 projection) and the before-equivalent
// would be p=20 (13 + 7), t=33, s=24, gen=3 (80 reads). No per-field halving
// is claimed: traversals halve, t falls, total reads fall; p is ~flat and
// gen rises. This block still fails on the pre-fusion code: the
// classifyLaneReplyEvents export is absent there (first assertion).
// noteEvents (dev-window telemetry, zero cost when window is undefined) is not
// fused: it runs only under __SF_DEBUG_LANE__ and its forward order is debug-log
// surface, not game behaviour.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createSimLaneRuntime, coalescedEventSkips } from '../src/core/simLaneMain.js';
import * as simLane from '../src/core/simLaneMain.js';
import { createLeanTurnPublisher, writeLeanTurnRecords } from '../src/core/leanTurnPublish.js';
import { LEAN_DURABLE_KIND } from '../src/core/simGameplayFactChannel.js';
import { SimEventRingProducer } from '../src/core/simEventRing.js';
import { createRenderTableWriter } from '../src/core/renderTable.js';
import { buildSimInitParts } from '../src/runtime/simWorkerChannel.js';
import { COMBAT_DRAW_PACKET_SCHEMA } from '../src/runtime/combatDrawPacket.js';
import { defaultShipAppearance } from '../src/core/shipAppearance.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/ships.js';

// Minimal lane harness copied from test/sim-lane-reply-steps.test.mjs (fake port,
// clockTick/spill replies fed by hand, frames pumped with prepareWithoutAdvance).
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
    leanTransport: leanTransport ?? { enabled: true, ringMode: 'spill', renderTable: false },
    combatDrawPackets: combatDraw ? COMBAT_DRAW_PACKET_SCHEMA : undefined });
  const diag = () => lane.getDiagnostics();
  const pump = () => lane.runner.prepareWithoutAdvance();
  const finish = () => {
    let guard = 0;
    while (diag().replySlices?.open && guard++ < 4000) pump();
  };
  return { posts, lane, state, bus, pump, finish, diag, receive: (msg) => receive(msg) };
}

// Publish a render-table tick so the lane's newest table sim time is `tick`/60:
// the stale shed measures event emit times against it (the real producer seam).
function tableLane(t, tick = 40) {
  const parts = buildSimInitParts();
  const h = makeLane(t, {
    combatDraw: true, initParts: parts,
    leanTransport: { enabled: true, ringMode: 'spill', renderTable: true, renderRoster: true, transferRoster: false },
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

const OLD = 10 / 60;
const FRESH = 40 / 60;
const KEPT_TAGS = ['cue-fresh', 'a3', 'imp-player', 'a8-player', 'm9', 'kill', 's11'];
const EVENT_TYPES = ['ship:appearanceChanged', 'ship:massChanged', 'ship:statsChanged',
  'audio:cue', 'physics:impact', 'entity:killed'];

// The mixed batch (see header for the per-index derivation). Player id is 1;
// authoritative sim time is FRESH (table tick 40), so OLD events are stale.
// Kept in order: 1 cue-fresh (fresh cue), 3 a3 (newest stale appearance for
// id 7/gen 41), 4 imp-player (stale but player-involved), 8 a8-player (player's
// own ship), 9 m9 (payload names a player), 10 kill (never shed), 11 s11
// (newest stats for ship 9 overall; stale but newest stale copy of its key).
// Dropped: 0, 5 (coalesced under 11), 2 (superseded stale appearance), 6
// (ambient stale impact), 7 (stale cue).
function mixedEvents(counted = null) {
  const raw = [
    { t: 'ship:statsChanged', p: { shipId: 9, n: 's0' }, s: FRESH },
    { t: 'audio:cue', p: { n: 'cue-fresh' }, s: FRESH },
    { t: 'ship:appearanceChanged', p: { id: 7, n: 'a2' }, s: OLD, shipAppearanceGeneration: 41 },
    { t: 'ship:appearanceChanged', p: { id: 7, n: 'a3' }, s: OLD, shipAppearanceGeneration: 41 },
    { t: 'physics:impact', p: { n: 'imp-player', playerInvolved: true }, s: OLD },
    { t: 'ship:statsChanged', p: { shipId: 9, n: 's5' }, s: FRESH },
    { t: 'physics:impact', p: { n: 'imp-ambient', playerInvolved: false }, s: OLD },
    { t: 'audio:cue', p: { n: 'cue-old' }, s: OLD },
    { t: 'ship:appearanceChanged', p: { id: 1, n: 'a8-player' }, s: OLD, shipAppearanceGeneration: 41 },
    { t: 'ship:massChanged', p: { id: 7, playerId: 999, n: 'm9' }, s: OLD, shipAppearanceGeneration: 41 },
    { t: 'entity:killed', p: { n: 'kill', id: 55 }, s: OLD },
    { t: 'ship:statsChanged', p: { shipId: 9, n: 's11' }, s: OLD },
  ];
  if (!counted) return raw.map((ev) => ({ lane: 'sim', m: 'flight', es: 0, ...ev }));
  return raw.map((ev) => {
    const o = {};
    for (const key of ['t', 'p', 's', 'shipAppearanceGeneration']) {
      Object.defineProperty(o, key, {
        enumerable: true,
        get() { counted[key]++; return ev[key]; },
      });
    }
    return o;
  });
}

function spillTurn(reply, { durableSequence = 0, durable = null } = {}) {
  const producer = new SimEventRingProducer(null);
  const pack = { count: 0, start: 0, end: 0 };
  writeLeanTurnRecords(producer, { tick: 10, stateTick: 10, simTime: OLD, lifecycleGeneration: 0, pack, ...reply },
    { boundaries: [], durableSequence });
  const msg = durable ?? { kind: LEAN_DURABLE_KIND, sequence: durableSequence };
  msg.spill = producer.takeSpill();
  return msg;
}

function drainUntilIdle(h) {
  const transport = () => h.diag().lean.transport;
  let guard = 0;
  while (transport().bufferedEvents > 0 && guard++ < 200) h.pump();
}

// drainUntilIdle alone can exit before records are taken into the turn: a
// budget stop after the open/pre markers (or during spawns) leaves
// bufferedEvents at 0 with work still pending in the consumer. This helper
// pumps on the transport's pending-work counters until the turn closes
// (held record, queued durable, undispatched spill and open-turn records
// all clear). Used by (b)/(d)/(e); (c) keeps drainUntilIdle above untouched
// because its slow listener guarantees bufferedEvents > 0 at the pause.
function drainLeanIdle(h) {
  const transport = () => h.diag().lean.transport;
  let guard = 0;
  for (;;) {
    const tr = transport();
    const pending = tr.bufferedEvents > 0 || tr.held != null || tr.durablesQueued > 0
      || tr.ring.pendingSpillBatches > 0 || tr.openTurnRecords > 0;
    if (!pending || guard++ >= 400) return;
    h.pump();
  }
}

test('(a) one traversal classifies coalescing and stale shed with exact field-read counts', () => {
  assert.equal(typeof simLane.classifyLaneReplyEvents, 'function',
    'the fused classifier exists (missing on the pre-fusion code: two separate passes)');
  const counts = { t: 0, p: 0, s: 0, shipAppearanceGeneration: 0 };
  const events = mixedEvents(counts);
  const { coalesced, stale } = simLane.classifyLaneReplyEvents(events, FRESH, 1);
  assert.deepEqual([...coalesced].sort((a, b) => a - b), [0, 5], 'coalesced drops unchanged');
  assert.deepEqual([...stale].sort((a, b) => a - b), [2, 6, 7], 'stale-shed drops unchanged');
  const dropped = new Set([...coalesced, ...stale]);
  assert.deepEqual(events.filter((_, i) => !dropped.has(i)).map((ev) => ev.p.n), KEPT_TAGS,
    'kept payloads in original relative order');
  // Measured here, after the kept-payload projection above charged ev.p x7
  // through the counted getters: scan p=9 + projection p=7 = 16 (see header
  // for the site-by-site trace and the honest before/after totals).
  assert.deepEqual(counts, { t: 12, p: 16, s: 12, shipAppearanceGeneration: 6 },
    'single scan at the traced read sites (header): visits 24->12, t 33->12, s 24->12, p 13->9 classifier-only (20->16 measured here), gen 3->6');
  // Compat: the long-standing exported coalesce probe keeps its exact contract.
  assert.deepEqual([...coalescedEventSkips(mixedEvents())].sort((a, b) => a - b), [0, 5]);
});

test('(a2) falsy non-nullish payloads claim their superseded key (before:1579 verbatim)', () => {
  // Separate array so (a)'s counted pins stay byte-identical. Unreachable on
  // today's live producers (object payloads only), but the exported
  // classifier's identical-predicate contract covers p in {false, 0, "", NaN}:
  // before:1579 `id = p && (p.shipId ?? p.id ?? p.entityId)` yields the falsy
  // payload ITSELF (false / 0), and before:1580 `id == null` is false for
  // both, so the event does NOT continue — it falls to before:1581-1584,
  // builds key t+'|'+id+'|'+(gen ?? ''), claims it (newest copy) and every
  // earlier stale copy of that key drops. Player-directed check at
  // before:1578 also skips cleanly (p falsy). Reverse derivation:
  //   i3 p=0 claims "ship:massChanged|0|";  i2 same key -> drop.
  //   i1 p=false claims "ship:appearanceChanged|false|"; i0 -> drop.
  // Gen is absent on every event, so ?? '' in both keys. Types are
  // superseded-only (never coalesced), so coalesced stays null. playerId=1:
  // neither false nor 0 equals it. Object-payload claiming unchanged is
  // already pinned by (a) (index 2 drops superseded under 3) — not repeated.
  const events = [
    { t: 'ship:appearanceChanged', p: false, s: OLD },
    { t: 'ship:appearanceChanged', p: false, s: OLD },
    { t: 'ship:massChanged', p: 0, s: OLD },
    { t: 'ship:massChanged', p: 0, s: OLD },
  ];
  const { coalesced, stale } = simLane.classifyLaneReplyEvents(events, FRESH, 1);
  assert.equal(coalesced, null, 'neither type is a coalesced type');
  assert.deepEqual([...stale].sort((a, b) => a - b), [0, 2],
    'falsy payload itself is the id: latest copy claims, earlier copy drops (before:1579-1584)');
});

test('(b) durable domain mirror emits before the kept events, in order, through the real lane', (t) => {
  // Feed shape, converged on the proven seams: lane/table construction and
  // pump-before-receive listen/collection are (c)'s shape (which passes) and
  // sim-lane-reply-steps' stale-shed test (makeLane with render table at tick
  // 40, writeTick, frame-boundary pump, receive, pump-drain). The durable
  // turn itself goes through the production publisher
  // (createLeanTurnPublisher.publish: buildLeanDurable assigns sequence 1,
  // writeLeanTurnRecords writes open/spawns/pre/events/post markers, spill
  // and ringSeq fields ride the same message) instead of a hand-assembled
  // durable literal, which never emitted. Before-code drain order per
  // writeLeanTurnRecords: open -> spawns/retire/visual/vitals (none here)
  // -> pre (applyDomainUpdates emits mission:updated) -> event replay on
  // the (a) skip sets (coalesce {0,5} + stale {2,6,7} against table tick
  // 40) -> post. Kept, re-derived event by event in (a): 1 cue-fresh,
  // 3 a3, 4 imp-player, 8 a8-player, 9 m9, 10 kill, 11 s11.
  const h = tableLane(t);
  const log = [];
  h.bus.on('mission:updated', (payload) => log.push(['mission:updated', payload]));
  for (const type of EVENT_TYPES) h.bus.on(type, (payload) => log.push(payload?.n));
  h.pump(); // frame boundary just served: the drain runs inside the frame budget
  const publisher = createLeanTurnPublisher(new SimEventRingProducer(null));
  const msg = publisher.publish({
    tick: 10, stateTick: 10, simTime: OLD, lifecycleGeneration: 0,
    pack: { count: 0, start: 0, end: 0 },
    events: mixedEvents(),
    domainUpdates: [{ segs: ['missions'], v: { questA: { title: 'T05' } } }],
  }, false);
  assert.ok(msg && msg.sequence === 1 && msg.spill, 'the publisher mints the sequence-1 durable with its spill');
  h.receive(msg);
  drainLeanIdle(h);
  assert.deepEqual(log, [
    ['mission:updated', { missionId: null, stationId: null }],
    ...KEPT_TAGS,
  ], 'durable mirror first (pre marker), then kept events in reply order');
  assert.equal(h.state.missions?.questA?.title, 'T05', 'the durable domain delta landed');
  assert.equal(h.diag().lean.transport.cosmeticShed, 3, 'indices 2, 6, 7 shed');
});

test('(b2) required outcomes stay sequence-gated behind the submitted picture, dispatched once', (t) => {
  const h = makeLane(t, { combatDraw: true });
  const { render } = h.state;
  let contextLost = true;
  render.admissionRunGeneration = 7;
  render.renderer = { getContext: () => ({ isContextLost: () => contextLost }) };
  h.pump();
  const received = [];
  h.bus.on('tether:broken', (event) => received.push(event));
  const payload = { actorId: 1, targetId: 45, targetGeneration: 2, attachmentId: 'att_1', reason: 'tether_cut' };
  h.receive({
    kind: 'requiredCombatOutcomes', epoch: 1, admissionGeneration: 7, records: [{
      kind: 'tether:broken', tick: 6, gameplayCommit: 8, sequence: 1, admissionGeneration: 7, payload,
    }],
  });
  const runner = h.lane.runner;
  const matched = { epoch: 1, admissionGeneration: 7, lifecycleGeneration: 0, coverageTick: 6,
    gameplayCommit: 8, outcomeSequence: 1 };
  runner.onPictureSubmitted(matched);
  assert.deepEqual(received, [], 'held while the recovered context has not drawn the packet');
  contextLost = false;
  runner.onPictureSubmitted(matched);
  assert.deepEqual(received, [payload], 'dispatched exactly when the picture lands');
  runner.onPictureSubmitted(matched);
  assert.deepEqual(received, [payload], 'sequence guard: a repeat submit never re-dispatches');
});

test('(c) budget-sliced replay emits a strict prefix, then completes identically', (t) => {
  const h = tableLane(t);
  const heard = [];
  const capture = (payload) => {
    heard.push(payload?.n);
    const until = performance.now() + 2;
    while (performance.now() < until) { /* slow listener: forces the drain to slice */ }
  };
  for (const type of EVENT_TYPES) h.bus.on(type, capture);
  h.pump(); // frame boundary just served: the durable drain runs inside the frame budget and slices
  h.receive(spillTurn({ events: mixedEvents() }));
  const transport = () => h.diag().lean.transport;
  assert.ok(transport().bufferedEvents > 0, 'the slow listener slices the first drain mid-turn');
  assert.deepEqual(heard, KEPT_TAGS.slice(0, heard.length),
    'everything emitted before the pause is an exact prefix of the full sequence');
  drainUntilIdle(h);
  assert.deepEqual(heard, KEPT_TAGS, 'resume completes the identical full sequence');
  assert.ok(transport().eventSlices > 0, 'the turn replayed across slices on the same skip set');
  assert.equal(transport().cosmeticShed, 3);
});

test('(d) entity id reuse: stale-life events drop, live generation emits, last pose wins', (t) => {
  const h = makeLane(t);
  const heard = [];
  for (const type of ['ship:appearanceChanged', 'ship:statsChanged']) {
    h.bus.on(type, (payload) => heard.push(payload?.n));
  }
  const info = (id, generation, x, z) => ({
    entityId: id, occupantGeneration: generation, type: 'ship',
    x, y: 0, z, radius: 1, vitals: { hull: 100 }, data: { name: `body-${generation}` },
  });
  const fresh = 12 / 60;
  // Before-code trace on this fixture (base 6bcb89e8, predicates identical):
  // spawns apply before events (writeLeanTurnRecords order), so both lives
  // land first and the live row for id 7 is generation 2 at (20, 3).
  //  - stats-gen1: carries NO shipAppearanceGeneration, so the replayLaneEvent
  //    generation guard skips it; it drops only by coalescing (statsChanged
  //    ship 7 key, last copy stats-gen2 wins). The transport computes
  //    coalescedSkips only for batches over 8 events, so the five fresh
  //    unlistened cue fillers below are load-bearing: at 4 events the
  //    pre-fusion code emitted stats-gen1 (parent base run). Stats events are
  //    coalescing-only shapes here — generation never sheds them.
  //  - app-gen1: drops in replayLaneEvent's generation guard (event gen 1
  //    !== live occupantGeneration 2). NOT the stale shed (this lane has no
  //    render table, so staleCosmeticSkips is null; s is fresh anyway) and
  //    NOT coalescing (appearanceChanged is not a coalesced type). The stale
  //    shed is age-based (250 ms vs the newest table tick); generation only
  //    enters its superseded key, it is not a life test.
  //  - app-gen2: guard passes (2 === 2) and emits.
  //  - stats-gen2: newest stats for ship 7; emits.
  const events = [
    { lane: 'sim', m: 'flight', es: 0, t: 'ship:statsChanged', p: { shipId: 7, n: 'stats-gen1' }, s: fresh },
    { lane: 'sim', m: 'flight', es: 0, t: 'ship:appearanceChanged', p: { id: 7, n: 'app-gen1' },
      s: fresh, shipAppearanceGeneration: 1 },
    { lane: 'sim', m: 'flight', es: 0, t: 'ship:appearanceChanged', p: { id: 7, n: 'app-gen2' },
      s: fresh, shipAppearanceGeneration: 2 },
    { lane: 'sim', m: 'flight', es: 0, t: 'ship:statsChanged', p: { shipId: 7, n: 'stats-gen2' }, s: fresh },
    // Fillers: fresh cues on a type this block does not listen to. They only
    // lift the batch past the transport's >8 coalesce cutoff (9 events).
    ...Array.from({ length: 5 }, (_, i) => ({
      lane: 'sim', m: 'flight', es: 0, t: 'audio:cue', p: { n: `filler-${i}` }, s: fresh,
    })),
  ];
  h.receive(spillTurn({
    tick: 12, stateTick: 12, simTime: fresh,
    spawnInfos: [info(7, 1, 10, 2), info(7, 2, 20, 3)],
    events,
  }));
  drainLeanIdle(h);
  assert.deepEqual(heard, ['app-gen2', 'stats-gen2'],
    'before-derived: gen-1 appearance drops by the replay generation guard against the live gen-2 row; gen-1 stats coalesces under gen-2 (batch over the >8 cutoff)');
  const row = h.state.entities.get(7);
  assert.equal(row?.occupantGeneration, 2, 'the second life owns the id');
  assert.deepEqual({ x: row.pos.x, z: row.pos.z }, { x: 20, z: 3 },
    'last committed pose is the gen-2 spawn pose, never coalesced away');
});

test('(e) worker loss mid-replay keeps the emitted prefix; a relaunched lane replays exactly once', (t) => {
  const h = tableLane(t);
  const heard = [];
  const capture = (payload) => {
    heard.push(payload?.n);
    const until = performance.now() + 2;
    while (performance.now() < until) { /* slow listener: forces the drain to slice */ }
  };
  for (const type of EVENT_TYPES) h.bus.on(type, capture);
  h.pump();
  h.receive(spillTurn({ events: mixedEvents() }));
  const pauseHeard = [...heard];
  assert.ok(h.diag().lean.transport.bufferedEvents > 0, 'replay paused mid-turn when the worker dies');
  assert.deepEqual(pauseHeard, KEPT_TAGS.slice(0, pauseHeard.length));
  // Lose the worker mid-replay (the channel termination seam: onChannelMessage
  // routes 'terminated' to failLane). A closed lane refuses the frame pump
  // itself (prepareWithoutAdvance -> assertLaneOpen), so pumping after loss
  // throws instead of draining — that refusal is the seam proving no further
  // replay can occur; the emitted prefix above stands exactly as-is.
  h.receive({ kind: 'terminated' });
  assert.equal(h.diag().closed, true);
  assert.match(h.diag().error ?? '', /terminated/);
  assert.throws(() => h.pump(), /closed/,
    'the closed lane refuses the frame pump: no drain path remains after loss');
  assert.deepEqual(heard, pauseHeard,
    'no duplicate or further emissions after loss: partial work stands, the rest never replays');

  // Relaunch is a fresh lane on the same proven (c) shape: its own turn
  // replays exactly once, in order.
  const h2 = tableLane(t);
  const heard2 = [];
  for (const type of EVENT_TYPES) h2.bus.on(type, (payload) => heard2.push(payload?.n));
  h2.pump();
  h2.receive(spillTurn({ events: mixedEvents() }));
  drainLeanIdle(h2);
  assert.deepEqual(heard2, KEPT_TAGS, 'relaunched lane emits the full sequence exactly once');
});
