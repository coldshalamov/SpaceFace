import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import {
  demoteOpticAsteroidsToField,
  promoteAsteroidFieldRock,
} from '../src/world/asteroidField.js';

const OPTIC = 'night_x36_cell';

function bootWorld(seed) {
  const state = createGameState(seed);
  // Install the counter before core spawns anything. Replacing the list later
  // would discard the position column under test.
  const list = state.entityList;
  let reads = 0;
  state.entityList = new Proxy(list, {
    get(target, key, receiver) {
      if (key === 'readCount') return reads;
      if (typeof key === 'string' && /^(0|[1-9]\d*)$/.test(key)) reads++;
      return Reflect.get(target, key, receiver);
    },
  });
  state.mode = 'flight';
  state.meta.seed = seed;
  const bus = createBus();
  const helpers = {};
  const ctx = { state, bus, helpers, registry: null };
  core.init(ctx);
  const player = helpers.spawnEntity({
    type: 'ship', pos: { x: 0, z: 0 }, radius: 8, mass: 12,
    hull: 100, hullMax: 100, collides: true,
  });
  state.playerId = player.id;
  player.isPlayer = true;
  player.vel = player.vel || { x: 0, z: 0 };
  return { state, bus, helpers, player };
}

function spawnOptic(helpers, x, marker) {
  const e = helpers.spawnEntity({
    type: 'asteroid', pos: { x, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    radius: 8, mass: 400, hull: 50, hullMax: 50,
    data: { opticStructureId: OPTIC, opticMaterial: 'sf_ice', marker },
  });
  assert.equal(e.data && e.data.opticStructureId, OPTIC, 'rig: optic data retained');
  return e;
}

function spawnFiller(helpers, i) {
  return helpers.spawnEntity({
    type: 'station', pos: { x: 10000 + i * 37, z: 5000 }, radius: 2, data: {},
  });
}

function plainOptic(id, x, marker) {
  return {
    id, type: 'asteroid', alive: true,
    pos: { x, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    radius: 8, mass: 400, hull: 50, hullMax: 50,
    data: { opticStructureId: OPTIC, opticMaterial: 'sf_ice', marker },
  };
}

function swapPop(ids, descIdx) {
  const a = [...ids];
  for (const i of descIdx) {
    const last = a.pop();
    if (i < a.length) a[i] = last;
  }
  return a;
}

function indexMapOf(list) {
  const m = new Map();
  list.forEach((e, i) => { if (!m.has(e)) m.set(e, i); });
  return m;
}

// Snapshot reads before the real core helper changes the list.
function instrument(state, helpers, { onRemoveAt } = {}) {
  const target = state.entityList;
  const startReads = target.readCount;
  let indexOfCalls = 0;
  target.indexOf = function (...args) {
    indexOfCalls++;
    return Array.prototype.indexOf.apply(this, args);
  };
  const removeAtCalls = [];
  const removeCalls = [];
  const seq = [];
  const realRemoveAt = helpers.removeEntitiesAtIndices;
  const realRemove = helpers.removeEntity;
  helpers.removeEntitiesAtIndices = (indices, opts) => {
    removeAtCalls.push({
      snapshot: [...indices], opts: { ...opts }, reads: target.readCount - startReads, indexOfCalls,
    });
    seq.push('batch');
    if (onRemoveAt) onRemoveAt();
    return realRemoveAt(indices, opts);
  };
  helpers.removeEntity = (id, opts) => {
    removeCalls.push({ id, opts: opts ? { ...opts } : undefined });
    seq.push(`remove:${id}`);
    return realRemove(id, opts);
  };
  return {
    removeAtCalls,
    removeCalls,
    seq,
    indexOfCallsNow: () => indexOfCalls,
    restore() {
      helpers.removeEntitiesAtIndices = realRemoveAt;
      helpers.removeEntity = realRemove;
      delete target.indexOf;
    },
  };
}

function fieldRows(state) {
  return state.world.asteroidField.rocks;
}

test('multi-body demotion uses core positions and preserves rows, lock and next promotion', () => {
  const { state, helpers } = bootWorld(3601);
  spawnFiller(helpers, 0);
  const A = spawnOptic(helpers, 100, 'a');
  spawnFiller(helpers, 1);
  spawnFiller(helpers, 2);
  const B = spawnOptic(helpers, 200, 'b');
  spawnFiller(helpers, 3);
  const C = spawnOptic(helpers, 300, 'c');
  spawnFiller(helpers, 4);
  spawnFiller(helpers, 5);

  const preList = [...state.entityList];
  const preIds = preList.map((e) => e.id);
  const idx = indexMapOf(preList);
  const staged = [A, B, C];
  const expIndices = staged.map((e) => idx.get(e));
  state.player.targetId = B.id;

  const inst = instrument(state, helpers);
  let rows;
  try {
    rows = demoteOpticAsteroidsToField(state, staged, helpers, 'optic-exit');
  } finally {
    inst.restore();
  }

  assert.equal(inst.removeAtCalls.length, 1);
  assert.deepEqual(
    inst.removeAtCalls[0].snapshot, expIndices,
    'producer emits original-list indices in caller order (core sorts descending)',
  );
  assert.deepEqual(inst.removeAtCalls[0].opts, { immediate: true, reason: 'optic-exit' });
  assert.equal(inst.removeAtCalls[0].reads, staged.length, 'one identity check per body, no world walk');
  assert.equal(inst.removeAtCalls[0].indexOfCalls, 0, 'multi-body path never calls indexOf');
  assert.deepEqual(inst.removeCalls, []);
  assert.deepEqual(inst.seq, ['batch']);
  for (const e of staged) {
    assert.equal(e.alive, false);
    assert.equal(state.entities.has(e.id), false);
  }
  assert.deepEqual(
    state.entityList.map((e) => e.id),
    swapPop(preIds, [...new Set(expIndices)].sort((a, b) => b - a)),
    'swap-pop survivors identical to the prior producer',
  );
  assert.deepEqual(rows.map((r) => r.id), [A.id, B.id, C.id]);
  assert.deepEqual(fieldRows(state).map((r) => r.id), [A.id, B.id, C.id], 'field record order = caller order');
  assert.deepEqual(rows.map((r) => r.pos.x), [100, 200, 300]);
  assert.deepEqual(rows.map((r) => r.data.marker), ['a', 'b', 'c']);
  assert.ok(rows.every((r) => r.data.opticShelveReason === 'optic-exit'));
  assert.equal(state.player.targetId, B.id, 'shelved lock re-arms on its row');

  for (const [row, x] of [[rows[0], 100], [rows[1], 200], [rows[2], 300]]) {
    const live = promoteAsteroidFieldRock(state, row.id, helpers, 'x36-next');
    assert.ok(live);
    assert.equal(live.id, row.id);
    assert.equal(live.type, 'asteroid');
    assert.deepEqual({ x: live.pos.x, z: live.pos.z }, { x, z: 0 });
    assert.equal(state.entities.get(row.id), live);
  }
  assert.equal(fieldRows(state).length, 0);
});

test('single live body uses its slot and a missing body falls back to identity', () => {
  {
    const { state, helpers } = bootWorld(3602);
    spawnFiller(helpers, 0);
    spawnFiller(helpers, 1);
    const A = spawnOptic(helpers, 100, 'a');
    spawnFiller(helpers, 2);
    const preList = [...state.entityList];
    const idx = indexMapOf(preList).get(A);
    const inst = instrument(state, helpers);
    let rows;
    try {
      rows = demoteOpticAsteroidsToField(state, [A], helpers, 'optic-shelve');
    } finally {
      inst.restore();
    }
    assert.equal(inst.removeAtCalls.length, 1);
    assert.deepEqual(inst.removeAtCalls[0].snapshot, [idx]);
    assert.equal(inst.removeAtCalls[0].indexOfCalls, 0);
    assert.equal(inst.removeAtCalls[0].reads, 1, 'check one occupant');
    assert.deepEqual(inst.removeCalls, []);
    assert.deepEqual(rows.map((r) => r.id), [A.id]);
  }
  {
    const { state, helpers } = bootWorld(3603);
    spawnFiller(helpers, 0);
    spawnFiller(helpers, 1);
    spawnFiller(helpers, 2);
    const M = plainOptic(930011, 500, 'm');
    const inst = instrument(state, helpers);
    let rows;
    try {
      rows = demoteOpticAsteroidsToField(state, [M], helpers, 'optic-shelve');
    } finally {
      inst.restore();
    }
    assert.equal(inst.removeAtCalls.length, 0, 'no indices -> batch helper not called (prior behavior)');
    assert.deepEqual(inst.removeCalls, [
      { id: M.id, opts: { immediate: true, reason: 'optic-shelve' } },
    ]);
    assert.equal(inst.indexOfCallsNow(), 1);
    assert.deepEqual(rows.map((r) => r.id), [M.id]);
  }
});

test('mixed live/stale/missing with filter skips keeps order, leftovers and rows', () => {
  const { state, helpers } = bootWorld(3610);
  const A = spawnOptic(helpers, 100, 'a');
  spawnFiller(helpers, 0);
  const B = spawnOptic(helpers, 200, 'b');
  const S = spawnOptic(helpers, 400, 's');
  spawnFiller(helpers, 1);
  // Stale: body already removed before the demote call (prior producer still
  // snapshots it and routes it to the by-id leftover removal).
  assert.equal(helpers.removeEntity(S.id, { immediate: true }), true);
  const M = plainOptic(930021, 500, 'm');
  const shipPlain = { id: 930022, type: 'ship', pos: { x: 0, z: 0 }, data: { opticStructureId: OPTIC } };
  const orePlain = { id: 930023, type: 'asteroid', pos: { x: 0, z: 0 }, data: { opticMaterial: 'metal' } };

  const preList = [...state.entityList];
  const preIds = preList.map((e) => e.id);
  const idx = indexMapOf(preList);
  assert.equal(idx.has(S), false, 'rig: stale body is off the list');
  const expIndices = [idx.get(A), idx.get(B)];
  state.player.targetId = B.id;

  const inst = instrument(state, helpers);
  let rows;
  try {
    rows = demoteOpticAsteroidsToField(state, [A, null, shipPlain, orePlain, S, M, B], helpers, 'x36-mixed');
  } finally {
    inst.restore();
  }

  assert.equal(inst.removeAtCalls.length, 1);
  assert.deepEqual(inst.removeAtCalls[0].snapshot, expIndices);
  assert.deepEqual(inst.removeAtCalls[0].opts, { immediate: true, reason: 'x36-mixed' });
  assert.equal(inst.removeAtCalls[0].indexOfCalls, 2, 'only stale and missing bodies use the fallback');
  assert.deepEqual(
    inst.seq, ['batch', `remove:${S.id}`, `remove:${M.id}`],
    'leftovers follow the batch in staged order (prior behavior)',
  );
  assert.deepEqual(inst.removeCalls.map((c) => c.id), [S.id, M.id]);
  assert.equal(state.entities.has(A.id), false);
  assert.equal(state.entities.has(B.id), false);
  assert.deepEqual(
    state.entityList.map((e) => e.id),
    swapPop(preIds, [...expIndices].sort((a, b) => b - a)),
  );
  assert.deepEqual(rows.map((r) => r.id), [A.id, S.id, M.id, B.id], 'rows in filtered caller order');
  assert.deepEqual(fieldRows(state).map((r) => r.id), [A.id, S.id, M.id, B.id]);
  assert.deepEqual(rows.map((r) => r.pos.x), [100, 400, 500, 200]);
  assert.equal(state.player.targetId, B.id);

  for (const [row, id, x] of [[rows[0], A.id, 100], [rows[1], S.id, 400], [rows[2], M.id, 500], [rows[3], B.id, 200]]) {
    const live = promoteAsteroidFieldRock(state, row.id, helpers, 'x36-next');
    assert.ok(live, `next promotion for row ${id}`);
    assert.equal(live.id, id);
    assert.equal(live.pos.x, x);
  }
});

test('repeated members preserve prior per-occurrence emission (live and missing)', () => {
  {
    const { state, helpers } = bootWorld(3620);
    const A = spawnOptic(helpers, 100, 'a');
    spawnFiller(helpers, 0);
    const B = spawnOptic(helpers, 200, 'b');
    spawnFiller(helpers, 1);
    const preList = [...state.entityList];
    const idx = indexMapOf(preList);
    const inst = instrument(state, helpers);
    let rows;
    try {
      rows = demoteOpticAsteroidsToField(state, [A, B, A], helpers, 'x36-repeat');
    } finally {
      inst.restore();
    }
    assert.equal(inst.removeAtCalls.length, 1);
    assert.deepEqual(
      inst.removeAtCalls[0].snapshot, [idx.get(A), idx.get(B), idx.get(A)],
      'duplicate index emitted per occurrence; the core dedupes it',
    );
    assert.equal(inst.removeAtCalls[0].indexOfCalls, 0);
    assert.equal(inst.removeAtCalls[0].reads, 3);
    assert.deepEqual(inst.removeCalls, []);
    assert.equal(state.entities.has(A.id), false);
    assert.equal(state.entities.has(B.id), false);
    assert.equal(rows.length, 3, 'one field row per staged occurrence (prior behavior)');
    assert.equal(new Set(rows).size, 3);
    assert.deepEqual(rows.map((r) => r.data.marker), ['a', 'b', 'a']);
    assert.deepEqual(rows.map((r) => r.pos.x), [100, 200, 100]);
    assert.equal(rows[0].id, A.id);
    assert.equal(rows[1].id, B.id);
    assert.notEqual(rows[2].id, A.id);
    assert.notEqual(rows[2].id, B.id);
    assert.deepEqual(fieldRows(state).map((r) => r.id), rows.map((r) => r.id));
    const live = promoteAsteroidFieldRock(state, rows[0].id, helpers, 'x36-next');
    assert.ok(live);
    assert.equal(live.pos.x, 100);
  }
  {
    const { state, helpers } = bootWorld(3621);
    spawnFiller(helpers, 0);
    spawnFiller(helpers, 1);
    spawnFiller(helpers, 2);
    const M = plainOptic(930031, 600, 'm');
    const inst = instrument(state, helpers);
    let rows;
    try {
      rows = demoteOpticAsteroidsToField(state, [M, M], helpers, 'x36-repeat');
    } finally {
      inst.restore();
    }
    assert.equal(inst.removeAtCalls.length, 0);
    assert.deepEqual(
      inst.removeCalls.map((c) => c.id), [M.id, M.id],
      'duplicate leftover removed per occurrence (prior behavior)',
    );
    assert.equal(inst.indexOfCallsNow(), 2, 'both missing references use the identity fallback');
    assert.equal(rows.length, 2);
    assert.equal(rows[0].id, M.id);
    assert.notEqual(rows[1].id, M.id);
    assert.deepEqual(rows.map((r) => r.pos.x), [600, 600]);
  }
});

test('equal ids with different objects resolve by identity, not id', () => {
  for (const twinFirst of [true, false]) {
    const { state, helpers } = bootWorld(twinFirst ? 3630 : 3631);
    spawnFiller(helpers, 0);
    const A = spawnOptic(helpers, 100, 'a');
    spawnFiller(helpers, 1);
    const B = spawnOptic(helpers, 200, 'b');
    spawnFiller(helpers, 2);
    // Impostor: same id as the live body A, different object, never spawned.
    const twin = plainOptic(A.id, 555, 'twin');
    assert.notEqual(twin, A);
    assert.equal(twin.id, A.id);

    const preList = [...state.entityList];
    const idx = indexMapOf(preList);
    const staged = twinFirst ? [twin, A, B] : [A, B, twin];
    const inst = instrument(state, helpers);
    let rows;
    try {
      rows = demoteOpticAsteroidsToField(state, staged, helpers, 'x36-twin');
    } finally {
      inst.restore();
    }

    assert.deepEqual(
      inst.removeAtCalls[0].snapshot, [idx.get(A), idx.get(B)],
      'twin never resolves to A slot (id-keyed resolution would emit a duplicate index)',
    );
    assert.deepEqual(
      inst.seq, ['batch', `remove:${A.id}`],
      'same-id twin falls to the by-id leftover exactly once, after the batch',
    );
    assert.equal(state.entities.has(A.id), false);
    assert.equal(state.entities.has(B.id), false);
    assert.equal(rows.length, 3);
    assert.equal(new Set(rows.map((r) => r.id)).size, 3, 'each row ends with a distinct id');
    if (twinFirst) {
      assert.deepEqual(rows.map((r) => r.data.marker), ['twin', 'a', 'b']);
      assert.deepEqual(rows.map((r) => r.pos.x), [555, 100, 200]);
      assert.equal(rows[0].id, A.id, 'first staged row claims the id freed by the batch');
    } else {
      assert.deepEqual(rows.map((r) => r.data.marker), ['a', 'b', 'twin']);
      assert.deepEqual(rows.map((r) => r.pos.x), [100, 200, 555]);
      assert.equal(rows[0].id, A.id);
      assert.equal(rows[1].id, B.id);
    }
    assert.deepEqual(fieldRows(state).map((r) => r.id), rows.map((r) => r.id));
  }
});

test('callback mutation during removal sees precomputed original-list indices (append case)', () => {
  const { state, helpers } = bootWorld(3640);
  const A = spawnOptic(helpers, 100, 'a');
  spawnFiller(helpers, 0);
  const B = spawnOptic(helpers, 200, 'b');
  spawnFiller(helpers, 1);
  const preList = [...state.entityList];
  const preIds = preList.map((e) => e.id);
  const idx = indexMapOf(preList);

  // The batch helper is the first callback-capable call in the path; simulate
  // a listener that appends a body when it runs. Prior producer semantics:
  // indices were fixed against the original list before that call, and the
  // descending swap-pop then applies to the mutated list.
  let appended = null;
  const inst = instrument(state, helpers, {
    onRemoveAt: () => { appended = spawnFiller(helpers, 99); },
  });
  let rows;
  try {
    rows = demoteOpticAsteroidsToField(state, [A, B], helpers, 'x36-callback');
  } finally {
    inst.restore();
  }

  assert.ok(appended, 'mutation hook actually ran (pin is not vacuous)');
  assert.equal(inst.removeAtCalls.length, 1);
  assert.deepEqual(
    inst.removeAtCalls[0].snapshot, [idx.get(A), idx.get(B)],
    'indices fixed against the original list before any helper/callback',
  );
  assert.equal(inst.removeAtCalls[0].reads, 2);
  assert.equal(inst.removeAtCalls[0].indexOfCalls, 0);
  assert.equal(state.entities.has(A.id), false);
  assert.equal(state.entities.has(B.id), false);
  assert.equal(state.entities.get(appended.id), appended, 'appended body survives');
  assert.ok(state.entityList.includes(appended));
  const desc = [idx.get(A), idx.get(B)].sort((a, b) => b - a);
  assert.deepEqual(
    state.entityList.map((e) => e.id),
    swapPop([...preIds, appended.id], desc),
    'descending swap-pop over the mutated list, exactly as the prior producer',
  );
  assert.deepEqual(rows.map((r) => r.id), [A.id, B.id]);
});

test('without the batch helper the per-id fallback is unchanged', () => {
  const { state, helpers } = bootWorld(3650);
  const A = spawnOptic(helpers, 100, 'a');
  spawnFiller(helpers, 0);
  const B = spawnOptic(helpers, 200, 'b');
  const realRemoveAt = helpers.removeEntitiesAtIndices;
  const realRemove = helpers.removeEntity;
  const calls = [];
  helpers.removeEntitiesAtIndices = undefined;
  helpers.removeEntity = (id, opts) => {
    calls.push({ id, opts: { ...opts } });
    return realRemove(id, opts);
  };
  let rows;
  try {
    rows = demoteOpticAsteroidsToField(state, [A, B], helpers, 'x36-fallback');
  } finally {
    helpers.removeEntitiesAtIndices = realRemoveAt;
    helpers.removeEntity = realRemove;
  }
  assert.deepEqual(calls, [
    { id: A.id, opts: { immediate: true, reason: 'x36-fallback' } },
    { id: B.id, opts: { immediate: true, reason: 'x36-fallback' } },
  ]);
  assert.deepEqual(rows.map((r) => r.id), [A.id, B.id]);
  assert.equal(state.entities.has(A.id), false);
  assert.equal(state.entities.has(B.id), false);
});
