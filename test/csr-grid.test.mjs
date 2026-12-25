import assert from 'node:assert/strict';
import test from 'node:test';
import { core } from '../src/core/coreSystem.js';
import { createCsrGrid } from '../src/core/csrGrid.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { mulberry32 } from '../src/core/rng.js';
import { addRestoredSleepRow, buildRestoredSleepGrid, buildStepSpatialQuery,
  createNearestEntityQueryService, createRestoredSleepGrid, queryNearbyEntities,
  queryRestoredSleepGrid, queryStepColliders, queryStepRadius, queryStepCandidates,
  STEP_MASK, flushStepSpatialCounters, syncStepSpatialQuery } from '../src/core/spatialQuery.js';
import { queryProxySweepCandidates } from '../src/core/collisionProxySweep.js';
import { setEntityType } from '../src/core/entityQuery.js';
import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { flyProjectiles } from '../src/core/projectileFlight.js';
import { dropDressingRow, insertDressingRow } from '../src/world/dressingTable.js';
import { planFoundryHall } from '../src/data/foundryHall.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { rookPadPosition } from '../src/characters/rookRules.js';
import { rookReceivingBeamClear } from '../src/systems/rookReceivingBrake.js';
import { APERTURE_PLUG } from '../src/data/environmentalMachinery.js';
import { environmentalMachinery } from '../src/systems/environmentalMachinery.js';

test('shared sweep ranges survive overlap and miss but never a new grid build', () => {
  const grid = createCsrGrid({ cellSize: 10 });
  const out = new Int32Array(10);
  const range = x => {
    const count = grid.queryRanges(x, 0, x + 4, 5, out, true);
    return [...out.subarray(0, count)];
  };
  for (const far of [30, 90000]) {
    grid.build([1, 2, far], [1, 2, 3], 3);
    assert.deepEqual(range(0), [0, 2]);
    assert.deepEqual(range(1), [0, 2]);
    assert.deepEqual(range(-20), []);
    assert.deepEqual(range(2), [0, 2]);
    grid.build([1, 11, far], [1, 2, 3], 3);
    assert.deepEqual(range(2), [0, 1]);
    assert.deepEqual(range(10), [1, 2]);
  }
});

test('CSR radius queries match a seeded brute-force scan', () => {
  const rng = mulberry32(1365);
  const count = 256;
  const xs = new Float32Array(count);
  const zs = new Float32Array(count);
  const out = new Int32Array(count);
  const grid = createCsrGrid({ capacity: 8 });
  const coordinate = () => (rng() - 0.5) * 2400;

  for (let fixture = 0; fixture < 4; fixture++) {
    for (let row = 0; row < count; row++) {
      xs[row] = coordinate();
      zs[row] = coordinate();
    }
    grid.build(xs, zs, count);

    for (let query = 0; query < 32; query++) {
      const x = coordinate();
      const z = coordinate();
      const radius = rng() * 640;
      const expected = [];
      for (let row = 0; row < count; row++) {
        if ((xs[row] - x) ** 2 + (zs[row] - z) ** 2 <= radius ** 2) expected.push(row);
      }
      const found = grid.queryRadius(x, z, radius, out);
      assert.deepEqual(out.slice(0, found).sort(), Int32Array.from(expected), `fixture ${fixture}, query ${query}`);
    }
  }
});

test('CSR rebuild restores reused rows after they leave the grid', () => {
  const xs = Float32Array.of(-160, 1e9, 160);
  const zs = Float32Array.of(0, 0, 0);
  const out = new Int32Array(xs.length);
  const grid = createCsrGrid();
  grid.build(xs, zs, xs.length);
  assert.equal(grid.queryRadius(0, 0, 0, out), 0);

  xs[1] = 0;
  grid.build(xs, zs, xs.length);
  const found = grid.queryRadius(0, 0, 160, out);
  assert.deepEqual(out.slice(0, found), Int32Array.of(0, 1, 2));
});

test('CSR segment visits a briefly crossed cell in both directions', () => {
  const grid = createCsrGrid();
  const out = new Int32Array(4);
  grid.build(Float32Array.of(150, 170, 190, 150), Float32Array.of(130, 150, 170, 170), out.length);

  const forward = grid.walkSegment(150, 130, 190, 170, out);
  assert.deepEqual(out.slice(0, forward), Int32Array.of(0, 1, 2));
  const backward = grid.walkSegment(190, 170, 150, 130, out);
  assert.deepEqual(out.slice(0, backward), Int32Array.of(2, 1, 0));
  const across = grid.walkSegment(-1e9, 150, 1e9, 150, out);
  assert.deepEqual(out.slice(0, across), Int32Array.of(0, 1));
});

test('CSR queryRadius with an infinite radius returns every built row', () => {
  const grid = createCsrGrid({ cellSize: 64 });
  const xs = Float32Array.of(0, 128, -4096, 1_000_000);
  const zs = Float32Array.of(0, -128, 4096, -1_000_000);
  const out = new Int32Array(xs.length);
  grid.build(xs, zs, xs.length);
  assert.equal(grid.queryRadius(0, 0, Infinity, out), xs.length);
  assert.deepEqual([...out].sort((a, b) => a - b), [0, 1, 2, 3]);
  assert.equal(grid.queryRadius(9999, -9999, Infinity, out), xs.length,
    'a finite centre with an infinite radius still clamps to the full grid');
});

test('unbuilt or empty restored sleep grid answers empty', () => {
  const index = createRestoredSleepGrid();
  addRestoredSleepRow(index, 7, 0, 0, 16);
  addRestoredSleepRow(index, 9, 500, 0, 16);
  const out = [999];
  assert.deepEqual(queryRestoredSleepGrid(index, 0, 0, 48, out), [],
    'rows added but not built are not candidates, matching the old empty hash');
  assert.equal(out.length, 0, 'a miss clears the caller buffer');

  buildRestoredSleepGrid(index);
  assert.deepEqual([...queryRestoredSleepGrid(index, 0, 0, 48, [])].sort((a, b) => a - b), [7]);

  const empty = createRestoredSleepGrid();
  buildRestoredSleepGrid(empty);
  assert.deepEqual(queryRestoredSleepGrid(empty, 0, 0, Infinity, []), []);
});

test('restored sleep grid includes centres at the exact touching distance and pad edge', () => {
  const moverRadius = 48;
  // Row values are table rows; positions/radii are the fixture the oracle scans.
  // The sleeper radius below is the grid maximum (16), so a centre exactly
  // mover+sleeper away is touching: the inclusive centre test must admit it.
  const fixture = [
    { row: 11, x: 0, z: 0, radius: 16 },
    { row: 22, x: 64, z: 0, radius: 16 },
    { row: 33, x: 0, z: 64, radius: 16 },
    { row: 44, x: 38.4, z: 51.2, radius: 16 },
    { row: 55, x: 128, z: 0, radius: 4 },
    { row: 66, x: -128, z: 0, radius: 4 },
    { row: 77, x: 0, z: 128, radius: 4 },
    { row: 88, x: 128, z: 128, radius: 4 },
    { row: 99, x: 192, z: 0, radius: 4 },
    { row: 111, x: 128, z: 200, radius: 4 },
    { row: 122, x: 1000, z: 1000, radius: 4 },
  ];
  const index = createRestoredSleepGrid();
  for (const entry of fixture) addRestoredSleepRow(index, entry.row, entry.x, entry.z, entry.radius);
  buildRestoredSleepGrid(index);
  const maxRadius = Math.max(...fixture.map(entry => entry.radius));
  const oracle = (x, z, radius) => {
    const pad = radius + maxRadius + index.grid.cellSize;
    return fixture
      .filter(entry => Math.abs(entry.x - x) <= pad && Math.abs(entry.z - z) <= pad)
      .map(entry => entry.row)
      .sort((a, b) => a - b);
  };

  for (const query of [
    { x: 0, z: 0, radius: moverRadius },
    { x: 128, z: 0, radius: moverRadius },
    { x: 10000, z: 10000, radius: moverRadius },
  ]) {
    const out = [];
    queryRestoredSleepGrid(index, query.x, query.z, query.radius, out);
    assert.deepEqual([...out].sort((a, b) => a - b), oracle(query.x, query.z, query.radius),
      `query at ${query.x},${query.z}`);
  }

  const touching = [];
  queryRestoredSleepGrid(index, 0, 0, moverRadius, touching);
  for (const row of [11, 22, 33, 44, 55, 66, 77, 88]) {
    assert.ok(touching.includes(row), `row ${row} must be a candidate`);
  }
  for (const row of [99, 111, 122]) {
    assert.equal(touching.includes(row), false, `row ${row} lies beyond the pad`);
  }
});

test('restored sleep grid with one huge row over a sparse span matches a brute-force scan', () => {
  const fixture = [
    { row: 5, x: 0, z: 0, radius: 5000 },
    { row: 6, x: 5074, z: 0, radius: 4 },
    { row: 7, x: 0, z: -5074, radius: 4 },
    { row: 8, x: 5200, z: 0, radius: 4 },
    { row: 9, x: 5_000_000, z: 5_000_000, radius: 4 },
    { row: 10, x: -6000, z: 3000, radius: 4 },
  ];
  const index = createRestoredSleepGrid();
  for (const entry of fixture) addRestoredSleepRow(index, entry.row, entry.x, entry.z, entry.radius);
  buildRestoredSleepGrid(index);
  const maxRadius = Math.max(...fixture.map(entry => entry.radius));
  const oracle = (x, z, radius) => {
    const pad = radius + maxRadius + index.grid.cellSize;
    return fixture
      .filter(entry => Math.abs(entry.x - x) <= pad && Math.abs(entry.z - z) <= pad)
      .map(entry => entry.row)
      .sort((a, b) => a - b);
  };

  for (const query of [
    { x: 0, z: 0, radius: 10 },
    { x: 5074, z: 0, radius: 10 },
    { x: 5_000_000, z: 5_000_000, radius: 10 },
  ]) {
    const out = [];
    queryRestoredSleepGrid(index, query.x, query.z, query.radius, out);
    assert.deepEqual([...out].sort((a, b) => a - b), oracle(query.x, query.z, query.radius),
      `query at ${query.x},${query.z}`);
  }
});

test('restored sleep grid with an infinite mover radius returns every row', () => {
  const fixture = Array.from({ length: 300 }, (_, i) => ({
    row: 1000 + i,
    x: (i % 30) * 1000 - 15000,
    z: Math.floor(i / 30) * 1000 - 5000,
    radius: i === 0 ? 32 : 4,
  }));
  const index = createRestoredSleepGrid();
  for (const entry of fixture) addRestoredSleepRow(index, entry.row, entry.x, entry.z, entry.radius);
  buildRestoredSleepGrid(index);
  const oracle = radius => {
    const pad = radius + 32 + index.grid.cellSize;
    return fixture
      .filter(entry => Math.abs(entry.x) <= pad && Math.abs(entry.z) <= pad)
      .map(entry => entry.row)
      .sort((a, b) => a - b);
  };

  for (const radius of [Infinity, 1e9]) {
    const out = [];
    queryRestoredSleepGrid(index, 0, 0, radius, out);
    assert.deepEqual([...out].sort((a, b) => a - b), oracle(radius), `radius ${radius}`);
    assert.equal(out.length, fixture.length, `radius ${radius} clamps to the full grid`);
  }
});

test('a breached Foundry repair disappears from the step collider query in the same tick', () => {
  const state = createGameState(2930);
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_helios_prime';
  const ctx = { state, bus: createBus(), helpers: {}, registry: null };
  core.init(ctx);
  const arena = Object.assign(Object.create(survivalArena), {
    state, ctx, _roomIds: [], _roomSolids: new Map(),
  });
  arena._materializeHall(planFoundryHall());
  const panel = [...arena._hall.patches.values()]
    .find(entity => entity.data.roomToyId === 'foundry_obstacle_44');
  const cover = arena._hall.solids.get('foundry_obstacle_43');
  assert.ok(panel && cover && panel !== cover);
  const actor = ctx.helpers.spawnEntity({
    type: 'ship', pos: { x: panel.pos.x, z: panel.pos.z + 120 }, vel: { x: 0, z: 0 },
    radius: 8, mass: 20, hull: 100, hullMax: 100, collides: true, team: 1,
  });

  buildStepSpatialQuery(state);
  const hits = () => queryStepColliders(state, panel.pos, 30, []);
  const nearby = () => queryNearbyEntities(state, panel.pos, 30, []);
  assert.equal(hits().filter(body => body === panel).length, 1);
  assert.ok(nearby().includes(panel));
  assert.ok(ctx.helpers.queryRadius(panel.pos, 1).includes(panel));
  assert.ok(hits().includes(cover));
  assert.equal(arena.breakCover(panel, actor.id, null), true);
  const after = hits();
  assert.equal(after.includes(panel), false);
  assert.ok(after.includes(cover));
  assert.ok(!nearby().includes(panel));
  assert.ok(!ctx.helpers.queryRadius(panel.pos, 1).includes(panel));
});

test('nearby keeps authored bounds and explicit fallback while core tests colliding centres', t => {
  const sim = createSimulation({ seed: 113, systems: [] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  const center = { x: 0, z: 0 };
  const wall = sim.spawn({ type: 'station', pos: { x: 512, z: 0 }, radius: 500, collides: true });
  const shot = sim.spawn({ type: 'projectile', pos: { x: 12, z: 0 }, radius: 1, collides: true, ttl: 1 });
  const loose = sim.spawn({ type: 'payload', pos: { x: 1, z: 0 }, radius: 3, collides: false });
  const fallback = [loose];
  const out = [shot];
  queryStepRadius(state, center, 12, []); // A preview is not a published simulation step.
  assert.equal(queryNearbyEntities(state, center, 12, out, fallback), fallback);
  assert.equal(out.length, 0);
  assert.deepEqual(sim.helpers.queryRadius(center, 12), [shot]);
  sim.step();
  assert.equal(queryNearbyEntities(state, center, 12, out, fallback), out);
  assert.deepEqual(out, [wall, shot, loose]);
  assert.deepEqual(sim.helpers.queryRadius(center, 12, out), [shot]);
  assert.deepEqual(fallback, [loose]);
});

test('a quiet physics step refits moved hulls before nearby, radius and nearest reads', async t => {
  const sim = createSimulation({ seed: 114, systems: [physics] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  const pilot = sim.spawn({ type: 'ship', pos: { x: 159, z: 0 }, vel: { x: 900, z: 0 },
    team: 0, radius: 3, mass: 20, hull: 100, hullMax: 100, collides: true });
  state.playerId = pilot.id;
  assert.equal(await sim.registry.get('physics').prepareBackend(state), true);
  sim.step();
  assert.ok(pilot.pos.x > 164, 'native physics moved the hull into a different cell');
  assert.equal(state.entityIndex.projectiles.length, 0);
  const probe = { x: pilot.pos.x, z: pilot.pos.z };
  assert.deepEqual(queryNearbyEntities(state, probe, 1, []), [pilot]);
  assert.deepEqual(sim.helpers.queryRadius(probe, 1), [pilot]);
  const service = createNearestEntityQueryService(state, { entityType: 'ship', shadow: true });
  const request = service.begin().request('moved', null, probe.x, probe.z, 1);
  service.execute();
  assert.equal(request.resultId, pilot.id);
  assert.equal(service.getDiagnostics().spatialBatches, 1);
});

test('ordinary gunfire crosses the Rook beam and Ceres aperture without becoming an obstacle', t => {
  const sim = createSimulation({ seed: 116, systems: [] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  const pad = rookPadPosition();
  const beacon = sim.spawn({ type: 'fx', pos: pad, collides: false, physicsBody: false });
  const hull = sim.spawn({ type: 'wreck', pos: { x: pad.x + 120, z: pad.z }, radius: 8, collides: true });
  const shoot = pos => sim.helpers.spawnGunBolt({
    pos: { x: pos.x, y: 0, z: pos.z }, vel: { x: 800, y: 0, z: 0 },
    ttl: 2, radius: 1, data: { kind: 'bullet' },
  });
  const acrossBeam = { x: pad.x + 60, z: pad.z };
  shoot(acrossBeam);
  sim.step();
  const late = shoot(APERTURE_PLUG.pos);
  assert.equal(rookReceivingBeamClear(state, beacon, hull), true);
  assert.equal(environmentalMachinery._aperturePlugThroatClear(state), true);
  assert.ok(queryStepRadius(state, late.pos, 1, []).includes(late), 'fields still see the round');
  sim.spawn({ type: 'ship', pos: acrossBeam, radius: 8, collides: true });
  sim.spawn({ type: 'ship', pos: APERTURE_PLUG.pos, radius: 8, collides: true });
  assert.equal(rookReceivingBeamClear(state, beacon, hull), false);
  assert.equal(environmentalMachinery._aperturePlugThroatClear(state), false);
});

test('the two query layers keep ordered live hits across motion, birth and a dressing revision', t => {
  const sim = createSimulation({ seed: 77, systems: [] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  const spawn = (type, x, radius, extra) => sim.spawn({
    type, pos: { x, z: 0 }, radius, collides: true, ...extra,
  });
  const wall = spawn('station', 185, 14, { physicsBody: { dynamic: false } });
  const prop = insertDressingRow(state, { pos: { x: 150, z: 0 }, radius: 9, collides: true });
  const shot = spawn('projectile', -900, 1, { vel: { x: 64000, z: 0 }, ttl: 2, data: { kind: 'bullet' } });
  const query = buildStepSpatialQuery(state);
  assert.ok(query.cover.rows.includes(wall) && query.cover.rows.includes(prop));
  assert.ok(!query.rows.includes(wall) && !query.rows.includes(prop));
  const cover = query.cover.roster;
  assert.ok(query.shots.rows.includes(shot));
  const buffer = query.shots.hits;
  const born = spawn('ship', 162, 5);
  spawn('station', 166, 3, { physicsBody: { dynamic: false } });
  flyProjectiles(state.entityIndex.projectiles, flightContext());
  assert.ok(shot.pos.x > 160, 'the live projectile crossed several cells');
  syncStepSpatialQuery(state);
  const center = { x: 162, z: 0 };
  const ordered = bodies => bodies.map(b => b.id).sort((a, b) => a - b);
  const out = [];
  for (const radius of [6, 36]) {
    const expected = state.entityList.filter(e => Math.abs(e.pos.x - center.x) <= radius);
    assert.deepEqual(queryStepRadius(state, center, radius, out).map(b => b.id), ordered(expected));
    const solids = [...state.entityList, prop].filter(e => e.collides && e.type !== 'projectile'
      && Math.abs(e.pos.x - center.x) <= e.radius + radius);
    assert.deepEqual(queryStepColliders(state, center, radius, out).map(b => b.id), ordered(solids));
    assert.deepEqual(queryStepCandidates(state, center, radius, out, STEP_MASK.CRAFT), [born]);
  }
  assert.notEqual(query.cover.roster, cover, 'a new static collider refreshed cover');
  const revised = query.cover.roster;
  sim.step();
  assert.equal(query.shots.hits, buffer, 'the existing shot layer reuses its buffer when the first ship arrives');
  assert.ok(query.rows.includes(born));
  assert.equal(query.cover.roster, revised);
  assert.ok(queryStepColliders(state, center, 36, out).includes(prop));
  dropDressingRow(state, prop.id);
  assert.ok(!queryStepColliders(state, center, 36, out).includes(prop));
  assert.notEqual(query.cover.roster, revised);
});

test('replacing the world with no static colliders releases the old wall', () => {
  const state = createGameState(19), helpers = {};
  state.mode = 'flight';
  core.init({ state, helpers, bus: createBus(), registry: null });
  const wall = helpers.spawnEntity({ type: 'station', collides: true, physicsBody: { dynamic: false },
    pos: { x: 300, z: 40 }, radius: 10 });
  core.preStep(1 / 60, state);
  assert.deepEqual(queryStepColliders(state, wall.pos, 1, []), [wall]);
  state.entityList = [];
  state.entities.clear();
  core.preStep(1 / 60, state);
  assert.deepEqual(queryStepColliders(state, wall.pos, 1, []), []);
});

test('a long live sweep finds both hulls in ID order and hits the nearer hull first', t => {
  const sim = createSimulation({ seed: 110, systems: [physics] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  const hull = (x, z) => sim.spawn({ type: 'ship', team: 1, pos: { x, z }, radius: 10,
    hull: 100, hullMax: 100, collides: true });
  const far = hull(500, 0);
  hull(0, 50);
  hull(90_000, -90_000); // Force sparse cells without widening the sweep.
  const shot = sim.spawn({ type: 'projectile', ownerId: 999, team: 0, pos: { x: -800, z: 0 },
    vel: { x: 96000, z: 0 }, radius: 2, ttl: 2, collides: true, data: { kind: 'bullet', damage: 5 } });
  const start = { ...shot.pos };
  buildStepSpatialQuery(state);
  const near = hull(-500, 0);
  const hits = [];
  sim.bus.on('projectile:hit', e => hits.push(e.targetId));
  flyProjectiles(state.entityIndex.projectiles, flightContext());
  assert.ok(shot.pos.x > far.pos.x);
  const candidates = queryProxySweepCandidates(state, start, shot.pos, shot.radius, 0, []);
  assert.deepEqual(candidates.map(b => b.id), [far.id, near.id]);
  sim.registry.get('physics').sweepProjectiles(1 / 60, state);
  assert.deepEqual(hits, [near.id]);
});

test('nearby bolts share the grid until a hit listener changes the hulls', t => {
  const sim = createSimulation({ seed: 111, systems: [physics] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  const hull = x => sim.spawn({ type: 'ship', team: 1, pos: { x, z: 0 }, radius: 5,
    hull: 100, hullMax: 100, collides: true });
  const first = hull(10);
  const shot = z => sim.spawn({ type: 'projectile', ownerId: 999, team: 0, pos: { x: -30, z },
    vel: { x: 3600, z: 0 }, radius: 1, ttl: 2, collides: true, data: { kind: 'bullet', damage: 5 } });
  const miss = shot(18);
  shot(0);
  shot(0);
  const hits = [];
  let nearer;
  sim.bus.on('projectile:hit', e => {
    hits.push(e.targetId);
    if (!nearer) nearer = hull(-10);
  });
  buildStepSpatialQuery(state);
  flyProjectiles(state.entityIndex.projectiles, flightContext());
  sim.registry.get('physics').sweepProjectiles(1 / 60, state);
  assert.ok(miss.alive);
  assert.deepEqual(hits, [first.id, nearer.id]);
  let scans;
  flushStepSpatialCounters(state, { recordSpatialQuery(counts) { scans = counts.queries; } });
  assert.equal(scans, 2);
});

test('dense same-tick shots stay visible to radius queries without being visited by proxy sweeps', t => {
  const sim = createSimulation({ seed: 112, systems: [] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  const target = (type, x, z, radius, extra = {}) => sim.spawn({
    type, pos: { x, z }, radius, collides: true, hull: 100, hullMax: 100, ...extra,
  });
  const rock = target('asteroid', 30, 6, 12);
  const hull = target('ship', 140, -8, 10, { team: 1 });
  const spawnShot = (x, z) => sim.spawn({
    type: 'projectile', ownerId: 999, team: 0, pos: { x, z }, vel: { x: 0, z: 0 },
    radius: 1, ttl: 2, collides: true, data: { kind: 'bullet', damage: 5 },
  });
  const shots = [];
  for (let i = 0; i < 16; i++) {
    shots.push(spawnShot(80 + (i % 4) * 12, [-6, -2, 2, 6][Math.floor(i / 4)]));
  }
  buildStepSpatialQuery(state);
  shots.push(spawnShot(100, 18));
  syncStepSpatialQuery(state);

  const start = { x: -40, z: 0 }, end = { x: 200, z: 0 };
  let visits = 0;
  const saved = shots.map(shot => {
    const descriptor = Object.getOwnPropertyDescriptor(shot, 'collides');
    Object.defineProperty(shot, 'collides', {
      configurable: true, enumerable: true, get() { visits++; return descriptor.value; },
    });
    return [shot, descriptor];
  });
  const sweep = () => queryProxySweepCandidates(state, start, end, 2, 0, []).map(body => body.id);
  try {
    assert.deepEqual(sweep(), [rock.id, hull.id]);
    assert.equal(visits, 0, 'proxy sweep does not visit projectile objects');
  } finally {
    for (const [shot, descriptor] of saved) Object.defineProperty(shot, 'collides', descriptor);
  }

  const expected = shots.map(shot => shot.id).sort((a, b) => a - b);
  const nearby = () => queryStepRadius(state, { x: 100, z: 0 }, 30, []).map(body => body.id);
  assert.deepEqual(nearby(), expected);

  const flipped = shots[4];
  setEntityType(state, flipped, 'wreck');
  assert.deepEqual(sweep(), [rock.id, hull.id, flipped.id]);
  assert.deepEqual(nearby(), expected);
  setEntityType(state, flipped, 'projectile');
  assert.deepEqual(sweep(), [rock.id, hull.id]);
  assert.deepEqual(nearby(), expected);
});

function flightContext() {
  return { steps: 1, substeps: 6, h: Math.fround(Math.fround(1 / 60) / 6), ox: 0, oz: 0,
    consumeCommand: () => null, consumeContinuation: () => null, massOf: () => 1 };
}
