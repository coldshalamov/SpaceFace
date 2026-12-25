import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { createGameState } from '../src/core/gameState.js';
import { syncEntityTypeLaneMembership } from '../src/core/coreSystem.js';
import { allocateEntityId, makeEntity } from '../src/core/entity.js';
import { resetEntityTransforms } from '../src/core/transformTable.js';
import { mulberry32 } from '../src/core/rng.js';
import {
  queryLane, queryTypes, queryTagged, queryMapCandidates, queryVersion, walkEntityQuery, registerEntityTag, syncEntityTags,
  setEntityQueryVerify, entityIndexFresh, typeVersionKey, tagVersionKey, QUERY_LANES, QUERY_LANE_TYPES,
  auditEntityQueries, entityListWalkCount,
} from '../src/core/entityQuery.js';

const TYPES = ['ship', 'drone', 'station', 'asteroid', 'wreck', 'pickup', 'payload', 'projectile', 'fx',
  'beacon', 'freighter', 'mine'];
const markedTag = (e) => !!(e.data && e.data.queryTestMarked === true);
registerEntityTag('queryTest:marked', markedTag);
const typeTag = (e) => e.type === 'ship' && !!(e.data && e.data.queryTestHeavy === true);
registerEntityTag('queryTest:heavyShip', typeTag);

const ids = (rows) => rows.map((e) => `${e.type}#${e.id}`);

function checkAll(state, label) {
  const got = [], want = [];
  for (const order of ['list', 'map']) {
    for (const lane of QUERY_LANES) {
      const types = QUERY_LANE_TYPES[lane];
      queryLane(state, lane, got, order);
      walkEntityQuery(state, (e) => types.includes(e.type), want, order);
      assert.deepEqual(ids(got), ids(want), `${label}: queryLane(${lane}) ${order}`);
    }
    for (const type of TYPES) {
      queryTypes(state, type, got, order);
      walkEntityQuery(state, (e) => e.type === type, want, order);
      assert.deepEqual(ids(got), ids(want), `${label}: queryTypes(${type}) ${order}`);
    }
    queryTypes(state, ['beacon', 'ship', 'wreck'], got, order);
    walkEntityQuery(state, (e) => e.type === 'beacon' || e.type === 'ship' || e.type === 'wreck', want, order);
    assert.deepEqual(ids(got), ids(want), `${label}: queryTypes(multi) ${order}`);
    queryTagged(state, 'queryTest:marked', got, order);
    walkEntityQuery(state, markedTag, want, order);
    assert.deepEqual(ids(got), ids(want), `${label}: queryTagged(marked) ${order}`);
    queryTagged(state, 'queryTest:marked', got, order, 'shipLike');
    walkEntityQuery(state, e => markedTag(e) || e.type === 'ship' || e.type === 'drone', want, order);
    assert.deepEqual(ids(got), ids(want), `${label}: tagged and shipLike ${order}`);
    queryTagged(state, 'queryTest:heavyShip', got, order);
    walkEntityQuery(state, typeTag, want, order);
    assert.deepEqual(ids(got), ids(want), `${label}: queryTagged(heavyShip) ${order}`);
  }
}

function spawnSpec(rng, type) {
  return {
    type,
    pos: { x: Math.floor(rng() * 2000) - 1000, z: Math.floor(rng() * 2000) - 1000 },
    radius: 2,
    data: { queryTestMarked: rng() < 0.3, queryTestHeavy: rng() < 0.5 },
  };
}

function liveEntities(state) {
  return state.entityList.filter((e) => e && e.alive !== false && e.id !== state.playerId);
}

const ACCEPT = { preflight: () => true, commit: () => true, abort: () => true };

function runSequence(seed, steps) {
  const rng = mulberry32(seed);
  const sim = createSimulation({ seed });
  const { state, helpers } = sim;
  const pick = (rows) => rows[Math.floor(rng() * rows.length)];
  const history = [];
  // Two foreign list writes that cancel in length before any core write or reconcile are invisible
  // to the index's own freshness stamp (it is a length check), for lane readers and queries alike.
  // The generator reconciles in between instead of producing that sequence.
  let foreignPending = false;
  try {
    for (let i = 0; i < 30; i++) sim.spawn(spawnSpec(rng, pick(TYPES)));
    sim.step();
    checkAll(state, `seed ${seed} start`);
    for (let step = 0; step < steps; step++) {
      const roll = rng();
      const live = liveEntities(state);
      let op;
      const foreignListOp = roll >= 0.68 && roll < 0.80;
      if (foreignListOp && foreignPending) {
        op = 'step(reconcile)';
        sim.step();
        foreignPending = false;
      } else if (roll < 0.22 || live.length < 4) {
        op = 'spawn';
        sim.spawn(spawnSpec(rng, pick(TYPES)));
      } else if (roll < 0.32) {
        op = 'kill';
        pick(live).alive = false;
      } else if (roll < 0.40) {
        op = 'sweep';
        const n = 1 + Math.floor(rng() * 3);
        for (let k = 0; k < n; k++) pick(live).alive = false;
        sim.step();
      } else if (roll < 0.47) {
        op = 'removeImmediate';
        const e = pick(live);
        helpers.removeEntity(e.id, { immediate: true, index: state.entityList.indexOf(e) });
      } else if (roll < 0.53) {
        op = 'removeBatch';
        const at = new Set();
        for (let k = 0; k < 3; k++) at.add(Math.floor(rng() * state.entityList.length));
        const idx = [...at].filter((i) => state.entityList[i] && state.entityList[i].id !== state.playerId);
        helpers.removeEntitiesAtIndices(idx, rng() < 0.5 ? { immediate: true } : undefined);
        if (idx.length > 0) foreignPending = false;
      } else if (roll < 0.60) {
        op = 'typeFlip';
        const e = pick(live);
        e.type = pick(TYPES);
        syncEntityTypeLaneMembership(state.entityIndex, e);
      } else if (roll < 0.68) {
        op = 'marker';
        const e = pick(live);
        const index = state.entityIndex;
        const before = [index.version, index.classifiableVersion];
        e.data.queryTestMarked = !e.data.queryTestMarked;
        syncEntityTags(state, e);
        assert.deepEqual([index.version, index.classifiableVersion], before, 'tag sync never moves version/classifiableVersion');
      } else if (roll < 0.73) {
        op = 'foreignPush';
        const e = makeEntity({ id: allocateEntityId(state), ...spawnSpec(rng, pick(TYPES)) }, state.transforms);
        state.entities.set(e.id, e);
        state.entityList.push(e);
      } else if (roll < 0.78) {
        op = 'foreignSplice';
        const e = pick(live);
        const at = state.entityList.indexOf(e);
        e.alive = false;
        state.entities.delete(e.id);
        state.entityList.splice(at, 1);
      } else if (roll < 0.80) {
        op = 'foreignClear';
        state.entities.clear();
        resetEntityTransforms(state);
        state.entityList.length = 0;
        state.freeIds.length = 0;
        state.nextEntityId = 1;
        state.playerId = 0;
      } else if (roll < 0.86) {
        op = 'stagedCommit';
        const staged = helpers.stageEntitySpawn(spawnSpec(rng, pick(TYPES)));
        assert.equal(staged.commit(ACCEPT), true);
      } else if (roll < 0.89) {
        op = 'stagedAbort';
        const staged = helpers.stageEntitySpawn(spawnSpec(rng, pick(TYPES)));
        staged.abort();
      } else if (roll < 0.93) {
        op = 'foreignMapDeleteThenReadd';
        const e = pick(live);
        state.entities.delete(e.id);
        checkAll(state, `seed ${seed} step ${step} mid-${op}`);
        state.entities.set(e.id, e);
      } else {
        op = 'step';
        sim.step();
      }
      if (op === 'foreignPush' || op === 'foreignSplice' || op === 'foreignClear') foreignPending = true;
      else if (['spawn', 'sweep', 'removeImmediate', 'stagedCommit', 'stagedAbort', 'step'].includes(op)) foreignPending = false;
      history.push(op);
      checkAll(state, `seed ${seed} step ${step} after ${history.slice(-8).join('>')}`);
    }
  } finally {
    sim.dispose();
  }
}

test('random spawn/remove/type-flip/foreign mutation sequences: every query equals the full walk in both orders', () => {
  for (const seed of (process.env.EQ_SEEDS ? process.env.EQ_SEEDS.split(",").map(Number) : [777, 11, 4242, 90210])) runSequence(seed, Number(process.env.EQ_STEPS) || 260);
});

test('random sequences pass with the SF_QUERY_VERIFY cross-check and the per-tick audit on', () => {
  setEntityQueryVerify(true);
  try {
    runSequence(777, 200);
  } finally {
    setEntityQueryVerify(false);
  }
});

test('list order follows entityList after swap-pop removal, not spawn order', () => {
  const sim = createSimulation();
  try {
    const ships = [];
    for (let i = 0; i < 6; i++) ships.push(sim.spawn({ type: 'ship', pos: { x: i, z: 0 }, radius: 1 }));
    sim.helpers.removeEntity(ships[1].id, { immediate: true });
    const listOrder = sim.state.entityList.filter((e) => e.type === 'ship').map((e) => e.id);
    const spawnOrder = sim.state.entityIndex.ships.map((e) => e.id);
    assert.notDeepEqual(listOrder, spawnOrder, 'swap-pop moved the last ship into the vacated slot');
    assert.deepEqual(queryLane(sim.state, 'ships').map((e) => e.id), listOrder);
    assert.deepEqual(queryTypes(sim.state, 'ship').map((e) => e.id), listOrder);
    const mapOrder = [...sim.state.entities.values()].filter((e) => e.type === 'ship').map((e) => e.id);
    assert.deepEqual(queryLane(sim.state, 'ships', [], 'map').map((e) => e.id), mapOrder);
    assert.deepEqual(queryTypes(sim.state, 'ship', [], { order: 'map' }).map((e) => e.id), mapOrder);
  } finally {
    sim.dispose();
  }
});

test('dead members are never served; a stale index answers from the walk without being repaired', () => {
  const sim = createSimulation();
  try {
    const a = sim.spawn({ type: 'station', pos: { x: 0, z: 0 }, radius: 1 });
    const b = sim.spawn({ type: 'station', pos: { x: 5, z: 0 }, radius: 1 });
    b.alive = false;
    assert.deepEqual(queryLane(sim.state, 'stations').map((e) => e.id), [a.id]);
    const foreign = makeEntity({ id: allocateEntityId(sim.state), type: 'station', pos: { x: 9, z: 9 } }, sim.state.transforms);
    sim.state.entities.set(foreign.id, foreign);
    sim.state.entityList.push(foreign);
    assert.equal(entityIndexFresh(sim.state), false);
    const index = sim.state.entityIndex;
    const before = { version: index.version, epoch: index.laneEpoch, stations: index.stations.slice() };
    assert.deepEqual(queryLane(sim.state, 'stations').map((e) => e.id), [a.id, foreign.id]);
    assert.equal(queryVersion(sim.state, 'stations'), -1, 'a stale index never yields a latchable version');
    assert.equal(index.version, before.version);
    assert.equal(index.laneEpoch, before.epoch);
    assert.deepEqual(index.stations, before.stations);
  } finally {
    sim.dispose();
  }
});

test('queryVersion follows type and tag lanes; tags never move version or classifiableVersion', () => {
  const sim = createSimulation();
  try {
    const s = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 }, radius: 1, data: {} });
    const v0 = queryVersion(sim.state, [typeVersionKey('ship')]);
    assert.ok(v0 >= 0);
    sim.spawn({ type: 'asteroid', pos: { x: 3, z: 0 }, radius: 1 });
    assert.equal(queryVersion(sim.state, [typeVersionKey('ship')]), v0, 'an asteroid spawn leaves the ship type lane alone');
    sim.spawn({ type: 'ship', pos: { x: 6, z: 0 }, radius: 1 });
    const v1 = queryVersion(sim.state, typeVersionKey('ship'));
    assert.ok(v1 > v0);
    const index = sim.state.entityIndex;
    const t0 = queryVersion(sim.state, tagVersionKey('queryTest:marked'));
    const versions = [index.version, index.classifiableVersion];
    s.data.queryTestMarked = true;
    assert.equal(syncEntityTags(sim.state, s), true);
    assert.ok(queryVersion(sim.state, tagVersionKey('queryTest:marked')) > t0);
    assert.deepEqual([index.version, index.classifiableVersion], versions);
    assert.deepEqual(queryTagged(sim.state, 'queryTest:marked').map((e) => e.id), [s.id]);
    assert.equal(syncEntityTags(sim.state, s), false, 'unchanged marker is a no-op');
  } finally {
    sim.dispose();
  }
});

test('a tag registered after the index exists backfills on first use, then tracks spawns and removals', () => {
  const sim = createSimulation();
  try {
    const a = sim.spawn({ type: 'payload', pos: { x: 0, z: 0 }, radius: 1, data: { queryTestLate: true } });
    sim.spawn({ type: 'payload', pos: { x: 1, z: 0 }, radius: 1, data: {} });
    const late = (e) => !!(e.data && e.data.queryTestLate);
    registerEntityTag('queryTest:late', late);
    assert.deepEqual(queryTagged(sim.state, 'queryTest:late').map((e) => e.id), [a.id]);
    const c = sim.spawn({ type: 'pickup', pos: { x: 2, z: 0 }, radius: 1, data: { queryTestLate: true } });
    assert.deepEqual(queryTagged(sim.state, 'queryTest:late').map((e) => e.id), [a.id, c.id]);
    sim.helpers.removeEntity(a.id, { immediate: true });
    assert.deepEqual(queryTagged(sim.state, 'queryTest:late').map((e) => e.id), [c.id]);
    assert.equal(sim.state.entityIndex.byTag.get('queryTest:late').has(a), false);
    assert.throws(() => registerEntityTag('queryTest:late', (e) => !!e), /different predicate/);
  } finally {
    sim.dispose();
  }
});

test('volatile and data-keyed lanes are refused', () => {
  const sim = createSimulation();
  try {
    for (const lane of ['aiShips', 'weaponShips', 'gates', 'dockStations', 'mineables', 'collidables', 'movables']) {
      assert.throws(() => queryLane(sim.state, lane), /not a queryable lane/);
    }
    assert.throws(() => queryTagged(sim.state, 'queryTest:nope'), /not registered/);
  } finally {
    sim.dispose();
  }
});

test('the verify mode throws when a lane diverges from the walk (unsynced type flip)', () => {
  const sim = createSimulation();
  setEntityQueryVerify(true);
  try {
    sim.spawn({ type: 'ship', pos: { x: 0, z: 0 }, radius: 1 });
    const w = sim.spawn({ type: 'ship', pos: { x: 1, z: 0 }, radius: 1 });
    auditEntityQueries(sim.state);
    w.type = 'wreck';
    assert.throws(() => queryLane(sim.state, 'wrecks'), /entity query mismatch/);
    syncEntityTypeLaneMembership(sim.state.entityIndex, w);
    auditEntityQueries(sim.state);
  } finally {
    setEntityQueryVerify(false);
    sim.dispose();
  }
});

test('a mid-step foreign push stays visible: the sweep no longer stamps the index synced over it', () => {
  let pushed = null;
  const pusher = {
    name: 'queryTestForeignPusher',
    update(dt, state) {
      if (pushed || state.tick !== 3) return;
      pushed = makeEntity({ id: allocateEntityId(state), type: 'beacon', pos: { x: 4, z: 4 } }, state.transforms);
      state.entities.set(pushed.id, pushed);
      state.entityList.push(pushed);
    },
  };
  const sim = createSimulation({ systems: [pusher] });
  try {
    const a = sim.spawn({ type: 'beacon', pos: { x: 0, z: 0 }, radius: 1 });
    for (let i = 0; i < 3; i++) sim.step();
    assert.ok(pushed, 'the pusher ran inside a step');
    assert.equal(entityIndexFresh(sim.state), false, 'the sweep leaves the pushed list unsynced');
    assert.deepEqual(queryTypes(sim.state, 'beacon').map((e) => e.id), [a.id, pushed.id]);
    sim.step();
    assert.equal(entityIndexFresh(sim.state), true, 'the next preStep rebuilt the index');
    assert.ok(sim.state.entityIndex.byType.get('beacon').has(pushed));
    assert.deepEqual(queryTypes(sim.state, 'beacon').map((e) => e.id), [a.id, pushed.id]);
  } finally {
    sim.dispose();
  }
});

test('full stepping states are ready after creation and hydrate; typed lanes serve caller order without scans', () => {
  const sim = createSimulation({ seed: 5150 });
  try {
    const { state } = sim;
    assert.ok(state.entityIndex && state.entityIndex.ready === true,
      'core creation leaves a full stepping state ready before its first spawn or step');
    assert.equal(entityIndexFresh(state), true);
    const walks0 = entityListWalkCount();
    assert.deepEqual(queryLane(state, 'ships'), []);
    assert.deepEqual(queryTypes(state, ['station', 'ship']), []);
    assert.deepEqual(queryTagged(state, 'queryTest:marked'), []);
    assert.equal(entityListWalkCount() - walks0, 0, 'empty healthy state serves lanes without walks');

    const station = sim.spawn({ type: 'station', pos: { x: 30, z: 0 }, radius: 3, data: {} });
    const shipA = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 }, radius: 2, data: { queryTestMarked: true } });
    const shipB = sim.spawn({ type: 'ship', pos: { x: 10, z: 0 }, radius: 2, data: {} });
    const probe = [];
    for (let i = 0; i < 4; i++) {
      checkAll(state, `healthy caller-order pass ${i}`);
      queryLane(state, 'ships', probe);
      queryLane(state, 'ships', probe, 'map');
      queryTypes(state, ['station', 'ship'], probe);
      queryTypes(state, ['station', 'ship'], probe, 'map');
      queryTagged(state, 'queryTest:marked', probe);
      queryTagged(state, 'queryTest:marked', probe, 'map');
      assert.deepEqual(queryTypes(state, ['station', 'ship'], probe).map((e) => e.id), [station.id, shipA.id, shipB.id]);
      assert.deepEqual(queryTypes(state, ['station', 'ship'], probe, 'map').map((e) => e.id), [station.id, shipA.id, shipB.id]);
    }
    const probeWalks = entityListWalkCount();
    for (let i = 0; i < 4; i++) {
      queryLane(state, 'ships', probe);
      queryLane(state, 'ships', probe, 'map');
      queryTypes(state, ['station', 'ship'], probe);
      queryTypes(state, ['station', 'ship'], probe, 'map');
      queryTagged(state, 'queryTest:marked', probe);
      queryTagged(state, 'queryTest:marked', probe, 'map');
    }
    assert.equal(entityListWalkCount() - probeWalks, 0, 'repeated healthy queries never walk the roster');

    // Swap-pop retirement keeps the list order distinct from the Map/spawn order.
    assert.equal(sim.helpers.removeEntity(shipA.id, { immediate: true }), true);
    assert.deepEqual(queryLane(state, 'ships').map((e) => e.id), [shipB.id]);
    assert.deepEqual(queryTypes(state, ['station', 'ship'], [], 'map').map((e) => e.id), [station.id, shipB.id]);
  } finally {
    sim.dispose();
  }

  // Hydrate a populated stepping state directly (save-restore shape): core init builds the
  // typed lanes once and the state is readable without waiting for a step or spawn.
  const hydrated = createGameState(5151);
  hydrated.mode = 'flight';
  const specs = [
    { type: 'ship', pos: { x: 0, z: 0 }, radius: 2, data: {} },
    { type: 'station', pos: { x: 20, z: 0 }, radius: 4, data: {} },
    { type: 'asteroid', pos: { x: 40, z: 0 }, radius: 5, data: {} },
  ];
  for (const spec of specs) {
    const e = makeEntity({ id: allocateEntityId(hydrated), ...spec }, hydrated.transforms);
    hydrated.entities.set(e.id, e);
    hydrated.entityList.push(e);
  }
  const hsim = createSimulation({ state: hydrated, seed: 5151 });
  try {
    assert.equal(entityIndexFresh(hydrated), true, 'hydrated stepping state is ready at core init');
    checkAll(hydrated, 'hydrated at core init');
    checkAll(hydrated, 'hydrated lanes');
    const hydratedProbe = [];
    const probeWalks = entityListWalkCount();
    for (const order of ['list', 'map']) {
      queryLane(hydrated, 'ships', hydratedProbe, order);
      queryTypes(hydrated, ['station', 'asteroid'], hydratedProbe, order);
      queryTagged(hydrated, 'queryTest:marked', hydratedProbe, order);
    }
    assert.equal(entityListWalkCount() - probeWalks, 0, 'hydrated healthy state serves lanes without walks');
  } finally {
    hsim.dispose();
  }
});

test('array-only and genuinely partial indexed states answer through the walk oracle', () => {
  const ship = makeEntity({ id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, data: { queryTestMarked: true } }, null);
  const station = makeEntity({ id: 2, type: 'station', alive: true, pos: { x: 5, z: 0 }, data: {} }, null);
  const entities = new Map([[ship.id, ship], [station.id, station]]);
  const states = [
    { entities, entityList: [ship, station] },
    { entities, entityList: [ship, station], entityIndex: { __spacefaceEntityIndexV1: true, ready: true, version: 2, ships: [ship] } },
  ];
  for (const state of states) {
    assert.equal(entityIndexFresh(state), false);
    for (const order of ['list', 'map']) {
      const got = [];
      for (const lane of QUERY_LANES) {
        queryLane(state, lane, got, order);
        const types = QUERY_LANE_TYPES[lane];
        assert.deepEqual(got, walkEntityQuery(state, (e) => types.includes(e.type), [], order), `${lane} ${order}`);
      }
      queryTypes(state, ['station', 'ship'], got, order);
      assert.deepEqual(got.map((e) => e.id), [1, 2], `types ${order}`);
      queryTagged(state, 'queryTest:marked', got, order);
      assert.deepEqual(got.map((e) => e.id), [1], `tag ${order}`);
    }
  }
});

test('a partial marked index on a hydrated state is reconciled once instead of trusted', () => {
  const state = createGameState(6161);
  state.mode = 'flight';
  const ship = makeEntity({ id: allocateEntityId(state), type: 'ship', pos: { x: 0, z: 0 }, radius: 2, data: {} }, state.transforms);
  state.entities.set(ship.id, ship);
  state.entityList.push(ship);
  state.entityIndex = { __spacefaceEntityIndexV1: true, ready: true, version: 9, ships: [] };
  const sim = createSimulation({ state });
  try {
    assert.equal(entityIndexFresh(state), true, 'core rebuilt the partial index to a fresh full one');
    assert.deepEqual(queryLane(state, 'ships').map((e) => e.id), [ship.id]);
    assert.ok(state.entityIndex.byType.get('ship').has(ship));
    assert.ok(state.entityIndex.version > 9, 'the rebuild published a new membership version');
  } finally {
    sim.dispose();
  }
});

test('same-size Map replacement and hydrate again never serve the previous occupant', () => {
  const sim = createSimulation({ seed: 8282 });
  try {
    const { state } = sim;
    const keep = sim.spawn({ type: 'station', pos: { x: 30, z: 0 }, radius: 3, data: {} });
    const retire = sim.spawn({ type: 'ship', pos: { x: 15, z: 0 }, radius: 2, data: {} });
    const replaced = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 }, radius: 2, data: {} });
    sim.step();
    assert.equal(sim.helpers.removeEntity(retire.id, { immediate: true }), true);
    checkAll(state, 'after live core spawn and retire');

    // Replace the Map entry in place without changing its size, and put the new occupant in
    // the same list slot: the index must never answer with the previous occupant.
    const replacement = makeEntity({
      id: replaced.id, type: 'ship', pos: { x: 4, z: 6 }, radius: 2, data: {},
    }, state.transforms);
    const at = state.entityList.indexOf(replaced);
    state.entityList[at] = replacement;
    state.entities.set(replaced.id, replacement);
    checkAll(state, 'after same-size replacement before step');
    assert.equal(queryLane(state, 'ships').includes(replaced), false, 'list order never serves the old occupant');
    assert.equal(queryLane(state, 'ships', [], 'map').includes(replaced), false, 'map order never serves the old occupant');
    assert.deepEqual(queryLane(state, 'ships').map((e) => e.id), [replacement.id]);
    assert.equal(entityIndexFresh(state), false, 'the failed position lookup marks list freshness lost');

    // Hydrate again through core's next step: reconcile once, then both orders see the replacement.
    sim.step();
    assert.equal(entityIndexFresh(state), true, 'the next core step reconciles the lost freshness once');
    checkAll(state, 'after rehydrate step');
    assert.ok(queryLane(state, 'ships').includes(replacement));
    assert.equal(queryLane(state, 'ships', [], 'map').includes(replaced), false);
    assert.deepEqual(queryTypes(state, 'station').map((e) => e.id), [keep.id]);

    // A Map-only same-size replacement still answers from the Map walk in Map order and from
    // the untouched list in list order, never claiming a stale lane occupant for the Map.
    const mapOnly = makeEntity({
      id: replacement.id, type: 'ship', pos: { x: 8, z: 2 }, radius: 2, data: {},
    }, state.transforms);
    state.entities.set(replacement.id, mapOnly);
    checkAll(state, 'after Map-only same-size replacement');
    assert.deepEqual(queryLane(state, 'ships', [], 'map'), [mapOnly]);
    assert.deepEqual(queryLane(state, 'ships'), [replacement]);
  } finally {
    sim.dispose();
  }
});

test('map-order gathers equal the walk for ordered, overlapping, reversed, flipped and reinserted candidates', () => {
  const sim = createSimulation({ seed: 1218 });
  try {
    const { state } = sim;
    const ships = [], stations = [];
    for (let i = 0; i < 48; i++) {
      ships.push(sim.spawn({ type: 'ship', pos: { x: i * 3, z: 0 }, radius: 2, data: { queryTestMarked: i % 3 === 0 } }));
      if (i % 2 === 0) stations.push(sim.spawn({ type: 'station', pos: { x: i * 3 + 1, z: 5 }, radius: 3, data: {} }));
    }
    const shipPred = (e) => e.type === 'ship';
    const eitherPred = (e) => e.type === 'ship' || e.type === 'station';
    const assertMapWalk = (got, pred, label) => {
      const want = walkEntityQuery(state, pred, [], 'map');
      assert.equal(got.length, want.length, `${label}: length`);
      for (let i = 0; i < want.length; i++) assert.equal(got[i], want[i], `${label}: identity/order at ${i}`);
    };

    // Long ordered single type: the sequences arrive already in Map order.
    assertMapWalk(queryLane(state, 'ships', [], 'map'), shipPred, 'long ordered lane');
    assertMapWalk(queryTypes(state, 'ship', [], 'map'), shipPred, 'long ordered types');
    assertMapWalk(queryTypes(state, ['ship'], [], 'map'), shipPred, 'long ordered types array');
    assertMapWalk(queryTagged(state, 'queryTest:marked', [], 'map'), markedTag, 'long ordered tag');

    // Overlapping and repeated type lanes collect the same members twice.
    assertMapWalk(queryTypes(state, ['ship', 'station', 'ship'], [], 'map'), eitherPred, 'repeated type lane');
    assertMapWalk(queryTypes(state, ['station', 'ship', 'station', 'ship'], [], 'map'), eitherPred, 'overlapping repeated lanes');
    assertMapWalk(queryLane(state, 'shipLike', [], 'map'), (e) => e.type === 'ship' || e.type === 'drone', 'shipLike lane');

    // Duplicate and overlapping candidate segments, and fully reversed candidates.
    assertMapWalk(
      queryMapCandidates(state, [...stations, ...ships, ...stations.slice(0, 5), ...ships.slice(10, 15)], eitherPred, []),
      eitherPred, 'overlapping candidates');
    assertMapWalk(
      queryMapCandidates(state, ships.flatMap((s) => [s, s]), shipPred, []),
      shipPred, 'adjacent duplicate candidates');
    assertMapWalk(
      queryMapCandidates(state, [...ships, ...stations].reverse(), eitherPred, []),
      eitherPred, 'reversed candidates');

    // Type flip keeps the Map sequence; only the lanes move.
    const flipped = ships[5];
    flipped.type = 'wreck';
    syncEntityTypeLaneMembership(state.entityIndex, flipped);
    assertMapWalk(queryTypes(state, 'ship', [], 'map'), shipPred, 'ship after flip out');
    assertMapWalk(queryTypes(state, 'wreck', [], 'map'), (e) => e.type === 'wreck', 'wreck after flip in');
    assertMapWalk(queryLane(state, 'wrecks', [], 'map'), (e) => e.type === 'wreck', 'wrecks lane after flip');
    flipped.type = 'ship';
    syncEntityTypeLaneMembership(state.entityIndex, flipped);
    assertMapWalk(queryTypes(state, 'ship', [], 'map'), shipPred, 'ship after flip back');

    // Removal followed by reinsertion: while deleted, the indexed-size check
    // answers from the walk; re-adding moves the entity to the end of Map order
    // and the restamped sequences must place it there.
    const moved = ships[0];
    state.entities.delete(moved.id);
    assertMapWalk(queryLane(state, 'ships', [], 'map'), shipPred, 'ships while deleted');
    state.entities.set(moved.id, moved);
    const reinserted = queryLane(state, 'ships', [], 'map');
    assertMapWalk(reinserted, shipPred, 'ships after reinsertion');
    assert.equal(reinserted[reinserted.length - 1], moved, 'reinserted entity ends Map order');

    // Empty then shorter queries over the same scratch: stale packed keys past
    // the new n must not leak into the answer.
    assertMapWalk(queryTypes(state, 'pickup', [], 'map'), (e) => e.type === 'pickup', 'empty pickup query');
    assert.deepEqual(queryMapCandidates(state, [], shipPred, []), [], 'empty candidates');
    assert.deepEqual(queryMapCandidates(state, [moved], shipPred, []), [moved], 'shorter single candidate');
    assertMapWalk(queryTypes(state, 'station', [], 'map'), (e) => e.type === 'station', 'shorter station query');

    // Same-size occupant replacement: the lane member is no longer the Map's
    // occupant for its id, so the gather falls back and serves the replacement.
    const retired = ships[1];
    const replacement = makeEntity({
      id: retired.id, type: 'ship', pos: { x: 4, z: 6 }, radius: 2, data: {},
    }, state.transforms);
    state.entities.set(retired.id, replacement);
    const replaced = queryLane(state, 'ships', [], 'map');
    assertMapWalk(replaced, shipPred, 'ships after same-size replacement');
    assert.ok(replaced.includes(replacement), 'replacement served');
    assert.equal(replaced.includes(retired), false, 'previous occupant never served');
    assertMapWalk(queryTypes(state, 'ship', [], 'map'), shipPred, 'types after same-size replacement');
  } finally {
    sim.dispose();
  }
});

test('map-order gather sorts only inverted packed keys: ordered skips the sort, reversed takes it once', () => {
  const sim = createSimulation({ seed: 1219 });
  try {
    const { state } = sim;
    const ships = [];
    for (let i = 0; i < 32; i++) {
      ships.push(sim.spawn({ type: 'ship', pos: { x: i * 3, z: 0 }, radius: 2, data: {} }));
      if (i % 2 === 0) sim.spawn({ type: 'station', pos: { x: i * 3 + 1, z: 5 }, radius: 3, data: {} });
    }
    const shipPred = (e) => e.type === 'ship';
    // Isolated observation: wrap the typed-array sort only around the three
    // synchronous queries below and restore the prototype in finally.
    const sortHost = Float64Array.prototype;
    const hadOwnSort = Object.prototype.hasOwnProperty.call(sortHost, 'sort');
    const originalSort = sortHost.sort;
    let sortCalls = 0;
    let ordered, reversed, duplicated, orderedSorts, reversedSorts, duplicatedSorts;
    sortHost.sort = function (cmp) { sortCalls++; return originalSort.call(this, cmp); };
    try {
      ordered = queryLane(state, 'ships', [], 'map');
      orderedSorts = sortCalls;
      sortCalls = 0;
      reversed = queryMapCandidates(state, [...ships].reverse(), shipPred, []);
      reversedSorts = sortCalls;
      sortCalls = 0;
      duplicated = queryMapCandidates(state, ships.flatMap((s) => [s, s]), shipPred, []);
      duplicatedSorts = sortCalls;
    } finally {
      if (hadOwnSort) sortHost.sort = originalSort;
      else delete sortHost.sort;
    }
    assert.equal(orderedSorts, 0, 'already-ordered packed keys skip the sort');
    assert.equal(reversedSorts, 1, 'reversed candidates sort exactly once');
    assert.equal(duplicatedSorts, 0, 'adjacent equal-sequence duplicates keep packed keys increasing and skip the sort');
    const want = walkEntityQuery(state, shipPred, [], 'map');
    for (const [label, got] of [['ordered', ordered], ['reversed', reversed], ['duplicated', duplicated]]) {
      assert.equal(got.length, want.length, `${label}: length`);
      for (let i = 0; i < want.length; i++) assert.equal(got[i], want[i], `${label}: identity/order at ${i}`);
    }
  } finally {
    sim.dispose();
  }
});

test('late tags above 32 are independent on spawn, marker changes and removal', t => {
  const sim = createSimulation({ systems: [] });
  t.after(() => sim.dispose());
  const { state } = sim;
  const first = sim.spawn({ type: 'ship', data: { badge: 1 } });
  const tags = Array.from({ length: 34 }, (_, i) =>
    registerEntityTag('queryTest:badge' + i, e => e.data?.badge === i));
  for (const tag of tags) queryTagged(state, tag);
  const second = sim.spawn({ type: 'ship', data: { badge: 33 } });
  assert.deepEqual(queryTagged(state, tags[33]).map(e => e.id), [second.id]);
  first.data.badge = 33;
  syncEntityTags(state, first);
  assert.equal(queryTagged(state, tags[1]).length, 0);
  sim.helpers.removeEntity(second.id, { immediate: true });
  assert.deepEqual([...state.entityIndex.byTag.get(tags[33])].map(e => e.id), [first.id]);
});
