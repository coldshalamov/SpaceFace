import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import {
  ensureFarActorTable,
  queryFarActors, queryFarActorsSteps, queryFarActorCorridor,
  catchUpFarRecord, removeFarRecord,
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

// T4 measurement harness: a candidate visit is one row examined by the query
// lane's collector (one pos.x read in pushFarInRadius). Grid reads reuse the
// Map.get counting idiom above. Oracles below read plain snapshot numbers,
// never the instrumented getters, so oracle reads cannot inflate visits.
function countedRow(id, x, z, counter) {
  const cell = { x, z };
  const rec = {
    id, type: 'ship', alive: true, farResident: true,
    pos: { get x() { counter.visits++; return cell.x; }, get z() { return cell.z; } },
    vel: { x: 0, z: 0 }, radius: 8, lastExactT: 0, data: {},
  };
  return { rec, cell };
}

function instrumentGrid(table, counter) {
  const counting = new Map(table.grid);
  const get = Map.prototype.get.bind(counting);
  counting.get = (key) => { counter.reads++; return get(key); };
  table.grid = counting;
}

function appendCountedRow(state, table, counter, id, x, z) {
  const { rec, cell } = countedRow(id, x, z, counter);
  table.rows.push(rec);
  table.byId.set(rec.id, rec);
  table.grid = null;
  ensureFarActorTable(state);
  instrumentGrid(table, counter);
  return { rec, cell };
}

function runSixtyQueries(state, origin, radius, counter) {
  const perTick = [];
  for (let t = 0; t < 60; t++) {
    counter.visits = 0;
    counter.reads = 0;
    const hits = queryFarActors(state, origin, radius, []);
    perTick.push({ visits: counter.visits, reads: counter.reads, ids: hits.map((r) => r.id) });
  }
  return perTick;
}

test('T4 arms A/D/B: empty baseline, next-query wake, one relevant actor over 60 ticks', () => {
  const state = createGameState();
  const table = ensureFarActorTable(state);
  const counter = { visits: 0, reads: 0 };
  instrumentGrid(table, counter);
  const origin = { x: 0, z: 0 };

  // A: empty world — the table is absent, so no lane runs at all.
  const empty = runSixtyQueries(state, origin, 200, counter);
  for (const tick of empty) assert.deepEqual(tick, { visits: 0, reads: 0, ids: [] });

  // D: one candidate lands after the quiet spell and is hit on the very next
  // query, with exactly one visit (sole row, row-scan lane: cell span 4 > 1 row).
  appendCountedRow(state, table, counter, 7777, 150, 0);
  counter.visits = 0;
  counter.reads = 0;
  const wake = queryFarActors(state, origin, 200, []);
  assert.deepEqual(wake.map((r) => r.id), [7777], 'included on the very next query, no delay');
  assert.equal(counter.visits, 1, 'exact visit count on the wake tick');
  assert.equal(counter.reads, 0, 'sole-row row scan never touches the grid');

  // B: the same one relevant actor, steady state over 60 fixed ticks.
  const one = runSixtyQueries(state, origin, 200, counter);
  for (const tick of one) assert.deepEqual(tick, { visits: 1, reads: 0, ids: [7777] });
});

test('T4 arm C: 1,000 unrelated far rows do not scale tight-disc visits', () => {
  const state = createGameState();
  const table = ensureFarActorTable(state);
  const counter = { visits: 0, reads: 0 };
  for (let i = 0; i < 1000; i++) {
    const { rec } = countedRow(1000 + i, 200000 + (i % 100) * FAR_ACTOR_CELL, 200000 + Math.floor(i / 100) * FAR_ACTOR_CELL, counter);
    table.rows.push(rec);
    table.byId.set(rec.id, rec);
  }
  table.grid = null;
  ensureFarActorTable(state);
  instrumentGrid(table, counter);
  const origin = { x: 0, z: 0 };

  // Pure unrelated population: grid lane walks the 2x2 overlapped cells only.
  const pure = runSixtyQueries(state, origin, 200, counter);
  for (const tick of pure) assert.deepEqual(tick, { visits: 0, reads: 4, ids: [] });

  // One relevant row among the same 1,000 unrelated rows: identical visit
  // count to the one-actor arm, proving the indexed lane does not rescan.
  appendCountedRow(state, table, counter, 9999, 100, 0);
  const mixed = runSixtyQueries(state, origin, 200, counter);
  for (const tick of mixed) assert.deepEqual(tick, { visits: 1, reads: 4, ids: [9999] });
});

test('T4 measurement pin: wide disc visits every row (adaptive row-scan lane)', () => {
  // Cell span (41x41) exceeds the row count, so queryGridDisc takes its
  // row-scan branch by design. Pin the per-tick visit count; if the lane
  // choice changes, update this pin deliberately.
  const state = createGameState();
  const table = ensureFarActorTable(state);
  const counter = { visits: 0, reads: 0 };
  for (let i = 0; i < 30; i++) {
    const { rec } = countedRow(1000 + i, (i % 10) * FAR_ACTOR_CELL * 3, Math.floor(i / 10) * FAR_ACTOR_CELL * 3, counter);
    table.rows.push(rec);
    table.byId.set(rec.id, rec);
  }
  table.grid = null;
  ensureFarActorTable(state);
  instrumentGrid(table, counter);
  const perTick = runSixtyQueries(state, { x: 0, z: 0 }, FAR_ACTOR_CELL * 20, counter);
  for (const tick of perTick) {
    assert.equal(tick.visits, 30, 'wide query visits == row count every tick');
    assert.equal(tick.reads, 0, 'row-scan lane never touches the grid');
  }
});

// Brute-force oracle over plain snapshot entries {id, x, z} in table.rows
// order. The grid/corridor lanes order by (cellX, cellZ, row index); the
// wide row-scan lane orders by row index alone. Visits oracle counts rows
// whose cell is overlapped by the disc bounding box.
function oracleIds(snapshot, origin, radius, lane) {
  const r2 = radius * radius;
  return snapshot
    .map((s, index) => ({ ...s, index }))
    .filter((s) => {
      const dx = s.x - origin.x;
      const dz = s.z - origin.z;
      return dx * dx + dz * dz <= r2;
    })
    .sort((a, b) => {
      if (lane === 'rows') return a.index - b.index;
      const ax = Math.floor(a.x / FAR_ACTOR_CELL) - Math.floor(b.x / FAR_ACTOR_CELL);
      if (ax) return ax;
      const az = Math.floor(a.z / FAR_ACTOR_CELL) - Math.floor(b.z / FAR_ACTOR_CELL);
      return az || a.index - b.index;
    })
    .map((s) => s.id);
}

function boxBounds(origin, radius) {
  return {
    minC: Math.floor((origin.x - radius) / FAR_ACTOR_CELL),
    maxC: Math.floor((origin.x + radius) / FAR_ACTOR_CELL),
    minR: Math.floor((origin.z - radius) / FAR_ACTOR_CELL),
    maxR: Math.floor((origin.z + radius) / FAR_ACTOR_CELL),
  };
}

function overlappedVisits(snapshot, origin, radius) {
  const box = boxBounds(origin, radius);
  return snapshot.filter((s) => {
    const cx = Math.floor(s.x / FAR_ACTOR_CELL);
    const cz = Math.floor(s.z / FAR_ACTOR_CELL);
    return cx >= box.minC && cx <= box.maxC && cz >= box.minR && cz <= box.maxR;
  }).length;
}

function rebuildGridCounted(state, table, counter) {
  table.grid = null;
  ensureFarActorTable(state);
  instrumentGrid(table, counter);
}

test('T4 arm E: move across cell boundary, remove, reuse id — oracle agreement in both lanes', () => {
  const state = createGameState();
  const table = ensureFarActorTable(state);
  const counter = { visits: 0, reads: 0 };
  const snapshot = [];
  const cells = new Map();
  const seed = (id, x, z) => {
    const { rec, cell } = countedRow(id, x, z, counter);
    cells.set(id, cell);
    snapshot.push({ id, x, z });
    table.rows.push(rec);
    table.byId.set(rec.id, rec);
  };
  // Tangency and boundary fixtures: 1006/1007/1010 sit exactly on the r=300
  // circle, 1002/1004 sit on cell boundaries, 1009 ties 1000's position.
  seed(1000, 0, 0);
  seed(1001, 399, 0);
  seed(1002, 400, 0);
  seed(1003, 400, 400);
  seed(1004, -400, 0);
  seed(1005, -401, 0);
  seed(1006, 0, 300);
  seed(1007, 300, 0);
  seed(1008, 210, 210);
  seed(1009, 0, 0);
  seed(1010, 180, 240);
  // Padding keeps the tight queries on the grid lane (span 16 <= 40 rows).
  for (let i = 0; i < 29; i++) seed(2000 + i, 100000 + i * FAR_ACTOR_CELL, 100000);
  rebuildGridCounted(state, table, counter);
  const origin = { x: 0, z: 0 };
  const query = (radius) => {
    counter.visits = 0;
    const hits = queryFarActors(state, origin, radius, []);
    return { ids: hits.map((r) => r.id), visits: counter.visits };
  };

  // r=300: boundary rows are visited but excluded by distance; tangency hits stay.
  const at300 = query(300);
  assert.deepEqual(at300.ids, [1000, 1006, 1007, 1008, 1009, 1010]);
  assert.deepEqual(at300.ids, oracleIds(snapshot, origin, 300, 'grid'));
  assert.equal(at300.visits, 8);
  assert.equal(at300.visits, overlappedVisits(snapshot, origin, 300));

  // r=450: cell (1,0) and negative-boundary rows join, in cell order.
  const at450 = query(450);
  assert.deepEqual(at450.ids, [1005, 1004, 1000, 1001, 1006, 1007, 1008, 1009, 1010, 1002]);
  assert.deepEqual(at450.ids, oracleIds(snapshot, origin, 450, 'grid'));
  assert.equal(at450.visits, 11);

  // Move 1001 across the x=400 boundary: cell (0,0) -> (1,0) reorders it
  // after every (0,*) cell while visit count is unchanged. This move uses
  // the seed/rebuild maintenance idiom; the production drift-move path
  // (bucket-append order) is pinned in the next test.
  const moved = cells.get(1001);
  moved.x = 401;
  snapshot.find((s) => s.id === 1001).x = 401;
  rebuildGridCounted(state, table, counter);
  const afterMove = query(450);
  assert.deepEqual(afterMove.ids, [1005, 1004, 1000, 1006, 1007, 1008, 1009, 1010, 1001, 1002]);
  assert.deepEqual(afterMove.ids, oracleIds(snapshot, origin, 450, 'grid'));
  assert.equal(afterMove.visits, 11);
  assert.ok(afterMove.ids.indexOf(1001) > at450.ids.indexOf(1001), 'crossing the boundary moves 1001 later in cell order');

  // Remove 1000 through the production removal path, then reuse its id for a
  // different actor at (0,450) — exactly on the r=450 tangency in cell (0,1).
  const old = table.byId.get(1000);
  removeFarRecord(table, old);
  snapshot.splice(snapshot.findIndex((s) => s.id === 1000), 1);
  assert.equal(old.alive, false);
  assert.equal(table.byId.has(1000), false);
  const afterRemove = query(450);
  assert.deepEqual(afterRemove.ids, oracleIds(snapshot, origin, 450, 'grid'));
  assert.equal(afterRemove.visits, 10);

  const reused = appendCountedRow(state, table, counter, 1000, 0, 450);
  snapshot.push({ id: 1000, x: 0, z: 450 });
  assert.equal(table.byId.get(1000), reused.rec, 'byId now resolves the reused id to the new actor');
  const afterReuse = query(450);
  assert.deepEqual(afterReuse.ids, [1005, 1004, 1006, 1007, 1008, 1009, 1010, 1000, 1001, 1002]);
  assert.deepEqual(afterReuse.ids, oracleIds(snapshot, origin, 450, 'grid'));
  assert.equal(afterReuse.visits, 11);
  assert.deepEqual(
    queryFarActorCorridor(state, 0, 0, 450).map((r) => r.id),
    oracleIds(snapshot, origin, 450, 'corridor'),
    'corridor lane agrees with the same cell-order oracle',
  );

  // Wide disc flips to the row-scan lane: row order, visits == all 40 rows.
  const wide = query(FAR_ACTOR_CELL * 20);
  assert.deepEqual(wide.ids, oracleIds(snapshot, origin, FAR_ACTOR_CELL * 20, 'rows'));
  assert.equal(wide.visits, snapshot.length);
  assert.equal(wide.visits, 40);
});

test('T4 arm E (production move): drift across a cell boundary appends to the destination bucket', () => {
  // finishFarAdvance relocates a crossed row with gridRemove+gridAdd, so
  // within-cell order after a drift-move is destination-bucket append
  // order, not table.rows order. Pin both query lanes to that ordering,
  // modelled here by a bucket sequence assigned in the test.
  const state = createGameState();
  const table = ensureFarActorTable(state);
  let seq = 0;
  const entries = new Map();
  // Plain writable pos: catchUpFarRecord's advance assigns pos.x/z
  // (a no-op pose for a row with no intent beyond its set position).
  const seed = (id, x, z) => {
    const rec = {
      id, type: 'ship', alive: true, farResident: true, pos: { x, z },
      vel: { x: 0, z: 0 }, radius: 8, lastExactT: 0, data: {},
    };
    entries.set(id, { rec, x, z, seq: seq++ });
    table.rows.push(rec);
    table.byId.set(rec.id, rec);
    return entries.get(id);
  };
  const a = seed(1000, 399, 0); // cell (0,0), earlier row
  seed(1001, 401, 0); // cell (1,0)
  for (let i = 0; i < 29; i++) seed(2000 + i, 100000 + i * FAR_ACTOR_CELL, 100000);
  table.grid = null;
  ensureFarActorTable(state);
  const origin = { x: 0, z: 0 };
  const bucketOracle = () => [...entries.values()]
    .filter((e) => e.x * e.x + e.z * e.z <= 450 * 450)
    .sort((p, q) => (Math.floor(p.x / FAR_ACTOR_CELL) - Math.floor(q.x / FAR_ACTOR_CELL))
      || (Math.floor(p.z / FAR_ACTOR_CELL) - Math.floor(q.z / FAR_ACTOR_CELL))
      || (p.seq - q.seq))
    .map((e) => e.rec.id);

  assert.deepEqual(queryFarActors(state, origin, 450, []).map((r) => r.id), [1000, 1001]);

  a.rec.pos.x = 402;
  a.x = 402;
  a.seq = seq++; // gridAdd appends it behind 1001 in cell (1,0)
  catchUpFarRecord(a.rec, 10, table);
  assert.equal(a.rec.pos.x, 402);

  const hits = queryFarActors(state, origin, 450, []);
  assert.deepEqual(hits.map((r) => r.id), [1001, 1000], 'moved row lands last in its new cell');
  assert.deepEqual(hits.map((r) => r.id), bucketOracle());
  assert.deepEqual(
    queryFarActorCorridor(state, 0, 0, 450).map((r) => r.id),
    [1001, 1000],
    'corridor lane shares bucket order',
  );
});
