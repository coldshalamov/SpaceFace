// night-r076 — faction_frontier repeated-scan fusions (R076).
//
// Three sites changed, each pinned below with a visit-count oracle that
// fails on the base code plus behavior-equivalence pins that must hold
// before and after:
//   1. _tickLeads posting pass: some()+reduce() over f.leads per due stead
//      became one pass answering both questions. The pass must stay live
//      per stead (a lead posted for an earlier stead counts for the next).
//   2. _tickDisputes resolve: the `inside any claim ring` check re-resolved
//      every claimant after the settle loop had just done so; the settle
//      pass now notes claim-ring membership as it goes.
//   3. _tickSiteSeeding: the frame search and the orphan-bond release each
//      walked state.entityList; one pass now does both (the release writes
//      only snapped/slot fields, never the tags the frame search reads).
//
// Sites screened and left unchanged: _tickRaids f.calls.find (a once-per-tick
// index would go stale under the documented re-entrant spawn emit, and the
// no-open-call common case would still need the scan), _tickDisputes stale-tag
// some() (tagged wrecks only, bounded ledger, same re-entrancy), rebinding
// roster walks (save:loaded only), _validBarnReceipt includes (completion
// event only, six modules), supplyRuns.filter on landing (landing event only,
// <=32 rows), claimants.map x2 at dispute post (post event only, <=2 rows).
//
// Run: node --test test/night-r076.test.mjs

import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import {
  frontierHomesteads,
  ensureFrontierState,
  frontierBoard,
  FRONTIER_BOARD,
  FRONTIER_MODULES,
} from '../src/systems/faction_frontier.js';
import {
  FRONTIER_FRAME,
  FRONTIER_BARN_RAISING,
  FRONTIER_SALVAGE_CLAIMS,
} from '../src/data/factions/free.js';

const SEED = 7676;

function boot() {
  const bus = createBus();
  const sim = createSimulation({ seed: SEED, bus, systems: [frontierHomesteads] });
  const { state } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_io_reach';
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: -40000, z: -40000 }, radius: 12, mass: 24,
    hull: 100, hullMax: 100, collides: true, data: { name: 'PLAYER' },
  });
  state.playerId = player.id;
  const logs = [];
  bus.on('comms:log', (p) => logs.push(p));
  const owner = sim.registry.get('frontierHomesteads');
  return { sim, state, bus, player, logs, owner };
}

function raiseStead(sim, x = 0, z = 0) {
  const f = sim.spawn({
    type: 'station', team: 0, factionId: 'faction_free',
    pos: { x, z }, radius: FRONTIER_FRAME.radius, mass: 1e6,
    hull: 2000, hullMax: 2000, collides: true,
    data: { homesteadFrame: true, typeId: FRONTIER_FRAME.typeId },
  });
  for (const m of FRONTIER_MODULES) {
    sim.spawn({
      type: 'payload', team: 0, factionId: 'faction_free',
      pos: { x: x + FRONTIER_FRAME.snapRange - 60, z: z + (m.mass % 40) - 20 },
      radius: m.radius, mass: m.mass, hull: 100, hullMax: 100, collides: true,
      data: { homesteadModule: m.id, name: m.label },
    });
  }
  sim.runTicks(Math.ceil(FRONTIER_BARN_RAISING.weldTimeS * 60) + 10);
  assert.equal(f.data.homestead, true, 'the frame became the homestead');
  return f;
}

const recOf = (state, entityId) =>
  ensureFrontierState(state).homesteads.find((r) => r.entityId === entityId);

function spawnWreck(sim, x, z, data = {}) {
  return sim.spawn({
    type: 'wreck', team: 0, pos: { x, z }, radius: 24, mass: 400,
    hull: 200, hullMax: 200, collides: true, data: { name: 'DRIFTING HULK', ...data },
  });
}

// ── Site 2: _tickDisputes inside-claim fusion ────────────────────────────────

function disputeRig() {
  const h = boot();
  const a = raiseStead(h.sim, 0, 0);
  const b = raiseStead(h.sim, 1500, 0);
  const f = ensureFrontierState(h.state);
  // Equidistant inside both claim rings (750 <= 900), outside both settle
  // reaches (750 > 260+60): both steads file, in raise order.
  const wreck = spawnWreck(h.sim, 750, 0);
  h.owner._tickDisputes(h.state);
  const d = f.disputes.find((r) => r.state === 'open');
  assert.ok(d, 'the dispute posted through the real tick');
  assert.deepEqual(d.steadIds, [a.id, b.id], 'claimants in steads order, tie kept');
  return { h, a, b, f, wreck, d };
}

test('dispute resolve visits each claimant once (base: settle pass + inside sweep = 4)', () => {
  const { h, wreck, d } = disputeRig();
  try {
    // Inside stead B's claim ring only (dist A 1000 > 900, dist B 500 <= 900),
    // outside every settle reach (500 > 320), never player-handled: the claim
    // must stay open, and the settle loop alone resolves both claimants.
    wreck.pos = { x: 1000, z: 0 };
    d.twoRingsSaid = true;
    const orig = h.owner._steadRec;
    let calls = 0;
    h.owner._steadRec = (s, id) => { calls += 1; return orig.call(h.owner, s, id); };
    try { h.owner._tickDisputes(h.state); } finally { h.owner._steadRec = orig; }
    assert.equal(d.state, 'open', 'still inside a claim ring — not lapsed');
    assert.equal(calls, 2, 'one _steadRec per claimant, no second sweep');
  } finally { h.sim.dispose(); }
});

test('dispute drifted out of every claim ring lapses when never handled', () => {
  const { h, wreck, d } = disputeRig();
  try {
    wreck.pos = { x: 5000, z: 0 };
    h.owner._tickDisputes(h.state);
    assert.equal(d.state, 'lapsed');
    assert.equal(wreck.data.frontierDisputeId, null, 'the claim tag leaves with the row');
  } finally { h.sim.dispose(); }
});

test('dispute carried out of every claim ring by the player is jumped', () => {
  const { h, wreck, d } = disputeRig();
  try {
    wreck.pos = { x: 5000, z: 0 };
    wreck.data.thrownBy = 'player'; // the stamp _playerHandled reads
    h.owner._tickDisputes(h.state);
    assert.equal(d.state, 'jumped');
  } finally { h.sim.dispose(); }
});

test('dispute settles by the claimant whose settle ring holds the haul', () => {
  const { h, b, wreck, d } = disputeRig();
  try {
    const recB = recOf(h.state, b.id);
    const before = recB.supplies;
    wreck.pos = { x: 1500 - 100, z: 0 }; // 100 from B: inside settle reach 320
    wreck.data.thrownBy = 'player';
    h.owner._tickDisputes(h.state);
    assert.equal(d.state, 'settled');
    assert.equal(d.settledBy, 'stead');
    assert.equal(recB.supplies, before + 1, 'stead B was paid in supplies');
    assert.ok(!h.state.entities.get(wreck.id) || wreck.alive === false, 'the hulk was taken');
  } finally { h.sim.dispose(); }
});

test('in a settle-ring tie the first claimant in steadIds order wins', () => {
  const { h, a, b, wreck, d } = disputeRig();
  try {
    const recA = recOf(h.state, a.id);
    const recB = recOf(h.state, b.id);
    const beforeA = recA.supplies;
    const beforeB = recB.supplies;
    a.pos = { x: 0, z: 0 };
    b.pos = { x: 400, z: 0 };
    wreck.pos = { x: 200, z: 0 }; // 200 from each: both settle rings hold it
    wreck.data.thrownBy = 'player';
    h.owner._tickDisputes(h.state);
    assert.equal(d.state, 'settled');
    assert.equal(recA.supplies, beforeA + 1, 'first claimant takes the tie');
    assert.equal(recB.supplies, beforeB, 'second claimant gets nothing');
  } finally { h.sim.dispose(); }
});

test('a respawned claimant occupant at the same id no longer holds the ring', () => {
  const { h, b, wreck, d } = disputeRig();
  try {
    // The sim mints a fresh occupant generation when an id respawns; the rec
    // still carries the old one, so the stead read must come back empty.
    b.occupantGeneration = (b.occupantGeneration ?? 0) + 1;
    wreck.pos = { x: 1000, z: 0 }; // only B's claim ring held it
    h.owner._tickDisputes(h.state);
    assert.equal(d.state, 'lapsed', 'no live claimant holds the wreck');
  } finally { h.sim.dispose(); }
});

test('a wreck removed without a kill wire lapses its claim clean', () => {
  const { h, wreck, d } = disputeRig();
  try {
    wreck.alive = false; // despawned — no entity:killed ever reaches the board
    h.owner._tickDisputes(h.state);
    assert.equal(d.state, 'lapsed');
    assert.equal(wreck.data.frontierDisputeId, null);
  } finally { h.sim.dispose(); }
});

test('a board snapshot taken before a lapse is not rewritten by it', () => {
  const { h, a, b, wreck, d } = disputeRig();
  try {
    const snap = frontierBoard(h.state).disputes.find((r) => r.id === d.id);
    assert.ok(snap, 'snapshot carries the open dispute');
    wreck.pos = { x: 5000, z: 0 };
    h.owner._tickDisputes(h.state);
    assert.equal(d.state, 'lapsed');
    assert.deepEqual(snap.steadIds, [a.id, b.id], 'retained copy unchanged');
    assert.deepEqual(d.steadIds, [a.id, b.id], 'live row keeps its claimants');
    assert.notEqual(snap.steadIds, d.steadIds, 'snapshot is a copy, not the live array');
  } finally { h.sim.dispose(); }
});

// ── Site 1: _tickLeads single-pass posting decision ──────────────────────────
// Visit oracle: lead rows carry counting getters on state/steadId. One
// _tickLeads call with no stead due reads each row a fixed number of times
// (normalize clamp, sour sweep, closed-ledger GC); the same call with four
// steads due adds the posting pass. Base posting pass over 16 rows x 4 due
// steads: some() reads 13+14+15+16 state fields in stead order (each stead's
// open row sits at the end, in order) plus one full reduce() of 16 per stead
// plus 10 steadId reads = 132. Fused: 16x4 state + 16 steadId = 80. The
// delta between the two calls cancels every other pass, so <106 separates
// them with margin on both sides.

function countingLead(counter, fields) {
  const box = { state: fields.state, steadId: fields.steadId };
  const row = {
    id: fields.id, kind: fields.kind || 'hungry', steadName: 'Counting Stead',
    sectorId: 'sector_io_reach', pos: { x: 0, z: 0 },
    postedAt: 0, expiresAt: fields.expiresAt ?? 300,
  };
  Object.defineProperties(row, {
    state: {
      enumerable: true, configurable: true,
      get() { counter.n += 1; return box.state; },
      set(v) { box.state = v; },
    },
    steadId: {
      enumerable: true, configurable: true,
      get() { counter.n += 1; return box.steadId; },
      set(v) { box.steadId = v; },
    },
  });
  return row;
}

test('leads posting pass reads the wire once per due stead (base: some+reduce = 132)', () => {
  const h = boot();
  try {
    const steads = [
      raiseStead(h.sim, 0, 0), raiseStead(h.sim, 2000, 0),
      raiseStead(h.sim, 4000, 0), raiseStead(h.sim, 6000, 0),
    ];
    const f = ensureFrontierState(h.state);
    f.leads.length = 0; // drop anything the raises posted; rows below are the wire
    const counter = { n: 0 };
    for (let i = 0; i < 12; i++) {
      f.leads.push(countingLead(counter, {
        id: `closed:${i}`, state: 'soured', steadId: steads[0].id,
      }));
    }
    steads.forEach((s, i) => {
      f.leads.push(countingLead(counter, {
        id: `open:${i}`, state: 'open', steadId: s.id, expiresAt: h.state.simTime + 300,
      }));
    });
    const recs = steads.map((s) => recOf(h.state, s.id));

    // Baseline: nobody due — only the fixed passes read the rows.
    for (const r of recs) r.nextLeadAt = h.state.simTime + 10000;
    counter.n = 0;
    h.owner._tickLeads(h.state);
    const baseline = counter.n;

    // Due run: every stead is due, but each already holds an open lead at
    // the end of the wire, so nothing posts — only the decision pass runs.
    for (const r of recs) r.nextLeadAt = 0;
    counter.n = 0;
    h.owner._tickLeads(h.state);
    const delta = counter.n - baseline;
    assert.equal(f.leads.length, 16, 'no duplicate lead posted for any stead');
    assert.ok(delta > 0, 'the due pass actually read the wire');
    assert.ok(delta < 106, `posting pass read ${delta} row fields; base reads 132 (fused: 80)`);
  } finally { h.sim.dispose(); }
});

test('a due stead with no open lead posts exactly one', () => {
  const h = boot();
  try {
    const s = raiseStead(h.sim, 0, 0);
    const f = ensureFrontierState(h.state);
    f.leads.length = 0;
    recOf(h.state, s.id).nextLeadAt = 0;
    const posted = [];
    h.bus.on('frontier:leadPosted', (p) => posted.push(p));
    h.owner._tickLeads(h.state);
    assert.equal(f.leads.length, 1);
    assert.equal(f.leads[0].steadId, s.id);
    assert.equal(f.leads[0].state, 'open');
    assert.equal(posted.length, 1);
    assert.equal(posted[0].steadId, s.id);
  } finally { h.sim.dispose(); }
});

test('a lead posted for the first due stead counts against the second', () => {
  const h = boot();
  try {
    const s1 = raiseStead(h.sim, 0, 0);
    const s2 = raiseStead(h.sim, 2000, 0);
    const f = ensureFrontierState(h.state);
    f.leads.length = 0;
    // Five open leads elsewhere: one slot left on the wire.
    for (let i = 0; i < FRONTIER_BOARD.maxOpenLeads - 1; i++) {
      f.leads.push({
        id: `elsewhere:${i}`, kind: 'hungry', steadId: 'elsewhere', steadName: 'Elsewhere',
        sectorId: null, pos: { x: 0, z: 0 }, postedAt: 0,
        expiresAt: h.state.simTime + 300, state: 'open',
      });
    }
    recOf(h.state, s1.id).nextLeadAt = 0;
    recOf(h.state, s2.id).nextLeadAt = 0;
    h.owner._tickLeads(h.state);
    const mine = f.leads.filter((l) => l.state === 'open' && l.steadId === s1.id);
    const theirs = f.leads.filter((l) => l.state === 'open' && l.steadId === s2.id);
    assert.equal(mine.length, 1, 'first due stead took the last slot');
    assert.equal(theirs.length, 0, 'second due stead saw the live count and stood down');
  } finally { h.sim.dispose(); }
});

test('a full wire posts nothing for a due stead', () => {
  const h = boot();
  try {
    const s = raiseStead(h.sim, 0, 0);
    const f = ensureFrontierState(h.state);
    f.leads.length = 0;
    for (let i = 0; i < FRONTIER_BOARD.maxOpenLeads; i++) {
      f.leads.push({
        id: `elsewhere:${i}`, kind: 'hungry', steadId: 'elsewhere', steadName: 'Elsewhere',
        sectorId: null, pos: { x: 0, z: 0 }, postedAt: 0,
        expiresAt: h.state.simTime + 300, state: 'open',
      });
    }
    recOf(h.state, s.id).nextLeadAt = 0;
    h.owner._tickLeads(h.state);
    assert.equal(f.leads.filter((l) => l.steadId === s.id).length, 0);
  } finally { h.sim.dispose(); }
});

// ── Site 3: _tickSiteSeeding single roster pass ──────────────────────────────

class CountingList extends Array {
  constructor() { super(); this.yielded = 0; }
  *[Symbol.iterator]() {
    for (const v of super[Symbol.iterator]()) { this.yielded += 1; yield v; }
  }
}

test('site seeding walks the roster once (base: frame search + orphan release = 2N)', () => {
  const h = boot();
  try {
    const frame = h.sim.spawn({
      type: 'station', team: 0, factionId: 'faction_free',
      pos: { x: 100, z: 0 }, radius: FRONTIER_FRAME.radius, mass: 1e6,
      hull: 2000, hullMax: 2000, collides: true,
      data: {
        homestead: true, homesteadFrame: true, typeId: FRONTIER_FRAME.typeId,
        frontierSite: 'site:sector_io_reach:77', name: 'HOMESTEAD FRAME',
      },
    });
    const gen = frame.occupantGeneration ?? null;
    const fillers = [];
    for (let i = 0; i < 9; i++) {
      fillers.push(h.sim.spawn({
        type: 'payload', team: 0, pos: { x: 1000 + i * 100, z: 0 }, radius: 6, mass: 10,
        hull: 10, hullMax: 10, collides: true, data: { name: `filler:${i}` },
      }));
    }
    const orphan = h.sim.spawn({
      type: 'payload', team: 0, pos: { x: 3000, z: 0 }, radius: 10, mass: 20,
      hull: 100, hullMax: 100, collides: true,
      data: {
        homesteadModule: FRONTIER_MODULES[0].id, name: 'orphan',
        snapped: true, slotKind: FRONTIER_MODULES[0].id,
        snappedFrameId: -424242, snappedFrameGen: 7, slotOffset: { dx: 1, dz: 1 },
      },
    });
    const staleBond = h.sim.spawn({
      type: 'payload', team: 0, pos: { x: 3100, z: 0 }, radius: 10, mass: 20,
      hull: 100, hullMax: 100, collides: true,
      data: {
        homesteadModule: FRONTIER_MODULES[1].id, name: 'stale bond',
        snapped: true, slotKind: FRONTIER_MODULES[1].id,
        snappedFrameId: frame.id, snappedFrameGen: gen === null ? 999 : gen + 999,
        slotOffset: { dx: 1, dz: 1 },
      },
    });
    const bound = h.sim.spawn({
      type: 'payload', team: 0, pos: { x: 3200, z: 0 }, radius: 10, mass: 20,
      hull: 100, hullMax: 100, collides: true,
      data: {
        homesteadModule: FRONTIER_MODULES[2].id, name: 'bound',
        snapped: true, slotKind: FRONTIER_MODULES[2].id,
        snappedFrameId: frame.id, snappedFrameGen: gen, slotOffset: { dx: 1, dz: 1 },
      },
    });
    // Frame LAST: the base frame search walked the whole roster before the
    // orphan release walked it again (2N yields); the fused pass yields N.
    const list = new CountingList();
    list.push(h.player, ...fillers, orphan, staleBond, bound, frame);
    h.state.entityList = list;

    h.owner._tickSiteSeeding(h.state);

    assert.equal(list.yielded, list.length, 'one roster walk for both jobs');
    const site = ensureFrontierState(h.state).sites.sector_io_reach;
    assert.equal(site.frameId, frame.id, 'site bound to the live frame');
    assert.equal(site.frameGen, gen, 'site bound to the live occupant');
    assert.equal(orphan.data.snapped, false, 'orphan bond released');
    assert.equal(orphan.data.snappedFrameId, null);
    assert.equal(staleBond.data.snapped, false, 'recycled-generation bond released');
    assert.equal(bound.data.snapped, true, 'a true bond stays snapped');
    assert.equal(bound.data.snappedFrameId, frame.id);
  } finally { h.sim.dispose(); }
});

test('site seeding skips dead, null, and data-less bodies without throwing', () => {
  const h = boot();
  try {
    const frame = h.sim.spawn({
      type: 'station', team: 0, factionId: 'faction_free',
      pos: { x: 100, z: 0 }, radius: FRONTIER_FRAME.radius, mass: 1e6,
      hull: 2000, hullMax: 2000, collides: true,
      data: { homesteadFrame: true, typeId: FRONTIER_FRAME.typeId, frontierSite: 'site:sector_io_reach:31' },
    });
    const idx = h.state.entityList.indexOf(frame);
    h.state.entityList.splice(
      idx, 0,
      null,
      { id: 'dead-frame', alive: false, data: { homesteadFrame: true } },
      { id: 'ghost', alive: true, data: null },
    );
    h.owner._tickSiteSeeding(h.state);
    const site = ensureFrontierState(h.state).sites.sector_io_reach;
    assert.equal(site.frameId, frame.id, 'the live frame behind the junk still binds');
  } finally { h.sim.dispose(); }
});

test('a mission-tagged frame is not adopted as the ordinary site', () => {
  const h = boot();
  try {
    const tagged = h.sim.spawn({
      type: 'station', team: 0, factionId: 'faction_free',
      pos: { x: 100, z: 0 }, radius: FRONTIER_FRAME.radius, mass: 1e6,
      hull: 2000, hullMax: 2000, collides: true,
      data: {
        homesteadFrame: true, typeId: FRONTIER_FRAME.typeId,
        frontierMissionId: 'mX', frontierSite: 'mission:mX',
      },
    });
    h.owner._tickSiteSeeding(h.state);
    const site = ensureFrontierState(h.state).sites.sector_io_reach;
    assert.notEqual(site.frameId, tagged.id, 'ordinary seeding planted its own frame');
    const planted = h.state.entities.get(site.frameId);
    assert.ok(planted && planted.data.homesteadFrame === true, 'the planted frame is live');
    assert.equal(tagged.data.frontierMissionId, 'mX', 'the mission frame keeps its tag');
  } finally { h.sim.dispose(); }
});

test('a completed-attempt frame still counts as the site frame', () => {
  const h = boot();
  try {
    const tagged = h.sim.spawn({
      type: 'station', team: 0, factionId: 'faction_free',
      pos: { x: 100, z: 0 }, radius: FRONTIER_FRAME.radius, mass: 1e6,
      hull: 2000, hullMax: 2000, collides: true,
      data: {
        homestead: true, homesteadFrame: true, typeId: FRONTIER_FRAME.typeId,
        frontierMissionId: 'mX', frontierSite: 'mission:mX',
      },
    });
    const f = ensureFrontierState(h.state);
    f.barnAttempt = {
      version: 1, missionId: 'mX', status: 'completed', sectorId: 'sector_io_reach',
      siteId: 'mission:mX', frameId: tagged.id,
      frameGen: tagged.occupantGeneration ?? null,
      moduleIds: {}, moduleGens: {}, adoptedSite: false,
    };
    const before = h.state.entityList.length;
    h.owner._tickSiteSeeding(h.state);
    const site = ensureFrontierState(h.state).sites.sector_io_reach;
    assert.equal(site.frameId, tagged.id, 'the completed attempt frame binds the site');
    assert.equal(h.state.entityList.length, before, 'nothing new planted');
  } finally { h.sim.dispose(); }
});
