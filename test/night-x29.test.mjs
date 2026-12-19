// X29 — cover, pull and interception: a swarm pack seeking cover and diving
// through changing gravity, and the warden's ward choice on partner death.
//
// Trace verdict (see per-test base citations): NO_CHANGE in all three source
// files. swarmCoverSeek.coverRocksOf already reads the indexed asteroid lane
// (swarmCoverSeek.js:94-95) with the capped loose fallback preserved
// (swarmCoverSeek.js:99-102); swarmDiveSeek.livePullsOf already reads the
// kernel's cached id-sorted list once and caps the pull set at 8
// (swarmDiveSeek.js:29-32, fields.js kernelList contract); the ward scan
// already gathers via queryLane('shipLike') (swarmSpecialistRuntime.js:73).
// The live caller hoists rocks/pulls once per sweep (swarmElites.js:313-315,
// swarmElites.js:407-410), so what remains per agent is geometry over those
// bounded sets — pinned exactly below, including the eligibility edges where
// the lane/fallback candidate sets provably differ from a whole-room walk.
//
// Every expectation is hand-derived from the cited base lines; harness shapes
// mirror test/inf-coverseek.test.mjs and test/inf-well-dive.test.mjs.

import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { entityListWalkCount } from '../src/core/entityQuery.js';
import { LAGRANGE_ARENA_ID } from '../src/systems/lagrangeCrucible.js';
import {
  findCoverRock,
  coverRocksOf,
  rockCoversLine,
} from '../src/systems/swarmCoverSeek.js';
import { livePullsOf, findDivePull, linePiercesPull } from '../src/systems/swarmDiveSeek.js';
import {
  swarmWardCandidateId,
  updateSwarmWarden,
  breakSwarmGuard,
} from '../src/ai/swarmSpecialistRuntime.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { swarmElites } from '../src/systems/swarmElites.js';

// ---------------------------------------------------------------------------
// (a) Pack seek cover — exact per-agent choices, hand-derived scores.
// Base (swarmCoverSeek.js:64-83): score = reach - perp, reach = radius + 10
// (default eliteRadius), t must sit in [0.15, 0.85] (line 72), max score wins.
// ---------------------------------------------------------------------------

const P = { pos: { x: 0, z: 0 } };
const rock5 = { id: 5, pos: { x: 200, z: 0 }, radius: 40, alive: true };
const rock3 = { id: 3, pos: { x: 200, z: 20 }, radius: 40, alive: true };
const rock7 = { id: 7, pos: { x: 0, z: 200 }, radius: 40, alive: true };
const rock9 = { id: 9, pos: { x: -200, z: 0 }, radius: 30, alive: true };
const PACK_ROCKS = [rock5, rock3, rock7, rock9];

test('(a) pack cover: each elite takes its own best rock (score/reach/perp derived)', () => {
  // Elite at (400,0): rock5 perp 0 score 50; rock3 perp 20 score 30;
  // rock7 t=1.0 and rock9 t=1.5 are outside the between-margin (line 72).
  assert.deepEqual(findCoverRock({ pos: { x: 400, z: 0 } }, P, PACK_ROCKS),
    { rockId: 5, t: 0.5, coverage: 50 });
  // Elite at (0,400): rock7 perp 0 score 50; rock5/rock9 t=1.0 outside the
  // between-margin (swarmCoverSeek.js:72 fires before the perp check at :77);
  // rock3 t=0.95 outside the margin.
  assert.deepEqual(findCoverRock({ pos: { x: 0, z: 400 } }, P, PACK_ROCKS),
    { rockId: 7, t: 0.5, coverage: 50 });
  // Elite at (-400,0): rock9 perp 0 reach 40 score 40; rock7 t=1.0, the rest behind.
  assert.deepEqual(findCoverRock({ pos: { x: -400, z: 0 } }, P, PACK_ROCKS),
    { rockId: 9, t: 0.5, coverage: 40 });
});

test('(a) live pack: swarmElites stamps each seeker with its derived rock and window', (t) => {
  const sim = createSimulation({ seed: 1, systems: [flightV3, swarmElites] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.run = { ...createRunState({ kind: 'survival', ruleset: 'swarm', seed: 1 }),
    phase: 'active', wave: 5, arenaId: LAGRANGE_ARENA_ID };
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    hull: 100, hullMax: 100, radius: 10, mass: 20, collides: true, data: {} });
  state.playerId = player.id;
  const coverElite = (x, z) => sim.spawn({ type: 'ship', team: 1, pos: { x, z },
    vel: { x: 0, z: 0 }, hull: 100, hullMax: 100, radius: 10, mass: 20, thrust: 42,
    collides: true,
    physicsBody: { schemaVersion: 1, dynamic: true, radius: 10, mass: 20, inertiaY: 90, revision: 1 },
    data: { runCohort: 'survival', runRole: 'elite', runWave: 5, swarmAffix: 'cover',
      intent: { throttle: 1, strafe: 0, turn: 0, assistMode: 'newtonian' } } });
  const e1 = coverElite(400, 0);
  const e2 = coverElite(0, 400);
  const e3 = coverElite(-400, 0);
  const spawnRock = (x, z, radius) => sim.spawn({ type: 'asteroid', pos: { x, z },
    vel: { x: 0, z: 0 }, radius, mass: 36000, collides: true });
  const rA = spawnRock(200, 0, 40);   // e1 winner, score 50 (reach 40+10, perp 0)
  const rX = spawnRock(200, 20, 40);  // e1 runner-up, score 30
  const rB = spawnRock(0, 200, 40);   // e2 winner, score 50
  const rC = spawnRock(-200, 0, 30);  // e3 winner, score 40
  const elites = sim.registry.get('swarmElites');
  sim.step(SIM_DT); // run gates latched (inf-coverseek harness pattern)
  for (const e of [e1, e2, e3]) { elites._coverSeekers.add(e); delete e.data.swarmCover; }
  const tick = state.tick;
  elites._coverScanIn = 0;
  elites._coverPass(state, state.run);
  // Window derivation: swarmElites.js:348 stamps until = tick + 300, the
  // literal SWARM_COVER_WINDOW_TICKS (swarmCoverSeek.js:17) — asserted as a
  // literal so a tuning-symbol change cannot silently move the oracle.
  assert.equal(e1.data.swarmCover.rockId, rA.id);
  assert.equal(e2.data.swarmCover.rockId, rB.id);
  assert.equal(e3.data.swarmCover.rockId, rC.id);
  for (const e of [e1, e2, e3]) {
    assert.equal(e.data.swarmCover.until, tick + 300);
  }

  // (b) live fracture: the recorded rock dies. Base revalidation on the sweep
  // tick deletes the record without a same-pass research (swarmElites.js:330-336);
  // the next sweep's findCoverRock skips the dead rock (swarmCoverSeek.js:67)
  // and takes the runner-up.
  rA.alive = false;
  elites._coverScanIn = 0;
  elites._coverPass(state, state.run);
  assert.equal(e1.data.swarmCover, undefined, 'dead recorded rock lapses on the sweep');
  assert.equal(e2.data.swarmCover.rockId, rB.id, 'untouched seekers keep their verdict');
  assert.equal(e3.data.swarmCover.rockId, rC.id);
  const tick2 = state.tick;
  elites._coverScanIn = 0;
  elites._coverPass(state, state.run);
  assert.equal(e1.data.swarmCover.rockId, rX.id, 'fractured cover falls to the runner-up rock');
  assert.equal(e1.data.swarmCover.until, tick2 + 300);
});

// ---------------------------------------------------------------------------
// (b) Fractured cover + lane eligibility. Base: findCoverRock skips
// alive === false (swarmCoverSeek.js:67); the indexed lane is uncapped while
// the loose fallback collects only the first 64 live asteroids in list order
// (swarmCoverSeek.js:99-102) — the candidate sets provably differ, so both
// are pinned instead of unified.
// ---------------------------------------------------------------------------

test('(b) fractured cover (pure): dead best rock falls through to the next, then null', () => {
  const elite = { pos: { x: 400, z: 0 } };
  const dead5 = { ...rock5, alive: false };
  assert.deepEqual(findCoverRock(elite, P, [dead5, rock3]),
    { rockId: 3, t: 0.5, coverage: 30 }, 'score 50-20 with the perfect rock dead');
  assert.equal(findCoverRock(elite, P, [dead5, { ...rock3, alive: false }]), null);
});

test('(b) eligibility: indexed lane sees rock 65, loose fallback caps at the first 64', () => {
  const elite = { pos: { x: 400, z: 0 } };
  // 64 blockers sit on the segment midpoint but 1000 wu off-line (perp 1000 > reach 50,
  // rejected by geometry, swarmCoverSeek.js:77) while occupying every fallback slot.
  const blockers = Array.from({ length: 64 }, (_, i) => ({
    id: 100 + i, type: 'asteroid', alive: true, pos: { x: 200, z: 1000 }, radius: 40,
  }));
  const perfect = { id: 1, type: 'asteroid', alive: true, pos: { x: 200, z: 0 }, radius: 40 };

  const loose = coverRocksOf({ entityList: [...blockers, perfect] });
  assert.equal(loose.length, 64, 'fallback cap is first-64 live asteroids (line 99)');
  assert.deepEqual(loose.map((r) => r.id), blockers.map((r) => r.id), 'list order preserved');
  assert.equal(findCoverRock(elite, P, loose), null, 'the 65th rock is not a fallback candidate');

  const lane = [...blockers, perfect];
  const indexed = { entityIndex: { __spacefaceEntityIndexV1: true, ready: true, asteroids: lane } };
  assert.equal(coverRocksOf(indexed), lane, 'ready lane is returned by reference (line 94-95)');
  assert.deepEqual(findCoverRock(elite, P, coverRocksOf(indexed)),
    { rockId: 1, t: 0.5, coverage: 50 }, 'the indexed lane is uncapped: rock 65 wins');
});

// ---------------------------------------------------------------------------
// (c) Moving well. Base: livePullsOf re-reads kernelList() and each record's
// live center on every call (swarmDiveSeek.js:29,86-92); expiry is strict
// expireAt > now (line 35); output caps at the first 8 wells (line 32).
// findDivePull pierce = radius * 0.85 (line 93), margin t in [0.12, 0.88].
// ---------------------------------------------------------------------------

test('(c) moving well: decisions follow the live center, expiry boundary, and the cap', () => {
  const elite = { pos: { x: 0, z: 400 } };
  const well = { id: 'w1', kind: 'well', center: { x: 100, z: 200 }, radius: 130, expireAt: 50 };
  let kernelCalls = 0;
  const fieldsLike = { kernelList: () => { kernelCalls += 1; return [well]; } };

  // t=0.5, perp 100, pierce 110.5, score 10.5 — qualifies.
  let pulls = livePullsOf(fieldsLike, 0);
  assert.deepEqual(findDivePull(elite, P, pulls),
    { fieldId: 'w1', cx: 100, cz: 200, radius: 130, t: 0.5 });

  // The well translates off the line between ticks: the next sweep's
  // livePullsOf+findDivePull drops it (perp 300 > pierce 110.5,
  // swarmDiveSeek.js:94). Honest bound: that is NOT immediate — a stamped
  // dive keeps steering at its copied center between sweeps (flightV3.js:467-469
  // reads dive.cx/cz; swarmElites.js:459 stamps the copy and :432-438 refreshes
  // it only on the 12-tick sweep, swarmElites.js:70/:408), so up to 11 ticks
  // of stale bearing can be flown before the sweep ends or refreshes the dive.
  well.center.x = 300;
  pulls = livePullsOf(fieldsLike, 0);
  assert.equal(findDivePull(elite, P, pulls), null);

  // It translates to the mirror side: qualifies again at the live center.
  well.center.x = -100;
  pulls = livePullsOf(fieldsLike, 0);
  assert.equal(findDivePull(elite, P, pulls).cx, -100);

  // Expiry boundary: expireAt > now is strict (line 35) — live at 49, gone at 50.
  assert.equal(livePullsOf(fieldsLike, 49).length, 1);
  assert.equal(livePullsOf(fieldsLike, 50).length, 0);

  // Cap: first 8 wells in kernel order; kernelList read exactly once per call.
  // Fixture order is the LIVE kernel order, not insertion order: fields.js:2212
  // kernelList() returns the kernel's id-sorted cache (fieldKernel.js:848 sorts
  // with a.id < b.id), and live well ids are strings — so w10/w11/w12 sort
  // before w2. First 8 accepted are therefore w1,w10,w11,w12,w2,w3,w4,w5.
  const many = Array.from({ length: 12 }, (_, i) => ({
    id: 'w' + (i + 1), kind: 'well', center: { x: 100, z: 200 }, radius: 130, expireAt: 1000,
  }));
  const liveOrder = [...many].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  kernelCalls = 0;
  const capped = livePullsOf({ kernelList: () => { kernelCalls += 1; return liveOrder; } }, 0);
  assert.deepEqual(capped.map((f) => f.id), ['w1', 'w10', 'w11', 'w12', 'w2', 'w3', 'w4', 'w5']);
  findDivePull(elite, P, capped);
  assert.equal(kernelCalls, 1, 'findDivePull never re-reads the kernel (g)');
});

// ---------------------------------------------------------------------------
// (d) Tied distances — base tie-breaks pinned in both input orders.
// Cover/dive compareIds is numeric-aware (swarmCoverSeek.js:119-122,
// swarmDiveSeek.js:105-110); the ward scan compares String(id)
// (swarmSpecialistRuntime.js:78), so 10 beats 9 at equal distance.
// ---------------------------------------------------------------------------

test('(d) ties: cover and dive break to the lower numeric id, order-independent', () => {
  const elite = { pos: { x: 400, z: 0 } };
  const c2 = { id: 2, pos: { x: 200, z: 0 }, radius: 40, alive: true };
  const c1 = { id: 1, pos: { x: 200, z: 0 }, radius: 40, alive: true };
  assert.equal(findCoverRock(elite, P, [c2, c1]).rockId, 1);
  assert.equal(findCoverRock(elite, P, [c1, c2]).rockId, 1);

  const diver = { pos: { x: 0, z: 400 } };
  const w10 = { id: 10, kind: 'well', center: { x: 100, z: 200 }, radius: 130, expireAt: 1000 };
  const w2 = { id: 2, kind: 'well', center: { x: 100, z: 200 }, radius: 130, expireAt: 1000 };
  assert.equal(findDivePull(diver, P, [w10, w2]).fieldId, 2, 'numeric 2 < 10, not string order');
  assert.equal(findDivePull(diver, P, [w2, w10]).fieldId, 2);
});

// ---------------------------------------------------------------------------
// Ward hand-state harness. No entityIndex: queryLane answers with its walk
// (entityQuery.js walkInto), entityList order — the same order the lane
// gathers in list mode, and the ward winner is order-independent anyway
// (distance, then String(id), swarmSpecialistRuntime.js:78).
// linkRange = 300 (swarmSpecialists.js warden tuning).
// ---------------------------------------------------------------------------

function wardShip(id, x, z, data = {}) {
  return { id, type: 'ship', alive: true, team: 1, pos: { x, z },
    data: { runCohort: 'survival', runWave: 9, lootTableId: 'wasp_swarmer', ...data } };
}

function wardGuard(id, x, z, view) {
  return { id, type: 'ship', alive: true, team: 1, pos: { x, z },
    data: { runCohort: 'survival', runWave: 9, lootTableId: 'warden_escort',
      ...(view ? { swarmSpecialist: view } : {}) } };
}

function wardWorld(bodies) {
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 500, z: 0 }, data: {} };
  const entities = new Map([[1, player]]);
  const entityList = [player];
  for (const b of bodies) { entities.set(b.id, b); entityList.push(b); }
  return { state: { entities, entityList, playerId: 1, tick: 0, simTime: 0 }, player };
}

test('(d) ward tie: equal distance breaks to the lower String(id) — 10 beats 9', () => {
  const guard = wardGuard(100, 0, 0);
  const nine = wardShip(9, 100, 0);
  const ten = wardShip(10, -100, 0);
  const { state } = wardWorld([guard, nine, ten]);
  assert.equal(swarmWardCandidateId(state, guard), 10,
    '"10" < "9" lexicographically (swarmSpecialistRuntime.js:78)');

  const reversed = wardWorld([guard, ten, nine]);
  assert.equal(swarmWardCandidateId(reversed.state, guard), 10,
    'input order cannot change the tie winner');
});

test('(e) ward partner death: sensor refuses, verb breaks to recovery, survivor relinks on schedule', () => {
  const guard = wardGuard(100, 0, 0,
    { kind: 'warden', phase: 'idle', phaseStartedAt: 0, phaseEndsAt: null });
  const wardA = wardShip(9, 100, 0);
  const wardB = wardShip(11, 150, 0);
  const { state } = wardWorld([guard, wardA, wardB]);
  const view = guard.data.swarmSpecialist;
  const upd = (tick) => updateSwarmWarden(state, guard, 'screen_hold', 0, tick, false);

  // Tick 0: nearest valid ward (A at 100 over B at 150) links; energy = linkMaxEnergy 92.
  assert.deepEqual(upd(0), { verb: 'ward_screen', ok: true, targetId: 9 });
  assert.equal(view.phase, 'active');
  assert.equal(view.phaseEndsAt, 180, 'warden activeTicks literal 180 (swarmSpecialists.js:6)');
  assert.equal(view.linkEnergy, 92, 'linkMaxEnergy literal 92 (swarmSpecialists.js:5), not the tuning symbol');
  assert.equal(view.linkRange, 300, 'linkRange literal 300 stamped at swarmSpecialistRuntime.js:139 (tuning swarmSpecialists.js:5), not the tuning symbol');
  assert.equal(view.targetX, 100);

  // A dies at tick 10. The sensor rule alone (line 72): active with a targetId
  // refuses any substitute — null, never the survivor, while the link stands.
  wardA.alive = false;
  assert.equal(swarmWardCandidateId(state, guard), null);

  // The verb breaks the guard (lines 90-96 via breakSwarmGuard 21-38):
  // recovery 10..100 (recoveryTicks 90), target/generation/energy cleared,
  // and the candidate recomputes to the survivor B in the same call (line 97).
  assert.equal(upd(10), null);
  assert.equal(view.phase, 'recovery');
  assert.equal(view.phaseStartedAt, 10);
  assert.equal(view.linkReadyAt, 100, '10 + recoveryTicks literal 90 (swarmSpecialists.js:6)');
  assert.equal(view.phaseEndsAt, view.linkReadyAt);
  assert.equal(view.targetId, null);
  assert.equal('targetGeneration' in view, false);
  assert.equal('targetX' in view, false);
  assert.equal(view.linkEnergy, 0);
  assert.equal(view.wardCandidateId, 11, 'survivor is the candidate, gated by recovery');

  // Recovery gate holds to the exact tick (lines 99-103), then windup
  // 100..136 (windupTicks 36, lines 110-116), still no link.
  assert.equal(upd(99), null);
  assert.equal(view.phase, 'recovery');
  assert.equal(upd(100), null);
  assert.equal(view.phase, 'windup');
  assert.equal(view.phaseStartedAt, 100);
  assert.equal(view.phaseEndsAt, 136, '100 + windupTicks literal 36 (swarmSpecialists.js:6)');
  assert.equal(upd(135), null);
  assert.equal(view.targetId, null);

  // Tick 136: relink to the survivor with fresh energy, active window 136..316.
  assert.deepEqual(upd(136), { verb: 'ward_screen', ok: true, targetId: 11 });
  assert.equal(view.phase, 'active');
  assert.equal(view.phaseStartedAt, 136);
  assert.equal(view.phaseEndsAt, 136 + 180, 'activeTicks literal 180, window 136..316');
  assert.equal(view.linkEnergy, 92, 'fresh linkMaxEnergy literal 92 (swarmSpecialists.js:5)');
  assert.equal(view.targetX, 150);
});

test('(e) idle candidate death: the next nearest valid ward is elected immediately, no recovery', () => {
  const guard = wardGuard(100, 0, 0,
    { kind: 'warden', phase: 'idle', phaseStartedAt: 0, phaseEndsAt: null, wardCandidateId: 9 });
  const wardA = wardShip(9, 100, 0);
  const wardB = wardShip(11, 150, 0);
  const { state } = wardWorld([guard, wardA, wardB]);
  wardA.alive = false;
  // Bound candidate invalid (validWard alive check, line 51) -> rescan picks B.
  assert.equal(swarmWardCandidateId(state, guard), 11);
  assert.equal(guard.data.swarmSpecialist.linkReadyAt, undefined, 'no link existed, no cooldown laid');
});

test('(f) per-actor cooldowns: independent linkReadyAt per guard; a re-break never extends it', () => {
  const g1 = wardGuard(100, 0, 0,
    { kind: 'warden', phase: 'active', phaseStartedAt: 0, phaseEndsAt: 180, targetId: 9, targetGeneration: null, linkEnergy: 92, linkHp: 92 });
  const g2 = wardGuard(101, 0, 500,
    { kind: 'warden', phase: 'active', phaseStartedAt: 0, phaseEndsAt: 180, targetId: 12, targetGeneration: null, linkEnergy: 92, linkHp: 92 });
  const wardA = wardShip(9, 100, 0);
  const wardD = wardShip(12, 0, 600); // 100 from g2, 600 from g1 (out of linkRange 300)
  const { state } = wardWorld([g1, g2, wardA, wardD]);

  wardA.alive = false;
  updateSwarmWarden(state, g1, 'screen_hold', 0, 10, false);
  assert.equal(g1.data.swarmSpecialist.linkReadyAt, 100, '10 + recoveryTicks 90');

  wardD.alive = false;
  updateSwarmWarden(state, g2, 'screen_hold', 0, 25, false);
  assert.equal(g2.data.swarmSpecialist.linkReadyAt, 115, '25 + 90, its own clock');
  assert.equal(g1.data.swarmSpecialist.linkReadyAt, 100, 'g1 cooldown untouched by g2');

  // breakSwarmGuard re-entry while already in recovery does not re-lay the
  // cooldown (line 24: recovery with linkReadyAt set keeps the original tick).
  breakSwarmGuard(g1, 30);
  assert.equal(g1.data.swarmSpecialist.linkReadyAt, 100, 'not 120: the break never extends');
  breakSwarmGuard(g2, 40);
  assert.equal(g2.data.swarmSpecialist.linkReadyAt, 115);
});

test('(g) bounded scans: ward bound-hit walks zero lists; a scan walks exactly once per call', () => {
  const guard = wardGuard(100, 0, 0,
    { kind: 'warden', phase: 'idle', phaseStartedAt: 0, phaseEndsAt: null, wardCandidateId: 9 });
  const wardA = wardShip(9, 100, 0);
  const wardB = wardShip(11, 150, 0);
  const { state } = wardWorld([guard, wardA, wardB]);

  let before = entityListWalkCount();
  assert.equal(swarmWardCandidateId(state, guard), 9, 'bound candidate returned directly (line 71)');
  assert.equal(entityListWalkCount() - before, 0, 'no roster walk on the bound fast path');

  guard.data.swarmSpecialist.wardCandidateId = null;
  before = entityListWalkCount();
  assert.equal(swarmWardCandidateId(state, guard), 9);
  assert.equal(entityListWalkCount() - before, 1, 'one walkInto serves the whole scan (entityQuery.js:750)');

  // Cover lane identity and dive single kernel read are pinned in (b) and (c):
  // coverRocksOf returns the ready lane by reference with zero list reads,
  // and livePullsOf reads kernelList exactly once per sweep input.
});

// ---------------------------------------------------------------------------
// X29 repair pins — each surviving mutant from the reviewer pass, driven in
// live shape with a hand-derived oracle; the mutant outcome is stated per pin.
// ---------------------------------------------------------------------------

test('(h) dive String tie-break: live string ids w2 vs w10 pick w10 (mutant: numeric compare picks w2)', () => {
  // Live field ids are strings (kernelList id-sorted cache, fieldKernel.js:848).
  // Identical wells tie on score, so compareIds falls to String (swarmDiveSeek.js:107):
  // 'w10' < 'w2' lexicographically ('1' < '2'), hence w10 wins in both orders.
  // A numeric-aware mutant (2 < 10) flips the winner to w2 and dies here.
  const diver = { pos: { x: 0, z: 400 } };
  const w2 = { id: 'w2', kind: 'well', center: { x: 100, z: 200 }, radius: 130, expireAt: 1000 };
  const w10 = { id: 'w10', kind: 'well', center: { x: 100, z: 200 }, radius: 130, expireAt: 1000 };
  assert.equal(findDivePull(diver, P, [w2, w10]).fieldId, 'w10', "String('w10') < String('w2')");
  assert.equal(findDivePull(diver, P, [w10, w2]).fieldId, 'w10', 'input order cannot flip it');
});

test('(i) dive CROSS_FRAC 0.85: perp straddles pierce and exact pierce qualifies (mutants: frac moved, pierce <)', () => {
  // Diver (0,400) -> player (0,0); well center (perp,200) gives t=0.5, perp as set.
  // Radius 100 -> pierce = 100*0.85 = 85 exactly (swarmDiveSeek.js:16/:93).
  const diver = { pos: { x: 0, z: 400 } };
  const wellAt = (perp) => ({ id: 'w' + perp, kind: 'well', center: { x: perp, z: 200 }, radius: 100, expireAt: 1000 });
  // Just inside: perp 84 <= 85, score 1. A frac mutant below 0.84 (e.g. 0.77) rejects it.
  assert.deepEqual(findDivePull(diver, P, [wellAt(84)]),
    { fieldId: 'w84', cx: 84, cz: 200, radius: 100, t: 0.5 }, 'perp 84 inside pierce 85');
  // Just outside: perp 86 > 85. A frac mutant above 0.86 accepts it.
  assert.equal(findDivePull(diver, P, [wellAt(86)]), null, 'perp 86 outside pierce 85');
  // Fractional bracket: perp 85.5 > pierce 85 (radius 100 * 0.85, :93-:94).
  // A CROSS_FRAC 0.85 -> 0.855 mutant sets pierce 85.5 and accepts at equality.
  assert.equal(findDivePull(diver, P, [wellAt(85.5)]), null, 'perp 85.5 outside pierce 85');
  // Exact boundary: perp 85 == pierce qualifies (<=, swarmDiveSeek.js:94). A
  // '<' mutant rejects score-0 and dies.
  assert.deepEqual(findDivePull(diver, P, [wellAt(85)]),
    { fieldId: 'w85', cx: 85, cz: 200, radius: 100, t: 0.5 }, 'perp == pierce qualifies (<=)');
});

test('(j) line margins: exact t bounds qualify, just-outside t rejects even with perp passing', () => {
  // Cover margin 0.15 (swarmCoverSeek.js:25/:72): elite (0,400) -> player (0,0),
  // rock x=10 (perp 10 <= reach 50, so perp never rejects here), radius 40.
  // z=340 -> t=0.15 exact qualifies; z=344 -> t=0.14 rejects; z=60 -> t=0.85
  // exact qualifies; z=20 -> t=0.95 rejects on margin alone (the non-perp case
  // the pack test's rock3 could not isolate, perp 200 there).
  const coverElite = { pos: { x: 0, z: 400 } };
  const coverRockAt = (z) => ({ id: 42, pos: { x: 10, z }, radius: 40, alive: true });
  assert.deepEqual(findCoverRock(coverElite, P, [coverRockAt(340)]),
    { rockId: 42, t: 0.15, coverage: 40 }, 't == 0.15 lower margin qualifies');
  assert.equal(findCoverRock(coverElite, P, [coverRockAt(344)]), null,
    't 0.14 below margin rejects despite perp 10 <= reach 50');
  // Fractional bracket: z=342 -> t=(400-342)/400=0.145 (rz -58 * dz -400 / 160000).
  // True margin 0.15 (swarmCoverSeek.js:72) rejects; a margin mutant lowered
  // to 0.145 accepts at t == margin (perp 10 <= reach 50 still passes).
  assert.equal(findCoverRock(coverElite, P, [coverRockAt(342)]), null,
    't 0.145 below margin 0.15 rejects despite perp 10 <= reach 50');
  assert.deepEqual(findCoverRock(coverElite, P, [coverRockAt(60)]),
    { rockId: 42, t: 0.85, coverage: 40 }, 't == 0.85 upper margin qualifies');
  assert.equal(findCoverRock(coverElite, P, [coverRockAt(20)]), null,
    't 0.95 rejects on margin alone (perp 10 <= reach 50)');

  // Dive margin 0.12 (swarmDiveSeek.js:14/:89): diver (0,400) -> player (0,0),
  // well center (0,z) has perp 0 (pierce always passes), radius 130.
  // z=352 -> t=0.12 exact qualifies; z=356 -> t=0.11 rejects; z=48 -> t=0.88
  // exact qualifies; z=44 -> t=0.89 rejects. Margin mutants <=0.11 or >0.12 die,
  // and the fractional 0.145/0.115 probes kill constants lowered to those values.
  const diver = { pos: { x: 0, z: 400 } };
  const diveWellAt = (z) => ({ id: 'wm', kind: 'well', center: { x: 0, z }, radius: 130, expireAt: 1000 });
  assert.deepEqual(findDivePull(diver, P, [diveWellAt(352)]),
    { fieldId: 'wm', cx: 0, cz: 352, radius: 130, t: 0.12 }, 't == 0.12 lower margin qualifies');
  assert.equal(findDivePull(diver, P, [diveWellAt(356)]), null,
    't 0.11 below margin rejects despite perp 0');
  // Fractional bracket: z=354 -> t=(400-354)/400=0.115 (wz -46 * dz -400 / 160000).
  // True margin 0.12 (swarmDiveSeek.js:89) rejects; a margin mutant lowered
  // to 0.115 accepts at t == margin (perp 0 always passes).
  assert.equal(findDivePull(diver, P, [diveWellAt(354)]), null,
    't 0.115 below margin 0.12 rejects despite perp 0');
  assert.deepEqual(findDivePull(diver, P, [diveWellAt(48)]),
    { fieldId: 'wm', cx: 0, cz: 48, radius: 130, t: 0.88 }, 't == 0.88 upper margin qualifies');
  assert.equal(findDivePull(diver, P, [diveWellAt(44)]), null,
    't 0.89 above margin rejects despite perp 0');
});

test('(k) min rock radius 14: exactly 14 eligible, 13.99 not (mutant: > instead of >=, or threshold lowered)', () => {
  // swarmCoverSeek.js:23 SWARM_COVER_MIN_ROCK_RADIUS=14, checked >= at :36/:68.
  // Fractional bracket: radius 13.995 sits between the 13.99/14 probes.
  // Elite (400,0) -> player (0,0), rock dead-center (200,0): t=0.5, perp 0.
  const elite = { pos: { x: 400, z: 0 } };
  const rockAt = (radius) => ({ id: 21, pos: { x: 200, z: 0 }, radius, alive: true });
  assert.deepEqual(findCoverRock(elite, P, [rockAt(14)]),
    { rockId: 21, t: 0.5, coverage: 24 }, 'radius exactly 14 eligible, reach 14+10 score 24');
  assert.equal(findCoverRock(elite, P, [rockAt(13.99)]), null, 'radius 13.99 below minimum');
  assert.equal(findCoverRock(elite, P, [rockAt(13.99), { ...rockAt(14), id: 22 }]).rockId, 22,
    'the 13.99 rock cannot win even beside an eligible one');
  // Fractional bracket: dead-center radius 13.995 (t=0.5, perp 0, reach 23.995
  // under a lowered threshold). True >= 14 (swarmCoverSeek.js:68) refuses; a
  // threshold mutant lowered to 13.995 accepts at equality and dies.
  assert.equal(findCoverRock(elite, P, [rockAt(13.995)]), null,
    'radius 13.995 below minimum 14 refuses dead-center');
  assert.equal(rockCoversLine(elite, P, rockAt(13.995)), false,
    'predicate copy refuses 13.995 too (swarmCoverSeek.js:36)');
  assert.equal(rockCoversLine(elite, P, rockAt(14)), true,
    'predicate copy accepts exactly 14 dead-center (swarmCoverSeek.js:36)');
});

test('(l) fallback alive filter before cap: cap counts live only, dead never collected (mutants: filter dropped, cap counts examined)', () => {
  // swarmCoverSeek.js:99-101: the loose walk pushes only e.alive !== false and
  // stops at out.length < 64, so dead rocks neither appear nor consume a slot.
  // Elite (400,0) -> player (0,0); the perfect rock sits dead-center (200,0).
  const elite = { pos: { x: 400, z: 0 } };
  const deadPerfect = (id) => ({ id, type: 'asteroid', alive: false, pos: { x: 200, z: 0 }, radius: 40 });
  const blockers = (n) => Array.from({ length: n }, (_, i) => ({
    id: 100 + i, type: 'asteroid', alive: true, pos: { x: 200, z: 1000 }, radius: 40,
  }));
  const perfect = { id: 1, type: 'asteroid', alive: true, pos: { x: 200, z: 0 }, radius: 40 };

  // 2 dead-perfect first, then 64 live blockers, then the live perfect: the
  // perfect is the 65th LIVE rock, so the cap excludes it either way — but the
  // collected ids prove the dead were never collected (a no-filter mutant
  // collects the two dead first and only 62 blockers).
  const full = coverRocksOf({ entityList: [deadPerfect(900), deadPerfect(901), ...blockers(64), perfect] });
  assert.deepEqual(full.map((r) => r.id), blockers(64).map((r) => r.id),
    'dead rocks before the cap are excluded, cap fills with the 64 live blockers');
  assert.equal(findCoverRock(elite, P, full), null, '65th live rock is not a fallback candidate');

  // 2 dead first, then 63 live blockers, then the perfect as the 64th LIVE
  // rock: collected despite being 66th examined. A cap-counts-examined mutant
  // (first 64 entries) never reaches it; a no-alive-filter mutant fills slots
  // with the dead pair and drops the perfect.
  const reached = coverRocksOf({ entityList: [deadPerfect(900), deadPerfect(901), ...blockers(63), perfect] });
  assert.equal(reached.length, 64, 'cap counts live rocks only');
  assert.equal(reached[reached.length - 1].id, 1, 'perfect is the 64th live rock and is collected');
  assert.deepEqual(findCoverRock(elite, P, reached),
    { rockId: 1, t: 0.5, coverage: 50 }, 'decisions over the fallback exclude dead and reach the 64th live rock');
});

test('(m) dive filters and cap: kind/expiry/radius/center invalids consume no slot (mutants: any filter dropped, cap counts examined)', () => {
  // swarmDiveSeek.js:32 caps ACCEPTED wells (out.length < 8), so invalid wells
  // examined before the valid eight never consume a slot; :34 kind, :35 expiry
  // (strict > now), :37 finite center, :38 radius > 0 each skip their record.
  const invalids = [
    { id: 'x-kind', kind: 'field', center: { x: 100, z: 200 }, radius: 130, expireAt: 1000 },
    { id: 'x-expired', kind: 'well', center: { x: 100, z: 200 }, radius: 130, expireAt: 10 },
    { id: 'x-radius0', kind: 'well', center: { x: 100, z: 200 }, radius: 0, expireAt: 1000 },
    { id: 'x-nan-center', kind: 'well', center: { x: NaN, z: 200 }, radius: 130, expireAt: 1000 },
    { id: 'x-inf-center', kind: 'well', center: { x: 100, z: Infinity }, radius: 130, expireAt: 1000 },
    { id: 'x-no-center', kind: 'well', center: null, radius: 130, expireAt: 1000 },
  ];
  const valids = Array.from({ length: 9 }, (_, i) => ({
    id: 'v' + (i + 1), kind: 'well', center: { x: 100, z: 200 }, radius: 130, expireAt: 1000,
  }));
  // now=10: x-expired expires exactly at now (strict >, :35) and sits before
  // every valid well. Dropping any one filter admits its x- record and pushes
  // v8 out of the cap; a cap-counts-examined mutant stops after v1,v2.
  const pulls = livePullsOf({ kernelList: () => [...invalids, ...valids] }, 10);
  assert.deepEqual(pulls.map((f) => f.id), ['v1', 'v2', 'v3', 'v4', 'v5', 'v6', 'v7', 'v8'],
    'all six invalid shapes skipped, cap fills with the first 8 accepted wells');
});

test('(n) validWard negatives: team/cohort/wave/type/escort/singer/pair/range/player each refuse the ward', () => {
  // swarmSpecialistRuntime.js:51-57 validWard clauses + :67-69 linkRange 300.
  // Each case mutates exactly one clause on an otherwise-valid neighbour at
  // (100,0) from a guard at (0,0); dropping that clause elects id 9 and dies.
  const scanOnly = (mutateCand, mutateGuard) => {
    const guard = wardGuard(100, 0, 0);
    const cand = wardShip(9, 100, 0);
    mutateCand?.(cand);
    mutateGuard?.(guard);
    const { state } = wardWorld([guard, cand]);
    return swarmWardCandidateId(state, guard);
  };
  assert.equal(scanOnly(), 9, 'control: plain neighbour is wardable');
  assert.equal(scanOnly((c) => { c.pos = { x: 300, z: 0 }; }), 9,
    'exactly linkRange 300wu wards (<=, :69)');
  assert.equal(scanOnly(
    (c) => { c.data.swarmWardPair = 'pair-A'; },
    (g) => { g.data.swarmWardPair = 'pair-A'; }), 9, 'matching ward pair wards (:55)');

  const negatives = [
    ['team mismatch', (c) => { c.team = 2; }, null],
    ['cohort mismatch', (c) => { c.data.runCohort = 'other'; }, null],
    ['wave mismatch', (c) => { c.data.runWave = 8; }, null],
    ['type drone is not ship', (c) => { c.type = 'drone'; }, null],
    ['warden_escort lootTableId', (c) => { c.data.lootTableId = 'warden_escort'; }, null],
    ['warden_escort enemyTypeId', (c) => { delete c.data.lootTableId; c.data.enemyTypeId = 'warden_escort'; }, null],
    ['choir singer', (c) => { c.data.swarmChoirSinger = true; }, null],
    ['pair mismatch', (c) => { c.data.swarmWardPair = 'pair-B'; }, (g) => { g.data.swarmWardPair = 'pair-A'; }],
    ['pair absent on candidate', null, (g) => { g.data.swarmWardPair = 'pair-A'; }],
    ['600wu beyond linkRange 300', (c) => { c.pos = { x: 600, z: 0 }; }, null],
  ];
  for (const [label, mutateCand, mutateGuard] of negatives) {
    assert.equal(scanOnly(mutateCand, mutateGuard), null, label);
  }

  // Bound-route negatives: the lane would hide these, so the bound candidate
  // itself must be refused by validWard (:51) — player id and dead incumbent.
  const boundOnly = (mutate, boundId) => {
    const guard = wardGuard(100, 0, 0,
      { kind: 'warden', phase: 'idle', phaseStartedAt: 0, phaseEndsAt: null, wardCandidateId: boundId });
    const cand = wardShip(9, 100, 0);
    const { state, player } = wardWorld([guard, cand]);
    mutate(cand, player);
    return swarmWardCandidateId(state, guard);
  };
  assert.equal(boundOnly((c) => { c.alive = false; }, 9), null,
    'dead bound candidate refused and rescan finds no other ward');
  assert.equal(boundOnly((c, player) => {
    c.pos = { x: 600, z: 0 }; // out of range, so only the player could be elected
    player.team = 1;
    player.pos = { x: 100, z: 0 };
    player.data = { runCohort: 'survival', runWave: 9, lootTableId: 'wasp_swarmer' };
  }, 1), null, 'playerId itself is never a ward (:52), everything else valid');
});

test('(o) occupant generation: matching gen bound-hits; recycled id with stale gen refuses, breaks, relinks on the new gen', () => {
  // swarmWardOccupantMatches (swarmSpecialistRuntime.js:46-48): view gen null
  // or equal to occupantGenerationOf(ward). Active bound-hit (:71) and the
  // verb break (:92-94) both gate on it; a recycled id under a stale gen must
  // NOT bound-hit. Dropping either check keeps the stale link and dies below.
  const mkPair = (wardGen, viewGen, viewExtra = {}) => {
    const guard = wardGuard(100, 0, 0,
      { kind: 'warden', phase: 'active', phaseStartedAt: 0, phaseEndsAt: 180,
        targetId: 9, targetGeneration: viewGen, linkEnergy: 92, linkHp: 92, ...viewExtra });
    const ward = wardShip(9, 100, 0);
    ward.occupantGeneration = wardGen;
    const { state } = wardWorld([guard, ward]);
    return { guard, ward, state, view: guard.data.swarmSpecialist };
  };

  // Control: matching generation bound-hits with zero roster walks (:71).
  {
    const { guard, state, view } = mkPair('gen-1', 'gen-1');
    const before = entityListWalkCount();
    assert.equal(swarmWardCandidateId(state, guard), 9, 'matching gen active bound-hit');
    assert.equal(entityListWalkCount() - before, 0, 'bound-hit walks no list');
    assert.deepEqual(updateSwarmWarden(state, guard, 'screen_hold', 0, 10, false),
      { verb: 'ward_screen', ok: true, targetId: 9 }, 'matching gen stays linked');
    assert.equal(view.phase, 'active');
    assert.equal(view.targetGeneration, 'gen-1');
  }

  // Idle control: the generation gate is active-only (:71 !active). A stale
  // targetGeneration on an idle bound candidate still bound-hits (0 walks);
  // an always-require-match mutant rescans (walk +1) and dies on the count.
  {
    const guard = wardGuard(100, 0, 0,
      { kind: 'warden', phase: 'idle', phaseStartedAt: 0, phaseEndsAt: null,
        wardCandidateId: 9, targetGeneration: 'gen-1' });
    const ward = wardShip(9, 100, 0);
    ward.occupantGeneration = 'gen-2';
    const { state } = wardWorld([guard, ward]);
    const before = entityListWalkCount();
    assert.equal(swarmWardCandidateId(state, guard), 9, 'idle bound ignores generation');
    assert.equal(entityListWalkCount() - before, 0, 'idle bound-hit walks no list');
  }

  // Recycled id: occupant gen-2 under id 9, view still stamped gen-1.
  {
    const { guard, state, view } = mkPair('gen-2', 'gen-1');
    assert.equal(swarmWardCandidateId(state, guard), null,
      'active sensor refuses the recycled incumbent, never the bound-hit (:71/:72)');
    const upd = (tick) => updateSwarmWarden(state, guard, 'screen_hold', 0, tick, false);
    assert.equal(upd(10), null, 'verb breaks on generation mismatch (:93), no stale link');
    assert.equal(view.phase, 'recovery');
    assert.equal(view.linkReadyAt, 100, '10 + recoveryTicks 90');
    assert.equal(view.targetId, null);
    assert.equal('targetGeneration' in view, false, 'stale generation stamp cleared');
    assert.equal(view.wardCandidateId, 9, 'rescan re-elects the recycled incumbent as candidate');
    assert.equal(upd(100), null);
    assert.equal(view.phase, 'windup');
    assert.equal(upd(135), null);
    assert.equal(view.targetId, null);
    assert.deepEqual(upd(136), { verb: 'ward_screen', ok: true, targetId: 9 },
      'relink to the recycled id on schedule');
    assert.equal(view.targetGeneration, 'gen-2', 'relink stamps the NEW occupant generation (:134)');
    assert.equal(view.phaseEndsAt, 316, 'active window 136 + 180 literal');
  }
});

test('(p) linkRange upper bound: 300.5/301wu refuse on sensor and break verb; exactly 300 holds (mutants: linkRange 300 -> 300.5 or 301..599)', () => {
  // swarmSpecialistRuntime.js:67-69 (<= linkRange) + :94 (> linkRange breaks);
  // literal 300 at swarmSpecialists.js:5, stamped onto the view at
  // swarmSpecialistRuntime.js:139 (pinned literally in (e)). (n) pinned
  // exact-300 sensor-inside and 600-outside; 301, the first integer past the
  // bound, kills 301..599 tuning mutants on both lines, and 300.5 kills a
  // fractional 300 -> 300.5 mutant that the 300/301 bracket alone survives.
  {
    const guard = wardGuard(100, 0, 0);
    const cand = wardShip(9, 301, 0);
    const { state } = wardWorld([guard, cand]);
    assert.equal(swarmWardCandidateId(state, guard), null,
      '301wu past linkRange 300 refuses (swarmSpecialistRuntime.js:69)');
  }
  { // 300.5: fractional past the bound refuses on the sensor (300.5 <= 300 false, :69)
    const guard = wardGuard(100, 0, 0);
    const cand = wardShip(9, 300.5, 0);
    const { state } = wardWorld([guard, cand]);
    assert.equal(swarmWardCandidateId(state, guard), null,
      '300.5wu past linkRange 300 refuses (swarmSpecialistRuntime.js:69); a 300 -> 300.5 mutant accepts at equality and dies');
  }
  const mkActive = (x) => {
    const guard = wardGuard(100, 0, 0,
      { kind: 'warden', phase: 'active', phaseStartedAt: 0, phaseEndsAt: 180,
        targetId: 9, targetGeneration: null, linkEnergy: 92, linkHp: 92 });
    const ward = wardShip(9, x, 0);
    const { state } = wardWorld([guard, ward]);
    return { guard, state, view: guard.data.swarmSpecialist };
  };
  { // exactly 300: verb holds the link (the > at :94 is strict)
    const { guard, state, view } = mkActive(300);
    assert.deepEqual(updateSwarmWarden(state, guard, 'screen_hold', 0, 10, false),
      { verb: 'ward_screen', ok: true, targetId: 9 }, '300wu exactly still links');
    assert.equal(view.phase, 'active');
    assert.equal(view.targetX, 300);
  }
  { // 301: verb breaks to recovery and the ward cannot re-elect
    const { guard, state, view } = mkActive(301);
    assert.equal(updateSwarmWarden(state, guard, 'screen_hold', 0, 20, false), null,
      '301wu breaks the link (swarmSpecialistRuntime.js:94)');
    assert.equal(view.phase, 'recovery');
    assert.equal(view.linkReadyAt, 110, '20 + recoveryTicks literal 90 (swarmSpecialists.js:6)');
    assert.equal(view.targetId, null);
    assert.equal(view.wardCandidateId, null, 'out-of-range ward cannot re-elect (:69)');
  }
  { // 300.5: verb breaks to recovery and the ward cannot re-elect (300.5 > 300, :94)
    const { guard, state, view } = mkActive(300.5);
    assert.equal(updateSwarmWarden(state, guard, 'screen_hold', 0, 20, false), null,
      '300.5wu breaks the link (swarmSpecialistRuntime.js:94); a 300 -> 300.5 mutant holds at equality and dies');
    assert.equal(view.phase, 'recovery');
    assert.equal(view.linkReadyAt, 110, '20 + recoveryTicks literal 90 (swarmSpecialists.js:6)');
    assert.equal(view.targetId, null);
    assert.equal(view.wardCandidateId, null, 'out-of-range ward cannot re-elect (:69)');
  }
});

test('(q) validWard pos clause: pos-less ship the lane still delivers is refused cleanly (mutant: clause dropped throws at :68/:94)', () => {
  // swarmSpecialistRuntime.js:51 (ward.pos). The shipLike lane predicate is
  // type-only (entityQuery.js:79 ship+drone, :99-110; walk :750), so a ship
  // with no pos is still delivered to the scan; the ward.pos truthiness is
  // the only guard before the hypot reads at :68 (sensor) and :94 (verb).
  // True code: invalid ward skipped / link broken, never a throw. Dropping
  // the clause: validWard passes and Math.hypot(ward.pos.x, ...) throws
  // TypeError — pinned distinctly by the clean outcomes below. (pos = {}
  // would not pin this: hypot(undefined, undefined) is NaN and NaN <= 300 is
  // false, so the mutant would refuse silently and survive.)
  { // scan: pos-less nearest skipped, valid backup elected
    const guard = wardGuard(100, 0, 0);
    const cand = wardShip(9, 100, 0);
    delete cand.pos;
    const backup = wardShip(11, 150, 0);
    const { state } = wardWorld([guard, cand, backup]);
    assert.equal(swarmWardCandidateId(state, guard), 11,
      'pos-less ward invalid (:51); scan continues to the backup, no throw');
  }
  { // bound: pos-less bound candidate refused, rescan walks once and elects backup
    const guard = wardGuard(100, 0, 0,
      { kind: 'warden', phase: 'idle', phaseStartedAt: 0, phaseEndsAt: null, wardCandidateId: 9 });
    const cand = wardShip(9, 100, 0);
    delete cand.pos;
    const backup = wardShip(11, 150, 0);
    const { state } = wardWorld([guard, cand, backup]);
    const before = entityListWalkCount();
    assert.equal(swarmWardCandidateId(state, guard), 11, 'pos-less bound refused, backup elected');
    assert.equal(entityListWalkCount() - before, 1, 'bound refusal fell through to one roster walk');
  }
  { // verb: active link to a pos-less ward breaks cleanly (no hypot read, :92 short-circuit)
    const guard = wardGuard(100, 0, 0,
      { kind: 'warden', phase: 'active', phaseStartedAt: 0, phaseEndsAt: 180,
        targetId: 9, targetGeneration: null, linkEnergy: 92, linkHp: 92 });
    const cand = wardShip(9, 100, 0);
    delete cand.pos;
    const { state } = wardWorld([guard, cand]);
    const view = guard.data.swarmSpecialist;
    assert.equal(updateSwarmWarden(state, guard, 'screen_hold', 0, 10, false), null,
      'pos-less incumbent breaks the link without throwing (:92-94)');
    assert.equal(view.phase, 'recovery');
    assert.equal(view.linkReadyAt, 100, '10 + recoveryTicks literal 90 (swarmSpecialists.js:6)');
    assert.equal(view.targetId, null);
    assert.equal(view.wardCandidateId, null, 'pos-less ward cannot re-elect');
  }
});

test('(r) validWard guard-id clause proved unreachable-redundant live: self-target refused in both modes (strongest observable; no :52-drop kill claimed)', () => {
  // Proof that swarmSpecialistRuntime.js:52 (ward.id !== guard.id) is never
  // decisive for any live-shaped call. validWard's guard is the caller-passed
  // entity reference, never resolved by id (sensor: aiPorts.js:1244 passes
  // `entity`; verb: specialistCounterplay.js:582 passes `specialist`; runtime
  // forwards it unchanged at :67/:92 — only ward is id-resolved, :70/:88).
  // So ward.id === guard.id means ward IS the guard body (the entities Map
  // holds one body per id, :70/:88). Pair mode: :55 requires
  // isSwarmWardenPair, whose :42 guard.id !== ward.id is false for self, so
  // validWard is false with or without :52. Non-pair mode: :56 refuses any
  // ward whose (lootTableId || enemyTypeId) is 'warden_escort'; a live warden
  // body's lootTableId is stamped def.id at spawn (enemySpawnSpec.js:283,
  // def = ENEMY_BY_ID.get(enemyTypeId) at :169) and the 'warden_escort' def
  // id is enemies.js:451, so the guard body itself fails :56. The spawn
  // fallback (:169-177) needs an unknown id; 'warden_escort' is known.
  // Singer path: a choir-singer guard borrows the warden kind/plan only while
  // flagged — the sensor recomputes kind fresh per call (aiPorts.js:1221-1223,
  // singer -> 'warden', consumed at :1244) and the verb recomputes plan fresh
  // (specialistCounterplay.js:385-388 via specialistPlans.js:199-205, singer ->
  // cargo_protector). While flagged, self fails :57 (swarmChoirSinger !== true
  // is false). Teardown clears the flag on every body (swarmCourseTwists.js:386
  // sets it false); at the next sense instant kind/plan recompute to null
  // (aiPorts.js:1221-1223, specialistCounterplay.js:388-389), so no live caller
  // presents a cleared singer as a warden guard against itself. Either way
  // self fails runtime:56-57 at the sense instant: escort stamp for warden
  // bodies, singer clause while flagged.
  // Hence dropping :52 changes no live outcome; the only exposing fixture
  // (a warden guard whose loot stamp differs) is one no live spawn delivers.
  // Strongest reachable observable pinned below: self-targets refused on
  // scan, idle bound and active bound+verb in non-pair mode. Pair-mode
  // self-refusal follows from the :42 guard.id !== ward.id clause inside
  // isSwarmWardenPair (:40-44); (n) pins pair mismatch/absent at :551-552,
  // not pair-self.
  { // non-pair scan: guard sits in its own roster at distance 0, neighbour wins
    const guard = wardGuard(100, 0, 0);
    const cand = wardShip(9, 100, 0);
    const { state } = wardWorld([guard, cand]);
    assert.equal(swarmWardCandidateId(state, guard), 9,
      'guard never elects itself (:56 escort identity); neighbour at 100wu wins over self at 0wu');
  }
  { // idle bound self-target: bound guard refused, rescan walks once, neighbour elected
    const guard = wardGuard(100, 0, 0,
      { kind: 'warden', phase: 'idle', phaseStartedAt: 0, phaseEndsAt: null, wardCandidateId: 100 });
    const cand = wardShip(9, 100, 0);
    const { state } = wardWorld([guard, cand]);
    const before = entityListWalkCount();
    assert.equal(swarmWardCandidateId(state, guard), 9, 'self bound-candidate refused, neighbour elected');
    assert.equal(entityListWalkCount() - before, 1, 'self-refusal fell through to one roster walk');
  }
  { // active bound self-target: sensor refuses outright, verb breaks, recovery elects neighbour
    const guard = wardGuard(100, 0, 0,
      { kind: 'warden', phase: 'active', phaseStartedAt: 0, phaseEndsAt: 180,
        targetId: 100, targetGeneration: null, linkEnergy: 92, linkHp: 92 });
    const cand = wardShip(9, 100, 0);
    const { state } = wardWorld([guard, cand]);
    const view = guard.data.swarmSpecialist;
    assert.equal(swarmWardCandidateId(state, guard), null,
      'active self-link refused, never the neighbour substitute (:71/:72)');
    assert.equal(updateSwarmWarden(state, guard, 'screen_hold', 0, 10, false), null,
      'verb breaks the self-link (:92-94)');
    assert.equal(view.phase, 'recovery');
    assert.equal(view.linkReadyAt, 100, '10 + recoveryTicks literal 90 (swarmSpecialists.js:6)');
    assert.equal(view.targetId, null);
    assert.equal(view.wardCandidateId, 9, 'recovery candidate is the real neighbour');
  }
});

test('(s) occupant null branch: stamped ward under null/undefined view generation still bound-hits and stays linked (mutant: null disjunct dropped)', () => {
  // swarmSpecialistRuntime.js:47 (view.targetGeneration == null ||). (f) held
  // null generations only beside dead wards, where :92 short-circuits on
  // !validWard before the occupant check is ever evaluated; (o) used non-null
  // generations only. Here the ward is live, valid and stamped ('gen-1' via
  // occupantGeneration, entity.js:215-218), so the occupant check decides:
  // true code takes the == null disjunct and bound-hits; a mutant requiring
  // strict equality (null === 'gen-1' false) refuses the sensor and breaks.
  const mkStamped = (viewGen) => {
    const view = { kind: 'warden', phase: 'active', phaseStartedAt: 0, phaseEndsAt: 180,
      targetId: 9, linkEnergy: 92, linkHp: 92 };
    if (viewGen !== undefined) view.targetGeneration = viewGen;
    const guard = wardGuard(100, 0, 0, view);
    const ward = wardShip(9, 100, 0);
    ward.occupantGeneration = 'gen-1';
    const { state } = wardWorld([guard, ward]);
    return { guard, state, view: guard.data.swarmSpecialist };
  };
  { // null generation: sensor bound-hit (0 walks), verb stays linked all window
    const { guard, state, view } = mkStamped(null);
    const before = entityListWalkCount();
    assert.equal(swarmWardCandidateId(state, guard), 9, 'null view generation matches stamped ward (:47)');
    assert.equal(entityListWalkCount() - before, 0, 'bound-hit walks no list (:71)');
    assert.deepEqual(updateSwarmWarden(state, guard, 'screen_hold', 0, 10, false),
      { verb: 'ward_screen', ok: true, targetId: 9 }, 'null generation keeps the link');
    assert.equal(view.phase, 'active');
    assert.equal(view.phaseEndsAt, 180, 'no break, original active window intact');
    assert.equal(view.targetGeneration, null);
    assert.equal(view.linkEnergy, 92, 'linkMaxEnergy literal 92 (swarmSpecialists.js:5)');
  }
  { // undefined (stamp never written / cleared): == null covers it identically
    const { guard, state } = mkStamped(undefined);
    const before = entityListWalkCount();
    assert.equal(swarmWardCandidateId(state, guard), 9, 'absent view generation matches stamped ward (:47)');
    assert.equal(entityListWalkCount() - before, 0, 'bound-hit walks no list');
  }
});

test('(t) fallback type clause: 64 live ships before the rocks consume no cap slot (mutant: e.type filter dropped)', () => {
  // swarmCoverSeek.js:101 (e.type === 'asteroid' && e.alive !== false), cap
  // counts collected rocks only (:99). (b)/(l) filled the loose list with
  // asteroids alone, so dropping the type clause survived: live ships then
  // filled all 64 slots. Here 64 live ships precede 63 blockers + the perfect
  // rock (the 64th asteroid): true code collects asteroids only and the rock
  // wins; the mutant collects the 64 ships first and the rock never arrives.
  const elite = { pos: { x: 400, z: 0 } };
  const ships = Array.from({ length: 64 }, (_, i) => ({
    id: 500 + i, type: 'ship', alive: true, pos: { x: 200, z: 0 }, radius: 10,
  }));
  const blockers = Array.from({ length: 63 }, (_, i) => ({
    id: 100 + i, type: 'asteroid', alive: true, pos: { x: 200, z: 1000 }, radius: 40,
  }));
  const perfect = { id: 1, type: 'asteroid', alive: true, pos: { x: 200, z: 0 }, radius: 40 };
  const collected = coverRocksOf({ entityList: [...ships, ...blockers, perfect] });
  assert.equal(collected.length, 64, 'cap fills with live asteroids only (swarmCoverSeek.js:99)');
  assert.ok(collected.every((e) => e.type === 'asteroid'), 'no ship is a fallback candidate (:101)');
  assert.deepEqual(collected.map((e) => e.id), [...blockers.map((e) => e.id), 1],
    'perfect rock is the 64th asteroid and is collected');
  assert.deepEqual(findCoverRock(elite, P, collected),
    { rockId: 1, t: 0.5, coverage: 50 }, 'perfect rock wins over the fallback set');
});

test('(u) predicate boundaries: linePiercesPull margins + exact pierce; rockCoversLine margins + exact reach; findCoverRock exact reach (mutants: </<= flips at :44/:49/:60/:65/:77)', () => {
  // (i)/(j) drove findDivePull/findCoverRock only; the exported predicates
  // carry their own copies (swarmDiveSeek.js:60 margin, :65 perp2 <= pierce^2;
  // swarmCoverSeek.js:49 perp2 <= reach^2) where </<= mutants otherwise live.
  const diver = { pos: { x: 0, z: 400 } };
  const wellAt = (x, z, radius = 100) => ({ id: 'w', kind: 'well', center: { x, z }, radius, expireAt: 1000 });
  // Margin 0.12 (:14/:60): perp 0 isolates t. z=352 t=0.12 exact true;
  // z=356 t=0.11 false; z=48 t=0.88 exact true; z=44 t=0.89 false.
  assert.equal(linePiercesPull(diver, P, wellAt(0, 352)), true, 't == 0.12 lower margin pierces');
  assert.equal(linePiercesPull(diver, P, wellAt(0, 356)), false, 't 0.11 below margin rejects');
  // Fractional bracket: z=354 -> t=(400-354)/400=0.115. True margin 0.12
  // (swarmDiveSeek.js:60) rejects; a margin mutant lowered to 0.115 accepts.
  assert.equal(linePiercesPull(diver, P, wellAt(0, 354)), false, 't 0.115 below margin 0.12 rejects');
  assert.equal(linePiercesPull(diver, P, wellAt(0, 48)), true, 't == 0.88 upper margin pierces');
  assert.equal(linePiercesPull(diver, P, wellAt(0, 44)), false, 't 0.89 above margin rejects');
  // Exact pierce (:16 frac 0.85, :64-65): radius 100 -> pierce 85; perp 85 at
  // t=0.5 qualifies (<=), perp 86 rejects. A '<' mutant dies on the 85 case.
  assert.equal(linePiercesPull(diver, P, wellAt(85, 200)), true, 'perp == pierce 85 qualifies (<=)');
  assert.equal(linePiercesPull(diver, P, wellAt(86, 200)), false, 'perp 86 outside pierce 85');
  // Fractional bracket: perp 85.5 > pierce 85 (radius 100 * 0.85, :64-65).
  // A CROSS_FRAC 0.85 -> 0.855 mutant sets pierce 85.5 and accepts at equality.
  assert.equal(linePiercesPull(diver, P, wellAt(85.5, 200)), false, 'perp 85.5 outside pierce 85');
  // Exact reach (swarmCoverSeek.js:48-49): elite (400,0) -> player (0,0),
  // radius 40 + eliteRadius 10 -> reach 50; rock (200,50) has t=0.5, perp 50.
  const coverElite = { pos: { x: 400, z: 0 } };
  const rockAt = (z) => ({ id: 7, pos: { x: 200, z }, radius: 40, alive: true });
  assert.equal(rockCoversLine(coverElite, P, rockAt(50)), true, 'perp == reach 50 covers (<=)');
  assert.equal(rockCoversLine(coverElite, P, rockAt(51)), false, 'perp 51 outside reach 50');
  // Exact reach in the findCoverRock copy (swarmCoverSeek.js:77 `perp > reach`,
  // score = reach - perp at :78): same fixture, t=0.5 mid-range so reach alone
  // decides. perp = sqrt(50^2) = 50 exact (perfect square, correctly rounded),
  // reach 40+10 = 50, so score 0 must win as sole candidate; a `perp >= reach`
  // mutant rejects score-0 and dies. perp 51 = sqrt(51^2) > 50 rejects.
  assert.deepEqual(findCoverRock(coverElite, P, [rockAt(50)]),
    { rockId: 7, t: 0.5, coverage: 0 }, 'perp == reach 50 accepts with score 0 (swarmCoverSeek.js:77)');
  assert.equal(findCoverRock(coverElite, P, [rockAt(51)]), null,
    'perp 51 outside reach 50 rejects (swarmCoverSeek.js:77)');
  // Fractional margin bracket (swarmCoverSeek.js:44 copy): elite (0,400) ->
  // player (0,0), rock (10,342) -> t=(400-342)/400=0.145, perp 10 <= reach 50.
  // True margin 0.15 rejects; a margin mutant lowered to 0.145 accepts.
  assert.equal(rockCoversLine({ pos: { x: 0, z: 400 } }, P,
    { id: 7, pos: { x: 10, z: 342 }, radius: 40, alive: true }), false,
    't 0.145 below margin 0.15 rejects despite perp 10 <= reach 50');
  // Exact margin accepts (swarmCoverSeek.js:44 copy): same (0,400)->(0,0) axis,
  // length2 160000, perp 10 <= reach 50 so the margin alone decides.
  // z=340: rz -60, numerator (-60)*(-400) = 24000, and 24000/160000 correctly
  // rounds to double(0.15) === COVER_LINE_MARGIN ((j) proves the same quotient
  // equals t:0.15 for the findCoverRock copy at :72). z=60: rz -340, numerator
  // 136000, and 136000/160000 === double(0.85) === 1 - 0.15 as computed at :44
  // ((j) proves t:0.85 there). A `t <= margin` / `t >= 1 - margin` strict-flip
  // mutant rejects at equality and dies at both ends; the fractional 0.145
  // reject above left both flips alive.
  assert.equal(rockCoversLine({ pos: { x: 0, z: 400 } }, P,
    { id: 7, pos: { x: 10, z: 340 }, radius: 40, alive: true }), true,
    't == 0.15 lower margin covers (swarmCoverSeek.js:44)');
  assert.equal(rockCoversLine({ pos: { x: 0, z: 400 } }, P,
    { id: 7, pos: { x: 10, z: 60 }, radius: 40, alive: true }), true,
    't == 0.85 upper margin covers (swarmCoverSeek.js:44)');
});
