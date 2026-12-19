// X30 "Mine deployment through trigger" (absorbs R378) — behaviour pins for the
// mineLayerVerb anchor/salvo -> placeMine -> mines.update trigger route, plus
// counting pins for the removed repeated reads in mines._findTriggerVictim.
//
// Oracles are hand-derived from the base code (6bcb89e) and cited inline per case.
// Driving paths are live producers: applyMineLayerVerb and mines.placeMine issue
// the placements; mines.update runs the arming/trigger scan. No victim, anchor or
// owner field is hand-set on a mine after placement.
//
// Frozen change under test (src/systems/mines.js _findTriggerVictim, base lines
// 471-506): the same-team owner Map read and the exact-tie lane.indexOf pair were
// repeated per candidate; the frozen code reads the owner once per search and
// builds the lane first-index map once, on the first exact tie. Candidate sets,
// distances, boundary (<=), ally admission and lane tie order are unchanged.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { entityListWalkCount } from '../src/core/entityQuery.js';
import { applyMineLayerVerb } from '../src/ai/mineLayerVerb.js';
import { mines } from '../src/systems/mines.js';
import { SWARM_SPECIALIST_TUNING } from '../src/data/swarmSpecialists.js';

// Seam harness in the shape of test/seam-mines.test.mjs: real mines system over a
// createGameState state (entityIndex null, so the trigger lane is entityList —
// mines.js base line 471 `state.entityIndex?.shipLike || state.entityList`).
function bootMines() {
  const state = createGameState(47);
  state.mode = 'flight';
  state.simTime = 0;
  state.playerId = 1;
  const bus = createBus();
  const routed = [];
  const triggered = [];
  bus.on('mines:triggered', (p) => triggered.push(p));
  let nextId = 50;
  const helpers = {
    spawnEntity(spec) {
      const entity = { id: nextId++, alive: true, hull: spec.hull, hullMax: spec.hullMax, ...spec };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
    routeCombatDamage(req) { routed.push(req); return { ok: true }; },
  };
  const system = Object.create(mines);
  system.init({ state, bus, helpers });
  return { state, bus, system, routed, triggered };
}

function addShip(state, id, team, x, z, data = {}) {
  const e = {
    id, type: 'ship', alive: true, team,
    pos: { x, z }, vel: { x: 0, z: 0 }, radius: 12,
    hull: 100, hullMax: 100, data,
  };
  state.entities.set(id, e);
  state.entityList.push(e);
  return e;
}

function placeArmedMine(t, ownerId, team) {
  const mine = t.system.placeMine({
    ownerId, pos: { x: 0, z: 0 }, team,
    armDelayS: 0, triggerRadius: 55, telegraph: false,
  });
  assert.ok(mine, 'live placeMine produced the mine');
  return mine;
}

test('X30 boundary: victim at exactly triggerRadius triggers, just beyond does not', () => {
  // Base oracle — mines.js:493 `if (distance > r) continue` keeps distance === r;
  // spatialQuery appendCandidate admits centre distSq <= reach*reach (reach = r for
  // STEP_MASK.CRAFT without FOOTPRINT). 55 is also MINE_TRIGGER_RADIUS (mines.js:41).
  const run = (vx) => {
    const t = bootMines();
    addShip(t.state, 1, 0, vx, 0);
    addShip(t.state, 7, 1, 500, 0);
    const mine = placeArmedMine(t, 7, 1);
    t.system.update(1 / 60, t.state);
    return { alive: mine.alive, triggered: t.triggered.length, target: t.triggered[0]?.targetId };
  };
  assert.deepEqual(run(55), { alive: false, triggered: 1, target: 1 },
    'distance == r is inside the fuze (<=), a < mutant would leave the mine live');
  assert.deepEqual(run(55.000001), { alive: true, triggered: 0, target: undefined },
    'distance > r by 1e-6 is outside, an inclusive-beyond mutant would spend the mine');
});

test('X30 ally inside radius: disciplined owner mine ignores the ally, takes the enemy', () => {
  // Base oracle — mines.js:482-486: a same-team hull is skipped unless
  // npcCrossfireAdmits; damage.js:93-104 admits only a reckless attacker, and
  // temperament.js:91,95 makes a doctrine-less owner 'holds'. The ally at 10 wu is
  // nearer than the player at 40 wu, so this fails if the same-team skip is dropped.
  const t = bootMines();
  addShip(t.state, 1, 0, 40, 0);
  addShip(t.state, 7, 1, 500, 0); // owner: no ai doctrine -> holds
  addShip(t.state, 8, 1, 10, 0, { ai: {} });
  placeArmedMine(t, 7, 1);
  t.system.update(1 / 60, t.state);
  assert.equal(t.triggered.length, 1);
  assert.equal(t.triggered[0].targetId, 1, 'player past the ally is the victim, not the ally at 10 wu');
  assert.equal(t.routed[0].targetId, 1);
  assert.equal(t.routed[0].attackerId, 7, 'loyal mine pays its owner (mines.js _triggerMine attacker law)');
});

test('X30 ally inside radius: reckless owner mine trips on the ally; owner read once; owner loss', () => {
  // Base oracle — temperament.js:43 anchor aim 0.30 for 'detonator_run' plus jitter
  // bounded by (hashUnit-0.5)*0.30 (temperament.js:64) is always < the 0.5 ceiling
  // (temperament.js:77), so crossfireDisciplineFor is 'reckless' for every id
  // (temperament.js:87-97); damage.js:93-104 then admits the same-team ship target.
  // Counting pin — base mines.js:483-485 fetched state.entities.get(ownerId) for
  // EVERY same-team candidate (2 allies here -> 2 reads); frozen reads it once per
  // search -> exactly 1. A per-candidate mutant reads 2 and fails.
  {
    const t = bootMines();
    class CountingMap extends Map {
      get(k) { if (k === 7) this.ownerGets = (this.ownerGets || 0) + 1; return super.get(k); }
    }
    const cm = new CountingMap();
    t.state.entities = cm;
    cm.ownerGets = 0;
    addShip(t.state, 1, 0, 600, 0);
    addShip(t.state, 7, 1, 500, 0, { ai: { combatDoctrineId: 'detonator_run' } });
    addShip(t.state, 8, 1, 15, 0, { ai: {} });
    addShip(t.state, 9, 1, 25, 0, { ai: {} });
    placeArmedMine(t, 7, 1);
    cm.ownerGets = 0; // placement-time reads (deploy velocity) are not the search under test
    t.system.update(1 / 60, t.state);
    assert.equal(t.triggered.length, 1);
    assert.equal(t.triggered[0].targetId, 8, 'nearest admitted ally (15 wu) beats the farther ally (25 wu)');
    assert.equal(t.routed[0].attackerId, 7, 'the reckless owner is the attacker of its own ally-trip');
    assert.equal(cm.ownerGets, 1, 'owner Map read once per victim search, not once per same-team candidate');
  }
  // Owner loss before the search: base mines.js:483-485 fetches
  // state.entities.get(ownerId) at search time; a deleted owner yields null and
  // damage.js:94 `!attacker` refuses admission, so the ally is skipped entirely.
  {
    const t = bootMines();
    addShip(t.state, 1, 0, 600, 0);
    addShip(t.state, 7, 1, 500, 0, { ai: { combatDoctrineId: 'detonator_run' } });
    addShip(t.state, 8, 1, 20, 0, { ai: {} });
    const mine = placeArmedMine(t, 7, 1);
    t.state.entities.delete(7);
    t.system.update(1 / 60, t.state);
    assert.equal(t.triggered.length, 0, 'without the owner entity the reckless admission cannot fire');
    assert.equal(mine.alive, true);
    assert.equal(t.routed.length, 0);
  }
});

test('X30 two simultaneous victims: exact tie resolves by lane order, with zero lane rescans', () => {
  // Base oracle — mines.js:499-506 (base numbering): on an exact distance tie the
  // hull earlier in the lane wins, NOT the first in the spatial scratch (which
  // queryStepCandidates sorts by id, spatialQuery orderBodies/compareBodies).
  // Lane here is entityList (entityIndex null): order [player1, owner7, dead5,
  // id30, id20, id40]. All three victims are exactly 30 wu from the mine at origin.
  // Scratch/id order is [20, 30, 40]: first-wins picks 20, last-wins picks 40,
  // lane order picks 30. The dead hull at 5 wu is in the lane but never a candidate
  // (binLayer/appendCandidate drop alive === false), and must not win either.
  // Counting pin — base tie code called lane.indexOf twice per tied candidate
  // (4 victim indexOf calls here); frozen builds the first-index map by iteration
  // on the first tie and never calls lane.indexOf -> exactly 0.
  const t = bootMines();
  addShip(t.state, 1, 0, 600, 0);
  addShip(t.state, 7, 2, 500, 0);
  const dead = {
    id: 5, type: 'ship', alive: false, team: 1,
    pos: { x: 5, z: 0 }, vel: { x: 0, z: 0 }, radius: 12, hull: 100, hullMax: 100, data: {},
  };
  t.state.entities.set(5, dead);
  t.state.entityList.push(dead);
  const v30 = addShip(t.state, 30, 1, 30, 0);
  const v20 = addShip(t.state, 20, 1, 0, 30);
  const v40 = addShip(t.state, 40, 1, -30, 0);
  placeArmedMine(t, 7, 2);
  const list = t.state.entityList;
  const origIndexOf = list.indexOf.bind(list);
  const victims = new Set([v20, v30, v40]);
  let victimIndexOf = 0;
  list.indexOf = (v, ...rest) => { if (victims.has(v)) victimIndexOf++; return origIndexOf(v, ...rest); };
  t.system.update(1 / 60, t.state);
  assert.equal(t.triggered.length, 1);
  assert.equal(t.triggered[0].targetId, 30, 'lane-earliest equidistant hull wins over id order both ways');
  assert.equal(victimIndexOf, 0, 'tie resolution built its lane map without a single lane.indexOf rescan');
});

// ── Verb side: swarm jackal salvo through the real mines placeMine ──────────
// Harness mirrors test/inf-mine-layer-drift.test.mjs, but placements go through
// the live mines system (helpers.spawnEntity) instead of a recording stub.
function bootVerb(rockSpecs) {
  const state = createGameState(47);
  state.mode = 'flight';
  state.simTime = 0;
  state.playerId = 1;
  state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active' };
  const bus = createBus();
  let nextId = 50;
  const helpers = {
    spawnEntity(spec) {
      const entity = { id: nextId++, alive: true, hull: spec.hull, hullMax: spec.hullMax, ...spec };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
    routeCombatDamage() { return { ok: true }; },
  };
  const system = Object.create(mines);
  system.init({ state, bus, helpers });
  const jackal = {
    id: 'jackal', type: 'ship', alive: true, team: 1, factionId: 'faction_reach',
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 12,
    hull: 100, hullMax: 100, occupantGeneration: 1,
    data: { lootTableId: 'mine_layer_jackal', runCohort: 'survival', runWave: 2 },
  };
  state.entities.set(jackal.id, jackal);
  state.entityList.push(jackal);
  const rocks = rockSpecs.map((spec) => {
    const rock = { alive: true, occupantGeneration: 1, data: {}, ...spec };
    state.entities.set(rock.id, rock);
    state.entityList.push(rock);
    return rock;
  });
  const placed = [];
  const placeMine = (spec) => {
    const mine = system.placeMine(spec);
    if (mine) placed.push(mine);
    return mine;
  };
  return { state, bus, system, jackal, rocks, placed, placeMine };
}

const cueTick = 100;
const release0 = cueTick + SWARM_SPECIALIST_TUNING.jackal.windupTicks; // 136
const spacing = SWARM_SPECIALIST_TUNING.jackal.salvoSpacingTicks; // 18

test('X30 moving anchor across salvo: each member follows its rock live, fallback stays frozen', () => {
  // Base oracle — mineLayerVerb.js:46-78 ranks drifting rocks by speed, then
  // distanceSq, then id (60 > 50 here, so rock-a takes slot 0, rock-b slot 1,
  // slot 2 keeps the wake point). Skin point (mineLayerVerb.js:80-86): rock centre
  // plus unit(jackal-rock) * (rock.radius + 6). Wake layout for a stationary
  // 'jackal' (swarmSpecialists.js:54-68): dx=1,dz=0, even-length id -> side 0,
  // sideZ -28, standoff 22, spacing 34 -> slot 2 = (-90, -28), frozen at the cue.
  // refreshJackalForecast (mineLayerVerb.js:145-156) re-points anchored slots on
  // every verb call; deployment velocity is the anchor's live vel (line 232-238).
  // Walk pin — this harness has entityIndex null, so entityQuery walkInto counts
  // one full walk per queryLane/queryTypes call (entityQuery.js:515-516): cue =
  // mine-cap count (line 186) + debris queryTypes (line 53) = 2; each release =
  // 1 cap count (line 225). A mutant rescanning debris per tick would exceed this.
  const { state, jackal, rocks, placed, placeMine } = bootVerb([
    { id: 'rock-a', type: 'asteroid', pos: { x: 100, z: 0 }, vel: { x: 60, z: 0 }, radius: 10 },
    { id: 'rock-b', type: 'asteroid', pos: { x: 0, z: 200 }, vel: { x: 0, z: -50 }, radius: 14 },
  ]);
  const [rockA, rockB] = rocks;
  const walks0 = entityListWalkCount();

  applyMineLayerVerb({ state, entity: jackal, doctrinePhase: 'wake_cue', tick: cueTick, placeMine });
  const view = jackal.data.swarmSpecialist;
  assert.deepEqual(view.salvoAnchors, ['rock-a', 'rock-b', null]);
  assert.deepEqual(view.salvoPoints, [
    { x: 84, z: 0 },   // rock-a (100,0) skin toward jackal: 100 - (10+6)
    { x: 0, z: 180 },  // rock-b (0,200) skin toward jackal: 200 - (14+6)
    { x: -90, z: -28 },// frozen wake slot 2
  ]);
  assert.equal(entityListWalkCount(), walks0 + 2, 'cue planning: one cap-count walk + one debris walk, no more');

  // Rock A drifts during the windup; member 0 must land on the LIVE skin point.
  rockA.pos = { x: 160, z: 0 };
  rockA.vel = { x: 66, z: 0 };
  const m0 = applyMineLayerVerb({ state, entity: jackal, doctrinePhase: 'mine_drop', tick: release0, placeMine });
  assert.ok(m0);
  assert.deepEqual(m0.pos, { x: 144, z: 0 }, 'member 0 follows rock-a current pose (160 - 16), not the cue point 84');
  assert.deepEqual(m0.vel, { x: 66, z: 0 }, 'member 0 inherits rock-a velocity at deployment');
  assert.equal(m0.data.swarmSpecialistMine, true);
  assert.equal(entityListWalkCount(), walks0 + 3);

  // Rock B drifts between members; member 1 follows it, member 0 stays spent.
  rockB.pos = { x: 0, z: 260 };
  rockB.vel = { x: 0, z: -70 };
  const m1 = applyMineLayerVerb({
    state, entity: jackal, doctrinePhase: 'mine_drop', tick: release0 + spacing, placeMine,
  });
  assert.ok(m1);
  assert.deepEqual(m1.pos, { x: 0, z: 240 }, 'member 1 follows rock-b current pose (260 - 20)');
  assert.deepEqual(m1.vel, { x: 0, z: -70 });
  assert.equal(entityListWalkCount(), walks0 + 4);

  // No rock owns slot 2: even after the jackal itself moves, the wake point frozen
  // at the cue is the deployment point, with ordinary owner-velocity deployment.
  jackal.pos = { x: 500, z: 500 };
  const m2 = applyMineLayerVerb({
    state, entity: jackal, doctrinePhase: 'mine_drop', tick: release0 + 2 * spacing, placeMine,
  });
  assert.ok(m2);
  assert.deepEqual(m2.pos, { x: -90, z: -28 }, 'unanchored member keeps the frozen cue wake point');
  assert.deepEqual(m2.vel, { x: 0, z: 0 }, 'unanchored member deploys at owner velocity, not a stale rock velocity');
  assert.equal(placed.length, 3);
  assert.equal(entityListWalkCount(), walks0 + 5, 'three releases: exactly one cap-count walk each, debris never rescanned');
});

test('X30 owner loss mid-salvo: a dead owner stops the remaining members', () => {
  // Base oracle — mineLayerVerb.js:259 `entity.alive === false` returns null before
  // any salvo bookkeeping, so member 1 is never placed and the cursor stays spent
  // at 1. (Trigger-side owner loss — owner deleted from the Map before the fuze
  // search — is pinned in the reckless-ally test above.)
  const { state, jackal, placed, placeMine } = bootVerb([
    { id: 'rock-a', type: 'asteroid', pos: { x: 100, z: 0 }, vel: { x: 60, z: 0 }, radius: 10 },
  ]);
  applyMineLayerVerb({ state, entity: jackal, doctrinePhase: 'wake_cue', tick: cueTick, placeMine });
  const m0 = applyMineLayerVerb({ state, entity: jackal, doctrinePhase: 'mine_drop', tick: release0, placeMine });
  assert.ok(m0);
  assert.deepEqual(m0.pos, { x: 84, z: 0 }, 'member 0 deployed on the anchored rock before the loss');
  jackal.alive = false;
  const after = applyMineLayerVerb({
    state, entity: jackal, doctrinePhase: 'mine_drop', tick: release0 + spacing, placeMine,
  });
  assert.equal(after, null, 'dead owner: verb refuses before placing');
  assert.equal(placed.length, 1, 'no further salvo members after owner loss');
  assert.equal(jackal.data.swarmSpecialist.salvoCursor, 1);
});
