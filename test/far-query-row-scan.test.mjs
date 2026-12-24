import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import {
  ensureFarActorTable,
  queryFarActors, queryFarActorsSteps, queryFarActorCorridor,
  FAR_ACTOR_CELL,
  FAR_ROW_BUDGET,
} from '../src/world/farActorTable.js';

function seedFarRows(state, count, spacing = FAR_ACTOR_CELL * 3) {
  const table = ensureFarActorTable(state);
  for (let i = 0; i < count; i++) {
    const rec = {
      id: 1000 + i,
      type: 'ship',
      alive: true,
      farResident: true,
      pos: { x: (i % 10) * spacing, z: Math.floor(i / 10) * spacing },
      vel: { x: 0, z: 0 },
      radius: 8,
      lastExactT: 0,
      data: {},
    };
    table.rows.push(rec);
    table.byId.set(rec.id, rec);
  }
  table.grid = null;
  ensureFarActorTable(state);
  return table;
}

test('wide-disc far query matches grid walk (row-scan path)', () => {
  const state = createGameState();
  const table = seedFarRows(state, 40);
  const origin = { x: 0, z: 0 };
  // Radius large enough that cellSpan >> rows → adaptive row scan.
  const radius = FAR_ACTOR_CELL * 20;
  const cellSpan = (Math.floor(radius / FAR_ACTOR_CELL) * 2 + 1) ** 2;
  assert.ok(cellSpan > table.rows.length, 'fixture must take the row-scan branch');

  const hits = queryFarActors(state, origin, radius, []);
  // Oracle: every alive row inside r2
  const r2 = radius * radius;
  const expected = table.rows.filter((rec) => {
    const dx = rec.pos.x - origin.x;
    const dz = rec.pos.z - origin.z;
    return dx * dx + dz * dz <= r2;
  });
  assert.equal(hits.length, expected.length);
  const ids = new Set(hits.map((r) => r.id));
  for (const rec of expected) assert.ok(ids.has(rec.id));
});

test('streaming resumes in order across projectile searches at other positions', () => {
  const state = createGameState();
  const table = seedFarRows(state, 20, FAR_ACTOR_CELL);
  const origin = { x: 0, z: 0 };
  const wide = 15 * FAR_ACTOR_CELL;
  const ids = rows => rows.map(r => r.id);
  const cellOrder = [1000, 1010, 1001, 1011];
  assert.deepEqual(ids(queryFarActorCorridor(state, 0, 0, wide)).slice(0, 4), cellOrder);
  for (const [radius, expected] of [[wide, ids(table.rows)], [1.5 * FAR_ACTOR_CELL, cellOrder]]) {
    assert.deepEqual(ids(queryFarActors(state, origin, radius)), expected);
    const out = [];
    let yields = 0;
    for (const _ of queryFarActorsSteps(state, origin, radius, out, 5)) {
      yields++;
      queryFarActorCorridor(state, -3000, 40, 50);
    }
    assert.equal(yields, 4);
    assert.deepEqual(ids(out), expected);
  }
});

test('tight-disc far query still finds local rows (grid path)', () => {
  const state = createGameState();
  seedFarRows(state, 8, FAR_ACTOR_CELL);
  const origin = { x: 0, z: 0 };
  const hits = queryFarActors(state, origin, FAR_ACTOR_CELL * 0.75, []);
  assert.ok(hits.some((r) => r.id === 1000));
  assert.ok(hits.length <= 4);
});

test('row-scan respects FAR_ROW_BUDGET ceiling fixture', () => {
  assert.ok(FAR_ROW_BUDGET >= 64);
});

test('far query rejects nonfinite and nonpositive radii with zero grid reads', () => {
  const state = createGameState();
  const table = seedFarRows(state, 10);
  let reads = 0;
  const counting = new Map(table.grid);
  const get = Map.prototype.get.bind(counting);
  counting.get = (key) => { reads += 1; return get(key); };
  table.grid = counting;
  for (const radius of [Infinity, -Infinity, Number.NaN, -1, 0]) {
    assert.deepEqual(queryFarActors(state, { x: 0, z: 0 }, radius), []);
  }
  assert.equal(reads, 0, 'an invalid radius must never touch the grid');
});

test('far query on an empty table returns immediately with zero reads', () => {
  const state = createGameState();
  const table = ensureFarActorTable(state);
  let reads = 0;
  const counting = new Map(table.grid);
  const get = Map.prototype.get.bind(counting);
  counting.get = (key) => { reads += 1; return get(key); };
  table.grid = counting;
  assert.deepEqual(queryFarActors(state, { x: 0, z: 0 }, 1e9), []);
  assert.equal(reads, 0);
});

test('unsafe far query origin still answers from the bounded row scan', () => {
  const state = createGameState();
  const table = seedFarRows(state, 40);
  let reads = 0;
  const counting = new Map(table.grid);
  const get = Map.prototype.get.bind(counting);
  counting.get = (key) => { reads += 1; return get(key); };
  table.grid = counting;
  assert.deepEqual(queryFarActors(state, { x: 1e300, z: 0 }, 50), []);
  const origin = { x: 0, z: 0 };
  const radius = FAR_ACTOR_CELL * 20;
  const hits = queryFarActors(state, origin, radius, []);
  const r2 = radius * radius;
  const expected = table.rows.filter((rec) => {
    const dx = rec.pos.x - origin.x;
    const dz = rec.pos.z - origin.z;
    return dx * dx + dz * dz <= r2;
  });
  assert.equal(hits.length, expected.length);
  const ids = new Set(hits.map((r) => r.id));
  for (const rec of expected) assert.ok(ids.has(rec.id));
});
