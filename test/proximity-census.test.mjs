import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { impulseCharges } from '../src/systems/impulseCharges.js';
import { mines } from '../src/systems/mines.js';
import { combat } from '../src/systems/combat.js';
import { addCargo } from '../src/systems/cargo.js';
import { npcCrossfireAdmits } from '../src/combat/damage.js';
import { appendProximityHullSupplements, DETONATOR_TAG, entityListWalkCount, queryTagged, watchProximityHullSpawns } from '../src/core/entityQuery.js';
import { ENEMY_TYPES } from '../src/data/enemies.js';
import { refreshPhysicsPartition } from '../src/world/activityRuntime.js';
import { buildStepSpatialQuery } from '../src/core/spatialQuery.js';

const DART_DEF = ENEMY_TYPES.find((e) => e.id === 'detonator_dart');

function boot(seed) {
  const sim = createSimulation({ seed, systems: [mines, impulseCharges, combat] });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_test_proximity';
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 12,
    hull: 200, hullMax: 200, shield: 0, shieldMax: 0, armorHp: 0, data: {},
  });
  state.playerId = player.id;
  return {
    sim, state, bus, player,
    charges: sim.registry.get('impulseCharges'),
    minesSys: sim.registry.get('mines'),
  };
}

function tickSystem(t, n = 1, publishGrid = false) {
  for (let i = 0; i < n; i++) {
    t.state.tick += 1;
    t.state.simTime += SIM_DT;
    if (publishGrid) buildStepSpatialQuery(t.state);
    t.charges.update(SIM_DT, t.state);
  }
}

function assertSameHulls(actual, expected, message) {
  assert.equal(actual.length, expected.length, `${message}: length`);
  expected.forEach((e, i) => assert.equal(actual[i], e, `${message}: element ${i} is the same object`));
}

test('the dart census skips ordinary hulls and keeps a live fuse across save:loaded', () => {
  const t = boot(7101);
  for (let i = 0; i < 30; i++) {
    t.sim.spawn({
      type: 'ship', team: 1, pos: { x: 1000 + i * 40, z: 300 }, radius: 10,
      hull: 80, hullMax: 80, shield: 0, armorHp: 0, data: {},
    });
  }
  // Reconcile the index the way a core tick does, then measure manual fuse ticks.
  t.sim.runTicks(2);
  assert.deepEqual(queryTagged(t.state, DETONATOR_TAG), [], 'no dart is on the census');
  const detonations = [];
  t.bus.on('detonator:detonated', (p) => detonations.push(p));
  const lane = t.state.entityIndex.shipLike;
  const iterateLane = lane[Symbol.iterator];
  let shipLikeWalks = 0;
  lane[Symbol.iterator] = function () {
    shipLikeWalks++;
    return iterateLane.call(this);
  };
  const walksBefore = entityListWalkCount();
  tickSystem(t, 10);
  assert.equal(entityListWalkCount() - walksBefore, 0, 'zero fallback entity-list walks');
  assert.equal(shipLikeWalks, 0, 'zero ship-like lane walks');
  assert.equal(detonations.length, 0);
  delete lane[Symbol.iterator];

  const dart = t.sim.spawn({
    type: 'ship', team: 1, pos: { x: 900, z: 0 }, radius: 10, mass: 20,
    hull: 34, hullMax: 34, shield: 0, armorHp: 0,
    data: { detonator: { ...DART_DEF.detonator } },
  });
  t.sim.runTicks(1);
  assert.ok(queryTagged(t.state, DETONATOR_TAG).includes(dart), 'the spawn put the dart on the census');

  tickSystem(t, 2);
  assert.equal(detonations.length, 0, 'a dart far from any hostile stays quiet');

  t.bus.emit('save:loaded', {});
  assert.ok(queryTagged(t.state, DETONATOR_TAG).includes(dart),
    'the dart is still on the census after the load boundary');

  dart.pos.x = 30; // the player (team 0) is now inside the 56 WU fuse ring
  tickSystem(t, 1);
  assert.equal(detonations.length, 1, 'the restored dart pops on its ring');
  assert.equal(detonations[0].entityId, dart.id);
  assert.equal(detonations[0].trigger, 'proximity');
  tickSystem(t, 3);
  assert.equal(detonations.length, 1, 'exactly one pop, never a second from the spent fuse');
});

test('mine fuse: nearest-wins matches the old lane walk on a 50-hull fixture (exact tie included)', () => {
  const t = boot(7103);
  const owner = t.sim.spawn({
    type: 'ship', team: 1, pos: { x: 212, z: 0 }, radius: 14,
    hull: 100, hullMax: 100, shield: 0, armorHp: 0, data: {},
  });
  const mine = t.minesSys.placeMine({
    ownerId: owner.id, pos: { x: 200, z: 0 }, team: 1, armDelayS: 0, telegraph: false,
  });
  assert.ok(mine, 'the mine placed');
  assert.equal(mine.data.armed, true);

  // 50 hulls around the mine: teammates and the owner sit closest but are IFF-excluded,
  // fillers ring outside the 55 WU trigger disc, and two eligible hostiles tie at exactly
  // 30 WU — the earlier-spawned (lower id) hull is the old walk's winner.
  t.sim.spawn({ type: 'ship', team: 1, pos: { x: 210, z: 0 }, radius: 10, hull: 80, hullMax: 80, data: {} });
  const retired = t.sim.spawn({ type: 'drone', team: 2, pos: { x: 900, z: 0 } });
  const tieA = t.sim.spawn({ type: 'ship', team: 2, pos: { x: 230, z: 0 }, radius: 10, hull: 80, hullMax: 80,
    collides: false, data: {} });
  t.sim.helpers.removeEntity(retired.id, { immediate: true });
  const tieB = t.sim.spawn({ type: 'drone', team: 2, pos: { x: 170, z: 0 }, radius: 10, hull: 80, hullMax: 80, data: {} });
  const farther = t.sim.spawn({ type: 'ship', team: 2, pos: { x: 200, z: -45 }, radius: 10, hull: 80, hullMax: 80, data: {} });
  assert.ok(tieB.id < tieA.id, 'fixture sanity: the later hull recycled the earlier ID');
  for (let i = 0; i < 44; i++) {
    const angle = (i / 44) * Math.PI * 2;
    t.sim.spawn({
      type: i % 2 ? 'drone' : 'ship', team: 2,
      pos: { x: 200 + Math.cos(angle) * (90 + i * 7), z: Math.sin(angle) * (90 + i * 7) },
      radius: 10, hull: 80, hullMax: 80, data: {},
    });
  }

  // The old walk, replayed as an oracle over the live list in lane order.
  let expected = null;
  let expectedDistance = Infinity;
  for (const e of t.state.entityIndex.shipLike) {
    if (!e || !e.alive || e.id === mine.id || (e.type !== 'ship' && e.type !== 'drone')) continue;
    if (e.id === owner.id) continue;
    if (e.team != null && e.team === mine.team
      && !npcCrossfireAdmits(t.state, owner, e, { kind: 'mine', id: mine.id })) continue;
    const distance = Math.hypot(e.pos.x - mine.pos.x, e.pos.z - mine.pos.z);
    if (distance > mine.data.triggerRadius) continue;
    if (distance < expectedDistance) { expectedDistance = distance; expected = e; }
  }
  assert.equal(expected.id, tieA.id, 'oracle sanity: the tied earlier hull wins the old walk');
  assert.ok(farther.id > tieB.id);

  t.state.spatialHash.rebuild(t.state.entityList);
  assert.ok(t.state.spatialHash.diagnostics.activeBuckets > 0);
  tickSystem(t, 2); // age out the spawn supplement so the non-colliding hull uses the census
  const triggered = [];
  t.bus.on('mines:triggered', (p) => triggered.push(p));
  t.minesSys.update(SIM_DT, t.state);
  assert.equal(triggered.length, 1, 'the mine trips exactly once');
  assert.equal(triggered[0].targetId, expected.id,
    'the radius-query fuse picks the same nearest hull as the old walk');
  assert.equal(mine.alive, false);
});

test('overlapping traps batch their gathers and keep the later trap armed after a lethal blast', (testContext) => {
  const t = boot(7104);
  t.state.player.activeShipIndex = 0;
  t.state.player.ownedShips = [{ defId: 'ship_kestrel', fittings: ['mod_repulsion_trap_s'] }];
  assert.equal(addCargo(t.state, 'cmdty_impulse_charge', 2), 2);
  const thrown = [];
  t.bus.on('charge:thrown', ({ chargeId }) => thrown.push(t.state.entities.get(chargeId)));

  t.state.input.actions = { brake: true, chargeThrow: true };
  tickSystem(t, 68);
  t.state.input.actions.chargeThrow = true;
  tickSystem(t, 35);
  assert.equal(thrown.length, 2, 'both traps were laid through the brake throw');
  assert.ok(thrown.every((trap) => trap.data.armed));

  tickSystem(t, 1, true);
  const lane = t.state.entityIndex.shipLike;
  const hullWalk = testContext.mock.fn(lane[Symbol.iterator]);
  lane[Symbol.iterator] = hullWalk;
  const projectile = t.sim.spawn({ type: 'projectile', pos: { x: 500, z: 0 } });
  assert.equal(refreshPhysicsPartition(projectile), 2);
  tickSystem(t, 1, true);
  assert.equal(hullWalk.mock.callCount(), 0, 'a projectile did not rebuild the hull census');
  delete lane[Symbol.iterator];

  const poorHull = t.sim.spawn({
    type: 'ship', team: 1, pos: { ...thrown[0].pos }, radius: 10,
    hull: 1, hullMax: 1, shield: 0, shieldMax: 0, armorHp: 0, data: {},
  });
  // The step grid replaces the legacy hash batch. Inspect the live consumer
  // before either detonation can kill the intruder or invalidate the next fuse.
  const batch = testContext.mock.method(t.charges, '_gatherRepulsionTraps');
  const intruded = t.charges._repulsionTrapIntruded;
  let firstGather;
  testContext.mock.method(t.charges, '_repulsionTrapIntruded', function (...args) {
    if (!firstGather) {
      const requests = batch.mock.calls[0].result;
      firstGather = thrown.map(trap => requests.get(trap).out.slice());
    }
    return intruded.apply(this, args);
  });
  const popped = [];
  t.bus.on('charge:detonated', ({ id, trigger }) => {
    if (trigger === 'proximity') popped.push(id);
  });

  tickSystem(t, 1, true);
  assert.equal(batch.mock.callCount(), 1);
  assert.ok(firstGather.every(hulls => hulls.includes(poorHull)), 'both traps gathered the hull before the first blast');
  assert.equal(poorHull.alive, false);
  assert.deepEqual(popped, [thrown[0].id]);
  assert.equal(thrown[1].alive, true);

  // Its center is outside the trigger disc, but its hull reaches the trap. This spawn
  // happens before the next physics sync, so the live hull footprint must count.
  t.sim.spawn({ type: 'ship', team: 1, pos: { x: thrown[1].pos.x + 65, z: thrown[1].pos.z },
    radius: 20, hull: 80, hullMax: 80 });
  tickSystem(t, 1, true);
  assert.deepEqual(popped, [thrown[0].id, thrown[1].id]);
});

test('proximity supplements append uncovered then recent hulls once, in order, by identity', () => {
  const t = boot(7105);
  // impulseCharges.init already registered the watcher on this bus; calling it
  // again exercises the idempotent guard and wires the fixture explicitly.
  // Every spawn below is delivered through the real entity:spawned emit.
  watchProximityHullSpawns(t.state, t.bus);
  const spawnHull = (opts = {}) => t.sim.spawn({
    type: 'ship', team: 1, pos: { x: 0, z: 0 }, radius: 10,
    hull: 80, hullMax: 80, shield: 0, armorHp: 0, data: {}, ...opts,
  });
  // A partitioned colliding hull is invisible to the uncovered cache, so it can
  // only arrive through the recent-spawn source (the sticky-pose fixture sets
  // the same field). The player takes the same mark so boot state stays inert:
  // its tick-0 recent entry is pruned by the tick-10 gather below.
  t.player._physicsPartition = 1;

  t.state.tick = 8;
  const uncoveredOnly = spawnHull({ collides: false });
  const deadUncovered = spawnHull({ collides: false });
  deadUncovered.alive = false;

  t.state.tick = 9;
  const previousTick = spawnHull({});
  previousTick._physicsPartition = 1;

  t.state.tick = 10;
  const bothSources = spawnHull({ collides: false });
  const recentOnly = spawnHull({});
  recentOnly._physicsPartition = 1;
  const staleOccupant = spawnHull({});
  staleOccupant._physicsPartition = 1;
  const repeated = spawnHull({});
  repeated._physicsPartition = 1;
  const deadRecent = spawnHull({});
  deadRecent._physicsPartition = 1;

  // Repeated delivery of the same spawn: the watcher records a second batch
  // entry for the identical object, which must not append twice.
  t.bus.emit('entity:spawned', { id: repeated.id, type: repeated.type, entity: repeated });
  // Recycled occupant: the map now holds a different body under this id while
  // the stale object still claims to be alive. Partitioned, so only the
  // recent occupant guard can reject it.
  t.state.entities.set(staleOccupant.id, t.player);
  t.sim.helpers.removeEntity(deadRecent.id, { immediate: true });
  assert.equal(deadRecent.alive, false);

  // Prefilled prefix: a duplicated element (never deduped/reordered) and a hull
  // that is also a recent candidate (keeps its prefix position, no second copy).
  const out = [t.player, t.player, recentOnly];
  appendProximityHullSupplements(t.state, out, 1, 1);
  assertSameHulls(out, [
    t.player, t.player, recentOnly,
    uncoveredOnly, bothSources, previousTick, repeated,
  ], 'uncovered in lane order, then previous-tick and current-tick recent');
  assert.equal(out.filter((e) => e === bothSources).length, 1, 'both-sources hull lands once, at its uncovered position');
  assert.equal(out.filter((e) => e === repeated).length, 1, 'repeated spawn lands once');
  assert.ok(!out.includes(staleOccupant), 'stale occupant rejected by the recent guard');
  assert.ok(!out.includes(deadUncovered) && !out.includes(deadRecent), 'dead hulls rejected in both sources');
});

test('proximity supplements re-seed membership per gather across epoch and list replacement', () => {
  const t = boot(7106);
  watchProximityHullSpawns(t.state, t.bus);
  const spawnHull = (opts = {}) => t.sim.spawn({
    type: 'ship', team: 1, pos: { x: 0, z: 0 }, radius: 10,
    hull: 80, hullMax: 80, shield: 0, armorHp: 0, data: {}, ...opts,
  });
  t.player._physicsPartition = 1;
  t.state.tick = 20;
  const alpha = spawnHull({ collides: false });
  const beta = spawnHull({});
  beta._physicsPartition = 1;
  const gamma = spawnHull({});
  gamma._physicsPartition = 1;

  const out = [t.player];
  appendProximityHullSupplements(t.state, out, 1, 1);
  assertSameHulls(out, [t.player, alpha, beta, gamma], 'first gather');

  // The same array reused with a different prefix: beta was a supplement last
  // gather and is now prefix. No membership decision may be retained.
  out.length = 0;
  out.push(beta);
  appendProximityHullSupplements(t.state, out, 1, 1);
  assertSameHulls(out, [beta, alpha, gamma], 'changed prefix re-seeds membership');

  // Gamma leaves its physics partition (what the live epoch bump accompanies),
  // but the uncovered cache is keyed on the epochs, so at tick 22 — after its
  // recent entry has pruned — the same epochs still serve the stale cache.
  gamma._physicsPartition = 0;
  t.state.tick = 22;
  out.length = 0;
  appendProximityHullSupplements(t.state, out, 1, 1);
  assertSameHulls(out, [alpha], 'stale uncovered cache until the epoch moves');

  out.length = 0;
  appendProximityHullSupplements(t.state, out, 2, 1);
  assertSameHulls(out, [alpha, gamma], 'epoch change refreshes the uncovered cache');

  const delta = spawnHull({});
  delta._physicsPartition = 1;
  out.length = 0;
  out.push(t.player);
  appendProximityHullSupplements(t.state, out, 2, 1);
  assertSameHulls(out, [t.player, alpha, gamma, delta], 'current-tick recent spawn after the refresh');

  // Replacing entityList orphans the recent record (it is keyed to the old
  // list): uncovered hulls still arrive, now scanned from the live list
  // because the index no longer matches it, and the recent-only hull drops.
  t.state.entityList = t.state.entityList.slice();
  out.length = 0;
  out.push(t.player);
  appendProximityHullSupplements(t.state, out, 2, 1);
  assertSameHulls(out, [t.player, alpha, gamma], 'entityList replacement drops recent supplements');

  // The next real spawn on the new list re-keys the watcher, and its hull
  // supplements again — identity and order intact across the replacement.
  const epsilon = spawnHull({});
  epsilon._physicsPartition = 1;
  out.length = 0;
  out.push(t.player);
  appendProximityHullSupplements(t.state, out, 2, 1);
  assertSameHulls(out, [t.player, alpha, gamma, epsilon], 'first spawn on the new list supplements again');
});
