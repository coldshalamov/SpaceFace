// F03: physical obstacle queries and sight rays reuse the dressing owner's cached solid
// membership instead of rescanning every non-solid row. The serial oracle walks the live
// entity map and raw dressing rows directly.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolvePhysicsBodySpec, physicsBodyNativeReady } from '../src/core/physicsAuthority.js';
import { PHYSICS_MATERIALS } from '../src/data/physicsMaterials.js';
import { buildStepSpatialQuery, syncStepSpatialQuery } from '../src/core/spatialQuery.js';
import {
  currentSolidDressingRows, physicalObstacleRadius, queryNearbyPhysicalObstacles,
} from '../src/core/physicalObstacleQuery.js';
import { witnessLineOfSight, segmentHitsProxy } from '../src/combat/lineOfSight.js';
import { flightV3 } from '../src/systems/flightV3.js';
import {
  insertDressingRow, dropDressingRow, markDressingRowPoseDirty,
} from '../src/world/dressingTable.js';
import {
  resolveCollisionProxyManifest,
} from '../src/data/collisionProxyManifests.js';

const SECTOR = 'sector_test';
const fixture = JSON.parse(readFileSync(new URL('./fixtures/forge-approach-dressing.json', import.meta.url)));

function makeState(entities = []) {
  const list = [...entities];
  return {
    mode: 'flight', tick: 1, simTime: 1, nextEntityId: 1, freeIds: [],
    world: { currentSectorId: SECTOR, frameOrigin: { x: 0, z: 0 } },
    entityList: list,
    entities: new Map(list.map((e) => [e.id, e])),
  };
}

function body(id, type, x, z, radius = 8, over = {}) {
  return {
    id, type, alive: true, collides: true, radius,
    pos: { x, z }, vel: { x: 0, z: 0 },
    data: {}, physicsBody: { radius, dynamic: false, material: 'prop' },
    ...over,
  };
}

function solidDressing(id, x, z, radius = 12, over = {}) {
  const { data = {}, ...rest } = over;
  return {
    id, type: 'fx', alive: true, collides: true, radius,
    pos: { x, z }, rot: 0,
    physicsBody: { dynamic: false, material: 'prop', radius, ...(over.physicsBody || {}) },
    data: { ...data },
    ...rest,
  };
}

function ghostDressing(id, x, z, radius = 12, over = {}) {
  const { data = {}, ...rest } = over;
  return {
    id, type: 'fx', alive: true, collides: false, radius,
    pos: { x, z }, rot: 0,
    data: { ...data },
    ...rest,
  };
}

function serialSolidRows(state) {
  const table = state?.world?.dressing;
  if (!table || !Array.isArray(table.rows)) return [];
  const sectorId = state.world.currentSectorId || null;
  const rows = [];
  for (const row of table.rows) {
    if (!row || row.alive === false || !row.pos || row.collides !== true
      || !row.physicsBody || typeof row.physicsBody !== 'object'
      || !physicsBodyNativeReady(row)) continue;
    const spec = resolvePhysicsBodySpec(row);
    if (!spec || PHYSICS_MATERIALS[spec.material]?.ghost) continue;
    const home = row.homeSectorId || (row.data && row.data.homeSectorId);
    if (sectorId && home && home !== sectorId) continue;
    rows.push(row);
  }
  return rows;
}

function serialQueryObstacles(state, pos, radius) {
  const expected = [];
  const seen = new Set();
  const core = [];
  for (const entity of state.entityList || []) {
    if (!entity || entity.alive === false || !entity.pos) continue;
    if (!Number.isFinite(entity.pos.x) || !Number.isFinite(entity.pos.z)) continue;
    const reach = radius + (entity.radius || 0);
    if (Math.abs(entity.pos.x - pos.x) > reach || Math.abs(entity.pos.z - pos.z) > reach) continue;
    core.push(entity);
  }
  core.sort((a, b) => a.id - b.id);
  for (const entity of core) {
    expected.push(entity);
    seen.add(entity.id);
  }
  for (const row of serialSolidRows(state)) {
    if (seen.has(row.id)) continue;
    const obstacleRadius = physicalObstacleRadius(row);
    if (obstacleRadius == null) continue;
    const reach = radius + obstacleRadius;
    const dx = row.pos.x - pos.x, dz = row.pos.z - pos.z;
    if (dx * dx + dz * dz > reach * reach) continue;
    expected.push(row);
    seen.add(row.id);
  }
  return expected;
}

function serialWitness(state, observer, destination, ignored = []) {
  if (!observer?.pos || !destination
    || !Number.isFinite(observer.pos.x) || !Number.isFinite(observer.pos.z)
    || !Number.isFinite(destination.x) || !Number.isFinite(destination.z)) return false;
  const allowed = new Set(['ship', 'station', 'asteroid', 'planet', 'wreck', 'debris']);
  for (const entity of state.entities.values()) {
    if (!entity || !entity.alive || !entity.collides) continue;
    if (!allowed.has(entity.type) && entity.data?.sensorBlocking !== true) continue;
    if (entity.id === observer.id || ignored.includes(entity.id)) continue;
    if (!Number.isFinite(entity.pos?.x) || !Number.isFinite(entity.pos?.z)) continue;
    if (segmentHitsProxy(entity, observer.pos, destination)) return false;
  }
  for (const row of serialSolidRows(state)) {
    if (!row || row.id === observer.id || ignored.includes(row.id)) continue;
    if (!Number.isFinite(row.pos?.x) || !Number.isFinite(row.pos?.z)) continue;
    if (segmentHitsProxy(row, observer.pos, destination)) return false;
  }
  return true;
}

function stateSignature(state) {
  return JSON.stringify({
    entities: state.entityList.map((e) => ({
      id: e.id, type: e.type, alive: e.alive, collides: e.collides,
      x: e.pos.x, z: e.pos.z, r: e.radius,
    })),
    dressing: (state.world.dressing?.rows || []).map((row) => ({
      id: row.id, alive: row.alive, collides: row.collides,
      x: row.pos?.x, z: row.pos?.z, r: row.radius,
    })),
  });
}

function assertQueryMatchesOracle(state, pos, radius) {
  const expected = serialQueryObstacles(state, pos, radius);
  const before = stateSignature(state);
  const actual = queryNearbyPhysicalObstacles(state, pos, radius, []);
  assert.equal(actual.length, expected.length, `obstacle count at ${pos.x},${pos.z} r=${radius}`);
  for (let i = 0; i < expected.length; i++) {
    assert.equal(actual[i], expected[i], `obstacle order at ${i} (id ${actual[i]?.id} vs ${expected[i]?.id})`);
  }
  assert.equal(stateSignature(state), before, 'query leaves entity and dressing state unchanged');
  const current = currentSolidDressingRows(state);
  const serialRows = serialSolidRows(state);
  assert.deepEqual(current, serialRows, 'ordered solid dressing membership matches the serial scan');
}

function assertWitnessMatchesOracle(state, observer, destination, ignored = []) {
  const expected = serialWitness(state, observer, destination, ignored);
  const before = stateSignature(state);
  assert.equal(
    witnessLineOfSight(state, observer, destination, ignored), expected,
    `sight verdict for ${observer.id} -> ${destination.x},${destination.z}`,
  );
  assert.equal(stateSignature(state), before, 'sight ray leaves entity and dressing state unchanged');
}

test('dense dressing and bodies match the serial obstacle and sight oracle', () => {
  const entities = [
    body(1, 'ship', 20, 0, 10),
    body(2, 'asteroid', -70, 30, 24),
    body(3, 'station', 150, -20, 40),
    body(4, 'wreck', 0, 80, 18),
    body(5, 'payload', 45, 45, 8),
    body(6, 'ship', 500, 500, 10, { alive: false }),
  ];
  const state = makeState(entities);
  insertDressingRow(state, solidDressing(101, 60, 0, 16, { homeSectorId: SECTOR }));
  insertDressingRow(state, solidDressing(102, -30, -20, 14, { homeSectorId: SECTOR }));
  insertDressingRow(state, solidDressing(103, 0, 150, 22, { homeSectorId: SECTOR }));
  insertDressingRow(state, ghostDressing(104, 10, 10, 20, { homeSectorId: SECTOR }));
  insertDressingRow(state, solidDressing(105, 20, 20, 12, {
    homeSectorId: SECTOR,
    data: { collisionProxy: undefined },
    physicsBody: { material: 'projectile' },
  }));
  insertDressingRow(state, solidDressing(106, 40, -40, 10, { homeSectorId: 'sector_other' }));
  insertDressingRow(state, solidDressing(107, -90, 70, 18, { homeSectorId: null }));
  insertDressingRow(state, { ...solidDressing(108, 2, -2, 9), physicsBody: false });
  buildStepSpatialQuery(state);

  for (const [x, z, radius] of [[0, 0, 100], [20, 10, 30], [-60, 20, 140], [500, 500, 10]]) {
    assertQueryMatchesOracle(state, { x, z }, radius);
  }
  assertWitnessMatchesOracle(state, { id: 1, pos: { x: 0, z: 0 }, team: 0 }, { x: 120, z: 0 }, []);
  assertWitnessMatchesOracle(state, { id: 1, pos: { x: 0, z: 0 }, team: 0 }, { x: 0, z: 140 }, []);
  assertWitnessMatchesOracle(state, { id: 1, pos: { x: 0, z: 0 }, team: 0 }, { x: -120, z: -50 }, []);
});

test('empty worlds answer empty and clear without touching the dressing cache', () => {
  for (const state of [makeState(), (() => {
    const s = makeState();
    s.world.dressing = { schema: 'spaceface.dressingTable.v1', rows: [], byId: new Map(), dirtyPoseIds: new Set() };
    return s;
  })()]) {
    buildStepSpatialQuery(state);
    assert.deepEqual(currentSolidDressingRows(state), []);
    assert.deepEqual(queryNearbyPhysicalObstacles(state, { x: 0, z: 0 }, 100, []), []);
    assert.equal(witnessLineOfSight(state, { id: 1, pos: { x: 0, z: 0 } }, { x: 100, z: 0 }), true);
  }
});

test('teleported bodies and moved dressing are seen live in both oracle paths', () => {
  const ship = body(1, 'ship', 0, 0, 8);
  const rock = body(2, 'asteroid', 40, 0, 14);
  const state = makeState([ship, rock]);
  const wall = insertDressingRow(state, solidDressing(201, 60, 0, 12, { homeSectorId: SECTOR }));
  buildStepSpatialQuery(state);
  assertQueryMatchesOracle(state, { x: 0, z: 0 }, 70);
  assertWitnessMatchesOracle(state, { id: 1, pos: { x: 0, z: 0 } }, { x: 120, z: 0 }, []);

  rock.pos.x = -45;
  wall.pos.x = 0;
  wall.pos.z = 80;
  markDressingRowPoseDirty(state, wall.id);
  syncStepSpatialQuery(state);
  assertQueryMatchesOracle(state, { x: 0, z: 0 }, 70);
  assertWitnessMatchesOracle(state, { id: 1, pos: { x: 0, z: 0 } }, { x: 120, z: 0 }, []);
});

test('inclusive query boundaries and exact ray tangency match the serial oracle', () => {
  const asteroid = body(1, 'asteroid', 130, 0, 10);
  const outside = body(2, 'asteroid', 130.001, 0, 10);
  const state = makeState([asteroid, outside]);
  insertDressingRow(state, solidDressing(301, 0, 141, 20, { homeSectorId: SECTOR }));
  insertDressingRow(state, solidDressing(302, 0, 141.001, 20, { homeSectorId: SECTOR }));
  buildStepSpatialQuery(state);
  assertQueryMatchesOracle(state, { x: 0, z: 0 }, 120);
  assertQueryMatchesOracle(state, { x: 0, z: 0 }, 120.0005);

  const tangent = body(10, 'asteroid', 0, 16, 16);
  const grazing = body(11, 'asteroid', 0, 15.999, 16);
  for (const blocker of [tangent, grazing]) {
    const s = makeState([body(1, 'ship', 0, 0, 8), blocker]);
    buildStepSpatialQuery(s);
    assertWitnessMatchesOracle(s, { id: 1, pos: { x: 0, z: 0 } }, { x: 200, z: 0 }, []);
  }
});

test('equal-distance ties preserve stable id and table order', () => {
  const state = makeState([
    body(10, 'ship', 30, 0, 4),
    body(2, 'ship', -30, 0, 4),
    body(7, 'ship', 0, 30, 4),
    body(3, 'ship', 0, -30, 4),
  ]);
  insertDressingRow(state, solidDressing(90, 25, 0, 5, { homeSectorId: SECTOR }));
  insertDressingRow(state, solidDressing(12, -25, 0, 5, { homeSectorId: SECTOR }));
  insertDressingRow(state, solidDressing(50, 0, 25, 5, { homeSectorId: SECTOR }));
  insertDressingRow(state, solidDressing(11, 0, -25, 5, { homeSectorId: SECTOR }));
  buildStepSpatialQuery(state);
  assertQueryMatchesOracle(state, { x: 0, z: 0 }, 20);
});

test('oversized measured hulls stay in the near obstacle oracle', () => {
  const spec = structuredClone(fixture.dressing.find((entry) => entry.id === 2309));
  const manifest = resolveCollisionProxyManifest(spec);
  spec.physicsBody.collisionProxyManifest = {
    ...manifest,
    id: 'compact-extent-regression',
    compactHull: [{ x: 4, z: 0 }, { x: -4, z: 0 }, { x: 0, z: 0.1 }],
  };
  spec.homeSectorId = SECTOR;
  const state = makeState([body(1, 'ship', spec.pos.x - 80, spec.pos.z, 8)]);
  const row = insertDressingRow(state, spec);
  assert.ok(physicalObstacleRadius(row) >= row.radius * 4, 'the compact hull extends the physical reach');
  buildStepSpatialQuery(state);
  assertQueryMatchesOracle(state, { x: row.pos.x, z: row.pos.z }, 5);
  assertQueryMatchesOracle(state, { x: row.pos.x + row.radius * 3, z: row.pos.z }, 1);
  assertWitnessMatchesOracle(state, { id: 1, pos: { x: row.pos.x - 80, z: row.pos.z } },
    { x: row.pos.x + 80, z: row.pos.z }, []);
});

test('recycled dressing and entity ids replace the cached row and oracle answer', () => {
  const oldRock = body(42, 'asteroid', 70, 0, 12);
  const state = makeState([oldRock]);
  const oldWall = insertDressingRow(state, solidDressing(777, 40, 0, 10, { homeSectorId: SECTOR }));
  buildStepSpatialQuery(state);
  assertQueryMatchesOracle(state, { x: 0, z: 0 }, 90);
  assertWitnessMatchesOracle(state, { id: 1, pos: { x: 0, z: 0 } }, { x: 120, z: 0 }, []);

  oldRock.alive = false;
  state.entityList.length = 0;
  state.entities.delete(42);
  const newRock = body(42, 'asteroid', -70, 0, 12);
  state.entityList.push(newRock);
  state.entities.set(42, newRock);
  dropDressingRow(state, oldWall.id);
  const newWall = insertDressingRow(state, solidDressing(777, -40, 0, 10, { homeSectorId: SECTOR }));
  assert.notEqual(newWall, oldWall);
  buildStepSpatialQuery(state);
  assertQueryMatchesOracle(state, { x: 0, z: 0 }, 90);
  assertWitnessMatchesOracle(state, { id: 1, pos: { x: 0, z: 0 } }, { x: 120, z: 0 }, []);
  assertWitnessMatchesOracle(state, { id: 1, pos: { x: 0, z: 0 } }, { x: -120, z: 0 }, []);
});

test('repeat queries visit only solid roster rows and never non-solid dressing', () => {
  const state = makeState();
  const solids = [];
  for (let i = 0; i < 3; i++) {
    solids.push(insertDressingRow(state, solidDressing(1000 + i, 20 + i * 20, 0, 10, { homeSectorId: SECTOR })));
  }
  const ghosts = [];
  for (let i = 0; i < 6; i++) {
    ghosts.push(insertDressingRow(state, ghostDressing(2000 + i, 30 + i * 15, 10, 10, { homeSectorId: SECTOR })));
  }
  const otherSector = insertDressingRow(state, solidDressing(3000, 60, 0, 10, { homeSectorId: 'sector_other' }));
  assert.equal(state.world.dressing.rows.length, 10);
  buildStepSpatialQuery(state);
  // Warm the dressing owner's cached solid layer once before counting repeated reads.
  assert.equal(currentSolidDressingRows(state).length, 3);

  const touched = new Set();
  for (const row of [...solids, ...ghosts, otherSector]) {
    let collides = row.collides;
    Object.defineProperty(row, 'collides', {
      configurable: true, enumerable: true,
      get() { touched.add(row); return collides; },
      set(value) { collides = value; },
    });
  }
  touched.clear();
  const first = Array.from(currentSolidDressingRows(state));
  const visitedFirst = touched.size;
  const visitedGhostsFirst = ghosts.filter((row) => touched.has(row)).length;
  const visitedOtherFirst = touched.has(otherSector);
  touched.clear();
  const second = Array.from(currentSolidDressingRows(state));
  const visitedSecond = touched.size;
  const visitedGhostsSecond = ghosts.filter((row) => touched.has(row)).length;
  const visitedOtherSecond = touched.has(otherSector);
  assert.equal(visitedFirst, 3, 'repeat read visits only the 3 current-sector solid rows of the 10-row table');
  assert.equal(visitedSecond, 3);
  assert.equal(visitedGhostsFirst, 0, 'non-solid rows are skipped without reading live admission');
  assert.equal(visitedGhostsSecond, 0);
  assert.equal(visitedOtherFirst, false, 'solid rows homed in another sector are skipped');
  assert.equal(visitedOtherSecond, false);
  assert.deepEqual(second, first);
  assert.deepEqual(second, serialSolidRows(state));

  assertQueryMatchesOracle(state, { x: 50, z: 0 }, 120);
  assertWitnessMatchesOracle(state, { id: 1, pos: { x: 0, z: 0 } }, { x: 120, z: 0 }, []);
});

test('flight swept-hull events follow the ordered solid obstacle oracle', () => {
  const player = body(1, 'ship', 0, 0, 8, { vel: { x: 100, z: 0 }, rot: 0 });
  const rock = body(2, 'asteroid', 95, 0, 12);
  const state = makeState([player, rock]);
  insertDressingRow(state, ghostDressing(601, 30, 0, 12, { homeSectorId: SECTOR }));
  const wall = insertDressingRow(state, solidDressing(602, 45, 0, 12, { homeSectorId: SECTOR }));
  const second = insertDressingRow(state, solidDressing(603, 70, 0, 12, { homeSectorId: SECTOR }));
  buildStepSpatialQuery(state);
  const before = stateSignature(state);
  const read = () => {
    const events = [];
    const owner = Object.create(flightV3);
    owner.bus = { emit: (name, payload) => events.push({ name, payload: { ...payload } }) };
    const advisory = owner._publishSweptHullAdvisory(player, state, {}, { handFlown: true, controlsActive: true });
    return { advisory, events };
  };

  const first = read();
  assert.equal(first.advisory.active, true);
  assert.equal(first.advisory.contactId, wall.id, 'the first blocking solid supplies the advisory');
  assert.equal(first.events.length, 1);
  assert.equal(first.events[0].name, 'flight:sweptHull');
  assert.equal(first.events[0].payload.contactId, wall.id);
  assert.equal(first.events[0].payload.contactType, 'fx');
  assert.equal(first.events[0].payload.active, true);

  wall.collides = false;
  const ghosted = read();
  assert.equal(ghosted.advisory.contactId, second.id, 'live admission skips the ghosted row without rebuilding');
  assert.equal(ghosted.events.length, 1);
  assert.equal(ghosted.events[0].payload.contactId, second.id);

  wall.collides = true;
  const restored = read();
  assert.equal(restored.advisory.contactId, wall.id, 'live admission restores the original row');
  assert.equal(restored.events.length, 1);
  assert.equal(restored.events[0].payload.contactId, wall.id);
  assert.equal(stateSignature(state), before, 'advisory reads leave entities and dressing unchanged');
});

test('hand-built schema tables keep the serial walk and are not normalized by reads', () => {
  const state = makeState([body(1, 'ship', 0, 0, 8)]);
  const solid = solidDressing(501, 40, 0, 12);
  const ghost = ghostDressing(502, 20, 0, 12);
  const table = { schema: 'spaceface.dressingTable.v1', rows: [solid, ghost], byId: { 501: solid, 502: ghost }, dirtyPoseIds: [] };
  state.world.dressing = table;
  const byIdBefore = table.byId;
  const dirtyBefore = table.dirtyPoseIds;
  assert.deepEqual(currentSolidDressingRows(state), [solid]);
  assertQueryMatchesOracle(state, { x: 0, z: 0 }, 80);
  assertWitnessMatchesOracle(state, { id: 1, pos: { x: 0, z: 0 } }, { x: 100, z: 0 }, []);
  assert.equal(table.byId, byIdBefore, 'byId keeps its original container');
  assert.equal(table.dirtyPoseIds, dirtyBefore, 'dirtyPoseIds keeps its original container');
  assert.ok(Array.isArray(table.dirtyPoseIds));
});
