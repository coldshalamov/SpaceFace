// R035 (NIGHT-2 20261219T000100Z): faction_understory.js hot-site parity.
// Landed: first-match roster fusions (ensureAuthoredReceiver / seedGardenAt /
// _noticeOnKill), lazy build-once lookup tables (drop shed + orphan scan,
// whisper shed, informant first-match), fused alloc consumers (drop others
// pick, tide own-key walk, market open-drops copy). STOP-COLD sites are
// pinned behaviorally where they remain (gardenEntities snapshot semantics,
// trimCoverLog, Object.keys snapshot in _tickInformants, entityList walks in
// _receiverSiteClear/_reseedDestroyedReceiver/_ownCacheMeal by derivation).
// Trials: shuffled/edge/late-spawn roster parity, tied/removal/respawn lookup
// winners, candidate-visit counts via counting getters, shrink/empty/recycle/
// re-enter + retained-old-unchanged for the alloc sites.
// Run: node --test test/night-r035.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { hash32 } from '../src/core/rng.js';
import {
  understoryGardens as proto, gardenEntities, spawnGarden, understoryMarket,
  ensureUnderstoryState,
} from '../src/systems/faction_understory.js';
import { UNDERSTORY_RECEIVER } from '../src/data/understoryReceiver.js';

function makeSys() {
  const state = createGameState(1234);
  state.mode = 'flight';
  state.run = { ...(state.run || {}), kind: 'adventure' };
  state.world = { ...(state.world || {}), currentSectorId: 'sec-test' };
  state.simTime = 100;
  state.playerId = 1;
  const player = {
    id: 1, type: 'ship', alive: true, isPlayer: true, occupantGeneration: 1,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 12, hull: 100, data: {}, flags: {},
  };
  state.entities.set(1, player);
  state.entityList = [player];
  const bus = createBus();
  const events = [];
  for (const ev of ['understory:dropStashed', 'understory:whisperPosted', 'understory:markedStash', 'understory:noticeChanged']) {
    bus.on(ev, (p) => events.push({ ev, p }));
  }
  let nextId = 100;
  const helpers = {
    spawnEntity(spec) {
      const id = nextId++;
      const e = { id, alive: true, occupantGeneration: id, ...spec, data: structuredClone(spec.data || {}) };
      state.entities.set(id, e);
      state.entityList.push(e);
      return e;
    },
    removeEntity(id) {
      const e = state.entities.get(id);
      if (e) e.alive = false;
      state.entities.delete(id);
      state.entityList = state.entityList.filter((r) => r !== e);
    },
  };
  const sys = Object.assign({}, proto);
  sys.init({ state, bus, helpers, registry: { get: () => null } });
  return { state, bus, helpers, sys, u: ensureUnderstoryState(state), events };
}

function addGarden(h, { id, x = 0, z = 0, biomass = 200 } = {}) {
  return spawnGarden(h.state, h.helpers, { x, z, sectorId: 'sec-test', biomass, gardenId: id });
}

function counted(obj, key, counter) {
  let v = obj[key];
  Object.defineProperty(obj, key, {
    configurable: true, enumerable: true,
    get() { counter.n++; return v; },
    set(nv) { v = nv; },
  });
  return obj;
}

const fracOf = (...args) => (hash32(...args) >>> 0) / 4294967296;

// ── Roster: gardenEntities snapshot contract (unchanged export) ──────────────
test('gardenEntities: shuffled order, dead/pos-less edges, late spawn', () => {
  const h = makeSys();
  const gA = addGarden(h, { id: 'gA', x: 0, z: 0, biomass: 10 });
  const gB = addGarden(h, { id: 'gB', x: 500, z: 0, biomass: 10 });
  const dead = addGarden(h, { id: 'gDead', x: 900, z: 0, biomass: 10 });
  dead.alive = false;
  const posless = addGarden(h, { id: 'gPosless', x: 0, z: 900, biomass: 10 });
  posless.pos = undefined;
  const ship = { id: 77, type: 'ship', alive: true, pos: { x: 1, z: 1 }, data: {}, radius: 5 };
  h.state.entityList = [ship, gB, dead, posless, h.state.entityList[0], gA];
  const oracle = h.state.entityList.filter(
    (e) => e && e.alive !== false && e.pos && e.data && e.data.understoryGarden === true);
  assert.deepEqual(gardenEntities(h.state).map((e) => e.id), oracle.map((e) => e.id));
  const late = addGarden(h, { id: 'gLate', x: 50, z: 50, biomass: 10 });
  assert.equal(gardenEntities(h.state).at(-1), late, 'late spawn visible to a fresh call');
});

// ── Roster fusion: ensureAuthoredReceiver first-match winner ─────────────────
test('ensureAuthoredReceiver: list-order winner, pos-less and dead edges', () => {
  const rid = UNDERSTORY_RECEIVER.gardenId;
  { // tied same-id bodies: first in entityList order wins, either shuffle
    const h = makeSys();
    h.state.world.currentSectorId = UNDERSTORY_RECEIVER.sectorId;
    const r1 = spawnGarden(h.state, h.helpers, { x: 10, z: 0, sectorId: UNDERSTORY_RECEIVER.sectorId, biomass: 0, gardenId: rid });
    const r2 = spawnGarden(h.state, h.helpers, { x: 20, z: 0, sectorId: UNDERSTORY_RECEIVER.sectorId, biomass: 0, gardenId: rid });
    h.state.entityList = [h.state.entityList[0], r2, r1];
    assert.equal(h.sys.ensureAuthoredReceiver(), r2);
    assert.equal(h.u.authoredReceiver.status, 'live');
  }
  { // pos-less first body is skipped by the load-bearing pos guard
    const h = makeSys();
    h.state.world.currentSectorId = UNDERSTORY_RECEIVER.sectorId;
    const r1 = spawnGarden(h.state, h.helpers, { x: 10, z: 0, sectorId: UNDERSTORY_RECEIVER.sectorId, biomass: 0, gardenId: rid });
    r1.pos = undefined;
    const r2 = spawnGarden(h.state, h.helpers, { x: 20, z: 0, sectorId: UNDERSTORY_RECEIVER.sectorId, biomass: 0, gardenId: rid });
    assert.equal(h.sys.ensureAuthoredReceiver(), r2);
  }
  { // dead first body is skipped
    const h = makeSys();
    h.state.world.currentSectorId = UNDERSTORY_RECEIVER.sectorId;
    const r1 = spawnGarden(h.state, h.helpers, { x: 10, z: 0, sectorId: UNDERSTORY_RECEIVER.sectorId, biomass: 0, gardenId: rid });
    r1.alive = false;
    const r2 = spawnGarden(h.state, h.helpers, { x: 20, z: 0, sectorId: UNDERSTORY_RECEIVER.sectorId, biomass: 0, gardenId: rid });
    assert.equal(h.sys.ensureAuthoredReceiver(), r2);
  }
});

// ── Roster fusion: seedGardenAt overlap edge ─────────────────────────────────
test('seedGardenAt: inside/boundary refused, outside and pos-less-edge seeded', () => {
  const h = makeSys();
  const g = addGarden(h, { id: 'gSeed', x: 0, z: 0, biomass: 0 }); // stage1 radius 90
  const before = h.state.entityList.length;
  assert.equal(h.sys.seedGardenAt(10, 0), null);
  assert.equal(h.sys.seedGardenAt(90, 0), null, 'boundary counts as overlap (<=)');
  assert.equal(h.state.entityList.length, before);
  const seeded = h.sys.seedGardenAt(91, 0);
  assert.ok(seeded && seeded.type === 'garden');
  g.pos = undefined; // pos-less reef no longer blocks its old spot
  const h2 = makeSys();
  const gp = addGarden(h2, { id: 'gSeed2', x: 0, z: 0, biomass: 0 });
  gp.pos = undefined;
  assert.ok(h2.sys.seedGardenAt(0, 0), 'pos-less garden skipped, seed proceeds');
});

// ── Roster fusion: _noticeOnKill early exit ──────────────────────────────────
test('_noticeOnKill: first reef in reach raises once, tail roster untouched', () => {
  const h = makeSys();
  addGarden(h, { id: 'gFar', x: 5000, z: 0, biomass: 200 });
  addGarden(h, { id: 'gNear', x: 100, z: 0, biomass: 200 });
  const tailCounter = { n: 0 };
  const tails = [0, 1, 2].map((i) => counted({
    id: 300 + i, type: 'payload', alive: true, pos: { x: 0, z: 0 }, radius: 5, data: {},
  }, 'data', tailCounter));
  h.state.entityList = [...h.state.entityList, ...tails];
  const victim = { id: 2, type: 'ship', factionId: 'other', alive: true, pos: { x: 120, z: 0 }, hull: 10, data: {}, radius: 10 };
  h.state.entities.set(2, victim);
  h.sys._noticeOnKill(h.state, { id: 2, killerId: 1, pos: { x: 120, z: 0 } });
  assert.equal(h.u.notice, 0.26, 'killNearGarden raised exactly once');
  assert.equal(tailCounter.n, 0, 'scan stopped at the near reef');
  // No reef in reach: notice untouched.
  const h2 = makeSys();
  addGarden(h2, { id: 'gFar2', x: 5000, z: 0, biomass: 200 });
  const v2 = { id: 2, type: 'ship', factionId: 'other', alive: true, pos: { x: 120, z: 0 }, hull: 10, data: {}, radius: 10 };
  h2.state.entities.set(2, v2);
  h2.sys._noticeOnKill(h2.state, { id: 2, killerId: 1, pos: { x: 120, z: 0 } });
  assert.equal(h2.u.notice, 0);
});

// ── Lookup: _tickDrops orphan scan table ─────────────────────────────────────
function orphanScenario(reverse) {
  const h = makeSys();
  const counter = { n: 0 };
  const rows = [];
  for (let i = 0; i < 10; i++) {
    rows.push(counted({
      id: `drop:1${i}`, kind: 'stash', state: 'lost', entityId: 900 + i, gen: 1,
      gardenId: 'g0', pos: { x: 0, z: 0 }, valueCr: 1, postedAt: 0, expiresAt: 1e9, settledAt: 1,
    }, 'state', counter));
  }
  const open = (id, entityId, gen) => counted({
    id, kind: 'stash', state: 'open', entityId, gen, gardenId: 'g0',
    pos: { x: 0, z: 0 }, valueCr: 1, postedAt: 0, expiresAt: 1e9,
  }, 'state', counter);
  rows.push(open('drop:1', 201, 7));        // matched occupant
  rows.push(open('drop:2', 202, null));     // any-generation arm
  rows.push(open('drop:3', 203, 5));        // tied duplicate, wrong gen
  rows.push(open('drop:3', 203, 9));        // tied duplicate, right gen wins
  rows.push(open('drop:4', 204, 5));        // same-id respawn, gen moved on
  h.u.drops = rows;
  const pod = (id, cacheId, gen, resolved) => {
    const e = {
      id, type: 'payload', alive: true, occupantGeneration: gen, pos: { x: 0, z: 0 },
      data: { understoryCacheId: cacheId, ...(resolved ? { understoryResolved: true } : {}) },
    };
    h.state.entities.set(id, e);
    return e;
  };
  const pods = [
    pod(201, 'drop:1', 7), pod(202, 'drop:2', 99), pod(203, 'drop:3', 9),
    pod(204, 'drop:4', 6), pod(205, 'drop:404', 1), pod(206, 'drop:2', 1),
    pod(207, 'drop:1', 7, true),
  ];
  h.state.entityList = [h.state.entityList[0], ...(reverse ? [...pods].reverse() : pods)];
  counter.n = 0;
  h.sys._tickDrops(h.state, h.u, []);
  return { h, counter, pods };
}

test('_tickDrops orphan scan: occupant/gen/tie parity, one table build', () => {
  for (const reverse of [false, true]) {
    const { counter, pods } = orphanScenario(reverse);
    const stamped = Object.fromEntries(pods.map((p) => [p.id, p.data.understoryResolved === true]));
    assert.deepEqual(stamped, {
      201: false, // open row names this occupant+gen
      202: false, // gen-null arm matches any generation
      203: false, // tied duplicate: the gen-9 row wins
      204: true,  // same-id respawn under a new generation stamps
      205: true,  // no row at all stamps
      206: true,  // row names a different entityId stamps
      207: true,  // already resolved: guard leaves it (was already true)
    });
    // New code reads each row's state O(1) times (entry count, resolve, one
    // table build, gc) instead of once per tagged pod per row — the old
    // some() scan exceeded ~130 reads here; the table lands well under 90.
    assert.ok(counter.n < 90, `state reads ${counter.n} should stay below the old per-pod scan`);
  }
});

// ── Lookup+alloc: _tickDrops shed set and fused others pick ──────────────────
test('_tickDrops shed: consignment dest oracle, duplicate entries, lone/tier-low', () => {
  // Pick a source id whose consign roll passes at seq 0 with a non-negative pick.
  let gid = null, othersIds = ['g2', 'g3', 'g3'];
  for (let i = 0; i < 1000 && !gid; i++) {
    const cand = `g-src-${i}`;
    const idx = hash32('u-destpick', cand, 0) % 3;
    if (fracOf('u-consign', cand, 0) < 0.55 && idx >= 0) gid = cand;
  }
  assert.ok(gid, 'fixture id found (deterministic)');
  const expectedDest = othersIds[hash32('u-destpick', gid, 0) % 3];

  const h = makeSys();
  h.u.favors = 8; // tier 2 = consignTier
  const g1 = addGarden(h, { id: gid, x: 0, z: 0, biomass: 200 });
  const g2 = addGarden(h, { id: 'g2', x: 400, z: 0, biomass: 200 });
  const g3 = addGarden(h, { id: 'g3', x: 800, z: 0, biomass: 200 });
  const g4 = addGarden(h, { id: 'g4tmp', x: 1200, z: 0, biomass: 200 });
  g4.data.gardenId = ''; // falsy gardenId: excluded from others, skipped by rec lookup
  h.u.gardens[gid].nextDropAt = 0;
  h.u.gardens['g2'].nextDropAt = 0;
  h.u.gardens['g3'].nextDropAt = 1e9;
  h.sys._tickDrops(h.state, h.u, [g1, g2, g3, g3, g4]); // duplicate g3 entry counts twice
  const drops = h.u.drops.filter((r) => r.state === 'open');
  assert.equal(drops.length, 2, 'both due reefs shed');
  const mine = drops.find((r) => r.gardenId === gid);
  assert.equal(mine.kind, 'consignment');
  assert.equal(mine.destGardenId, expectedDest, 'fused ordinal pick equals filter+index pick');
  assert.ok(drops.some((r) => r.gardenId === 'g2'), 'set extension does not block other reefs');

  { // open drop already out for this reef: blocked, clock still advanced (mutation point)
    const h2 = makeSys();
    h2.u.favors = 8;
    const only = addGarden(h2, { id: 'only', x: 0, z: 0, biomass: 200 });
    h2.u.gardens['only'].nextDropAt = 0;
    h2.u.drops.push({
      id: 'drop:900', kind: 'stash', state: 'open', entityId: 999, gen: null, gardenId: 'only',
      destGardenId: null, informant: null, sectorId: 'sec-test', pos: { x: 0, z: 0 },
      valueCr: 10, postedAt: 0, expiresAt: 1e9, wild: false,
    });
    h2.sys._tickDrops(h2.state, h2.u, [only]);
    assert.equal(h2.events.filter((e) => e.ev === 'understory:dropStashed').length, 0);
    assert.ok(h2.u.gardens['only'].nextDropAt > 100 && h2.u.gardens['only'].nextDropAt <= 250,
      'nextDropAt mutation happens before the open-drop skip, as before');
  }
  { // lone reef: addressed work impossible, plain stash
    const h3 = makeSys();
    h3.u.favors = 8;
    const only = addGarden(h3, { id: 'lone', x: 0, z: 0, biomass: 200 });
    h3.u.gardens['lone'].nextDropAt = 0;
    h3.sys._tickDrops(h3.state, h3.u, [only]);
    const rec = h3.u.drops.find((r) => r.gardenId === 'lone');
    assert.equal(rec.kind, 'stash');
    assert.equal(rec.destGardenId, null);
  }
});

// ── Lookup+alloc: _tickWhispers single pass ──────────────────────────────────
test('_tickWhispers: per-reef block, posts, cap, one build pass', () => {
  const h = makeSys();
  const w1 = addGarden(h, { id: 'w1', x: 0, z: 0, biomass: 200 });
  const w2 = addGarden(h, { id: 'w2', x: 400, z: 0, biomass: 200 });
  const w3 = addGarden(h, { id: 'w3', x: 800, z: 0, biomass: 200 });
  const counter = { n: 0 };
  const rows = [];
  for (let i = 0; i < 10; i++) {
    rows.push(counted({
      id: `whisper:c${i}`, kind: 'feed', state: 'lapsed', gardenId: 'g-other',
      gardenEntityId: null, gen: null, informant: 'X', sectorId: 'sec-test',
      pos: { x: 0, z: 0 }, postedAt: 0, expiresAt: 1e9, settledAt: 1,
    }, 'state', counter));
  }
  rows.push(counted({
    id: 'whisper:open1', kind: 'feed', state: 'open', gardenId: 'w1',
    gardenEntityId: null, gen: null, informant: 'X', sectorId: 'sec-test',
    pos: { x: 0, z: 0 }, postedAt: 0, expiresAt: 1e9,
  }, 'state', counter));
  h.u.whispers = rows;
  const closedSnap = { id: rows[0].id, gardenId: rows[0].gardenId, kind: rows[0].kind };
  for (const g of [w1, w2, w3]) h.u.gardens[g.data.gardenId].nextWhisperAt = 0;
  counter.n = 0;
  h.sys._tickWhispers(h.state, h.u, [w1, w2, w3]);
  const posted = h.events.filter((e) => e.ev === 'understory:whisperPosted').map((e) => e.p.gardenId);
  assert.deepEqual([...posted].sort(), ['w2', 'w3'], 'w1 already holds an open whisper');
  assert.equal(h.u.whispers.filter((w) => w.state === 'open').length, 3);
  const closed0 = h.u.whispers.find((w) => w.id === closedSnap.id);
  assert.equal(closed0.gardenId, closedSnap.gardenId, 'closed rows untouched by the shed');
  assert.equal(closed0.state, 'lapsed');
  // Old per-reef some()+reduce() read >=68 states in the shed alone here; the
  // single lazy pass plus sour/gc sweeps stays well under that.
  assert.ok(counter.n < 55, `state reads ${counter.n} below old per-reef rescans`);

  { // wire full (4 open): due reef posts nothing
    const h2 = makeSys();
    const g = addGarden(h2, { id: 'wfull', x: 0, z: 0, biomass: 200 });
    h2.u.gardens['wfull'].nextWhisperAt = 0;
    for (let i = 0; i < 4; i++) {
      h2.u.whispers.push({
        id: `whisper:o${i}`, kind: 'feed', state: 'open', gardenId: `other${i}`,
        gardenEntityId: null, gen: null, informant: 'X', sectorId: 'sec-test',
        pos: { x: 0, z: 0 }, postedAt: 0, expiresAt: 1e9,
      });
    }
    h2.sys._tickWhispers(h2.state, h2.u, [g]);
    assert.equal(h2.events.filter((e) => e.ev === 'understory:whisperPosted').length, 0);
  }
});

// ── Lookup: _tickInformants first-match table ────────────────────────────────
test('_tickInformants: tied winner, removal, same-id respawn, visit counts', () => {
  { // populated miss case: 8 owed names, no live match — old find rescanned
    // gardens per name (>=24 informant reads); the table reads each rec once.
    const h = makeSys();
    const ga = addGarden(h, { id: 'ga', x: 0, z: 0, biomass: 10 });
    const gb = addGarden(h, { id: 'gb', x: 300, z: 0, biomass: 10 });
    const gc = addGarden(h, { id: 'gc', x: 600, z: 0, biomass: 10 });
    const counter = { n: 0 };
    for (const e of [ga, gb, gc]) counted(h.u.gardens[e.data.gardenId], 'informant', counter);
    h.u.gardens[ga.data.gardenId].informant = 'Ada';
    h.u.gardens[gb.data.gardenId].informant = 'Ada';
    h.u.gardens[gc.data.gardenId].informant = 'Bo';
    h.u.gardens[ga.data.gardenId].sectorId = 'other-sector'; // record fallback also refuses
    for (let i = 0; i < 8; i++) {
      h.u.informants[`X${i}`] = { name: `X${i}`, owedCr: 240, tipsPaid: 0, gardenId: 'ga' };
    }
    counter.n = 0;
    h.sys._tickInformants(h.state, h.u, [ga, gb, gc]);
    assert.ok(counter.n <= 3, `informant reads ${counter.n} == one per garden record`);
    assert.equal(h.u.drops.length, 0);
  }
  {
    const h = makeSys();
    const ga = addGarden(h, { id: 'ga', x: 0, z: 0, biomass: 10 });
    const gb = addGarden(h, { id: 'gb', x: 300, z: 0, biomass: 10 });
    const gc = addGarden(h, { id: 'gc', x: 600, z: 0, biomass: 10 });
    h.u.gardens['ga'].informant = 'Ada';
    h.u.gardens['gb'].informant = 'Ada'; // tie: ga is earlier, ga wins
    h.u.gardens['gc'].informant = 'Bo';
    h.u.informants = {
      Ada: { name: 'Ada', owedCr: 240, tipsPaid: 0, gardenId: 'ga' },
      Bo: { name: 'Bo', owedCr: 240, tipsPaid: 0, gardenId: 'gc' },
      Cy: { name: 'Cy', owedCr: 240, tipsPaid: 0, gardenId: 'gc' },
    };
    h.sys._tickInformants(h.state, h.u, [ga, gb, gc]);
    const marked = () => h.u.drops.filter((r) => r.kind === 'marked');
    assert.deepEqual(marked().map((r) => r.gardenId), ['ga', 'gc'], 'tie goes to the earlier reef; Cy hits the marked cap');
    assert.equal(h.u.informants.Cy.owedCr, 240, 'cap break happens before any deduction');

    // Removal: ga leaves the roster, gb (same informant) becomes the winner.
    for (const r of marked()) r.state = 'returned';
    h.u.informants.Ada.owedCr = 240;
    h.u.informants.Cy.owedCr = 0; // keep this phase to Ada's winner assertion
    h.sys._tickInformants(h.state, h.u, [gb, gc]);
    assert.equal(marked().at(-1).gardenId, 'gb');

    // Same-id respawn: a fresh body at a new spot under gb's id wins next.
    for (const r of marked()) r.state = 'returned';
    const gb2 = addGarden(h, { id: 'gb', x: 900, z: 0, biomass: 10 });
    h.u.gardens['gb'].informant = 'Ada';
    h.u.informants.Ada.owedCr = 240;
    h.u.informants.Cy.owedCr = 0;
    h.sys._tickInformants(h.state, h.u, [gb2, gc]);
    const last = marked().at(-1);
    assert.equal(last.gardenId, 'gb');
    const d = Math.hypot(last.pos.x - 900, last.pos.z - 0);
    assert.ok(d >= 330 && d <= 550, `respawn anchor band, got ${d}`);
  }
});

// ── Alloc: _syncTidePushback own-key walk, retained-old-unchanged ────────────
test('_syncTidePushback: oracle parity incl. key order, shrink/empty/recycle', () => {
  const h = makeSys();
  h.u.gardens = {
    'garden:b': { sectorId: 'S1', stage: 4 },
    10: { sectorId: 'S2', stage: 5 },
    2: { sectorId: 'S1', stage: 4 },
    'garden:a': { sectorId: 'S1', stage: 1 },
    'garden:c': { sectorId: 'S2', stage: 3 },
  };
  const oracle = () => {
    const next = {};
    for (const id of Object.keys(h.u.gardens)) {
      const g = h.u.gardens[id];
      if (g && g.sectorId && g.stage >= 4) next[g.sectorId] = (next[g.sectorId] || 0) + 0.08;
    }
    return next;
  };
  h.sys._syncTidePushback();
  assert.deepEqual(h.u.tidePushback, oracle());
  assert.deepEqual(Object.keys(h.u.tidePushback), Object.keys(oracle()));
  const ref1 = h.u.tidePushback;
  const snap = structuredClone(ref1);
  delete h.u.gardens['garden:b'];
  h.sys._syncTidePushback();
  assert.notEqual(h.u.tidePushback, ref1);
  assert.deepEqual(ref1, snap, 'retained old result unchanged after shrink');
  assert.equal(h.u.tidePushback.S1, 0.08);
  const ref2 = h.u.tidePushback;
  h.u.gardens = {};
  h.sys._syncTidePushback();
  assert.deepEqual(h.u.tidePushback, {});
  assert.notEqual(h.u.tidePushback, ref2);
  assert.deepEqual(ref2.S1, 0.08, 'previous retained result still intact after emptying');
});

// ── Alloc: understoryMarket fused open-drops copy ────────────────────────────
test('understoryMarket drops: copy parity, snapshot isolation, re-enter', () => {
  const h = makeSys();
  const row = (id, state, x) => ({
    id, kind: 'stash', state, entityId: 500, gen: 1, gardenId: 'g', destGardenId: null,
    informant: null, sectorId: 'sec-test', pos: { x, z: 2 }, valueCr: 100,
    postedAt: 0, expiresAt: 1000, wild: false,
  });
  h.u.drops = [row('drop:1', 'open', 1), row('drop:2', 'lost', 9), row('drop:3', 'open', 3)];
  const m1 = understoryMarket(h.state);
  assert.deepEqual(m1.drops.map((d) => d.id), ['drop:1', 'drop:3']);
  assert.deepEqual(m1.drops[0].pos, { x: 1, z: 2 });
  m1.drops[0].pos.x = 999;
  assert.equal(h.u.drops[0].pos.x, 1, 'returned copies do not alias live rows');
  h.u.drops[2].state = 'closed';
  const m2 = understoryMarket(h.state);
  assert.deepEqual(m2.drops.map((d) => d.id), ['drop:1'], 're-entered call sees the shrink');
  assert.equal(m1.drops.length, 2, 'retained first snapshot unchanged');
});

// ── Live route: update re-enter through tide recycle ─────────────────────────
test('update: tide pushback appears, empties, and recycles with the ledger', () => {
  const h = makeSys();
  const g = addGarden(h, { id: 'gLive', x: 0, z: 0, biomass: 500 }); // stage 4 from biomass
  h.sys.update(1 / 60, h.state, undefined, true);
  assert.equal(h.u.tidePushback['sec-test'], 0.08);
  const ref1 = h.u.tidePushback;
  delete h.u.gardens['gLive'];
  h.state.entityList = h.state.entityList.filter((e) => e !== g);
  h.state.entities.delete(g.id);
  h.sys.update(1 / 60, h.state, undefined, true);
  assert.deepEqual(h.u.tidePushback, {});
  assert.equal(ref1['sec-test'], 0.08, 'old retained tide object unchanged');
  h.state.entities.set(g.id, g);
  h.state.entityList.push(g); // body returns: update re-files its record at stage 4
  h.sys.update(1 / 60, h.state, undefined, true);
  assert.equal(h.u.tidePushback['sec-test'], 0.08, 'recycled on re-entry');
});
