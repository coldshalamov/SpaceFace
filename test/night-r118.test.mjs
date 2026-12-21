// R118 pins for src/systems/rookBooth.js update census (was a full entityList walk
// per calendar pass). The pass now harvests the published wrecks lane (list order)
// and then walks the list tail past the snapshot, where spawns from sale emits land
// (removal is deferred, so the list only grows mid-pass) — the same rows, in the
// same order, the old live-array walk reached later in the same pass.
//
// Screen notes (src/systems/rookBooth.js update, src/core/entityQuery.js):
// - Cadence: calendar clock (src/sim/schedule.js rookBooth rank 58, ~2 Hz cohort
//   pass), gated to Charon adventure before any roster read. No early exit: every
//   eligible wreck is judged each pass (walk-offs anywhere must lapse).
// - Predicate: rookBoothEligible = live + type 'wreck' + data/flags exclusions.
//   queryLane 'wrecks' is live + type only — a strict superset covering every
//   eligible row; _censusWreck keeps the eligibility gate (lane-inexact mutant
//   trace in the ineligible-hulls pin below).
// - Freshness: queryLane answers from the lane when the index is fresh and falls
//   back to the same filtered walk when it is not (cold pin below counts it).
// - Late work: census emits (delivered/appraised/countered/...) can spawn or mutate
//   later rows; snapshot-only mutant traces are pinned by the late-spawn and late
//   mutation pins below (both must land in ONE update call). No live producer
//   rewrites an entity's type, so there is no type-flip pin.
// Rigs adapted from test/rook-booth.test.mjs and test/rook-booth-expansion.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRookBooth } from '../src/systems/rookBooth.js';
import { ROOK_BOOTH } from '../src/data/rook.js';
import { rookPayoutCr, rookPadPosition } from '../src/characters/rookRules.js';
import { createBus } from '../src/core/eventBus.js';
import { makeEntity } from '../src/core/entity.js';
import { mulberry32 } from '../src/core/rng.js';
import {
  entityListWalkCount, noteEntityListPush, syncEntityListPositions, typeVersionKey,
} from '../src/core/entityQuery.js';

const PAD = rookPadPosition();

// Stand-in for core's spawn publication into the typed lanes: a spawn after the
// index is installed appends to byType/wrecks, bumps the wreck lane version, and
// stamps the list position — the same upkeep coreSystem runs on a live spawn.
function publish(state, e) {
  const idx = state.entityIndex;
  if (!idx || idx.ready !== true) return;
  let set = idx.byType.get(e.type);
  if (!set) { set = new Set(); idx.byType.set(e.type, set); }
  set.add(e);
  if (e.type === 'wreck') idx.wrecks.push(e);
  if (e.id != null) idx._indexedIds.add(e.id);
  idx._sourceLength = state.entityList.length;
  const k = typeVersionKey(e.type);
  idx.laneVersions[k] = (idx.laneVersions[k] || 0) + 1;
  noteEntityListPush(state.entityList, e);
}

// Minimal fresh index over the current roster (r117-style fake): the shape
// entityIndexFresh + queryLane('wrecks', 'list') actually read.
function installIndex(state) {
  const byType = new Map();
  const wrecks = [];
  const ids = new Set();
  for (const e of state.entityList) {
    if (!e || typeof e !== 'object') continue;
    if (e.type) {
      let set = byType.get(e.type);
      if (!set) { set = new Set(); byType.set(e.type, set); }
      set.add(e);
    }
    if (e.type === 'wreck' && e.alive !== false) wrecks.push(e);
    if (e.id != null && e.alive !== false) ids.add(e.id);
  }
  const idx = {
    __spacefaceEntityIndexV1: true, ready: true, version: 1, laneEpoch: 0,
    laneVersions: { [typeVersionKey('wreck')]: 1 },
    wrecks, byType, byTag: new Map(), _indexedIds: ids,
    _sourceList: state.entityList, _sourceLength: state.entityList.length,
  };
  state.entityIndex = idx;
  syncEntityListPositions(state.entityList);
  return idx;
}

function fixture({ seed = 0xC0FFEE } = {}) {
  const bus = createBus(), events = [];
  const state = {
    simTime: 1000, tick: 600, mode: 'flight', run: { kind: 'adventure' },
    world: { currentSectorId: ROOK_BOOTH.sectorId }, entities: new Map(), entityList: [],
    story: { flags: {} }, playerId: 7, ui: { docked: false },
    rng: mulberry32(seed >>> 0),
  };
  let id = 10;
  const helpers = {
    spawnEntity(spec) {
      const e = makeEntity({ ...spec, id: ++id });
      state.entities.set(e.id, e);
      state.entityList.push(e);
      publish(state, e);
      return e;
    },
    removeEntity(rid) { const e = state.entities.get(rid); if (e) e.alive = false; },
  };
  helpers.spawnEntity({ type: 'ship', id: 7, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 4, mass: 12, hull: 50, hullMax: 50, isPlayer: true });
  for (const t of [
    'comms:popup', 'economy:grantCredits', 'rookWreck:delivered', 'salvage:completed',
    'rookWreck:appraised', 'rookWreck:countered', 'offerLapsed', 'rookWreck:offerLapsed',
    'rookWreck:disputeFiled', 'rookWreck:padRefused', 'wreckMarket:rates',
  ]) bus.on(t, (p) => events.push([t, p]));
  const system = createRookBooth();
  system.init({ state, bus, helpers });
  const addWreck = (over = {}) => helpers.spawnEntity({
    type: 'wreck', pos: { x: PAD.x, z: PAD.z }, vel: { x: 0, z: 0 },
    radius: 30, mass: 1800, hull: 1, hullMax: 1, data: {}, ...over,
  });
  const grants = () => events.filter(([t]) => t === 'economy:grantCredits').map(([, p]) => p.amount);
  const delivered = () => events.filter(([t]) => t === 'rookWreck:delivered').map(([, p]) => p);
  return { bus, state, helpers, system, events, addWreck, grants, delivered };
}

// A non-wreck roster body whose every `type` read is counted. The old walk read
// type on every filler (rookBoothEligible's first gate); a data-accessor counter
// would read zero even there, because eligibility short-circuits before data.
function filler(counter, id) {
  const e = {
    id, alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    radius: 5, mass: 10, hull: 1, hullMax: 1, data: {},
  };
  Object.defineProperty(e, 'type', {
    configurable: true, enumerable: true,
    get() { counter.reads += 1; return 'asteroid'; },
  });
  return e;
}

function addFiller(f, counter, id) {
  const e = filler(counter, id);
  f.state.entities.set(e.id, e);
  f.state.entityList.push(e);
  return e;
}

function seedRookDeals(state, deals) {
  const m = state.story.rookMarket || (state.story.rookMarket = {
    schemaVersion: 1, offerSeq: 0, lastTickT: 0, stands: {},
  });
  m.stands.rook = {
    deals, massBought: 0, creditsPaid: 0, lastDealT: 0, walkOffs: 0,
    disputesFiled: 0, wantedMuteT: -Infinity, demand: 0, postedRate: 0.18,
  };
  return m.stands.rook;
}

// ── Populated roster: the lane answers, the cold walk still does ────────────────
test('indexed census reads zero fillers in a populated roster and sells in list order', () => {
  const f = fixture();
  const counter = { reads: 0 };
  const fillers = [];
  for (let i = 0; i < 600; i++) fillers.push(addFiller(f, counter, 7000 + i));
  const masses = [400, 900, 1800];
  const wrecks = masses.map((mass) => f.addWreck({ mass }));
  installIndex(f.state);

  counter.reads = 0;
  const walks0 = entityListWalkCount();
  f.system.update(0.5, f.state);
  const reads = counter.reads;
  const walks = entityListWalkCount() - walks0;
  assert.deepEqual(f.grants(), masses.map((m) => rookPayoutCr(m)), 'the three hulls pay in roster order');
  assert.ok(wrecks.every((w) => w.alive === false), 'every lane wreck at rest sold');
  assert.equal(reads, 0, 'published lane answers without touching the 600 fillers (was 600 type reads)');
  assert.equal(walks, 0, 'no full entityList walk under a fresh index');
  // Mutant trace: the pre-change full walk judged every filler — 600 type reads.
  let mutantReads = 0;
  for (const e of fillers) { void e.type; mutantReads += 1; }
  assert.equal(mutantReads, 600, 'mutant trace setup: old walk reads every filler');
  assert.ok(reads < mutantReads, 'live census undercuts the full-walk mutant');
});

test('cold census (no index) walks but settles the identical sales', () => {
  const f = fixture();
  const counter = { reads: 0 };
  for (let i = 0; i < 600; i++) addFiller(f, counter, 7000 + i);
  const masses = [400, 900, 1800];
  const wrecks = masses.map((mass) => f.addWreck({ mass }));
  assert.equal(f.state.entityIndex, undefined, 'cold harness: no published index');

  counter.reads = 0;
  const walks0 = entityListWalkCount();
  f.system.update(0.5, f.state);
  const reads = counter.reads;
  const walks = entityListWalkCount() - walks0;
  assert.deepEqual(f.grants(), masses.map((m) => rookPayoutCr(m)), 'fallback walk pays the indexed amounts');
  assert.ok(wrecks.every((w) => w.alive === false));
  assert.ok(reads >= 600, `fallback walk still judges every filler (reads ${reads})`);
  assert.ok(walks >= 1, 'fallback walk is counted honestly');
});

// ── Order: shuffle equivalence, indexed and cold ────────────────────────────────
function shuffledRun(indexed, massesInListOrder) {
  const f = fixture();
  const counter = { reads: 0 };
  let fid = 9000;
  const wrecks = [];
  for (const mass of massesInListOrder) {
    addFiller(f, counter, fid++);
    wrecks.push(f.addWreck({ mass }));
    addFiller(f, counter, fid++);
  }
  if (indexed) installIndex(f.state);
  f.system.update(0.5, f.state);
  return { f, wrecks };
}

for (const indexed of [true, false]) {
  const mode = indexed ? 'indexed' : 'cold';
  test(`${mode}: sale order follows roster order under both shuffles`, () => {
    const forward = shuffledRun(indexed, [400, 900, 1800]);
    assert.deepEqual(forward.f.delivered().map((p) => p.entityId), forward.wrecks.map((w) => w.id));
    assert.deepEqual(forward.f.grants(), [rookPayoutCr(400), rookPayoutCr(900), rookPayoutCr(1800)]);

    const reversed = shuffledRun(indexed, [1800, 900, 400]);
    assert.deepEqual(reversed.f.delivered().map((p) => p.entityId), reversed.wrecks.map((w) => w.id));
    assert.deepEqual(reversed.f.grants(), [rookPayoutCr(1800), rookPayoutCr(900), rookPayoutCr(400)],
      'reversed roster reverses the book exactly — the lane keeps list order');
  });
}

// ── Predicate exactness: the type-only lane must not widen the book ────────────
test('lane-inexact mutant guard: ineligible wrecks in the lane never sell', () => {
  const f = fixture();
  const mission = f.addWreck({ data: { missionId: 'm_1' } });
  const claimed = f.addWreck({ data: { rookClaimed: true } });
  const unique = f.addWreck({ data: { persistenceOwner: 'uniqueWrecks', uniqueWreckId: 'uw_1' } });
  const dead = f.addWreck();
  dead.alive = false;
  const fair = f.addWreck({ mass: 400 });
  const idx = installIndex(f.state);
  idx.wrecks.push(dead); // a stale lane row: gather + gate must both skip it
  f.system.update(0.5, f.state);
  // Mutant trace: selling lane rows without rookBoothEligible pays mission+claimed+
  // unique too (4 grants); the gate pays only the fair hull.
  assert.deepEqual(f.grants(), [rookPayoutCr(400)]);
  assert.equal(fair.alive, false);
  assert.equal(mission.alive, true, 'mission wreck untouched');
  assert.equal(claimed.alive, true, 'claimed wreck untouched');
  assert.equal(unique.alive, true, 'unique wreck untouched');
  assert.equal(dead.alive, false, 'dead wreck stays dead, unsold');
});

// ── Ring edge and the stationary large body (indexed) ───────────────────────────
test('indexed edge law: center inside sells, center outside does not — radius never reaches', () => {
  const f = fixture();
  const insideEdge = f.addWreck({ pos: { x: PAD.x + ROOK_BOOTH.padRadius - 1, z: PAD.z } });
  const exactEdge = f.addWreck({ pos: { x: PAD.x + ROOK_BOOTH.padRadius, z: PAD.z } });
  const outsideEdge = f.addWreck({ pos: { x: PAD.x + ROOK_BOOTH.padRadius + 1, z: PAD.z } });
  const bigOverlap = f.addWreck({
    pos: { x: PAD.x + ROOK_BOOTH.padRadius + 100, z: PAD.z }, radius: 500,
  });
  const bigInside = f.addWreck({ radius: 500 });
  const moving = f.addWreck({ vel: { x: 40, z: 0 } });
  installIndex(f.state);
  f.system.update(0.5, f.state);
  assert.equal(insideEdge.alive, false, 'just inside counts');
  assert.equal(exactEdge.alive, false, 'exactly on the ring counts (<=)');
  assert.equal(outsideEdge.alive, true, 'one WU outside does not');
  assert.equal(bigOverlap.alive, true,
    'a stationary large body whose hull overlaps the ring but whose center sits outside stays unsold');
  assert.equal(bigInside.alive, false, 'the same large body centered inside sells');
  assert.equal(moving.alive, true, 'a moving body inside the ring is a flyby, however large');
  moving.vel = { x: 0, z: 0 };
  // The three sales above raise the book tier, so the settled hull opens a
  // haggle offer first (rookBooth.js _censusWreck _postOffer) and only closes
  // after its dwell runs out — settle it in bounded steps, as the expansion pin does.
  for (let i = 0; i < 5 && moving.alive; i++) f.system.update(1.5, f.state);
  assert.equal(moving.alive, false, 'settled at rest it sells');
});

// ── Late spawns, mutations, flips during the pass (stale-snapshot mutants) ─────
for (const indexed of [true, false]) {
  const mode = indexed ? 'indexed' : 'cold';
  test(`${mode}: a wreck spawned by the delivered emit sells in the SAME update`, () => {
    const f = fixture();
    const first = f.addWreck({ mass: 400 });
    let spawned = null;
    let fired = false;
    f.bus.on('rookWreck:delivered', () => {
      if (fired) return;
      fired = true;
      spawned = f.addWreck({ mass: 700 });
    });
    if (indexed) installIndex(f.state);
    f.system.update(0.5, f.state);
    // Stale-snapshot mutant trace: harvesting the lane once and never draining
    // leaves `spawned` unsold until the next pass (1 grant here, not 2).
    assert.ok(spawned, 'the emit spawned the late hull');
    assert.equal(first.alive, false);
    assert.equal(spawned.alive, false, 'late spawn is censused in the same pass (live-walk law)');
    assert.deepEqual(f.grants(), [rookPayoutCr(400), rookPayoutCr(700)]);
    f.system.update(0.5, f.state);
    assert.equal(f.grants().length, 2, 'no double-sell on the next pass');
  });

  test(`${mode}: a late spawn sells after every snapshot hull, as the live walk did`, () => {
    const f = fixture();
    const first = f.addWreck({ mass: 400 });
    const second = f.addWreck({ mass: 900 });
    let spawned = null;
    f.bus.on('rookWreck:delivered', (p) => {
      if (spawned || p.entityId !== first.id) return;
      spawned = f.addWreck({ mass: 700 });
    });
    if (indexed) installIndex(f.state);
    f.system.update(0.5, f.state);
    // The spawn lands at the list's end, so the old walk paid it after `second`.
    assert.deepEqual(f.delivered().map((p) => p.entityId), [first.id, second.id, spawned.id]);
    assert.deepEqual(f.grants(), [rookPayoutCr(400), rookPayoutCr(900), rookPayoutCr(700)]);
  });
}

test('indexed: a listener claiming a later wreck mid-pass blocks its sale that pass', () => {
  const f = fixture();
  const first = f.addWreck({ mass: 400 });
  const second = f.addWreck({ mass: 900 });
  installIndex(f.state);
  let fired = false;
  f.bus.on('rookWreck:delivered', () => {
    if (fired) return;
    fired = true;
    second.data.missionId = 'claimed_mid_pass';
  });
  f.system.update(0.5, f.state);
  // Precomputed-eligibility mutant trace: deciding the gate at snapshot time sells
  // `second` here; the live gate re-reads data and refuses it.
  assert.equal(first.alive, false);
  assert.equal(second.alive, true, 'mid-pass claim is honored before the hull is weighed');
  assert.deepEqual(f.grants(), [rookPayoutCr(400)]);
  delete second.data.missionId;
  f.system.update(0.5, f.state);
  assert.equal(second.alive, false, 'unclaimed next pass, it sells');
});

// ── Out-of-ring coverage: walk-off lapses ride the lane, not a spatial subset ───
test('indexed: an offer hauled out of the ring lapses walked (lane covers far rows)', () => {
  const f = fixture({ seed: 42 });
  seedRookDeals(f.state, 5);
  const w = f.addWreck({ data: {} });
  installIndex(f.state);
  f.system.update(0.5, f.state);
  assert.ok(w.data.rookOffer, 'offer opens at the pad');
  w.pos = { x: PAD.x + ROOK_BOOTH.padRadius + 200, z: PAD.z };
  f.system.update(0.5, f.state);
  // Spatial-candidates-only mutant trace: a pad-radius harvest never revisits the
  // far hull, so the offer (and its walk-off memory) would survive the haul-out.
  assert.equal(w.data.rookOffer, undefined, 'offer died on the haul-out');
  assert.equal(w.data.rookWalkOffs, 1);
  assert.equal(w.alive, true);
});

// ── RNG/determinism: haggling draws in roster order, indexed equals cold ────────
test('seeded haggle settles identically indexed and cold (draw order preserved)', () => {
  const run = (indexed) => {
    const f = fixture({ seed: 0xD00D });
    seedRookDeals(f.state, 4);
    const a = f.addWreck({ mass: 1800, data: { wreckClass: 'fresh', killedAt: 990 } });
    const b = f.addWreck({ mass: 1200, data: { wreckClass: 'battlefield', killedAt: 990 } });
    if (indexed) installIndex(f.state);
    for (let i = 0; i < 12 && (a.alive || b.alive); i++) f.system.update(1.5, f.state);
    assert.equal(a.alive, false);
    assert.equal(b.alive, false);
    return {
      grants: f.grants(),
      appraised: f.events.filter(([t]) => t === 'rookWreck:appraised')
        .map(([, p]) => [p.entityId, p.quoteCr, p.offerSeq]),
      delivered: f.delivered().map((p) => [p.entityId, p.payoutCr, p.haggleRounds]),
    };
  };
  const indexedRun = run(true);
  const coldRun = run(false);
  assert.deepEqual(indexedRun, coldRun, 'lane harvest preserves roster order and every rng draw');
  assert.deepEqual(indexedRun.appraised.map(([id]) => id), indexedRun.delivered.map(([id]) => id),
    'offers open in the same roster order the book later pays');
});
