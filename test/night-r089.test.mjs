// R089 pins for the counterweightCircuit/runtime.js roster walks and the
// afterContinue cohort-roles lookup.
//
// Roster verdict (update orphan sweep + reset full walk): NO_CHANGE. Both
// walks are cold and load-bearing, and the published payloads lane does not
// cover their eligible rows exactly: queryLane/queryTypes serve only
// alive !== false rows (src/core/entityQuery.js contract), while both loops
// retire dead owner rows too, stamping counterweightRetired and dropping the
// physical binding. Retire goes through the deferred removeEntity (list
// membership does not change mid-loop), so a snapshot-first reduced list
// would save no walk and change no outcome. The pins below therefore guard
// the current behaviour against named mutants: a lane-based sweep (misses
// dead rows), a retained roster snapshot (misses late spawns), a per-tick
// sweep (breaks the 5 s throttle), and an unconditional reset walk.
//
// Lookup verdict (afterContinue): CHANGED. The same decision already built
// `new Set(attempt.cohortRoles)` for the duplicate check; the membership leg
// now reuses that one Set instead of rescanning with includes. Allocation
// points are preserved (the Set is still built only when lengths match).
// The includes-count pin fails on the pre-change source.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { entityIndexFresh, queryLane } from '../src/core/entityQuery.js';
import { createCounterweightCircuitSystem } from '../src/features/counterweightCircuit/runtime.js';
import { COUNTERWEIGHT_EVENT_BY_ID, VENUE_SECTOR_ID } from '../src/features/counterweightCircuit/definition.js';
import { CIRCUIT_OWNER, makeCohortSpec, venueAnchorGlobal } from '../src/features/counterweightCircuit/physical.js';

const DT = 1 / 60;
const SOFT_BERTH = COUNTERWEIGHT_EVENT_BY_ID.soft_berth;

// Core + circuit only: spawns ride the canonical core helpers, updates are
// driven through the same owner.update the tick calls (live-fixture style),
// but no physics/combat systems are booted — admission stays pending, which
// is exactly the state these sites run in before presentation confirms.
function rig(simTime = 10) {
  const sim = createSimulation({
    systems: [createCounterweightCircuitSystem()],
    updateOrder: [],
  });
  const s = sim.state;
  s.mode = 'flight';
  s.world.currentSectorId = VENUE_SECTOR_ID;
  s.tick = 1;
  s.simTime = simTime;
  const anchor = venueAnchorGlobal();
  const player = sim.spawn({
    type: 'ship', pos: { x: anchor.x + 40, z: anchor.z }, vel: { x: 0, z: 0 },
    rot: 0, hull: 100, hullMax: 100, radius: 6, data: {},
  });
  s.playerId = player.id;
  const owner = sim.registry.get('counterweightCircuit');
  return { sim, s, owner, player, anchor, helpers: owner.ctx.helpers };
}

// Real-producer orphan: the exact spec physical.admitCohort spawns, published
// through the canonical spawn helper, never registered to a live attempt.
function spawnOrphan(helpers, bodyDef, attemptId) {
  return helpers.spawnEntity(makeCohortSpec(bodyDef, attemptId, { x: 0, z: 0 }));
}

function spawnFiller(sim, anchor, dx, dz, type = 'payload', radius = 3) {
  return sim.spawn({
    type, pos: { x: anchor.x + dx, z: anchor.z + dz }, vel: { x: 0, z: 0 },
    rot: 0, hull: 50, hullMax: 50, radius, data: {},
  });
}

// Count yields of the live entityList iterator without swapping the array
// object (index freshness keys on list identity). Restored by the caller.
function countListVisits(s) {
  const list = s.entityList;
  const inner = Array.prototype[Symbol.iterator].call(list);
  let visits = 0;
  list[Symbol.iterator] = function* () {
    for (const e of inner) { visits++; yield e; }
  };
  return {
    get visits() { return visits; },
    restore() { delete list[Symbol.iterator]; },
  };
}

function recordRetires(owner) {
  const physical = owner._physical();
  const original = physical.retireEntity;
  const retired = [];
  physical.retireEntity = (entity, reason) => {
    retired.push(entity.id);
    return original(entity, reason);
  };
  return retired;
}

const isOrphanRow = (e) => e?.data?.persistenceOwner === CIRCUIT_OWNER
  && e.data.counterweightAttempt != null;

// Orphan sweep (runtime.js update): dormant while an attempt lives, then
// exactly one full entityList pass per 5 s window, retiring eligible rows in
// list order and nothing else — fixtures, fillers and a stationary large
// body included. Mutants guarded: per-tick sweep (visit count), sweep during
// attempt (visit count), spatial/range roster (large filler untouched only
// because the predicate is ownership, not proximity).
test('R089 sweep: dormant during attempt, one ordered pass per 5s window', () => {
  const { sim, s, owner, anchor } = rig(10);
  try {
    assert.equal(owner._startAttempt('soft_berth', false), true);
    const cohort = [...owner._attempt().cohort.values()];
    assert.equal(cohort.length, SOFT_BERTH.bodies.length);

    const dormant = countListVisits(s);
    owner.update(DT);
    assert.equal(dormant.visits, 0, 'no roster pass while an attempt is live');
    dormant.restore();
    for (const e of cohort) assert.notEqual(e.alive, false);

    // Restore edge as producer: serialize the live attempt, deserialize into
    // the same owner (cohort map now empty, bodies unregistered), then drop
    // the restored attempt without retiring anything.
    owner.deserialize(owner.serialize());
    owner.reset(false);
    assert.equal(owner._attempt(), null);
    for (const e of cohort) assert.notEqual(e.alive, false, 'orphans outlive the attempt alive');

    const fillers = [
      spawnFiller(sim, anchor, 120, 300),
      spawnFiller(sim, anchor, -400, 120, 'asteroid', 420),
      spawnFiller(sim, anchor, 30, -260, 'ship'),
    ];
    const expected = s.entityList.filter(isOrphanRow).map((e) => e.id);
    assert.deepEqual([...expected].sort((a, b) => a - b),
      cohort.map((e) => e.id).sort((a, b) => a - b));

    const retired = recordRetires(owner);
    const counter = countListVisits(s);
    s.simTime = 20;
    const listLength = s.entityList.length;
    owner.update(DT);
    assert.equal(counter.visits, listLength, 'exactly one full pass in the window');
    assert.deepEqual(retired, expected, 'retirements follow entityList order');
    for (const e of cohort) {
      assert.equal(e.data.counterweightRetired, 'counterweight_orphan');
      assert.equal(e.alive, false);
    }
    for (const e of fillers) {
      assert.notEqual(e.alive, false, 'non-owner rows are never swept');
      assert.equal(e.data.counterweightRetired, undefined);
    }
    const fixtures = s.entityList.filter((e) => e?.data?.counterweightVenue);
    assert.ok(fixtures.length >= 8, 'venue fixtures materialized');
    for (const e of fixtures) {
      assert.notEqual(e.alive, false, 'venue fixtures are not orphans');
      assert.equal(e.data.counterweightRetired, undefined);
    }

    const visitsAfter = counter.visits;
    owner.update(DT);
    assert.equal(counter.visits, visitsAfter, 'second call in the window does not re-walk');
    assert.equal(retired.length, expected.length);
    counter.restore();
  } finally { sim.dispose(); }
});

// Dead eligible rows: the published payloads lane excludes alive === false
// rows by contract, so a lane-based sweep would skip this orphan's retire
// stamp. The current walk retires it. Mutant guarded: sweep/reset through
// queryLane('payloads') or queryTypes(['payload']) unchanged.
test('R089 sweep retires a dead orphan the payloads lane cannot see', () => {
  const { sim, s, owner, helpers } = rig(10);
  try {
    const dead = spawnOrphan(helpers, SOFT_BERTH.bodies[0], 77);
    const liveTwin = spawnOrphan(helpers, SOFT_BERTH.bodies[0], 78);
    helpers.removeEntity(dead.id);
    assert.equal(dead.alive, false);
    assert.ok(s.entityList.includes(dead), 'deferred removal keeps the row in the list');

    assert.equal(entityIndexFresh(s), true, 'divergence below is predicate, not staleness');
    const lane = queryLane(s, 'payloads', []);
    assert.ok(lane.includes(liveTwin), 'lane serves the live payload twin');
    assert.ok(!lane.includes(dead), 'lane contract excludes the dead row');

    s.simTime = 20;
    owner.update(DT);
    assert.equal(dead.data.counterweightRetired, 'counterweight_orphan',
      'dead orphan still retired by the walk');
    assert.equal(liveTwin.data.counterweightRetired, 'counterweight_orphan');
    assert.equal(liveTwin.alive, false);
  } finally { sim.dispose(); }
});

// Cold index: with the index marked stale, the published lane falls back to
// its walk and still serves the orphan, and the sweep retires it identically.
// Mutant guarded: a fresh-index-only roster read that drops cold rows.
test('R089 sweep is identical with a stale (cold) entity index', () => {
  const { sim, s, owner, helpers } = rig(1);
  try {
    owner.update(DT); // materializes venue fixtures and their bindings
    const orphan = spawnOrphan(helpers, SOFT_BERTH.bodies[0], 79);
    assert.equal(entityIndexFresh(s), true);
    s.entityIndex._sourceLength = -1;
    assert.equal(entityIndexFresh(s), false);
    assert.ok(queryLane(s, 'payloads', []).includes(orphan),
      'cold fallback walk still serves the lane');

    s.simTime = 20;
    owner.update(DT);
    assert.equal(orphan.data.counterweightRetired, 'counterweight_orphan');
    assert.equal(orphan.alive, false);
  } finally { sim.dispose(); }
});

// Late spawn: an orphan spawned after a sweep waits for the next window.
// Mutant guarded: a retained roster snapshot reused across sweeps (misses
// the late row) and a per-tick sweep (retires it early).
test('R089 sweep picks up a late-spawned orphan only at the next window', () => {
  const { sim, s, owner, helpers } = rig(1);
  try {
    owner.update(DT);
    const first = spawnOrphan(helpers, SOFT_BERTH.bodies[0], 81);
    s.simTime = 20;
    owner.update(DT);
    assert.equal(first.data.counterweightRetired, 'counterweight_orphan');

    const late = spawnOrphan(helpers, SOFT_BERTH.bodies[0], 82);
    const counter = countListVisits(s);
    s.simTime = 21;
    owner.update(DT);
    assert.equal(counter.visits, 0, 'no pass between windows');
    assert.notEqual(late.alive, false);
    assert.equal(late.data.counterweightRetired, undefined);

    s.simTime = 25;
    const listLength = s.entityList.length;
    owner.update(DT);
    assert.equal(counter.visits, listLength, 'one pass at the next window');
    assert.equal(late.data.counterweightRetired, 'counterweight_orphan');
    assert.equal(late.alive, false);
    counter.restore();
  } finally { sim.dispose(); }
});

// Reset (runtime.js reset): full reset is newGame/destroy-only and must
// retire every owner row in list order, dead rows included; non-full reset
// never walks. Mutants guarded: lane-based reset (dead owner row skipped),
// unconditional walk in reset(false).
test('R089 reset(true) retires every owner row once, in order, dead included', () => {
  const { sim, s, owner, helpers, anchor } = rig(1);
  try {
    owner.update(DT); // venue fixtures
    const liveOrphan = spawnOrphan(helpers, SOFT_BERTH.bodies[0], 83);
    const deadOrphan = spawnOrphan(helpers, SOFT_BERTH.bodies[0], 84);
    helpers.removeEntity(deadOrphan.id);
    const filler = spawnFiller(sim, anchor, 200, 200);

    const ownerRows = s.entityList.filter((e) => e?.data?.persistenceOwner === CIRCUIT_OWNER);
    assert.ok(ownerRows.includes(liveOrphan) && ownerRows.includes(deadOrphan));
    const retired = recordRetires(owner);
    owner.reset(true);
    assert.deepEqual(retired, ownerRows.map((e) => e.id));
    for (const e of ownerRows) assert.equal(e.data.counterweightRetired, 'counterweight_newgame');
    assert.notEqual(filler.alive, false);
    assert.equal(filler.data.counterweightRetired, undefined);
    assert.equal(s.world.counterweightCircuit.discovered, false);
    assert.equal(s.world.counterweightCircuit.attemptCounter, 0);
  } finally { sim.dispose(); }
});

test('R089 reset(false) never walks the roster', () => {
  const { sim, s, owner, helpers } = rig(1);
  try {
    const orphan = spawnOrphan(helpers, SOFT_BERTH.bodies[0], 85);
    const counter = countListVisits(s);
    owner.reset(false);
    assert.equal(counter.visits, 0);
    assert.notEqual(orphan.alive, false);
    assert.equal(orphan.data.counterweightRetired, undefined);
    counter.restore();
  } finally { sim.dispose(); }
});

// ── afterContinue cohort-roles lookup ────────────────────────────────────────
// Producer: a real admitted soft_berth cohort, serialized live, with the
// saved role list edited per case, then deserialize + afterContinue (the
// save:loaded lane). The decision is observable only through the settled
// result: cohort_missing vs continuity_unconfirmed, attempt always ended.

function restoreRig(roles) {
  const rigged = rig(10);
  const { owner } = rigged;
  assert.equal(owner._startAttempt('soft_berth', false), true);
  const attempt = owner._attempt();
  const refs = {
    attemptId: attempt.attemptId,
    load: attempt.cohort.get('load'),
    cradle: attempt.cohort.get('cradle'),
  };
  const saved = owner.serialize();
  saved.attempt.cohort = roles;
  owner.deserialize(saved);
  assert.ok(owner._attempt(), 'restored attempt awaits afterContinue');
  return { ...rigged, refs };
}

function countIncludes(attempt) {
  const roles = attempt.cohortRoles;
  const original = Array.prototype.includes;
  let calls = 0;
  roles.includes = function (...args) { calls++; return original.apply(this, args); };
  return () => calls;
}

// Shuffled/exact roles rebind by identity (order-free); unknown, duplicate,
// short and extra role lists are cohort_missing. Mutants guarded: order-
// sensitive comparison (shuffled case), dropping the membership leg
// (unknown case), Set built from expectedRoles (unknown case), and the
// pre-change includes rescan (includes count — fails before the fix).
test('R089 afterContinue role decision is order-free and Set-based', () => {
  const cases = [
    { name: 'shuffled exact roles', roles: ['cradle', 'load'], detail: 'continuity_unconfirmed', countIncludes: true },
    { name: 'unknown role replaces a member', roles: ['load', 'bogus'], detail: 'cohort_missing', countIncludes: true },
    { name: 'duplicate role', roles: ['load', 'load'], detail: 'cohort_missing' },
    { name: 'short cohort', roles: ['load'], detail: 'cohort_missing' },
    { name: 'extra role', roles: ['load', 'cradle', 'extra'], detail: 'cohort_missing' },
  ];
  for (const c of cases) {
    const { sim, s, owner } = restoreRig(c.roles);
    try {
      const includes = c.countIncludes ? countIncludes(owner._attempt()) : null;
      owner.afterContinue();
      assert.equal(owner._attempt(), null, `${c.name}: attempt ended`);
      const result = s.world.counterweightCircuit.lastResult;
      assert.equal(result.outcome, 'failed', c.name);
      assert.equal(result.reasonDetail, c.detail, c.name);
      if (includes) assert.equal(includes(), 0, `${c.name}: no includes rescan`);
    } finally { sim.dispose(); }
  }
});

// Removal: intact role list, one body actually gone before rebind. Mutant
// guarded: deciding from cohortRoles alone without the identity rebind loop.
test('R089 afterContinue marks a removed cohort body cohort_missing', () => {
  const { sim, s, owner, helpers, refs } = restoreRig(['load', 'cradle']);
  try {
    helpers.removeEntity(refs.load.id, { immediate: true });
    assert.ok(!s.entityList.includes(refs.load));
    owner.afterContinue();
    assert.equal(owner._attempt(), null);
    assert.equal(s.world.counterweightCircuit.lastResult.reasonDetail, 'cohort_missing');
  } finally { sim.dispose(); }
});

// Respawn: the original removed, a same-identity body spawned through the
// canonical spec before rebind. Rebind is by durable identity, not occupant
// generation. Mutant guarded: generation-pinned rebind (would report missing).
test('R089 afterContinue rebinds a same-identity respawned body', () => {
  const { sim, s, owner, helpers, refs } = restoreRig(['load', 'cradle']);
  try {
    helpers.removeEntity(refs.load.id, { immediate: true });
    const again = helpers.spawnEntity(
      makeCohortSpec(SOFT_BERTH.bodies[0], refs.attemptId, { x: 0, z: 0 }));
    assert.notEqual(again, refs.load, 'a new occupant object (the numeric id may recycle)');
    assert.equal(again.data.worldRecordId, refs.load.data.worldRecordId);
    owner.afterContinue();
    assert.equal(owner._attempt(), null);
    assert.equal(s.world.counterweightCircuit.lastResult.reasonDetail, 'continuity_unconfirmed');
    assert.equal(again.data.counterweightRetired, 'counterweight_retire',
      'rebound body retired by the interrupted settlement');
  } finally { sim.dispose(); }
});
