import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core, syncEntityCollisionIndexMembership, syncEntityTypeLaneMembership } from '../src/core/coreSystem.js';
import { buildStepSpatialQuery, syncStepSpatialQuery, queryStepRadius, queryStepColliders, queryStepStrikeCandidates, recordStepSpatialSpawn } from '../src/core/spatialQuery.js';
import { queryEntities, queryRadiusIds, rowDistance, CORE_FLAGS } from '../src/core/coreQuery.js';
import { primeCoreRows } from './helpers/primeCoreRows.js';
import { createSimulation } from '../src/core/sim.js';
import { shieldPylons } from '../src/systems/shieldPylons.js';
import { PYLON_MODULE_ID } from '../src/data/shieldPylons.js';
import { combat } from '../src/systems/combat.js';

test('core queries resolve live spawned entities in ascending id order and filter lanes', () => {
  const state = createGameState(12), helpers = {};
  state.mode = 'flight';
  core.init({ state, helpers, bus: createBus(), registry: { get() { return null; } } });
  const ship = helpers.spawnEntity({ type: 'ship', pos: { x: 10, z: 0 }, radius: 2, data: {} });
  const projectile = helpers.spawnEntity({ type: 'projectile', pos: { x: 5, z: 0 }, radius: 1, data: {} });
  const wreck = helpers.spawnEntity({ type: 'wreck', pos: { x: 8, z: 0 }, radius: 2, data: {} });
  helpers.spawnEntity({ type: 'pickup', pos: { x: 2, z: 0 }, radius: 1, data: {} });
  state.playerId = ship.id;
  primeCoreRows(state);
  assert.deepEqual(queryRadiusIds(state, 0, 0, 20), [ship.id, projectile.id, wreck.id].sort((a,b) => a-b));
  assert.deepEqual(queryEntities(state, 0, 0, 20, [], CORE_FLAGS.PLAYER), [ship]);
  assert.deepEqual(queryEntities(state, 0, 0, 20, [], CORE_FLAGS.PROJECTILE | CORE_FLAGS.WRECK), [projectile, wreck].sort((a,b) => a.id-b.id));
  ship.pos.x = 200;
  syncStepSpatialQuery(state);
  assert.deepEqual(queryEntities(state, 0, 0, 20, [], CORE_FLAGS.SHIP), []);
  assert.equal(rowDistance(state, ship.id, 0, 0), 200);
});

test('step grid follows passive markers through collision, motion, retirement and replacement', () => {
  const sim = createSimulation({ seed: 6061, systems: [] });
  const { state } = sim;
  state.mode = 'flight';
  const spawn = (type, collides) => sim.spawn({ type, collides, pos: { x: 10, z: 0 }, radius: 2, data: {} });
  const step = () => sim.registry.get('core').preStep(1 / 60, state);
  const check = (...entities) => {
    const hits = queryStepRadius(state, { x: 0, z: 0 }, 40, []);
    assert.deepEqual(hits.map(e => e.id), entities.map(e => e.id).sort((a, b) => a - b));
    for (const e of entities) assert.ok(hits.includes(e), 'the current life is present exactly once');
  };
  try {
    const beacon = spawn('station', false);
    const mover = spawn('ship', false);
    const wall = spawn('station', true);
    step();
    check(beacon, mover, wall);
    beacon.collides = true;
    syncEntityCollisionIndexMembership(state.entityIndex, beacon);
    step();
    check(beacon, mover, wall);
    beacon.collides = false;
    syncEntityCollisionIndexMembership(state.entityIndex, beacon);
    beacon.type = 'pickup';
    syncEntityTypeLaneMembership(state.entityIndex, beacon, state);
    beacon.pos.x = 120;
    step();
    check(mover, wall);
    beacon.type = 'station';
    syncEntityTypeLaneMembership(state.entityIndex, beacon, state);
    beacon.pos.x = 10;
    step();
    check(beacon, mover, wall);
    beacon.alive = false;
    sim.registry.get('core').lifetimeSweep(1 / 60, state);
    step();
    check(mover, wall);
    const fresh = spawn('station', false);
    check(mover, wall, fresh);
    step();
    check(mover, wall, fresh);
  } finally { sim.dispose(); }
});

test('a mid-tick spawned shooter damages a deployed shield pylon with a beam', () => {
  const sim = createSimulation({ seed: 6060, bus: createBus(), systems: [shieldPylons, combat] });
  try {
    const { state } = sim;
    state.mode = 'flight';
    state.player.credits = 5000;
    const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 12,
      hull: 200, hullMax: 200, flags: {}, data: { fittings: [PYLON_MODULE_ID] } });
    state.playerId = player.id;
    state.input.actions = { deployShieldPylon: true };
    state.input.aimWorld = { x: 100, z: 0 };
    sim.step();
    const endpoint = [...state.entities.values()].find(e => e.data?.shieldPylonEndpoint);
    assert.ok(endpoint, 'the real deployment created an endpoint');
    buildStepSpatialQuery(state);
    const shooter = sim.spawn({ type: 'ship', team: 1, pos: { x: 200, z: 0 }, radius: 6,
      hull: 100, hullMax: 100, flags: {}, data: {} });
    const beam = { from: { x: 190, z: 0 }, to: { x: 50, z: 0 },
      ownerId: shooter.id, dpsThisTick: 10, dmgType: 'kinetic' };
    state.combat.beams = [beam];
    const hull = endpoint.hull;
    sim.registry.get('combat')._applyBeamDamage(state);
    assert.ok(endpoint.hull < hull, 'the real damage authority damages the pylon');
    assert.ok(beam.to.x > endpoint.pos.x, 'the beam stops at the endpoint');
  } finally { sim.dispose(); }
});

test('a distant station leaves local sweeps local but its rim remains hittable exactly once', () => {
  const state = createGameState(61);
  const rock = (id, x, radius) => ({ id, type: 'asteroid', alive: true, collides: true,
    pos: { x, z: 0 }, radius });
  const giant = rock(3, 1202, 1200), local = rock(1, -6, 5);
  state.entityList.push(giant, local);
  const query = buildStepSpatialQuery(state);
  const center = { x: 0, z: 0 };
  const hits = r => queryStepColliders(state, center, r, []).map(b => b.id);
  assert.equal(query.maxRadius, 5);
  assert.deepEqual(hits(1), [1]);
  assert.deepEqual(hits(2), [1, 3]);
  assert.deepEqual(hits(1400), [1, 3]);
  assert.deepEqual(queryStepStrikeCandidates(state, center, 1, []).map(b => b.id), [1, 3]);
  giant.pos.x = -600;
  syncStepSpatialQuery(state);
  assert.deepEqual(hits(1), [1, 3], 'a wide displaced body is queried once');
  const newborn = rock(2, 6000, 5999);
  state.entityList.push(newborn);
  recordStepSpatialSpawn(state, newborn);
  assert.deepEqual(hits(1), [1, 2, 3]);
  assert.equal(query.maxRadius, 5);
  giant.pos.x = 1202;
  giant.radius = 12;
  syncStepSpatialQuery(state);
  assert.deepEqual(hits(1), [1, 2]);
  assert.equal(query.maxRadius, 12);
});

test('queryStepRadius matches the live reference over a dense id-ordered scene with spawn, death and displacement', () => {
  const state = createGameState(7);
  const entities = Array.from({ length: 140 }, (_, i) => ({ id: i + 1, type: 'asteroid', alive: true, collides: true,
    pos: { x: ((i * 37) % 140 - 70) * 14, z: ((i * 53) % 140 - 70) * 14 }, radius: 2 }));
  const dead = entities[20], moved = entities[21];
  dead.pos = { x: 5, z: 0 }; moved.pos = { x: 2500, z: 2500 };
  state.entityList.push(...entities);
  buildStepSpatialQuery(state);
  const newborn = { id: 141, type: 'asteroid', alive: true, collides: true, pos: { x: 0, z: 10 }, radius: 2 };
  state.entityList.push(newborn); recordStepSpatialSpawn(state, newborn);
  dead.alive = false;
  moved.pos = { x: 20, z: 0 }; syncStepSpatialQuery(state);
  const ref = r => state.entityList.filter(e => e.alive !== false && e.pos.x ** 2 + e.pos.z ** 2 <= r * r)
    .map(e => e.id).sort((a, b) => a - b);
  for (const r of [4000, 120]) {
    const got = queryStepRadius(state, { x: 0, z: 0 }, r, []).map(b => b.id);
    assert.deepEqual(got, ref(r), `radius ${r} matches live reference in id order`);
    assert.equal(new Set(got).size, got.length, `radius ${r} has no duplicates`);
  }
});

test('step queries reuse moving cells and keep exact ordered hits through crossings and roster changes', t => {
  const state = createGameState(8), cell = 160;
  const cohort = Array.from({ length: 96 }, (_, i) => ({
    id: 96 - i, type: 'asteroid', alive: true, collides: true, radius: 2,
    pos: { x: (i % 4 - 2) * cell + 30 + (i * 29 % 100), z: ((i >> 2) % 4 - 2) * cell + 30 + (i * 47 % 100) },
  }));
  state.entityList.push(...cohort);
  const query = buildStepSpatialQuery(state);
  const build = t.mock.method(query.grid, 'build');
  function prelude() {
    state.tick++;
    buildStepSpatialQuery(state);
  }
  function assertExact(at = { x: 0, z: 0 }) {
    for (const sample of [queryStepRadius, queryStepColliders]) {
      for (const r of [24, 180, 460]) {
        const expected = state.entityList.filter(e => (e.pos.x - at.x) ** 2 + (e.pos.z - at.z) ** 2
          <= (r + (sample === queryStepColliders ? e.radius : 0)) ** 2).map(e => e.id).sort((a, b) => a - b);
        assert.deepEqual(sample(state, at, r, []).map(e => e.id), expected);
      }
    }
  }
  for (let step = 0; step < 4; step++) {
    for (const body of cohort) body.pos.x += 3;
    prelude();
    assertExact();
  }
  assert.equal(build.mock.callCount(), 0, 'same-cell motion needs no counting sort');

  const [fast, teleported] = cohort;
  fast.pos.x += cell * 3;
  prelude();
  assertExact(fast.pos);
  teleported.pos = { x: 42000, z: -31000 };
  syncStepSpatialQuery(state);
  assertExact(teleported.pos);
  assertExact(fast.pos);
  state.entityList.pop();
  prelude();
  assertExact();
  state.entityList.unshift({ ...cohort.at(-1), id: 5000, pos: { x: 14, z: -22 } });
  prelude();
  assertExact();
  // The distant row now forces sparse cell keys on a fresh build.
  prelude();
  assertExact(teleported.pos);
  fast.pos.x -= cell + 25;
  syncStepSpatialQuery(state);
  assertExact(fast.pos);
});
