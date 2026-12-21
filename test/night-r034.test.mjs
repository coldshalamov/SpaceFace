// R034 (faction_pitborn roster + alloc sites) — exact-parity trials for the
// landed hunks; the STOP-COLD sites (ball accretion walks, yardmaster walk,
// Map.keys iteration) are derived in the packet report, not converted.
//
// Landed:
//   roster  _anchorAt / _findTaggedStake -> queryLane('asteroids'|'payloads',
//           'list'): typed lane answers in entityList order, freshness-gated
//           with the full-walk fallback, core spawns append to lanes sync.
//   alloc   pieces.filter().length -> fused count loop (yardmaster pieces).
//           new Set() per yard scan -> lazy set (clear() when no colossus).
//           collectors.slice() -> direct walk for <=1 hull (captured count),
//           snapshot retained for multi-hull crews.
//           claims.filter().map(normalize) -> one fused pass, old array kept.
//
// Run: node --test test/night-r034.test.mjs  (parent runs; packet limit)

import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createSimulation } from '../src/core/sim.js';
import { entityListWalkCount, entityIndexFresh } from '../src/core/entityQuery.js';
import {
  pitbornCull,
  ensurePitbornState,
  spawnYardmaster,
} from '../src/systems/faction_pitborn.js';

function boot() {
  const bus = createBus();
  const sim = createSimulation({ seed: 4242, bus, systems: [pitbornCull] });
  const { state } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_ashfall_reach';
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 60000, z: 60000 }, radius: 12, mass: 24,
    hull: 100, hullMax: 100, collides: true, credits: 100000,
  });
  state.playerId = player.id;
  const sys = sim.registry.get('pitbornCull');
  return { sim, state, bus, player, sys };
}

function rock(sim, x, z) {
  return sim.spawn({
    type: 'asteroid', team: 2, pos: { x, z }, radius: 10, mass: 40,
    hull: 10, hullMax: 10, collides: true, data: {},
  });
}

test('R034 roster: _anchorAt shuffled order, exact tie, ring edge, late spawn, dead skip', () => {
  const { sim, state, sys } = boot();
  try {
    sim.step(); // settle the entity index on the core route
    // Tie pair at equal distance: list order (spawn order) must win, not id/x.
    const tieFirst = rock(sim, -50, 0);
    const tieSecond = rock(sim, 50, 0);
    const far = rock(sim, 90, 0);
    assert.equal(sys._anchorAt(state, { x: 0, z: 0 }, 100), tieFirst, 'tie goes to the earlier rock');
    // Ring edge is eligible (<= r2); one unit past it is not.
    assert.equal(sys._anchorAt(state, { x: 0, z: 0 }, 50), tieFirst, 'boundary rock eligible');
    assert.equal(sys._anchorAt(state, { x: 0, z: 0 }, 49), null, 'outside the ring, nothing');
    // Late spawn in the same tick is seen (core appends lanes synchronously).
    const late = rock(sim, 10, 0);
    assert.equal(sys._anchorAt(state, { x: 0, z: 0 }, 100), late, 'late spawn wins when nearest');
    // Dead rocks are skipped exactly as the walk skipped them.
    sim.helpers.removeEntity(late.id, { reason: 'test' });
    assert.equal(sys._anchorAt(state, { x: 0, z: 0 }, 100), tieFirst, 'dead nearest skipped');
    assert.ok(far.alive !== false);
  } finally {
    sim.dispose();
  }
});

test('R034 roster: _anchorAt live rebind through _tickClaims after the anchor dies', () => {
  const { sim, state, sys } = boot();
  try {
    const a = rock(sim, 0, 0);
    const b = rock(sim, 30, 0);
    rock(sim, 10000, 0); // outside the filed ring — never a rebind candidate
    const claim = sys._fileClaim(state, {
      x: 0, z: 0, kind: 'deed', ownerId: 'player', charge: false,
      anchorId: a.id, anchorGen: a.occupantGeneration ?? null, reserve: 10,
    });
    assert.ok(claim, 'claim filed on rock A');
    sim.helpers.removeEntity(a.id, { reason: 'test' });
    sim.step();
    assert.equal(claim.state, 'open', 'filing survives the anchor loss');
    assert.equal(claim.anchorId, b.id, 'rebound to the nearest in-ring rock');
  } finally {
    sim.dispose();
  }
});

test('R034 roster: _findTaggedStake first-in-list, late spawn, dead skip, live rebind', () => {
  const { sim, state, sys } = boot();
  try {
    sim.step();
    const stake = (claimId, x) => sim.spawn({
      type: 'payload', team: 1, pos: { x, z: 0 }, radius: 9, mass: 14,
      hull: 60, hullMax: 60, collides: true,
      data: { pitbornStake: true, pitbornClaimId: claimId },
    });
    assert.equal(sys._findTaggedStake(state, 'claim:late'), null);
    const first = stake('claim:t', 0);
    stake('claim:other', 10);
    const second = stake('claim:t', 20);
    assert.equal(sys._findTaggedStake(state, 'claim:t'), first, 'first tagged body in list order');
    const late = stake('claim:late', 30);
    assert.equal(sys._findTaggedStake(state, 'claim:late'), late, 'same-tick late spawn found');
    sim.helpers.removeEntity(first.id, { reason: 'test' });
    assert.equal(sys._findTaggedStake(state, 'claim:t'), second, 'dead first match skipped');

    // Live route: a claim whose marker died rebinds to a tagged payload body.
    const claim = sys._fileClaim(state, {
      x: 5000, z: 5000, kind: 'deed', ownerId: 'player', charge: false, reserve: 10,
    });
    assert.ok(claim && claim.markerId != null, 'filing planted its stake');
    sim.helpers.removeEntity(claim.markerId, { reason: 'test' });
    const decoy = stake(claim.id, 5000);
    decoy.pos.x = 5000; decoy.pos.z = 5000;
    sim.step();
    assert.equal(claim.state, 'open');
    assert.equal(claim.markerId, decoy.id, 'tickClaims rebinds by tag, not by stale id');
  } finally {
    sim.dispose();
  }
});

test('R034 roster: lane answers spend zero full entityList walks on a fresh index', () => {
  const { sim, state, sys } = boot();
  try {
    sim.step();
    for (let i = 0; i < 30; i++) {
      sim.spawn({
        type: 'debris', team: 2, pos: { x: i * 100, z: 9999 }, radius: 8, mass: 5,
        hull: 5, hullMax: 5, collides: true, data: {},
      });
    }
    rock(sim, 0, 0);
    sim.spawn({
      type: 'payload', team: 1, pos: { x: 0, z: 0 }, radius: 9, mass: 14,
      hull: 60, hullMax: 60, collides: true,
      data: { pitbornStake: true, pitbornClaimId: 'claim:enum' },
    });
    assert.equal(entityIndexFresh(state), true, 'core index fresh after core-route spawns');
    const walks = entityListWalkCount();
    assert.ok(sys._anchorAt(state, { x: 0, z: 0 }, 100), 'anchor found');
    assert.ok(sys._findTaggedStake(state, 'claim:enum'), 'stake found');
    assert.equal(entityListWalkCount() - walks, 0, 'no full enumeration for either lookup');
  } finally {
    sim.dispose();
  }
});

test('R034 alloc: yardmaster piecesLeft is a fused count (sparse pieces, retained array)', () => {
  const { sim, state, bus } = boot();
  try {
    const yard = spawnYardmaster(state, sim.helpers, { x: 0, z: 0, seed: 7 });
    sim.step(); // bind the hull record
    const stripped = [];
    bus.on('pitborn:yardmasterStripped', (p) => stripped.push(p));
    // Sparse, junk-bearing piece list: holes and nulls read as not-attached,
    // exactly as filter skipped them.
    const pieces = [
      { idx: 0, modelId: 'm0', label: 'keel', attached: true },
      null,
      ,
      { idx: 3, modelId: 'm3', label: 'mast', attached: true },
      { idx: 4, modelId: 'm4', label: 'sail', attached: false },
    ];
    // Live seam: spawnYardmaster stamps pieceHull on every spawned piece.
    const pieceHull = yard.data.pieces[0].hull;
    yard.data.pieces = pieces;
    yard.hull -= pieceHull;
    sim.step();
    assert.equal(stripped.length, 1, 'one strip event');
    assert.equal(stripped[0].piecesLeft, 1, 'only the mast still attached after the keel falls');
    assert.equal(yard.data.pieces, pieces, 'piece array identity retained');
    assert.equal(pieces.length, 5, 'piece array length retained (counting mutates nothing)');
    assert.equal(pieces[0].attached, false);
  } finally {
    sim.dispose();
  }
});

test('R034 alloc: lazy live set prunes the hull ledger (empty, selective, recycle)', () => {
  const { sim, state, sys } = boot();
  try {
    const y1 = spawnYardmaster(state, sim.helpers, { x: 0, z: 0, seed: 7 });
    const y2 = spawnYardmaster(state, sim.helpers, { x: 9000, z: 0, seed: 8 });
    sim.step();
    assert.equal(sys._yardHull.size, 2, 'both colossi bound');
    sim.helpers.removeEntity(y1.id, { reason: 'test' });
    sim.step();
    assert.equal(sys._yardHull.size, 1, 'only the dead colossus pruned');
    assert.ok(sys._yardHull.has(y2.id), 'survivor ledger row kept');
    sim.helpers.removeEntity(y2.id, { reason: 'test' });
    sim.step();
    assert.equal(sys._yardHull.size, 0, 'empty scan clears the ledger');
    const y3 = spawnYardmaster(state, sim.helpers, { x: 0, z: 0, seed: 9 });
    sim.step();
    assert.equal(sys._yardHull.size, 1, 'ledger recycles for a new colossus');
    assert.ok(sys._yardHull.has(y3.id));
  } finally {
    sim.dispose();
  }
});

function collectorRow(sim, pit, debtId, x) {
  const e = sim.spawn({
    type: 'ship', team: 1, pos: { x, z: 60000 }, radius: 14, mass: 40,
    hull: 140, hullMax: 140, collides: true,
    data: { pitbornCollector: true, pitbornDebtId: debtId },
  });
  pit.collectors.push({ entityId: e.id, gen: e.occupantGeneration ?? null, debtId });
  return e;
}

test('R034 alloc: collector walk — empty roster, single-hull settle splice, recycle', () => {
  const { sim, state, bus, sys, player } = boot();
  try {
    sim.step(); // sync state.player (credits) on the core route
    player.credits = 100000;
    if (state.player) state.player.credits = 100000;
    const pit = ensurePitbornState(state);
    // Empty: the fused walk is a no-op and allocates nothing observable.
    sys._tickCollectors(state, 1 / 60, pit);
    assert.equal(pit.collectors.length, 0);

    const levies = [];
    bus.on('pitborn:levyCollected', (p) => levies.push(p));
    pit.debt = {
      id: 'debt:r034', claimId: 'claim:r034', principal: 1000, balance: 10,
      dueAt: 99999, firstMissedAt: 0, missed: 1, stage: 1, spawned: 1,
      seed: 1, state: 'open',
    };
    const crew = collectorRow(sim, pit, 'debt:r034', 60010);
    const rosterRef = pit.collectors;
    sys._tickCollectors(state, 1 / 60, pit);
    assert.equal(levies.length, 1, 'one levy landed');
    assert.equal(levies[0].amount, 10, 'levy took the whole balance');
    assert.equal(pit.debt, null, 'note settled inside the levy walk');
    // Identity across settle is NOT retained (either version): _settleDebt
    // and _despawnCollectors re-run ensurePitbornState, whose collectors
    // filter swaps in a fresh array before _despawnCollectors splices that
    // live array — so the pre-walk ref stays stale at [row] while the live
    // roster is []. Pin contents and the swap, not stale identity.
    assert.notEqual(pit.collectors, rosterRef, 'settle swaps the roster via the ensurePitbornState filter before splicing the live array');
    assert.equal(rosterRef.length, 1, 'pre-walk roster ref is the stale pre-settle array, untouched by the settle splice');
    assert.equal(pit.collectors.length, 0, 'settle spliced the row from the live roster mid-walk without a throw');
    assert.equal(crew.alive, false, 'settled crew hull recalled');

    // Recycle: a fresh note and hull levy again on the live roster.
    pit.debt = {
      id: 'debt:r034b', claimId: 'claim:r034', principal: 1000, balance: 5,
      dueAt: 99999, firstMissedAt: 0, missed: 1, stage: 1, spawned: 1,
      seed: 1, state: 'open',
    };
    collectorRow(sim, pit, 'debt:r034b', 60010);
    sys._tickCollectors(state, 1 / 60, pit);
    assert.equal(levies.length, 2, 'recycled roster levies again');
    assert.equal(levies[1].amount, 5);
  } finally {
    sim.dispose();
  }
});

test('R034 alloc: multi-hull crew keeps the snapshot (forward levy order, settle stops levies)', () => {
  const { sim, state, bus, sys, player } = boot();
  try {
    sim.step();
    player.credits = 100000;
    if (state.player) state.player.credits = 100000;
    const pit = ensurePitbornState(state);
    const levies = [];
    bus.on('pitborn:levyCollected', (p) => levies.push(p));
    pit.debt = {
      id: 'debt:r034m', claimId: 'claim:r034', principal: 1000, balance: 15,
      dueAt: 99999, firstMissedAt: 0, missed: 2, stage: 1, spawned: 2,
      seed: 1, state: 'open',
    };
    const c1 = collectorRow(sim, pit, 'debt:r034m', 60010);
    const c2 = collectorRow(sim, pit, 'debt:r034m', 60020);
    sys._tickCollectors(state, 1 / 60, pit);
    assert.equal(levies.length, 1, 'first hull levies the balance out; the settle ends the show');
    assert.equal(levies[0].collectorId, c1.id, 'forward roster order preserved');
    assert.equal(levies[0].amount, 15);
    assert.equal(pit.collectors.length, 0, 'settle recalled the whole crew');
    assert.equal(c2.alive, false, 'second hull recalled without levying');
  } finally {
    sim.dispose();
  }
});

test('R034 alloc: fused claims pass keeps order, spares the old array, normalizes only kept rows', () => {
  const { sim, state } = boot();
  try {
    const pit = ensurePitbornState(state);
    const goodA = { id: 'claim:a', state: 'open', pos: { x: '5', z: '6' }, ringR: '9', ownerId: 'player' };
    const badId = { id: 7, pos: { x: '7', z: '7' } };
    const goodB = { id: 'claim:b', state: 'lapsed', pos: { x: 1, z: 2 } };
    const dupA = { id: 'claim:a', state: 'open', pos: { x: 9, z: 9 } };
    const old = [goodA, , null, badId, 'junk', goodB, dupA];
    pit.claims = old;
    ensurePitbornState(state);
    assert.notEqual(pit.claims, old, 'result is a fresh retained array, as filter+map gave');
    assert.deepEqual(pit.claims.map((c) => c.id), ['claim:a', 'claim:b'], 'order kept, holes/junk dropped, dup first-wins');
    assert.equal(pit.claims[0], goodA, 'kept rows are the same objects');
    assert.equal(goodA.pos.x, 5, 'kept row normalized (shared-row mutation, as before)');
    assert.equal(goodA.ringR, 9);
    // Retained old array: container untouched, dropped rows never normalized.
    assert.equal(old.length, 7, 'old array length unchanged');
    assert.equal(old[2], null);
    assert.equal(old[3], badId);
    assert.equal(badId.pos.x, '7', 'dropped malformed row was never normalized');
    assert.equal(old[4], 'junk');
  } finally {
    sim.dispose();
  }
});
