// X09 — arena rebuild/arrival reuse must be behavior-identical to base.
//
// The seat search in swarmSafety used to re-enumerate the placement roster
// (queryPlacementObstacles) on every probe of a blocked-gate search. It now
// enumerates once per search and reuses the roster only while the entity
// index's own membership epoch (global version + solid lane versions +
// collides-flip epoch — the latch spawnClearance's snapshot cache reads) is
// unchanged. Expectations below are derived by hand from the documented
// search order (floor/ring/lane turns in findSwarmArrival, gate seat =
// gate.pos + gate.dir * (radius + 64) in spaceGateSeat), never by calling
// the planner twice.

import test from 'node:test';
import assert from 'node:assert/strict';
import { findSpaceGateArrival, findSwarmArrival } from '../src/systems/swarmSafety.js';
import {
  activeSwarmSpaceLevel,
  ensureSwarmSpaceLevel,
  forgetSwarmSpaceLevel,
} from '../src/systems/swarmSpaceLevelRuntime.js';
import { spaceLevelFor } from '../src/data/swarmSpaceLevels.js';
import { typeVersionKey } from '../src/core/entityQuery.js';
import {
  bindSwarmRoleProblems,
  swarmRoleProblem,
  unbindSwarmRoleProblems,
} from '../src/systems/survivalSwarm.js';

// --- fresh-index fixture ---------------------------------------------------
// entityIndexFresh needs ready + _sourceList/_sourceLength synced + byType/
// byTag Maps + _indexedIds. Registration mimics core append: lanes, source
// length, global version and the type lane version all move together.

function makeFreshState() {
  const byType = new Map();
  byType.gets = 0;
  const mapGet = byType.get.bind(byType);
  byType.get = (key) => { byType.gets++; return mapGet(key); };
  const index = {
    __spacefaceEntityIndexV1: true,
    ready: true,
    version: 1,
    laneEpoch: 0,
    laneVersions: {},
    _indexedIds: new Set(),
    _sourceList: null,
    _sourceLength: -1,
    byType,
    byTag: new Map(),
    physicsBodies: [],
  };
  const state = {
    playerId: 1,
    entities: new Map(),
    entityList: [],
    entityIndex: index,
    simTime: 0,
    tick: 0,
  };
  index._sourceList = state.entityList;
  return state;
}

function register(state, entity) {
  const index = state.entityIndex;
  state.entities.set(entity.id, entity);
  state.entityList.push(entity);
  index._indexedIds.add(entity.id);
  let set = index.byType.get(entity.type);
  if (!set) { set = new Set(); index.byType.set(entity.type, set); }
  set.add(entity);
  index._sourceLength = state.entityList.length;
  index.version++;
  const key = typeVersionKey(entity.type);
  index.laneVersions[key] = (index.laneVersions[key] || 0) + 1;
}

function pilotAt(x, z, radius = 6) {
  return { id: 1, type: 'ship', alive: true, pos: { x, z }, vel: { x: 0, z: 0 }, radius };
}

function rockAt(id, x, z, radius) {
  return { id, type: 'asteroid', alive: true, pos: { x, z }, vel: { x: 0, z: 0 }, radius };
}

// Hand-derived first clear seat for pilot(0,0,r6) / blocker(300,0,r20) /
// seat r12 at proposed (300,0): floor 72 <= initial 300, so the ring search
// runs at r=300. Lane turns are (lane odd ? +1 : -1) * ceil(lane/2) * PI/32:
// lane 0 dist 0, lanes 1/2 (|turn| PI/32) chord 2*300*sin(PI/64) ~= 29.4
// < 12+20+8 blocked, lane 3 turn +PI/16 chord ~= 58.8 clear. Lane 4 (-PI/16)
// mirrors lane 3 across the x-axis.
const LANE3 = { x: 300 * Math.cos(Math.PI / 16), z: 300 * Math.sin(Math.PI / 16) };
const LANE4 = { x: 300 * Math.cos(Math.PI / 16), z: -300 * Math.sin(Math.PI / 16) };

function nearSeat(actual, expected, label) {
  assert.ok(actual, `${label}: a seat was offered`);
  assert.ok(Math.abs(actual.x - expected.x) < 1e-9, `${label}: x ${actual.x} != ${expected.x}`);
  assert.ok(Math.abs(actual.z - expected.z) < 1e-9, `${label}: z ${actual.z} != ${expected.z}`);
}

test('blocked gate search enumerates the roster once per epoch, not per probe', () => {
  const state = makeFreshState();
  register(state, pilotAt(0, 0));
  register(state, rockAt(9, 0, 0, 1500));
  state.entityIndex.byType.gets = 0;
  // One proposed probe + 81 ring probes, every one blocked by the giant rock.
  assert.equal(findSwarmArrival(state, { x: 300, z: 0 }, 12), null, 'entirely obstructed gate defers');
  // One enumeration costs one byType get per solid type (5). A per-probe
  // re-enumeration mutant reads >= 5 * 82 = 410 times here.
  assert.ok(state.entityIndex.byType.gets > 0, 'the roster was enumerated');
  assert.ok(
    state.entityIndex.byType.gets <= 25,
    `roster enumerated once per epoch, not per probe (gets=${state.entityIndex.byType.gets})`,
  );
});

test('initial arena seat matches the hand-derived ring walk (fresh index)', () => {
  const state = makeFreshState();
  register(state, pilotAt(0, 0));
  register(state, rockAt(9, 300, 0, 20));
  nearSeat(findSwarmArrival(state, { x: 300, z: 0 }, 12), LANE3, 'initial arena');
});

test('initial arena seat is identical on the stale-index fallback walk', () => {
  const pilot = pilotAt(0, 0);
  const state = { playerId: 1, entities: new Map([[1, pilot], [9, rockAt(9, 300, 0, 20)]]), simTime: 0, tick: 0 };
  nearSeat(findSwarmArrival(state, { x: 300, z: 0 }, 12), LANE3, 'fallback walk');
});

test('gate arrival between searches is seen live — no stale roster seat', () => {
  const state = makeFreshState();
  register(state, pilotAt(0, 0));
  register(state, rockAt(9, 300, 0, 20));
  nearSeat(findSwarmArrival(state, { x: 300, z: 0 }, 12), LANE3, 'before arrival');

  // A new body registers exactly on the previously offered seat.
  register(state, rockAt(10, LANE3.x, LANE3.z, 20));
  state.entityIndex.byType.gets = 0;
  nearSeat(findSwarmArrival(state, { x: 300, z: 0 }, 12), LANE4, 'after gate arrival');
  assert.ok(
    state.entityIndex.byType.gets <= 25,
    `new epoch enumerated once (gets=${state.entityIndex.byType.gets})`,
  );
});

test('elite pass entity registers as a live obstacle for the next arrival', () => {
  const state = makeFreshState();
  register(state, pilotAt(0, 0));
  register(state, rockAt(9, 300, 0, 20));
  nearSeat(findSwarmArrival(state, { x: 300, z: 0 }, 12), LANE3, 'before elite pass');

  const elite = {
    id: 99, type: 'ship', alive: true,
    pos: { x: LANE3.x, z: LANE3.z }, vel: { x: 0, z: 0 }, radius: 20,
    data: { runRole: 'elite', swarmAffix: 'shielded' },
  };
  register(state, elite);
  nearSeat(findSwarmArrival(state, { x: 300, z: 0 }, 12), LANE4, 'after elite pass');
});

// --- space level lifetime: initial build, gate arrival, restart -------------

function spaceState(arenaId, seed, token, pilotXY) {
  const pilot = pilotAt(pilotXY.x, pilotXY.z, 10);
  return {
    playerId: 1,
    entities: new Map([[1, pilot]]),
    simTime: 0,
    tick: 0,
    run: {
      kind: 'survival', phase: 'active', ruleset: 'swarm',
      arenaId, seed, retireToken: token,
    },
  };
}

function expectedLevelAt(arenaId, pilotXY) {
  const local = spaceLevelFor(arenaId, { x: 0, z: 0 });
  const start = local && local.start ? local.start : { x: 0, z: 0 };
  return { x: pilotXY.x - start.x, z: pilotXY.z - start.z };
}

function gateSeatOf(state, level, label) {
  const gate = level.gates[0];
  assert.ok(gate, `${label}: authored gate exists`);
  // Ordinary hulls arrive a fight's length from the pilot; a capital takes the gate's own runway,
  // so it is the read of the authored gate. Park the pilot far off so the minimum-arrival skip
  // cannot fire; the first lateral seat (offset 0) is then the hand-derived expectation:
  // gate.pos + gate.dir * (radius 12 + 64).
  const pilot = state.entities.get(state.playerId);
  pilot.pos = { x: level.at.x + 10000, z: level.at.z + 10000 };
  const seat = findSpaceGateArrival(state, level, 12, { gate: gate.gate, capital: true });
  assert.ok(seat, `${label}: gate seat offered`);
  assert.equal(seat.gateId, gate.id, `${label}: authored gate serves the arrival`);
  assert.equal(seat.gateGroup, gate.gate, `${label}: gate group agrees`);
  assert.ok(Math.abs(seat.x - (gate.pos.x + gate.dir.x * 76)) < 1e-9, `${label}: seat x`);
  assert.ok(Math.abs(seat.z - (gate.pos.z + gate.dir.z * 76)) < 1e-9, `${label}: seat z`);
}

test('initial space level anchors the start pocket on the pilot, ensure is idempotent', () => {
  const pilotXY = { x: 1000, z: 2000 };
  const state = spaceState('cryo_drift', 7, 'run-1', pilotXY);
  assert.equal(activeSwarmSpaceLevel(state), null, 'no level before first plan');
  const level = ensureSwarmSpaceLevel(state);
  assert.ok(level, 'level built');
  assert.equal(level.arenaId, 'cryo_drift');
  assert.equal(level.token, 'run-1');
  assert.equal(level.seed, 7);
  const at = expectedLevelAt('cryo_drift', pilotXY);
  assert.ok(Math.abs(level.at.x - at.x) < 1e-6, `anchored x ${level.at.x} != ${at.x}`);
  assert.ok(Math.abs(level.at.z - at.z) < 1e-6, `anchored z ${level.at.z} != ${at.z}`);
  assert.ok(Math.abs(level.start.x - pilotXY.x) < 1e-6, 'start pocket is the pilot launch point');
  assert.ok(Math.abs(level.start.z - pilotXY.z) < 1e-6, 'start pocket is the pilot launch point');
  assert.strictEqual(ensureSwarmSpaceLevel(state), level, 'second ensure in same epoch builds nothing');
  gateSeatOf(state, level, 'initial arena gate arrival');
});

test('restart with a different level never serves the previous level geometry', () => {
  const state = spaceState('cryo_drift', 7, 'run-1', { x: 1000, z: 2000 });
  const first = ensureSwarmSpaceLevel(state);
  assert.ok(first, 'first level built');

  // Retry/new run on the same state object, different arena + seed + token.
  state.run = {
    kind: 'survival', phase: 'active', ruleset: 'swarm',
    arenaId: 'lagrange_crucible', seed: 9, retireToken: 'run-2',
  };
  const pilot = state.entities.get(state.playerId);
  pilot.pos = { x: -500, z: 300 };

  assert.equal(activeSwarmSpaceLevel(state), null, 'stale level is not served after restart');
  const second = ensureSwarmSpaceLevel(state);
  assert.ok(second, 'second level built');
  assert.notStrictEqual(second, first, 'a different level object');
  assert.equal(second.arenaId, 'lagrange_crucible');
  assert.equal(second.token, 'run-2');
  assert.equal(second.seed, 9);
  const at = expectedLevelAt('lagrange_crucible', { x: -500, z: 300 });
  assert.ok(Math.abs(second.at.x - at.x) < 1e-6, `re-anchored x ${second.at.x} != ${at.x}`);
  assert.ok(Math.abs(second.at.z - at.z) < 1e-6, `re-anchored z ${second.at.z} != ${at.z}`);
  gateSeatOf(state, second, 'restarted arena gate arrival');

  forgetSwarmSpaceLevel(state);
  assert.equal(activeSwarmSpaceLevel(state), null, 'forgotten level is gone');
});

// --- duplicated registration must not double-apply ----------------------------

test('duplicated spawn registration stamps the role anchor field exactly once', () => {
  const handlers = new Map();
  const bus = {
    on(event, fn) {
      if (!handlers.has(event)) handlers.set(event, []);
      handlers.get(event).push(fn);
      return () => {};
    },
    emit(event, payload) {
      for (const fn of handlers.get(event) || []) fn(payload);
    },
  };
  const anchored = [];
  const registry = {
    get: (name) => (name === 'fields'
      ? { _registerAnchoredField: (entity) => anchored.push(entity.id) }
      : null),
  };
  const state = { run: { kind: 'survival', phase: 'active', wave: 1 } };
  const problem = swarmRoleProblem('anchor');
  assert.ok(problem && problem.enemyId, 'anchor role problem authored');
  const entity = { id: 42, alive: true, data: { enemyTypeId: problem.enemyId } };

  assert.equal(bindSwarmRoleProblems({ state, bus, registry }), true, 'role problems bound');
  try {
    bus.emit('entity:spawned', { entity });
    assert.deepEqual(anchored, [42], 'anchor field registered on first spawn');
    assert.equal(entity.data.runRole, 'anchor', 'role stamped');
    const fieldAfterFirst = entity.data.fieldAnchor;
    assert.ok(fieldAfterFirst, 'anchor field data present');

    bus.emit('entity:spawned', { entity });
    assert.deepEqual(anchored, [42], 'duplicate registration does not re-register');
    assert.strictEqual(entity.data.fieldAnchor, fieldAfterFirst, 'anchor field not rebuilt');
  } finally {
    unbindSwarmRoleProblems();
  }
});
