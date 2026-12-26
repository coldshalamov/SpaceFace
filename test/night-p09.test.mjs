// Keep fixed walls in their native roster when only their visibility changes.
// Moving bodies retain the solver's wake order.

import assert from 'node:assert/strict';
import test from 'node:test';

import { PIN_REASON, SIM_TIER } from '../src/world/activityClassification.js';
import {
  ensureActivityClassified,
  entityNeedsPhysics,
  noteActivityEntityRetired,
  noteActivityEntitySpawned,
  requestActivityReclassify,
} from '../src/world/activityRuntime.js';
import { takeNearWorkSlice, NEAR_WORK_TOKEN_BUDGET } from '../src/core/activityScheduler.js';

function makeState(entities, extras = {}) {
  const list = entities.slice();
  const map = new Map();
  for (const entity of list) map.set(entity.id, entity);
  return {
    tick: extras.tick == null ? 10 : extras.tick,
    simTime: extras.simTime == null ? 10 : extras.simTime,
    playerId: extras.playerId == null ? 1 : extras.playerId,
    mode: 'flight',
    camera: { zoom: 144 },
    settings: { video: { fov: 50 } },
    entities: map,
    entityList: list,
    player: extras.player || {},
    combat: extras.combat || {},
    ...extras,
  };
}

function ship(id, x, extras = {}) {
  return {
    id,
    type: 'ship',
    alive: true,
    collides: true,
    radius: 8,
    pos: { x, z: 0 },
    vel: { x: extras.vx || 0, z: 0 },
    rot: 0,
    angVel: 0,
    team: extras.team == null ? 1 : extras.team,
    isPlayer: extras.isPlayer === true,
    data: extras.data || {},
    flags: extras.flags || {},
    ...extras.rest,
  };
}

function rock(id, x, extras = {}) {
  return {
    id,
    type: 'asteroid',
    alive: true,
    collides: true,
    radius: 10,
    pos: { x, z: 0 },
    vel: { x: 0, z: 0 },
    rot: 0,
    angVel: 0,
    data: {
      oreHP: 40,
      fieldId: 'field_a',
      activityObjectSlotId: String(id),
      ...(extras.data || {}),
    },
    flags: extras.flags || {},
  };
}

// Count every full-list probe the pass makes against both lane arrays. The wrapper
// replicates includes/indexOf identity semantics while counting element comparisons, and is
// removed (instance properties deleted) before any assertion reads the arrays itself.
function countLaneProbes(runtime) {
  const counters = { includesCalls: 0, includesComparisons: 0, indexOfCalls: 0, indexOfComparisons: 0 };
  const patched = [];
  for (const arr of [runtime.physicsStatics, runtime.physicsDynamics]) {
    if (!arr || patched.includes(arr)) continue;
    patched.push(arr);
    arr.includes = function includes(x) {
      counters.includesCalls++;
      for (let i = 0; i < this.length; i++) {
        counters.includesComparisons++;
        if (this[i] === x) return true;
      }
      return false;
    };
    arr.indexOf = function indexOf(x) {
      counters.indexOfCalls++;
      for (let i = 0; i < this.length; i++) {
        counters.indexOfComparisons++;
        if (this[i] === x) return i;
      }
      return -1;
    };
  }
  return {
    counters,
    restore() {
      for (const arr of patched) {
        delete arr.includes;
        delete arr.indexOf;
      }
    },
  };
}

const idsOf = (list) => list.map((entity) => entity.id);
const occurrences = (list, id) => list.filter((entity) => entity.id === id).length;

// Consumers key caches/stale sweeps on these observable stamps (solidDressing baseVersion,
// spatialHash staticChanged/membershipStable), so lane contents alone do not prove them.
function assertLaneVersions(runtime, expected, phase) {
  assert.deepEqual(
    [runtime.physicsStaticVersion, runtime.physicsDynamicsVersion, runtime._staticMembershipDirty],
    expected,
    `${phase}: [physicsStaticVersion, physicsDynamicsVersion, _staticMembershipDirty]`,
  );
}

function assertLaneSetIdentity(runtime, seedStaticSet, seedDynamicSet, phase) {
  assert.equal(runtime._physicsStaticSet, seedStaticSet, `${phase}: static lane Set is the seed object`);
  assert.equal(runtime._physicsDynamicSet, seedDynamicSet, `${phase}: dynamic lane Set is the seed object`);
}

function assertPartitionCoverage(runtime, entities) {
  const tiers = [runtime.exactIds, runtime.nearIds, runtime.abstractIds, runtime.dormantIds];
  const union = tiers.flat();
  assert.equal(new Set(union).size, union.length, 'tier lists are disjoint');
  assert.deepEqual(
    [...union].sort((a, b) => a - b),
    entities.map((entity) => entity.id).sort((a, b) => a - b),
    'every classified row is in exactly one tier list',
  );
  for (const entity of entities) {
    const inDynamics = occurrences(runtime.physicsDynamics, entity.id);
    const inStatics = occurrences(runtime.physicsStatics, entity.id);
    const partition = entity._physicsPartition;
    if (partition === 2) assert.deepEqual([inDynamics, inStatics], [1, 0], `row ${entity.id} dynamics-only`);
    else if (partition === 1) assert.deepEqual([inDynamics, inStatics], [0, 1], `row ${entity.id} statics-only`);
    else assert.deepEqual([inDynamics, inStatics], [0, 0], `row ${entity.id} in neither lane`);
  }
}

test('P09 wake/removal pass: zero lane probes, preserved order and partition coverage', () => {
  const player = ship(1, 0, { isPlayer: true, team: 0 });
  const collisionRock = rock(10, 8000);
  const farHauler = ship(11, 5000, { team: 2, data: { itinerary: { routeId: 'lane_p09' } } });
  const station = {
    id: 12, type: 'station', alive: true, collides: true, radius: 34,
    pos: { x: 6000, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    data: { stationId: 'st_p09', dockRadius: 90 }, flags: {},
  };
  const queuedRetire = ship(20, 30, { team: 2 });
  const killedMidSweep = ship(21, 40, { team: 2 });
  const state = makeState([player, collisionRock, farHauler, station, queuedRetire, killedMidSweep], {
    entityIndex: {
      __spacefaceEntityIndexV1: true,
      version: 1,
      ready: true,
      physicsStaticVersion: 0,
      byStationId: new Map([['st_p09', station]]),
    },
  });

  // Seed pass: lanes in entityList order; far rock dormant, far hauler abstract, station static.
  const seed = ensureActivityClassified(state);
  assert.equal(seed.classifyMode, 'full');
  assert.deepEqual(idsOf(seed.physicsDynamics), [1, 20, 21]);
  assert.deepEqual(idsOf(seed.physicsStatics), [12]);
  assert.equal(collisionRock.activity.simTier, SIM_TIER.S3_DORMANT);
  assert.equal(farHauler.activity.simTier, SIM_TIER.S2_ABSTRACT);
  // Seed stamps (classifyWorld): both lanes changed vs the empty mirrors, so static+1 and
  // dynamic+1, and the seed clears _staticMembershipDirty => (1, 1, false).
  assertLaneVersions(seed, [1, 1, false], 'seed');
  const seedStaticSet = seed._physicsStaticSet;
  const seedDynamicSet = seed._physicsDynamicSet;
  assert.ok(seedStaticSet instanceof Set, 'seed static lane Set exists');
  assert.ok(seedDynamicSet instanceof Set, 'seed dynamic lane Set exists');

  // --- Wake pass: collision pin (10), reactivate request + close approach (11), dock pin (12),
  // double wake requests (idempotent), and a same-tick spawn (22) via the live note API.
  const arrival = ship(22, 50, { team: 2 });
  state.entities.set(arrival.id, arrival);
  state.entityList.push(arrival);
  assert.equal(noteActivityEntitySpawned(state, arrival), true);

  state.physics = { imminentCollisionIds: new Set([collisionRock.id]) };
  state.ui = { dockedStationId: 'st_p09' };
  farHauler.pos.x = 25;
  requestActivityReclassify(state, farHauler);
  requestActivityReclassify(state, farHauler);
  requestActivityReclassify(state, collisionRock);

  state.tick++;
  state.simTime += 1 / 60;
  const wakeProbes = countLaneProbes(seed);
  const woken = ensureActivityClassified(state);
  const wakeCounters = { ...wakeProbes.counters };
  wakeProbes.restore();

  assert.equal(wakeCounters.includesCalls, 0, 'no includes probes on lane adds');
  assert.equal(wakeCounters.includesComparisons, 0);
  assert.equal(wakeCounters.indexOfCalls, 0, 'no indexOf probes on lane removals');
  assert.equal(wakeCounters.indexOfComparisons, 0);
  // Player (always evaluated at a boundary) + the four journal rows; the settled near rows
  // and the arrivals' neighbours are not reclassified.
  assert.equal(woken.classifyVisits, 5);

  assert.equal(collisionRock.activity.simTier, SIM_TIER.S0_EXACT);
  assert.ok(collisionRock.activity.pins.includes(PIN_REASON.IMMINENT_COLLISION));
  assert.ok(entityNeedsPhysics(farHauler));
  assert.ok(station.activity.pins.includes(PIN_REASON.DOCKING_OR_LANDING));
  assert.ok(arrival.activity, 'mid-pass spawn is stamped in the pass it arrives');
  for (const id of [10, 11, 22]) {
    assert.equal(occurrences(woken.physicsDynamics, id), 1, `row ${id} wakes exactly once`);
  }
  assert.equal(occurrences(woken.physicsDynamics, 12) + occurrences(woken.physicsStatics, 12), 1);
  // Seed order preserved; appends in sweep order: abstract bucket (11) before dormant bucket
  // (10), arrival record created pre-sweep and visited last (22).
  assert.deepEqual(idsOf(woken.physicsDynamics), [1, 20, 21, 11, 10, 22]);
  assert.deepEqual(idsOf(woken.physicsStatics), [12]);
  assertPartitionCoverage(woken, [player, collisionRock, farHauler, station, queuedRetire, killedMidSweep, arrival]);
  // Three dynamic admissions. Docking pins the existing station without changing its collider.
  assertLaneVersions(woken, [1, 4, false], 'wake');
  assertLaneSetIdentity(woken, seedStaticSet, seedDynamicSet, 'wake');

  // --- Removal pass: retire-queue removal discharged pre-sweep (20, core route: gone from the
  // maps/list, then queued) and a direct kill retired by the liveness sweep mid-iteration (21).
  queuedRetire.alive = false;
  state.entities.delete(queuedRetire.id);
  state.entityList.splice(state.entityList.indexOf(queuedRetire), 1);
  assert.equal(noteActivityEntityRetired(state, queuedRetire), true);
  killedMidSweep.alive = false;

  state.tick++;
  state.simTime += 1 / 60;
  const removalProbes = countLaneProbes(woken);
  const pruned = ensureActivityClassified(state);
  const removalCounters = { ...removalProbes.counters };
  removalProbes.restore();

  assert.equal(removalCounters.indexOfCalls, 0, 'no indexOf probes on lane removals');
  assert.equal(removalCounters.indexOfComparisons, 0);
  assert.equal(removalCounters.includesCalls, 0);
  assert.deepEqual(idsOf(pruned.physicsDynamics), [1, 11, 10, 22], 'survivor order preserved');
  assert.deepEqual(idsOf(pruned.physicsStatics), [12]);
  for (const gone of [20, 21]) {
    assert.equal(
      pruned.exactIds.includes(gone) || pruned.nearIds.includes(gone)
      || pruned.abstractIds.includes(gone) || pruned.dormantIds.includes(gone),
      false,
      `row ${gone} left every tier list`,
    );
  }
  assertPartitionCoverage(pruned, [player, collisionRock, farHauler, station, arrival]);
  assertLaneVersions(pruned, [1, 6, false], 'removal');
  assertLaneSetIdentity(pruned, seedStaticSet, seedDynamicSet, 'removal');

  // --- Empty pass: nothing queued or changed; lanes untouched and still probe-free.
  state.tick++;
  state.simTime += 1 / 60;
  const emptyProbes = countLaneProbes(pruned);
  const quiet = ensureActivityClassified(state);
  const emptyCounters = { ...emptyProbes.counters };
  emptyProbes.restore();
  assert.deepEqual(emptyCounters, {
    includesCalls: 0, includesComparisons: 0, indexOfCalls: 0, indexOfComparisons: 0,
  });
  assert.deepEqual(idsOf(quiet.physicsDynamics), [1, 11, 10, 22]);
  assert.deepEqual(idsOf(quiet.physicsStatics), [12]);
  assertLaneVersions(quiet, [1, 6, false], 'empty');
  assertLaneSetIdentity(quiet, seedStaticSet, seedDynamicSet, 'empty');
});

test('adding a fixed station invalidates only the static lane', () => {
  const player = ship(1, 0, { isPlayer: true, team: 0 });
  const seedStation = {
    id: 13, type: 'station', alive: true, collides: true, radius: 34,
    pos: { x: 6000, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    data: { stationId: 'st_p09_seed', dockRadius: 90 }, flags: {},
  };
  const state = makeState([player, seedStation], {
    entityIndex: {
      __spacefaceEntityIndexV1: true,
      version: 1,
      ready: true,
      physicsStaticVersion: 0,
      byStationId: new Map([['st_p09_seed', seedStation]]),
    },
  });

  // Seed baseline: both lanes change vs the empty mirrors (static +1, dynamic +1) and the
  // seed clears dirty => (1, 1, false).
  const seed = ensureActivityClassified(state);
  assert.deepEqual(idsOf(seed.physicsDynamics), [1]);
  assert.deepEqual(idsOf(seed.physicsStatics), [13]);
  assertLaneVersions(seed, [1, 1, false], 'add-only seed');
  const seedStaticSet = seed._physicsStaticSet;
  const seedDynamicSet = seed._physicsDynamicSet;

  // One static-only membership add: a fresh station spawned through the live note API. Its
  // record was never published, so ownerPublish adds partition 1 with no preceding removal.
  const addedStation = {
    id: 14, type: 'station', alive: true, collides: true, radius: 34,
    pos: { x: 7000, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    data: { stationId: 'st_p09_add', dockRadius: 90 }, flags: {},
  };
  state.entities.set(addedStation.id, addedStation);
  state.entityList.push(addedStation);
  state.entityIndex.byStationId.set('st_p09_add', addedStation);
  assert.equal(noteActivityEntitySpawned(state, addedStation), true);

  state.tick++;
  state.simTime += 1 / 60;
  const added = ensureActivityClassified(state);
  assert.deepEqual(idsOf(added.physicsDynamics), [1]);
  assert.deepEqual(idsOf(added.physicsStatics), [13, 14]);
  assert.equal(occurrences(added.physicsStatics, 14), 1, 'added station lands exactly once');
  assertLaneVersions(added, [2, 1, true], 'add-only');
  assertLaneSetIdentity(added, seedStaticSet, seedDynamicSet, 'add-only');
});

test('retiring a fixed station invalidates only the static lane', () => {
  const player = ship(1, 0, { isPlayer: true, team: 0 });
  const seedStation = {
    id: 15, type: 'station', alive: true, collides: true, radius: 34,
    pos: { x: 6000, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    data: { stationId: 'st_p09_seed', dockRadius: 90 }, flags: {},
  };
  const state = makeState([player, seedStation], {
    entityIndex: {
      __spacefaceEntityIndexV1: true,
      version: 1,
      ready: true,
      physicsStaticVersion: 0,
      byStationId: new Map([['st_p09_seed', seedStation]]),
    },
  });

  const seed = ensureActivityClassified(state);
  assert.deepEqual(idsOf(seed.physicsDynamics), [1]);
  assert.deepEqual(idsOf(seed.physicsStatics), [15]);
  assertLaneVersions(seed, [1, 1, false], 'remove-only seed');
  const seedStaticSet = seed._physicsStaticSet;
  const seedDynamicSet = seed._physicsDynamicSet;

  // One static-only membership removal: the queued retire route (gone from the maps/list,
  // then noteActivityEntityRetired, as row 20 in the wake/removal test). The discharge
  // unpublishes partition 1 with no re-add in the pass.
  seedStation.alive = false;
  state.entities.delete(seedStation.id);
  state.entityList.splice(state.entityList.indexOf(seedStation), 1);
  state.entityIndex.byStationId.delete('st_p09_seed');
  assert.equal(noteActivityEntityRetired(state, seedStation), true);

  state.tick++;
  state.simTime += 1 / 60;
  const removed = ensureActivityClassified(state);
  assert.deepEqual(idsOf(removed.physicsDynamics), [1]);
  assert.deepEqual(idsOf(removed.physicsStatics), []);
  assertLaneVersions(removed, [2, 1, true], 'remove-only');
  assertLaneSetIdentity(removed, seedStaticSet, seedDynamicSet, 'remove-only');
});

test('P09 scheduler parity: near-work slice rotation is unchanged (no scheduler edit needed)', () => {
  const items = Array.from({ length: 40 }, (_, i) => ({ id: 200 - i }));
  const state = {};
  const first = takeNearWorkSlice(state, 'traffic', items);
  const second = takeNearWorkSlice(state, 'traffic', items);
  assert.equal(first.length, NEAR_WORK_TOKEN_BUDGET);
  assert.deepEqual(first.map((item) => item.id), Array.from({ length: 16 }, (_, i) => 161 + i));
  assert.deepEqual(second.map((item) => item.id), Array.from({ length: 16 }, (_, i) => 177 + i));
  assert.equal(new Set([...first, ...second].map((item) => item.id)).size, 32);
});
