import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildStepSpatialQuery,
  syncStepSpatialQuery,
  flushStepSpatialCounters,
  queryStepCandidates,
  recordStepSpatialSpawn,
  STEP_MASK,
} from '../src/core/spatialQuery.js';

function body(id, x, z, radius = 4) {
  return { id, type: 'asteroid', pos: { x, z }, radius, alive: true, collides: true };
}

function ids(out) {
  return out.map((e) => e.id).sort((a, b) => a - b);
}

// One published step grid per state, built the way core builds it: dynamics from
// the entity list, resident cover from the index statics lane. Replacing a static
// is a roster swap plus a version bump on the next build.
function stateFor(dynamics, statics = [], version = 1) {
  const state = { tick: 1, simTime: 0, entities: new Map(), entityList: [...dynamics],
    entityIndex: { __spacefaceEntityIndexV1: true, ready: true, version: 1,
      spatialStatics: [...statics], spatialStaticVersion: version,
      spatialDynamics: [], spatialDynamicsVersion: 0 } };
  for (const e of [...dynamics, ...statics]) state.entities.set(e.id, e);
  return state;
}

function publish(state, statics) {
  if (statics) {
    state.entityIndex.spatialStatics = [...statics];
    state.entityIndex.spatialStaticVersion++;
  }
  state.tick++;
  return buildStepSpatialQuery(state);
}

function q(state, x, z, r, out = []) {
  return queryStepCandidates(state, { x, z }, r, out, STEP_MASK.ENTITIES | STEP_MASK.FOOTPRINT);
}

test('a physical effect reaches extended skins after ordinary sensors, a refit and a teleport', () => {
  const giant = body(8, 700, 0), near = body(2, 60, 0), plain = body(5, 3, 0);
  giant.physicsBody = { radius: 700 };
  near.physicsBody = { radius: 61 };
  const state = stateFor([giant, near, plain]);
  Object.assign(state.entityIndex, { _numericSpatialIds: true, _sourceList: state.entityList,
    _sourceLength: state.entityList.length, movables: state.entityList, spatialPassive: [] });
  buildStepSpatialQuery(state, (world, admit) => {
    for (const e of world.entityList) admit(e, e.pos.x, e.pos.z);
  });
  const seen = () => queryStepCandidates(state, { x: 0, z: 0 }, 0, [],
    STEP_MASK.ENTITIES | STEP_MASK.COLLISION_FOOTPRINT).map(e => e.id);
  assert.deepEqual(ids(q(state, 0, 0, 0)), [5]);
  assert.deepEqual(seen(), [2, 5, 8]);
  assert.deepEqual(ids(q(state, 0, 0, 0)), [5]);
  near.physicsBody.radius = 4;
  giant.pos.x = -630;
  syncStepSpatialQuery(state);
  assert.deepEqual(seen(), [5, 8]);
  giant.physicsBody.radius = 6;
  plain.physicsBody = { radius: 50 };
  syncStepSpatialQuery(state);
  assert.deepEqual(seen(), [5]);
});

test('step grid sees a static-layer replacement even when the dynamic owner never moved', () => {
  const ship = body(1, 0, 0);
  const oldRock = body(2, 8, 0);
  const state = stateFor([ship], [oldRock]);
  buildStepSpatialQuery(state);
  assert.deepEqual(ids(q(state, 0, 0, 10)), [1, 2]);

  oldRock.alive = false;
  const newRock = body(3, 8, 0);
  state.entities.set(3, newRock);
  publish(state, [newRock]);
  const out = q(state, 0, 0, 10);
  assert.deepEqual(ids(out), [1, 3], 'the rebuilt grid must not serve the retired static layer');
  assert.equal(out.includes(newRock), true);
  assert.equal(out.includes(oldRock), false);
});

test('step grid picks up a static body added after an empty cover build', () => {
  const ship = body(1, 0, 0);
  const state = stateFor([ship], []);
  buildStepSpatialQuery(state);
  assert.deepEqual(ids(q(state, 0, 0, 10)), [1]);

  const rock = body(2, 8, 0);
  state.entities.set(2, rock);
  publish(state, [rock]);
  assert.deepEqual(ids(q(state, 0, 0, 10)), [1, 2], 'the spawned static body must appear in the next build');
});

test('step grid stops returning a static body the next cover revision removed', () => {
  const ship = body(1, 0, 0);
  const rock = body(2, 8, 0);
  const state = stateFor([ship], [rock]);
  buildStepSpatialQuery(state);
  q(state, 0, 0, 10);

  rock.alive = false;
  state.entities.delete(2);
  publish(state, []);
  const out = q(state, 0, 0, 10);
  assert.deepEqual(ids(out), [1], 'the deleted static body must leave the candidate set');
  assert.equal(out.includes(rock), false);
});

test('same-id static replacement never returns the retired object from the rebuilt grid', () => {
  const ship = body(1, 0, 0);
  const rockA = body(2, 8, 0);
  const state = stateFor([ship], [rockA]);
  buildStepSpatialQuery(state);
  assert.equal(q(state, 0, 0, 10).includes(rockA), true);

  rockA.alive = false;
  const rockB = body(2, 8, 0);
  state.entities.set(2, rockB);
  publish(state, [rockB]);
  const out = q(state, 0, 0, 10);
  assert.equal(out.includes(rockB), true);
  assert.equal(out.includes(rockA), false, 'the retired object must never leak through the rebuilt grid');
});

test('an unchanged roster reuses one published build for repeated queries', () => {
  const ship = body(1, 0, 0);
  const rock = body(2, 8, 0);
  const state = stateFor([ship], [rock]);
  buildStepSpatialQuery(state);
  assert.deepEqual(ids(q(state, 0, 0, 10)), [1, 2]);
  assert.deepEqual(ids(q(state, 0, 0, 10)), [1, 2], 'same-step queries read the same published grid');

  let flushed = null;
  flushStepSpatialCounters(state, { recordSpatialQuery(counts) { flushed = { ...counts }; } });
  assert.equal(flushed.builds, 1, 'one build serves the whole step');
  assert.equal(flushed.queries, 2);
});

test('a shrinking query footprint returns only bodies inside the smaller extent', () => {
  const ship = body(1, 0, 0);
  const nearRock = body(2, 8, 0);
  const farRock = body(3, 60, 0);
  const state = stateFor([ship], [nearRock, farRock]);
  buildStepSpatialQuery(state);

  assert.deepEqual(ids(q(state, 0, 0, 70)), [1, 2, 3]);
  const narrow = q(state, 0, 0, 10);
  assert.deepEqual(ids(narrow), [1, 2], 'the narrow query answers only its own extent');
  assert.equal(narrow.includes(farRock), false, 'no broad-phase superset survives into the narrow answer');
});

test('a moved dynamic body leaves immediately, and its static namesake surfaces on rebuild', () => {
  const ship = body(1, 20, 20);
  const moving = body(2, 24, 20);
  const overlappingId = body(2, 28, 20);
  const rock = body(3, 30, 20);
  const state = stateFor([ship, moving], [overlappingId, rock]);
  buildStepSpatialQuery(state);

  const unique = (out) => [...new Set(ids(out))];
  const first = q(state, 20, 20, 10);
  assert.deepEqual(unique(first), [1, 2, 3]);
  assert.equal(first.includes(moving), true, 'the live dynamic object answers for its id');

  moving.pos.x = 200;
  assert.equal(q(state, 20, 20, 10).includes(moving), false,
    'the moved body leaves the answer on live pose alone, before any rebuild');
  publish(state);
  const out = q(state, 20, 20, 10);
  assert.deepEqual(unique(out), [1, 2, 3]);
  assert.equal(out.includes(moving), false);
  assert.equal(out.includes(overlappingId), true, 'the static body behind it answers after the rebuild');
});

test('nearby pilots read the same published step, and cover breaks reach the next build', () => {
  const wall = body('wall', 28, 22), rock = body(44, 14, 20);
  const ship = body('ship', 20, 20), echo = body('echo', 25, 22);
  const state = stateFor([ship, echo], [wall, rock]);
  buildStepSpatialQuery(state);
  const view = q(state, 24, 22, 10);
  assert.equal(view.length, 4);
  assert.ok(view.includes(ship) && view.includes(wall) && view.includes(rock));
  view.pop();
  assert.equal(q(state, 22, 18, 10).length, 4,
    'each query hands back the caller-owned out list; mutating one cannot corrupt the next');

  wall.alive = false;
  state.entities.delete('wall');
  publish(state, [rock]);
  const afterWall = q(state, 24, 22, 10);
  assert.equal(afterWall.includes(wall), false);
  assert.ok(afterWall.includes(ship) && afterWall.includes(rock));

  ship.alive = false;
  state.entities.delete('ship');
  state.entityList = state.entityList.filter((e) => e !== ship);
  publish(state);
  const afterShip = q(state, 24, 22, 10);
  assert.equal(afterShip.includes(ship), false);
  assert.ok(afterShip.includes(echo) && afterShip.includes(rock));
});

test('step grid distinguishes signed, distant, and nonfinite query rectangles', () => {
  const negative = body(1, -2048 * 64 + 20, 20);
  const positive = body(2, 2048 * 64 + 20, 20);
  const distant = body(3, 6144 * 64 + 20, 20);
  const oldRock = body(4, positive.pos.x, 20);
  const distantRock = body(5, distant.pos.x, 20);
  const state = stateFor([negative, positive, distant], [oldRock, distantRock]);
  buildStepSpatialQuery(state);

  for (let i = 0; i < 2; i++) {
    assert.deepEqual(q(state, negative.pos.x, 20, 10), [negative]);
    assert.deepEqual(q(state, positive.pos.x, 20, 10), [positive, oldRock]);
    assert.deepEqual(q(state, distant.pos.x, 20, 10), [distant, distantRock]);
    assert.deepEqual(q(state, 0, 0, NaN), []);
  }

  const newRock = body(4, positive.pos.x, 20);
  oldRock.alive = false;
  state.entities.set(4, newRock);
  publish(state, [newRock, distantRock]);
  assert.ok(q(state, distant.pos.x, 20, 10).includes(distantRock));
  const refreshed = q(state, positive.pos.x, 20, 10);
  assert.equal(refreshed.includes(newRock), true);
  assert.equal(refreshed.includes(oldRock), false, 'the replacement object answers at the same id');
});

test('step grid ordering stays stable across rebuild history', () => {
  const east = body(1, 288, 32);
  const west = body(2, 96, 32);
  const farBodies = Array.from({ length: 32 }, (_, i) => body(i + 3, 2000 + i * 64, 32));
  const state = stateFor([], [east, west]);
  buildStepSpatialQuery(state);
  assert.deepEqual(ids(q(state, 192, 32, 160)), [1, 2]);

  for (const far of farBodies) state.entities.set(far.id, far);
  state.entityList.push(...farBodies);
  publish(state);
  assert.deepEqual(ids(q(state, 192, 32, 160)), [1, 2],
    'distant dynamics joining the build cannot reorder the local answer');

  state.entityList.length = 0;
  publish(state);
  assert.deepEqual(ids(q(state, 192, 32, 160)), [1, 2]);
});

test('numeric ordering spans empty words and survives same-tick duplicate IDs and slot reuse', () => {
  const moving = Array.from({ length: 80 }, (_, i) => body(5000 - 63 * i, 5, 7));
  const fixed = body(moving[26].id, 6, 7);
  const state = stateFor(moving, [fixed]);
  buildStepSpatialQuery(state);
  const out = [];
  const ordered = rows => [...rows].sort((a, b) => a.id - b.id);
  const read = () => q(state, 0, 0, 20, out);
  assert.deepEqual(read(), ordered([...moving, fixed]), 'equal ids preserve moving then fixed order');
  fixed.alive = false;
  assert.deepEqual(read(), ordered(moving), 'the duplicate fallback leaves no occupied slots');
  moving[2].alive = false;
  moving[12].pos.x = 50;
  assert.deepEqual(read(), ordered(moving.filter(e => e.alive && e.pos.x < 20)));
});

test('overlapping queries stay exact per request; no superset leaks between radii', () => {
  const moving = body(1, 24, 20);
  const cargo = body('cargo', 23, 20);
  const staticDuplicate = body(1, 28, 20);
  const staticCargo = body('cargo', 25, 20);
  const rock = body(2, 30, 20);
  const state = stateFor([moving, cargo], [staticDuplicate, staticCargo, rock]);
  buildStepSpatialQuery(state);

  for (const r of [10, 200]) {
    const out = q(state, 20, 20, r);
    assert.ok(out.includes(moving) && out.includes(cargo) && out.includes(rock),
      `radius ${r} must contain the live dynamic objects and the rock`);
  }
  assert.deepEqual(q(state, 54, 20, 10), [],
    'a narrow request far from every body answers empty instead of inheriting the wide superset');
});

test('same-step spawn, teardown, and full reset refresh the published grid', () => {
  const ship = body(1, 20, 20);
  const cargo = body(2, 24, 20);
  const state = stateFor([ship], []);
  buildStepSpatialQuery(state);
  assert.deepEqual(q(state, 20, 20, 8), [ship]);

  state.entities.set(2, cargo);
  state.entityList.push(cargo);
  recordStepSpatialSpawn(state, cargo);
  assert.deepEqual(ids(q(state, 20, 20, 8)), [1, 2], 'a same-step spawn joins the published grid at once');

  cargo.alive = false;
  assert.equal(q(state, 20, 20, 8).includes(cargo), false, 'teardown leaves the answer the same step');

  ship.alive = false;
  state.entityList.length = 0;
  publish(state);
  assert.deepEqual(q(state, 20, 20, 8), [], 'an emptied roster answers empty on the next build');

  ship.alive = true;
  cargo.alive = true;
  state.entityList.push(cargo, ship);
  publish(state);
  assert.deepEqual(q(state, 20, 20, 8), [ship, cargo]);
});

test('sparse field answers keep stable id order across static moves and reinserts', () => {
  const dZ1 = body(12, 32, 96), dZ3 = body(10, 32, 224), dMulti = body(11, 128, 128, 40), dX2 = body(13, 160, 32);
  const s00 = body(20, 32, 32), mover = body(21, 96, 224), pairA = body(22, 150, 150), pairB = body(23, 160, 160), sMulti = body(24, 288, 224, 40);
  const fillers = Array.from({ length: 48 }, (_, i) => body(1000 + i, 8224 + i * 64, 8224));
  const dyn = [dMulti, dZ3, dX2, dZ1, ...fillers];
  const state = stateFor(dyn, [sMulti, pairA, mover, s00, pairB]);
  buildStepSpatialQuery(state);
  assert.deepEqual(ids(q(state, 128, 128, 128)), [10, 11, 12, 13, 20, 21, 22, 23, 24]);

  mover.pos.z = 32;
  pairA.alive = false;
  state.entities.delete(22);
  publish(state, [sMulti, mover, s00, pairB]);
  assert.deepEqual(ids(q(state, 128, 128, 128)), [10, 11, 12, 13, 20, 21, 23, 24]);

  pairA.alive = true;
  state.entities.set(22, pairA);
  publish(state, [pairA, sMulti, mover, s00, pairB]);
  assert.deepEqual(ids(q(state, 128, 128, 128)), [10, 11, 12, 13, 20, 21, 22, 23, 24]);
});

test('step grid with an infinite radius returns every published body', () => {
  const ship = body(1, 0, 0);
  const rock = body(2, 8, 0);
  const farDynamic = body(3, 200_000, -200_000);
  const farStatic = body(4, -200_000, 200_000);
  const fixture = [ship, rock, farDynamic, farStatic];
  const state = stateFor([ship, farDynamic], [rock, farStatic]);
  buildStepSpatialQuery(state);

  const oracle = (x, z, radius) => fixture
    .filter((e) => Math.abs(e.pos.x - x) <= radius + e.radius && Math.abs(e.pos.z - z) <= radius + e.radius)
    .map((e) => e.id)
    .sort((a, b) => a - b);
  for (const [x, z] of [[0, 0], [9999, -9999]]) {
    assert.deepEqual(ids(q(state, x, z, Infinity)), oracle(x, z, Infinity),
      'an infinite radius returns the whole published grid from any finite centre');
  }
  assert.deepEqual(ids(q(state, 0, 0, 10)), oracle(0, 0, 10),
    'a narrow query after the infinite one answers only its own extent');
});
