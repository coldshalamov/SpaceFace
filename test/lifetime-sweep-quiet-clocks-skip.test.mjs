import { makeEntity } from '../src/core/entity.js';
import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import { beginDirtyTick, markDirty, DIRTY } from '../src/core/dirtyJournal.js';
import { createSimulation } from '../src/core/sim.js';
import { projectileStoreFor } from '../src/core/projectileFlight.js';

function bootQuiet() {
  const state = createGameState(901);
  state.mode = 'flight';
  const bus = createBus();
  const helpers = {};
  core.init({ state, bus, helpers, registry: null });
  core._publishPresentation = () => {};
  const player = helpers.spawnEntity({
    type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    radius: 8, mass: 12, hull: 100, hullMax: 100, collides: true, team: 1,
  });
  state.playerId = player.id;
  player.ttl = Infinity;
  for (let i = 0; i < 8; i++) {
    const e = helpers.spawnEntity({
      type: 'ship', pos: { x: 100 + i * 10, z: 40 }, vel: { x: 0, z: 0 },
      radius: 8, mass: 10, hull: 80, hullMax: 80, collides: true, team: 2,
    });
    e.physicsSleeping = true;
    e.ttl = Infinity;
  }
  if (state.entityIndex) state.entityIndex.ready = true;
  return { state, helpers, player, bus };
}

test('quiet Ceres Infinity-ttl movers skip clocks walk without dropping corpses', () => {
  const { state } = bootQuiet();
  for (let i = 0; i < 12; i++) {
    beginDirtyTick(state, state.tick++);
    core.preStep(1 / 60, state);
    core.lifetimeSweep(1 / 60, state);
  }
  const alive = [...state.entities.values()].filter((e) => e.alive);
  assert.ok(alive.length >= 9, `expected quiet fleet still alive, got ${alive.length}`);
});

test('a late deadline and direct casualties retire once in descending order, preserving the pilot', () => {
  const { state, player, bus } = bootQuiet();
  const [, front, due, , rear] = state.entityList;
  const removed = [];
  bus.on('entity:destroyed', e => removed.push(e.id));
  core.preStep(1 / 60, state);
  due.data = { despawnAt: state.simTime };
  player.alive = front.alive = rear.alive = false;
  core.lifetimeSweep(1 / 60, state);
  assert.deepEqual(removed, [rear.id, due.id, front.id]);
  assert.equal(state.entities.get(player.id), player);
  assert.equal(state.entityList.length, 6);
});

test('projectile TTL still expires when short-lived lane is non-empty (dirty-wake)', () => {
  const { state, helpers } = bootQuiet();
  for (let i = 0; i < 6; i++) {
    beginDirtyTick(state, state.tick++);
    core.preStep(1 / 60, state);
    core.lifetimeSweep(1 / 60, state);
  }
  const proj = helpers.spawnEntity({
    type: 'projectile', pos: { x: 2, z: 0 }, vel: { x: 80, z: 0 },
    radius: 1, mass: 1, hull: 1, hullMax: 1, collides: true, team: 1,
  });
  proj.ttl = 0.2;
  for (let i = 0; i < 30; i++) {
    beginDirtyTick(state, state.tick++);
    state.simTime += 1 / 60;
    core.preStep(1 / 60, state);
    core.lifetimeSweep(1 / 60, state);
  }
  const still = state.entities.get(proj.id);
  assert.ok(!still || still.alive === false, 'projectile must expire via clocks path');
});

test('shipLike despawnAt fail-open restores clocks path', () => {
  const { state } = bootQuiet();
  for (let i = 0; i < 4; i++) {
    beginDirtyTick(state, state.tick++);
    core.preStep(1 / 60, state);
    core.lifetimeSweep(1 / 60, state);
  }
  const npc = [...state.entities.values()].find((e) => e.type === 'ship' && e.id !== state.playerId);
  assert.ok(npc);
  npc.data = npc.data || {};
  npc.data.despawnAt = state.simTime + 0.05;
  for (let i = 0; i < 20; i++) {
    beginDirtyTick(state, state.tick++);
    state.simTime += 1 / 60;
    core.preStep(1 / 60, state);
    core.lifetimeSweep(1 / 60, state);
  }
  const still = state.entities.get(npc.id);
  assert.ok(!still || still.alive === false, 'despawnAt ship must expire');
});

// C8 — finite-deadline dynamic wrecks and loose asteroids ride the same clocks walk: their
// deadline admits them, so the quiet skip never engages for them and they expire on the first
// tick their deadline is due, with or without an unrelated projectile waking the lanes.
function runTimedScene({ withProjectile }) {
  const { state, helpers, bus } = bootQuiet();
  const destroyedCounts = new Map();
  bus.on('entity:destroyed', ({ id }) => {
    destroyedCounts.set(id, (destroyedCounts.get(id) || 0) + 1);
  });
  const wreck = helpers.spawnEntity({
    type: 'wreck', pos: { x: 60, z: -20 }, vel: { x: 0, z: 0 },
    radius: 6, mass: 8, hull: 1, hullMax: 1, collides: true,
  });
  wreck.ttl = 0.4;
  const rock = helpers.spawnEntity({
    type: 'asteroid', pos: { x: -45, z: 25 }, vel: { x: 0, z: 0 },
    radius: 5, mass: 20, hull: 40, hullMax: 40, collides: true,
  });
  rock.ttl = 0.55;
  if (withProjectile) {
    const proj = helpers.spawnEntity({
      type: 'projectile', pos: { x: 2, z: 0 }, vel: { x: 80, z: 0 },
      radius: 1, mass: 1, hull: 1, hullMax: 1, collides: true, team: 1,
    });
    proj.ttl = 0.15;
  }
  const deathTicks = new Map([[wreck.id, null], [rock.id, null]]);
  const dt = 1 / 60;
  for (let i = 0; i < 90; i++) {
    beginDirtyTick(state, state.tick++);
    state.simTime += dt;
    core.preStep(dt, state);
    core.lifetimeSweep(dt, state);
    if (deathTicks.get(wreck.id) == null && !state.entities.has(wreck.id)) deathTicks.set(wreck.id, i);
    if (deathTicks.get(rock.id) == null && !state.entities.has(rock.id)) deathTicks.set(rock.id, i);
  }
  const index = state.entityIndex;
  return {
    wreck, rock, deathTicks, destroyedCounts, index,
    entityListClean: [...state.entityList].every((e) => e && e.alive),
  };
}

// Replicates the float ttl countdown exactly as the clocks walk performs it and returns the
// first 0-indexed sweep on which ttl <= 0.
function firstDueSweep(ttl, dt) {
  let t = ttl;
  for (let i = 0; i < 1000; i++) {
    t -= dt;
    if (t <= 0) return i;
  }
  return null;
}

test('a timed wreck and loose asteroid expire on the first due tick — quiet or dirty-wake', () => {
  const [quiet, wake] = [
    runTimedScene({ withProjectile: false }),
    runTimedScene({ withProjectile: true }),
  ];
  for (const run of [quiet, wake]) {
    assert.notEqual(run.deathTicks.get(run.wreck.id), null, 'timed wreck must expire');
    assert.notEqual(run.deathTicks.get(run.rock.id), null, 'timed loose asteroid must expire');
    assert.equal(run.destroyedCounts.get(run.wreck.id), 1, 'wreck destroyed exactly once');
    assert.equal(run.destroyedCounts.get(run.rock.id), 1, 'asteroid destroyed exactly once');
    assert.equal(run.entityListClean, true, 'no corpses left behind in entityList');
    assert.ok(run.index.wrecks.every((e) => e !== run.wreck), 'wreck lane vacated');
    assert.ok(run.index.asteroids.every((e) => e !== run.rock), 'asteroid lane vacated');
  }
  const dt = 1 / 60;
  const wreckDue = firstDueSweep(0.4, dt);
  const rockDue = firstDueSweep(0.55, dt);
  assert.ok(wreckDue != null && rockDue != null, 'deadlines are reachable inside the scene');
  for (const run of [quiet, wake]) {
    assert.ok(
      run.deathTicks.get(run.wreck.id) - wreckDue <= 1,
      `wreck dies on the first due tick (got ${run.deathTicks.get(run.wreck.id)}, due ${wreckDue})`,
    );
    assert.ok(
      run.deathTicks.get(run.rock.id) - rockDue <= 1,
      `asteroid dies on the first due tick (got ${run.deathTicks.get(run.rock.id)}, due ${rockDue})`,
    );
  }
  assert.equal(quiet.deathTicks.get(quiet.wreck.id), wake.deathTicks.get(wake.wreck.id), 'wreck tick: quiet === dirty-wake');
  assert.equal(quiet.deathTicks.get(quiet.rock.id), wake.deathTicks.get(wake.rock.id), 'asteroid tick: quiet === dirty-wake');
});

test('a despawnAt deadline on a wreck also fails the quiet skip open', () => {
  const { state, helpers } = bootQuiet();
  for (let i = 0; i < 4; i++) {
    beginDirtyTick(state, state.tick++);
    core.preStep(1 / 60, state);
    core.lifetimeSweep(1 / 60, state);
  }
  const wreck = helpers.spawnEntity({
    type: 'wreck', pos: { x: 30, z: 30 }, vel: { x: 0, z: 0 },
    radius: 6, mass: 8, hull: 1, hullMax: 1, collides: true,
  });
  wreck.ttl = Infinity;
  wreck.data = wreck.data || {};
  wreck.data.despawnAt = state.simTime + 0.1;
  for (let i = 0; i < 20; i++) {
    beginDirtyTick(state, state.tick++);
    state.simTime += 1 / 60;
    core.preStep(1 / 60, state);
    core.lifetimeSweep(1 / 60, state);
  }
  assert.ok(!state.entities.has(wreck.id), 'despawnAt wreck must expire without a wake');
});

test('genuinely idle scenes keep the fast path: deadline-free wreck/asteroid do not admit', () => {
  const { state, helpers } = bootQuiet();
  helpers.spawnEntity({
    type: 'wreck', pos: { x: 70, z: 10 }, vel: { x: 0, z: 0 },
    radius: 6, mass: 8, hull: 1, hullMax: 1, collides: true,
  });
  helpers.spawnEntity({
    type: 'asteroid', pos: { x: -70, z: 30 }, vel: { x: 0, z: 0 },
    radius: 5, mass: 20, hull: 40, hullMax: 40, collides: true,
  });
  // Fauna is movable but outside every short-lived lane and outside the C8 wreck/asteroid
  // admission — its finite ttl only runs when the clocks walk is live, making it the
  // behavioral probe of whether the quiet skip engaged.
  const fauna = helpers.spawnEntity({
    type: 'fauna', pos: { x: 10, z: 60 }, vel: { x: 0, z: 0 },
    radius: 3, mass: 2, hull: 5, hullMax: 5, collides: false,
  });
  fauna.ttl = 0.2;
  for (let i = 0; i < 30; i++) {
    beginDirtyTick(state, state.tick++);
    state.simTime += 1 / 60;
    core.preStep(1 / 60, state);
    core.lifetimeSweep(1 / 60, state);
  }
  const survivor = state.entities.get(fauna.id);
  assert.ok(survivor && survivor.alive, 'idle scene keeps the quiet fast path');
});

// Exact spawnProp output for the H4 Kessler buoy, without the director's unrelated systems.
// Only player + buoy exist: no projectile, timed wreck or NPC can accidentally wake clocks.
function bootQuietBeacon() {
  const state = createGameState(47141);
  state.mode = 'flight';
  const bus = createBus();
  const helpers = {};
  core.init({ state, bus, helpers, registry: null });
  core._publishPresentation = () => {};
  const player = helpers.spawnEntity({ type: 'ship' });
  state.playerId = player.id;
  const beacon = helpers.spawnEntity({
    type: 'beacon', pos: { x: 70, z: -30 }, vel: { x: 0, z: 0 },
    radius: 5, mass: 1e6, hull: 1, hullMax: 1,
    data: {
      parentType: 'story_prop', scanLabel: 'Love-letter route buoy', encounterId: 'lifetime',
      storyPropKind: 'love_letter_buoy', assetRef: 'asset.slice.kessler_handoff_beacon',
      tetherable: true,
    },
  });
  core.preStep(0, state);
  assert.deepEqual(state.entityList, [player, beacon]);
  assert.ok(state.entityIndex.movables.includes(beacon));
  assert.ok(state.entityIndex.radarContacts.includes(beacon));
  assert.deepEqual(state.entityIndex.shipLike, [player]);
  for (const lane of ['projectiles', 'fx', 'bombs', 'charges', 'pickups', 'payloads',
    'mines', 'vectorMines', 'snares', 'wrecks', 'asteroids']) {
    assert.equal(state.entityIndex[lane].length, 0, `${lane} cannot wake the clock`);
  }
  return { state, bus, helpers, player, beacon };
}

function withQuietCore(run) {
  try { return run(); }
  finally { core.destroy(); }
}

test('only player and Kessler buoy: scheduled retirement lands at the first due tick', () => withQuietCore(() => {
  const { state, bus, player, beacon } = bootQuietBeacon();
  const events = [];
  bus.on('entity:destroyed', event => events.push({ event, time: state.simTime, tick: state.tick }));
  beacon.data.despawnAt = 45;
  let firstDueTick = null;
  for (let n = 0; n < 3600; n++) {
    core.preStep(1 / 60, state);
    if (state.simTime >= 45 && firstDueTick == null) firstDueTick = state.tick;
    core.lifetimeSweep(1 / 60, state);
    if (state.simTime < 45) assert.equal(state.entities.get(beacon.id), beacon);
  }
  assert.equal(beacon.alive, false, 'quiet beacon must retire without unrelated activity');
  assert.equal(state.entities.has(beacon.id), false);
  assert.deepEqual(state.entityList, [player]);
  assert.equal(events.length, 1, 'one original-occupant removal event');
  assert.equal(events[0].event.entity, beacon);
  assert.equal(events[0].event.id, beacon.id);
  assert.equal(events[0].event.type, 'beacon');
  assert.deepEqual(events[0].event.pos, { x: 70, z: -30 });
  assert.equal(events[0].tick, firstDueTick, 'buoy retires at the first tick with simTime >= 45');
  for (const lane of ['movables', 'radarContacts', 'physicsDynamics', 'collidables']) {
    assert.ok(!state.entityIndex[lane].includes(beacon), `${lane} releases the exact buoy`);
  }
  assert.equal(state.freeIds.filter(id => id === beacon.id).length, 1);
  assert.equal(state.entities.get(player.id), player);
}));

test('beacon deadline added after quiet ticks expires exactly at the absolute boundary', () => withQuietCore(() => {
  const { state, beacon, bus } = bootQuietBeacon();
  const events = [];
  bus.on('entity:destroyed', event => events.push(event));
  core.lifetimeSweep(0.25, state);
  assert.equal(beacon.alive, true);
  beacon.data.despawnAt = 2;
  state.simTime = 1.999;
  core.lifetimeSweep(0.25, state);
  assert.equal(state.entities.get(beacon.id), beacon, 'not early, regardless of dt');
  state.simTime = 2;
  core.lifetimeSweep(0.25, state);
  assert.equal(state.entities.has(beacon.id), false);
  assert.equal(events.length, 1);
  assert.equal(events[0].entity, beacon);
}));

test('a shortened direct despawnAt on any mover expires once with its release reason', () => withQuietCore(() => {
  const { state, bus, helpers, player } = bootQuietBeacon();
  const events = [];
  bus.on('entity:destroyed', event => events.push(event));
  const seed = helpers.spawnEntity({
    type: 'massSeed', pos: { x: -20, z: 15 }, vel: { x: 0, z: 0 },
    radius: 4, mass: 3, hull: 5, hullMax: 5, collides: false,
    data: { despawnAt: 45, despawnAtReason: { at: 45, reason: 'stale' } },
  });
  assert.ok(state.entityIndex.movables.includes(seed));
  state.simTime = 10;
  core.lifetimeSweep(0.25, state);
  assert.equal(state.entities.get(seed.id), seed, 'not due yet on a quiet clock');
  seed.data.despawnAt = 20;
  seed.data.despawnAtReason = { at: 20, reason: 'field_collapsed' };
  state.simTime = 19.999;
  core.lifetimeSweep(0.25, state);
  assert.equal(state.entities.get(seed.id), seed, 'not early, regardless of dt');
  state.simTime = 20;
  core.lifetimeSweep(0.25, state);
  assert.equal(state.entities.has(seed.id), false);
  assert.equal(events.length, 1);
  assert.equal(events[0].entity, seed);
  assert.equal(events[0].reason, 'field_collapsed');
  assert.equal(state.entities.get(player.id), player);
}));

test('zero beacon deadline removes once and a recycled ID does not inherit its retirement', () => withQuietCore(() => {
  const { state, beacon, bus, helpers } = bootQuietBeacon();
  const events = [];
  bus.on('entity:destroyed', event => events.push(event));
  beacon.data.despawnAt = 0;
  core.lifetimeSweep(0, state);
  assert.equal(state.entities.has(beacon.id), false);
  const replacement = helpers.spawnEntity({ type: 'beacon' });
  assert.equal(replacement.id, beacon.id);
  assert.notEqual(replacement.occupantGeneration, beacon.occupantGeneration);
  state.simTime = 60;
  core.lifetimeSweep(1, state);
  assert.equal(state.entities.get(replacement.id), replacement);
  assert.equal(replacement.alive, true);
  assert.deepEqual(events.map(event => event.entity), [beacon]);
}));

test('untimed and cancelled-deadline beacons preserve quiet skip, not merely survival', () => {
  for (const cancelled of [false, true]) {
    withQuietCore(() => {
      const { state, beacon } = bootQuietBeacon();
      if (cancelled) { beacon.data.despawnAt = 45; delete beacon.data.despawnAt; }
      // The original clock walker reads ttl; the quiet guard must not start that walker.
      let ttlReads = 0;
      Object.defineProperty(beacon, 'ttl', { configurable: true, get() { ttlReads++; return Infinity; } });
      state.simTime = 60;
      core.lifetimeSweep(1, state);
      assert.equal(state.entities.get(beacon.id), beacon);
      assert.equal(beacon.alive, true);
      assert.equal(ttlReads, 0, 'deadline-free buoy keeps the quiet clock skip');
    });
  }
});

test('a bound shot expires once on its slot tick and hands the entity to ordinary removal', () => {
  const sim = createSimulation({ seed: 4242, systems: [] });
  try {
    const { state, bus } = sim;
    state.mode = 'flight';
    const store = projectileStoreFor(state);
    const destroyed = [];
    bus.on('entity:destroyed', event => destroyed.push(event.id));
    const dt = 1 / 60;
    const shot = sim.spawn({
      type: 'projectile', team: 1, ownerId: null, pos: { x: 100, z: 0 }, vel: { x: 60, z: 0 },
      radius: 1, ttl: 0.1, collides: true, data: { kind: 'bullet', damage: 7 },
    });
    const slot = shot._slot;
    assert.ok(store.columnBound[slot]);
    assert.equal(store.boundCount, 1);
    assert.equal(state.entityIndex.movables.includes(shot), false,
      'bound shots ride live slots, not the mixed mover lane');
    let remaining = 0.1, dueTick = 0;
    for (let i = 1; i <= 60; i++) {
      remaining -= dt;
      if (remaining <= 0) { dueTick = i; break; }
    }
    let expiredAt = -1;
    const host = sim.registry.get('core');
    assert.ok(host);
    for (let i = 1; i <= 30; i++) {
      host.preStep(dt, state);
      host.lifetimeSweep(dt, state);
      if (!state.entities.has(shot.id) && expiredAt < 0) { expiredAt = i; break; }
      assert.equal(shot.alive, true, `still alive on tick ${i}`);
    }
    assert.equal(expiredAt, dueTick, 'expiry lands on the same boundary tick');
    assert.deepEqual(destroyed, [shot.id], 'one ordinary removal event');
    assert.equal(store.entities[slot], undefined);
    assert.equal(store.boundCount, 0);
    assert.equal(store.generation[slot], 1);
    const next = sim.spawn({
      type: 'projectile', team: 1, ownerId: null, pos: { x: 0, z: 0 }, vel: { x: 1, z: 0 },
      radius: 1, ttl: 5, collides: true, data: { kind: 'bullet', damage: 2 },
    });
    assert.equal(next._slot, slot, 'the freed row is the next lowest free slot');
  } finally { sim.dispose(); }
});

test('simultaneous bound expiry keeps ordinary removal order and lowest-slot reuse', () => {
  const sim = createSimulation({ seed: 4243, systems: [] });
  try {
    const { state, bus } = sim;
    state.mode = 'flight';
    const store = projectileStoreFor(state);
    const host = sim.registry.get('core');
    const shots = [0, 1, 2].map(i => sim.spawn({
      type: 'projectile', team: 1, ownerId: null, pos: { x: 10 * i, z: 0 }, vel: { x: 60, z: 0 },
      radius: 1, ttl: 0.01, collides: true, data: { kind: 'bullet', damage: 3 },
    }));
    assert.deepEqual(shots.map(shot => shot._slot), [0, 1, 2]);
    assert.ok(state.entityIndex.movables.length === 0, 'no bound shot joins movables');
    const destroyed = [];
    bus.on('entity:destroyed', event => destroyed.push(event.id));
    host.preStep(1 / 60, state);
    host.lifetimeSweep(1 / 60, state);
    assert.equal(shots.every(shot => !shot.alive), true);
    assert.deepEqual(destroyed, [shots[2].id, shots[1].id, shots[0].id],
      'ordinary descending-list removal order');
    assert.equal(store.boundCount, 0);
    assert.equal(store.high, 0);
    const replacements = [0, 1, 2].map(i => sim.spawn({
      type: 'projectile', team: 1, ownerId: null, pos: { x: i, z: 0 }, vel: { x: 1, z: 0 },
      radius: 1, ttl: 5, collides: true, data: { kind: 'bullet', damage: 1 },
    }));
    assert.deepEqual(replacements.map(shot => shot._slot), [0, 1, 2]);
  } finally { sim.dispose(); }
});

test('a bullet restored without a column binding keeps its snapshot and lifetime', () => {
  const { state } = bootQuiet();
  const shot = makeEntity({
    id: 501, type: 'projectile', pos: { x: 45, z: 0 }, vel: { x: 20, z: 0 },
    radius: 1, ttl: 0.01, data: { kind: 'bullet', damage: 4 },
  });
  state.entities.set(shot.id, shot);
  state.entityList.push(shot);
  shot.pos.x = 55;
  core.preStep(1 / 60, state);
  assert.equal(shot.prevPos.x, 55);
  core.lifetimeSweep(1 / 60, state);
  assert.equal(state.entities.has(shot.id), false);
});
