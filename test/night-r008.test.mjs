// R008 (EMBER-NIGHT 20261219T000100Z) — census + parity pins for the four
// physicalEffects.js card sites: roster (gatherPhysicalCandidates fallback),
// scope (SHARED_GATHER/gatherDepth), rank (out.sort by centre distance), alloc
// (nested Set, entities iterator, tickPhysicalEffects blasts filter).
//
// CENSUS (derived from live producers, not assumed):
// Public entries: queryPhysicalBodies L124 (fields _collectFieldCandidates,
// weapons cone/bombs/telekinesis/plow/hullBurst/gyre/collectorKnot...),
// schedulePhysicalBlast L264 (weapons/bombs/impulseCharges/swarmLegendaries),
// tickPhysicalEffects L333 (core/physics.js update L360, every fixed step),
// deliverPhysicalImpulseDetailed L167 / deliverContinuousImpulseInto L212 /
// deliverPhysicalImpulse L249 / deliverPhysicalAcceleration L251 (not card sites).
//
// ROSTER — STOP-COLD. gatherPhysicalCandidates L98-109 branches in order:
// queryLive (fields.js:2275 queryFieldBodies -> spatial + partition filter),
// liveCandidates (combat.js:1737/1757 pre-gathered beam disc), published step
// grid (hasStepSpatialQuery/queryStepCandidates, spatialQuery.js:252/406),
// and only then the state.entityList / state.entities.values() fallback.
// Coverage is NOT row-for-row between grid and fallback: the spatial branch
// gates physicalRecipient (L72-77, L112: collides|ship|drone|projectile|
// loose|majorDebris|fauna+alsoEligible) before admitCandidate, the fallback
// admits any alive/pos/id/radius/contains row; the grid is published per tick
// from the entityList source plus spawn supplements (spatialQuery.js:249,
// recordStepSpatialSpawn L269), while the fallback iterates the LIVE
// entityList, so a row appended by a contains callback mid-gather is visited
// in the same call (pinned below) — a snapshot reduced list would miss it.
// pro-status-d6.test.mjs:150-155 also pins the unpublished fallback as a live
// route. Substituting either roster for the other changes admitted rows.
//
// SCOPE — STOP-COLD (recipe: never move reentrancy counters). gatherDepth
// (L55) + SHARED_GATHER (L54) are scratch with no retained state: cleared at
// depth 0 (L61-68) and every consumer copies ids/bodies out before release
// (queryPhysicalBodies L138-149, schedulePhysicalBlast L270-275). The counter
// is load-bearing against any nested gather while scratch is held: contains
// (L84), queryLive (L101), physicalRecipient's alsoEligible (L76) during the
// gather, and alsoEligible (L147) / promote (L143) after it. No live producer
// callback re-enters today (weapons.js:2248 pure read, bombs.js:74 type read,
// gyreSnare.js:258 Map.get, fields.js:2277 fieldContainsPoint) — frequency 0,
// benefit of a per-state copy 0 (depth-0 already reuses, zero allocation).
//
// RANK — STOP-COLD. out.sort(ordered) L117 (centre distance2, then
// compareIds L40) runs unless options.sort===false, which NO live producer
// passes (rg: only the definition). Full order is observable: queryPhysical-
// Bodies returns out in candidate order (L138-149), and the PROMOTIONS_PER_TICK
// =12 budget (L143) is spent in that order; schedulePhysicalBlast copies ids
// in sorted order (L270-272) so drainBlast onBody fires in distance order.
// A top-k/running selection cannot preserve either. (weapons cone re-sorts
// its result by id afterwards, weapons.js:2253 — that does not un-observe
// the promotion spend or the blast pending order.)
//
// ALLOC — one site landed, two STOP-COLD.
// LANDED: tickPhysicalEffects rt.blasts.filter (was L339) allocated a fresh
// array on every tick that passes the lastDrain guard (L336), driven every
// physics step (physics.js:360) even with zero blasts — the common case —
// plus a [...rt.blasts] spread copy (L338). Fix: skip the spread when empty
// (loop body is then a no-op in both versions) and compact rt.blasts in
// place with filter's exact predicate and relative order. rt.blasts is
// private to the WeakMap runtime; every writer re-reads it via runtime()
// (schedulePhysicalBlast L288-290), and jobs appended by re-entrant
// schedules during onBody are compacted by the same predicate exactly as
// filter saw them. The non-empty spread stays: schedule splices/appends
// rt.blasts inside onBody (L290) and the snapshot keeps the loop stable.
// STOP-COLD nested Set (acquireGather L59): nested gathers have frequency 0
// in live producers (above); the fresh Set is the correctness guard the
// scope census describes — pooling it is the scope move, rejected there.
// STOP-COLD entities.values() iterator (L109): fallback-only, and a Map has
// no indexed access; iterating it is the cheapest exact option (any
// materialisation allocates more). drainBlast's remaining [] (L295) also
// stays: in-place compaction would overwrite job.pending mid-drain and
// change the exception path (an onBody throw leaves pending untouched).
//
// These tests pin the current semantics through the public entries
// (queryPhysicalBodies / schedulePhysicalBlast / tickPhysicalEffects /
// clearPhysicalEffects) on minimal fake states served by the fallback seam
// (no published step grid => hasStepSpatialQuery false, the same route
// pro-status-d6 exercises pre-prime), plus the landed tick compaction.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  queryPhysicalBodies, schedulePhysicalBlast, tickPhysicalEffects, clearPhysicalEffects,
} from '../src/combat/physicalEffects.js';
import { insertAsteroidFieldRock } from '../src/world/asteroidField.js';

function body(id, x, z, opts = {}) {
  const radius = opts.radius ?? 4;
  return {
    id, type: opts.type ?? 'ship', alive: opts.alive ?? true,
    pos: { x, z }, vel: { x: 0, z: 0 }, radius, collides: true, data: {},
    physicsBody: opts.physicsBody ?? {
      schemaVersion: 1, dynamic: true, shape: 'ball', radius, mass: 40, inertiaY: 80,
    },
  };
}

function fakeState(rows) {
  return {
    tick: 1, simTime: 0, playerId: -999, world: {},
    entities: new Map(rows.map((e) => [e.id, e])),
    entityList: [...rows],
  };
}

const idsOf = (rows) => rows.map((e) => e.id);

test('roster fallback: shuffled list, centre-distance order, exact-edge inclusive, large-body overlap, B x N enumeration counted', () => {
  // Shuffled roster: list order (far, out, big-out, big-in, edge-in, near) != result order.
  const far = body(40, 0, 40);
  const excluded = body(85, 85, 0); // centre 85 > reach 80+4: out
  const bigOutside = body(95, 95, 0, { radius: 30 }); // centre outside 80, reach 110: in
  const bigInside = body(55, -30, 0, { radius: 25 });
  const edgeIn = body(84, 84, 0); // centre exactly at reach 80+4: in (admit uses >, not >=)
  const near = body(10, 10, 0);
  const rows = [far, excluded, bigOutside, bigInside, edgeIn, near];
  // Fillers far outside: the fallback predicate reads `alive` first per row.
  let fillerReads = 0;
  const fillers = [];
  for (let i = 0; i < 6; i++) {
    const f = { id: 900 + i, type: 'ship', pos: { x: 5000 + i, z: 5000 }, radius: 4, data: {} };
    Object.defineProperty(f, 'alive', { configurable: true, enumerable: true,
      get() { fillerReads++; return true; } });
    fillers.push(f);
  }
  const state = fakeState([...rows, ...fillers]);
  for (const f of fillers) state.entities.set(f.id, f);

  const out = queryPhysicalBodies(state, { x: 0, z: 0 }, 80, {});
  assert.deepEqual(idsOf(out), [10, 55, 40, 84, 95],
    'centre-distance order (near 10, big-in 30, far 40, edge-in 84, big-out 95); exact-edge admitted, one past reach excluded, large footprint admitted');
  assert.equal(fillerReads, 6,
    'one fallback enumeration: alive read once per filler row (the B x N a shared roster would collapse)');

  fillerReads = 0;
  queryPhysicalBodies(state, { x: 0, z: 0 }, 80, {});
  assert.equal(fillerReads, 6, 'the fallback re-enumerates the whole roster per query — no caching across calls');
});

test('roster fallback: a row appended by a contains callback mid-gather is visited in the same call (phase is not immutable)', () => {
  const near = body(10, 10, 0);
  const far = body(40, 0, 40);
  const state = fakeState([near, far]);
  const late = body(7, 5, 5);
  let spawned = false;
  const out = queryPhysicalBodies(state, { x: 0, z: 0 }, 80, {}, [], {
    contains: () => {
      if (!spawned) {
        spawned = true;
        state.entities.set(late.id, late);
        state.entityList.push(late);
      }
      return true;
    },
  });
  assert.ok(spawned, 'contains callback appended the late row during the gather');
  assert.deepEqual(idsOf(out), [7, 10, 40],
    'late append visited last by the live entityList iterator, then distance-sorted first (dist ~7.07)');
});

test('rank: ties break by id (numeric then string), reverse-spawn order irrelevant, empty and all-ineligible return []', () => {
  const tieHigh = body(9, 10, 0);
  const tieLow = body(3, -10, 0);
  const tieMid = body(7, 0, 10);
  const strB = body('b:2', 0, -10);
  const strA = body('a:1', 20, 0); // dist 20, after the dist-10 ties
  const state = fakeState([tieHigh, strA, tieLow, strB, tieMid]);
  const out = queryPhysicalBodies(state, { x: 0, z: 0 }, 80, {});
  assert.deepEqual(idsOf(out), [3, 7, 9, 'b:2', 'a:1'],
    'equal centre distances break by compareIds (numeric ascending, then string), whatever the spawn order');

  assert.deepEqual(queryPhysicalBodies(fakeState([]), { x: 0, z: 0 }, 80, {}), [], 'empty roster');

  const dead = body(1, 5, 0, { alive: false });
  const noBody = body(2, 6, 0, { physicsBody: false });
  const kinematic = body(3, 7, 0, { physicsBody: { schemaVersion: 1, dynamic: false, shape: 'ball', radius: 4, mass: 40 } });
  const planet = body(4, 8, 0, { type: 'planet' });
  const ineligible = fakeState([dead, noBody, kinematic, planet]);
  assert.deepEqual(queryPhysicalBodies(ineligible, { x: 0, z: 0 }, 80, {}), [],
    'dead / physicsBody:false / non-dynamic / planet rows all filtered by eligible()');
  assert.deepEqual(idsOf(queryPhysicalBodies(ineligible, { x: 0, z: 0 }, 80, {}, [],
    { alsoEligible: (e) => e === noBody })), [2],
    'alsoEligible admits exactly the body it names (the fauna/blast seam)');
});

test('blast order is the sorted candidate order, delivered once each; duplicate-id rows dedupe first-wins', () => {
  const far = body(40, 0, 40);
  const near = body(10, 10, 0);
  const mid = body(25, 0, -25);
  const nearDup = body(10, 1, 0); // same id, nearer centre — must lose: seen seeded by first admission
  const state = fakeState([far, nearDup, mid, near]);
  const delivered = [];
  const ok = schedulePhysicalBlast(state, {
    center: { x: 0, z: 0 }, radius: 80, helpers: {},
    onBody: (b) => delivered.push(b.id),
  });
  assert.equal(ok, true);
  assert.deepEqual(delivered, [10, 25, 40],
    'pending ids snapshot in centre-distance order; the duplicate id-10 row never reaches onBody');
});

test('scope: two interleaved owners with equal ids stay independent; retire (clear) and restart are per-state', () => {
  const aNear = body(1, 30, 0); const aFar = body(2, 10, 0); // A order: [2,1]; B order: [1,2]
  const bFirst = body(1, 10, 0); const bSecond = body(2, 30, 0);
  const stateA = fakeState([aNear, aFar]);
  const stateB = fakeState([bFirst, bSecond]);

  assert.deepEqual(idsOf(queryPhysicalBodies(stateA, { x: 0, z: 0 }, 80, {})), [2, 1]);
  assert.deepEqual(idsOf(queryPhysicalBodies(stateB, { x: 0, z: 0 }, 80, {})), [1, 2],
    'equal ids on the other owner sort by that owner\'s geometry — no shared seen/out leakage');
  assert.deepEqual(idsOf(queryPhysicalBodies(stateA, { x: 0, z: 0 }, 80, {})), [2, 1],
    'interleaving back to A reproduces A exactly (shared scratch was cleared on release)');

  const bHits = [];
  schedulePhysicalBlast(stateB, { center: { x: 0, z: 0 }, radius: 80, helpers: {}, onBody: (b) => bHits.push(b.id) });
  clearPhysicalEffects(stateA); // retire A (sector exit / save load, physics.js:283-288)
  tickPhysicalEffects(stateA, 1 / 60, {});
  assert.deepEqual(bHits, [1, 2], 'retiring A does not disturb B\'s delivered blast');

  const aHits = [];
  schedulePhysicalBlast(stateA, { center: { x: 0, z: 0 }, radius: 80, helpers: {}, onBody: (b) => aHits.push(b.id) });
  assert.deepEqual(aHits, [2, 1], 'A restarts cleanly after clear: fresh runtime, fresh delivered set');
});

test('scope/nested: a gather re-entered from alsoEligible (post-gather, scratch held) and from contains (mid-gather) leaves the outer result intact', () => {
  const near = body(10, 10, 0);
  const far = body(40, 0, 40);
  const fauna = body(50, 20, 0, { type: 'fauna', physicsBody: false });
  const state = fakeState([far, fauna, near]);
  const other = fakeState([body(1, 3, 0)]);

  let innerSame = null; let innerOther = null;
  const outer = queryPhysicalBodies(state, { x: 0, z: 0 }, 80, {}, [], {
    alsoEligible: (e) => {
      if (e !== fauna) return false;
      // Scratch is held here (L147): nested gathers must take the fresh branch.
      innerSame = idsOf(queryPhysicalBodies(state, { x: 0, z: 0 }, 80, {}));
      innerOther = idsOf(queryPhysicalBodies(other, { x: 0, z: 0 }, 80, {}));
      return true;
    },
  });
  assert.deepEqual(innerSame, [10, 40], 'inner same-state gather sees eligible bodies only (fauna unadmitted without alsoEligible)');
  assert.deepEqual(innerOther, [1], 'inner cross-state gather is independent');
  assert.deepEqual(idsOf(outer), [10, 50, 40],
    'outer result unchanged by the nested gathers: distance order with the alsoEligible-admitted fauna at 20');

  let innerFromContains = null; let entered = false;
  const outer2 = queryPhysicalBodies(state, { x: 0, z: 0 }, 80, {}, [], {
    contains: (e) => {
      if (!entered && e === near) {
        entered = true;
        innerFromContains = idsOf(queryPhysicalBodies(state, { x: 0, z: 0 }, 80, {}));
      }
      return true;
    },
  });
  assert.deepEqual(innerFromContains, [10, 40], 'mid-gather nested gather (contains, L84) completes correctly');
  assert.deepEqual(idsOf(outer2), [10, 40],
    'outer gather resumes after the nested one: shared scratch was not the outer scratch');
});

test('alloc landed: tickPhysicalEffects populate -> drain -> empty -> recycle -> re-enter is unchanged, onBody may schedule back', () => {
  const one = body(1, 10, 0);
  const two = body(2, 0, 10);
  const state = fakeState([one, two]);
  const counts = new Map();
  const bump = (b) => counts.set(b.id, (counts.get(b.id) || 0) + 1);

  // Populate: two blasts drain immediately at schedule time and leave rt.blasts empty.
  schedulePhysicalBlast(state, { center: one.pos, radius: 5, helpers: {}, onBody: bump });
  schedulePhysicalBlast(state, { center: two.pos, radius: 5, helpers: {}, onBody: bump });
  assert.deepEqual([counts.get(1), counts.get(2)], [1, 1]);

  // Empty ticks: first tick at a new state.tick runs the drain+compaction over the
  // empty list (the landed in-place path); a same-tick re-entry is a guarded no-op.
  state.tick = 2;
  tickPhysicalEffects(state, 1 / 60, {});
  tickPhysicalEffects(state, 1 / 60, {});
  state.tick = 3;
  tickPhysicalEffects(state, 1 / 60, {});
  assert.deepEqual([counts.get(1), counts.get(2)], [1, 1], 'no redelivery from empty ticks, same-tick or next-tick');

  // Recycle: a fresh blast on the same body is a new job with a fresh delivered set.
  schedulePhysicalBlast(state, { center: one.pos, radius: 5, helpers: {}, onBody: bump });
  assert.equal(counts.get(1), 2, 'recycled blast delivers again exactly once');

  // Re-enter from inside onBody: scheduling a second blast mid-drain (the pattern the
  // spread snapshot + schedule-time splice must survive) delivers each body once.
  let chained = false;
  schedulePhysicalBlast(state, {
    center: one.pos, radius: 5, helpers: {},
    onBody: (b) => {
      bump(b);
      if (!chained) {
        chained = true;
        schedulePhysicalBlast(state, { center: two.pos, radius: 5, helpers: {}, onBody: bump });
      }
    },
  });
  assert.ok(chained, 'onBody scheduled a nested blast');
  assert.deepEqual([counts.get(1), counts.get(2)], [3, 2],
    'outer and nested blasts each delivered once, in schedule order');

  state.tick = 4;
  tickPhysicalEffects(state, 1 / 60, {});
  tickPhysicalEffects(state, 1 / 60, {});
  assert.deepEqual([counts.get(1), counts.get(2)], [3, 2],
    'after compaction drained the list empty, further ticks (incl. same-tick re-entry) deliver nothing');
  clearPhysicalEffects(state);
});

// ALLOC landed, retained-pending path (round-2 pin). Honesty header: the
// before-code (rt.blasts.filter replacement) is behaviour-identical here —
// reviewer parity CLEAN — so this pin is NOT expected to fail on before-code.
// Its job is coverage of the landed branches the alloc test above never
// enters (its schedule-time drains empty pending and splice the job at
// physicalEffects.js:291, so tickPhysicalEffects always sees an empty list):
// the non-empty spread loop (:341-342) and the in-place compaction
// keep/shift (:349-353) over a job appended mid-drain. rt.blasts / pending /
// delivered are WeakMap-private, so the observable golden is per-id onBody
// delivery counts and order at each tick boundary — a spliced-at-schedule
// job could never deliver its 13th rock on the next tick, and a
// compaction-dropped nested job could never deliver its remainder after.
// Fixture derivation (reused shapes, no new harness): this file's
// fakeState() (:95-101) plus the bare field state and
// insertAsteroidFieldRock(state, { id, pos, radius }) spec used at
// asteroid-field.test.mjs:88-94 and :234-236/:258; spawnEntity registering
// spec into entities/entityList as at asteroid-promote-overlap-guard.test.mjs
// :22-40 — the helpers.spawnEntity seam promoteAsteroidFieldRock calls.
test('alloc retained-pending: 13th dormant rock survives the schedule splice, tick spread delivers it once, nested blast is compaction-kept and delivers once, idle tick does not redeliver', () => {
  const state = fakeState([]);
  state.nextEntityId = 1;
  state.freeIds = [];
  const helpers = {
    spawnEntity(spec) {
      const ent = {
        id: spec.id, type: spec.type, alive: true,
        pos: { x: spec.pos.x, z: spec.pos.z }, vel: { x: 0, z: 0 },
        rot: spec.rot, angVel: spec.angVel,
        radius: spec.radius, mass: spec.mass, hull: spec.hull, hullMax: spec.hullMax,
        collides: true, physicsBody: spec.physicsBody, data: spec.data || {}, activity: {},
      };
      state.entities.set(ent.id, ent);
      state.entityList.push(ent);
      return ent;
    },
  };
  // Two separated dormant clusters, distance-ordered ids ascending per cluster:
  // A (100..112) around the origin, C (200..212) around x=1000 so neither
  // blast's gather admits the other cluster's rocks.
  const aIds = [];
  const cIds = [];
  for (let i = 0; i < 13; i++) {
    const id = 100 + i;
    aIds.push(id);
    insertAsteroidFieldRock(state, { id, pos: { x: 10 * (i + 1), z: 0 }, radius: 4 });
  }
  for (let j = 0; j < 13; j++) {
    const id = 200 + j;
    cIds.push(id);
    insertAsteroidFieldRock(state, { id, pos: { x: 1000 + 10 * (j + 1), z: 0 }, radius: 4 });
  }
  const aCounts = new Map();
  const cCounts = new Map();
  const aDelivered = [];
  const cDelivered = [];
  const bumpA = (b) => { aCounts.set(b.id, (aCounts.get(b.id) || 0) + 1); aDelivered.push(b.id); };
  const bumpC = (b) => { cCounts.set(b.id, (cCounts.get(b.id) || 0) + 1); cDelivered.push(b.id); };
  let chained = false;
  let nestedOk = null;
  // Schedule API (physicalEffects.js:264-292): { center, radius, helpers, onBody }.
  const okA = schedulePhysicalBlast(state, {
    center: { x: 0, z: 0 }, radius: 200, helpers,
    onBody: (b) => {
      bumpA(b);
      if (b.id === 112 && !chained) {
        chained = true;
        nestedOk = schedulePhysicalBlast(state, {
          center: { x: 1000, z: 0 }, radius: 200, helpers, onBody: bumpC,
        });
      }
    },
  });
  assert.equal(okA, true);
  // Schedule-time drain at tick 1: promote() spends PROMOTIONS_PER_TICK = 12
  // (:17, budget check :44) on ids 100..111; id 112's promote returns null,
  // drainBlast keeps it in pending, and the splice at :291 is NOT taken —
  // the job stays retained-pending entering the next tick. Observable seam:
  // 12 delivered, 112 at zero, and the nested blast not yet scheduled.
  assert.deepEqual(aDelivered, aIds.slice(0, 12),
    'schedule-time drain delivers the first 12 dormant rocks in distance order');
  assert.equal(aCounts.get(112) ?? 0, 0, '13th rock exceeds the per-tick promotion budget and is retained pending');
  assert.equal(chained, false, 'nested blast fires only from the tick-drain onBody, not at schedule time');

  // Next tick: promotion budget resets on the tick change (runtime :21-24),
  // the spread loop (:341-342) drains the retained job, and its onBody for
  // 112 schedules the nested blast C. C's schedule-time splice check also
  // retains it: tick-2 budget is 1 (112) + 11 (C 200..210) = 12, leaving
  // 211/212 pending, so rt.blasts is [A, C] when the loop ends and the
  // compaction live re-read (:349-353) drops A and shifts C to index 0 —
  // the [A]+C->[C] shape of the reviewer trace [A,B]+C->[C].
  state.tick = 2;
  tickPhysicalEffects(state, 1 / 60, helpers);
  assert.ok(chained, 'tick-drain onBody for the 13th rock scheduled the nested blast');
  assert.equal(nestedOk, true, 'nested schedulePhysicalBlast accepted its request');
  assert.equal(aCounts.get(112), 1, '13th rock delivers exactly once through the tick path');
  assert.deepEqual(aDelivered, aIds, 'A delivers 100..112 once each, in order, no redelivery');
  assert.deepEqual(cDelivered, cIds.slice(0, 11),
    'nested blast schedule-drain delivers 11 rocks within the remaining tick-2 promotion budget');
  assert.equal(cCounts.get(211) ?? 0, 0, 'nested 12th rock still pending after tick-2 compaction kept the job');
  assert.equal(cCounts.get(212) ?? 0, 0, 'nested 13th rock still pending after tick-2 compaction kept the job');

  // The compaction-kept nested job drains on the following tick; every body
  // in both blasts has then been delivered exactly once.
  state.tick = 3;
  tickPhysicalEffects(state, 1 / 60, helpers);
  assert.deepEqual(cDelivered, cIds, 'nested blast delivers its remaining rocks on the next tick');
  assert.ok(cIds.every((id) => cCounts.get(id) === 1), 'every nested-blast body delivered exactly once');
  assert.ok(aIds.every((id) => aCounts.get(id) === 1), 'every A body delivered exactly once');

  // Idle tick after full drain: empty list enters the skipped-spread path
  // and the compaction loop runs zero iterations — counts stay stable.
  const aTotal = aDelivered.length;
  const cTotal = cDelivered.length;
  state.tick = 4;
  tickPhysicalEffects(state, 1 / 60, helpers);
  assert.equal(aDelivered.length, aTotal, 'idle tick after full drain delivers nothing (A counts stable)');
  assert.equal(cDelivered.length, cTotal, 'idle tick after full drain delivers nothing (nested counts stable)');
  clearPhysicalEffects(state);
});
