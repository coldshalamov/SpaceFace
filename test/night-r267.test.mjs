// R267 (EMBER-NIGHT 20261219T000100Z, reopened with R013) — the world
// residency teardown funnel owns normalization exactly once.
//
// Before: _destroyEntitiesAtIndices sorted the caller's array in place,
// then called the core helper unflagged, so the core normalized a second
// time (Set copy + sort, or R013's guess-scan slice). Reverse-walk
// producers (sector strip, despawn-for-sector, despawn-ids) already emit
// strictly descending unique indices; the durable-record strip emits
// ascending. After: the funnel passes strictly-descending-unique input
// through under sortedUniqueDesc with no sort at all, normalizes every
// other shape (ascending, repeated, invalid) once on a copy, never
// mutates the caller's array, and forwards {immediate, reason} plus the
// flag. Swap-pop order, destroyed order, corpse reasons and the single
// entity-index strip are byte-identical to the old path. The fallback
// per-entity walk (stubbed helpers) gets the same deduped order.
//
// Pins below fail on the old code: descending input paid one world sort
// (now zero), repeated+invalid input paid two sorts and was mutated in
// place (now one sort on a copy, input intact), fallback kept duplicates.

import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import { world as worldSystem } from '../src/systems/world.js';

function bootWorld(seed = 26701) {
  const state = createGameState(seed);
  state.mode = 'flight';
  state.meta.seed = seed;
  const bus = createBus();
  const helpers = {};
  const ctx = { state, bus, helpers, registry: null };
  core.init(ctx);
  const player = helpers.spawnEntity({
    type: 'ship', pos: { x: 0, z: 0 }, radius: 4, mass: 12, hull: 100, hullMax: 100, collides: true,
  });
  state.playerId = player.id;
  player.isPlayer = true;
  player.vel = player.vel || { x: 0, z: 0 };
  player.flags = player.flags || { boosting: false, docked: false, invuln: false };
  const world = Object.assign(Object.create(worldSystem), {});
  world.init(ctx);
  const rows = [0, 1, 2, 3, 4].map((i) => helpers.spawnEntity({
    type: 'station', pos: { x: 10 * (i + 1), z: 0 }, radius: 2, data: {},
  }));
  const events = [];
  bus.on('entity:destroyed', (p) => events.push({ id: p.entity ? p.entity.id : p.id, reason: p.reason }));
  return { state, bus, helpers, world, player, rows, events, preIds: state.entityList.map((e) => e.id) };
}

function swapPopRemoveDesc(ids, descIdx) {
  const a = [...ids];
  for (const i of descIdx) {
    const last = a.pop();
    if (i < a.length) a[i] = last;
  }
  return a;
}

// Count sorts whose receiver holds only watched index values (the
// normalization sorts); internal entity-lane sorts never qualify. A
// sighting snapshots the receiver BEFORE the sort runs, so it holds the
// array handed to sort (deduped, insertion order); the forwarded spy
// snapshot / destroyed events below pin the sorted result.
function sortSightingsOn(input, fn) {
  const watched = new Set(input);
  const lengths = new Set([input.length, watched.size]);
  const orig = Array.prototype.sort;
  const sightings = [];
  Array.prototype.sort = function (cmp) {
    if (lengths.has(this.length) && this.every((v) => watched.has(v))) sightings.push([...this]);
    return orig.call(this, cmp);
  };
  try {
    return { result: fn(), sightings };
  } finally {
    Array.prototype.sort = orig;
  }
}

// Spy on the forwarded helper call while delegating to the real core.
function spyForwarding(helpers) {
  const calls = [];
  const real = helpers.removeEntitiesAtIndices;
  helpers.removeEntitiesAtIndices = (idx, opts) => {
    calls.push({ ref: idx, snapshot: [...idx], opts: { ...opts } });
    return real(idx, opts);
  };
  return { calls, restore: () => { helpers.removeEntitiesAtIndices = real; } };
}

const idsAt = (boot, idxs) => idxs.map((i) => boot.preIds[i]);

test('teardown funnel: strictly descending input takes the flagged fast path with zero sorts', (t) => {
  const boot = bootWorld();
  const { state, bus, helpers, world, events } = boot;
  const spy = spyForwarding(helpers);
  const input = [5, 3, 1];
  try {
    const { sightings } = sortSightingsOn(input, () => world._destroyEntitiesAtIndices(input));
  } finally {
    spy.restore();
  }
  bus.flush();
  assert.deepEqual(input, [5, 3, 1], 'caller array is never mutated');
  assert.equal(spy.calls.length, 1, 'exactly one forwarded batch removal');
  assert.deepEqual(spy.calls[0].opts, { immediate: true, reason: 'sector_residency', sortedUniqueDesc: true });
  assert.deepEqual(spy.calls[0].snapshot, [5, 3, 1]);
  assert.deepEqual(
    events,
    idsAt(boot, [5, 3, 1]).map((id) => ({ id, reason: 'sector_residency' })),
    'destroyed receipts flush highest-first with the exact sector_residency reason',
  );
  assert.deepEqual(state.entityList.map((e) => e.id), swapPopRemoveDesc(boot.preIds, [5, 3, 1]));
  for (const i of [5, 3, 1]) assert.equal(state.entities.has(boot.preIds[i]), false);
  const survivorIds = new Set(swapPopRemoveDesc(boot.preIds, [5, 3, 1]));
  assert.deepEqual(
    state.entityIndex.stations.map((e) => e.id),
    boot.preIds.filter((id) => survivorIds.has(id) && id !== boot.player.id),
    'the single index strip leaves exactly the surviving stations, in lane order',
  );
});

test('teardown funnel: repeated and invalid indices normalize once on a copy, input intact', (t) => {
  const boot = bootWorld(26702);
  const { state, bus, helpers, world, events } = boot;
  const spy = spyForwarding(helpers);
  const input = [3, 9999, 1, 3, -1, 2.5, 5];
  const original = [...input];
  let sightings;
  try {
    ({ sightings } = sortSightingsOn(input, () => world._destroyEntitiesAtIndices(input, { reason: 'r267-custom' })));
  } finally {
    spy.restore();
  }
  bus.flush();
  assert.deepEqual(input, original, 'producer never mutates a caller-owned array');
  assert.equal(sightings.length, 1, 'exactly one normalization sort on the live path');
  assert.deepEqual(sightings[0], [3, 9999, 1, -1, 2.5, 5], 'pre-sort receiver: deduped copy in insertion order handed to the single sort (forwarded snapshot below pins the sorted [9999, 5, 3, 2.5, 1, -1])');
  assert.equal(spy.calls.length, 1);
  assert.notEqual(spy.calls[0].ref, input, 'normalized copy is forwarded, not the caller array');
  assert.deepEqual(spy.calls[0].snapshot, [9999, 5, 3, 2.5, 1, -1]);
  assert.deepEqual(spy.calls[0].opts, { immediate: true, reason: 'r267-custom', sortedUniqueDesc: true });
  assert.deepEqual(
    events,
    idsAt(boot, [5, 3, 1]).map((id) => ({ id, reason: 'r267-custom' })),
    'invalid indices are skipped; valid corpses keep descending order and the exact reason',
  );
  assert.deepEqual(state.entityList.map((e) => e.id), swapPopRemoveDesc(boot.preIds, [5, 3, 1]));
});

test('teardown funnel: ascending durable-record shape normalizes once, descending out', (t) => {
  const boot = bootWorld(26703);
  const { state, bus, world, events } = boot;
  const input = [1, 3, 5];
  const { sightings } = sortSightingsOn(input, () => world._destroyEntitiesAtIndices(input));
  bus.flush();
  assert.deepEqual(input, [1, 3, 5], 'ascending caller array keeps its order (no in-place sort)');
  assert.equal(sightings.length, 1, 'one producer normalization, none in the core');
  assert.deepEqual(sightings[0], [1, 3, 5], 'pre-sort receiver: deduped ascending copy handed to the single descending sort (destroyed events below pin the sorted [5, 3, 1])');
  assert.deepEqual(
    events,
    idsAt(boot, [5, 3, 1]).map((id) => ({ id, reason: 'sector_residency' })),
  );
  assert.deepEqual(state.entityList.map((e) => e.id), swapPopRemoveDesc(boot.preIds, [5, 3, 1]));
});

test('teardown funnel: fallback harness walks the same deduped order with the exact reason', (t) => {
  const boot = bootWorld(26704);
  const { helpers, world } = boot;
  const calls = [];
  const realRemoveAt = helpers.removeEntitiesAtIndices;
  const realDestroyOne = world._destroyEntityAtIndex;
  helpers.removeEntitiesAtIndices = undefined;
  world._destroyEntityAtIndex = (i, reason) => calls.push([i, reason]);
  const input = [3, 3, -1, 9999, 1];
  try {
    world._destroyEntitiesAtIndices([], { reason: 'r267-fallback' });
    world._destroyEntitiesAtIndices(null, { reason: 'r267-fallback' });
    assert.deepEqual(calls, [], 'empty input walks nothing');
    world._destroyEntitiesAtIndices(input, { reason: 'r267-fallback' });
  } finally {
    helpers.removeEntitiesAtIndices = realRemoveAt;
    world._destroyEntityAtIndex = realDestroyOne;
  }
  assert.deepEqual(input, [3, 3, -1, 9999, 1], 'fallback normalization never mutates the caller array');
  assert.deepEqual(
    calls,
    [[9999, 'r267-fallback'], [3, 'r267-fallback'], [1, 'r267-fallback'], [-1, 'r267-fallback']],
    'fallback receives each index once, descending, with the exact reason',
  );
});
