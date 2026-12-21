// X05 — projectile/impact cost: definition-keyed memos must not change live iteration.
//
// Expectations were derived from the pre-change code (event-order logs and payload
// values recorded against base, then re-verified after the memo edits):
// - the sweep walks the LIVE projectile lane (visitOrderedLive / live array), so a
//   shot emitted by a hit callback is swept in the same pass, and a later shot the
//   callback retires is skipped without losing its neighbour;
// - a dead owner's in-flight shots keep their owner attribution;
// - payload work is paid once per immutable definition, and a
//   changed definition (retuned merged view) recompiles instead of serving stale.
import test from 'node:test';
import assert from 'node:assert/strict';

import { makeEntity } from '../src/core/entity.js';
import { physics } from '../src/core/physics.js';
import { insertAsteroidFieldRock, getAsteroidFieldRock } from '../src/world/asteroidField.js';
import { WEAPONS } from '../src/data/weapons.js';
import {
  compileAttackSpec,
} from '../src/combat/attackSpec.js';
import { resolvePayload, attackPayloadCacheStats } from '../src/combat/attackPayload.js';
import {
  reserveProjectileCapacity,
  projectilePoolStats,
  PROJECTILE_LIVE_CAP,
} from '../src/combat/projectileFlight.js';
import { combat } from '../src/systems/combat.js';

function sweepHost(state, bus, helpers) {
  const host = Object.create(physics);
  host.init({ state, bus, helpers });
  return host;
}

function makeWorld() {
  const state = {
    tick: 1, simTime: 0, playerId: null,
    entityList: [], entities: new Map(), nextEntityId: 1, freeIds: [],
  };
  const spawnEntity = (spec) => {
    const entity = makeEntity(spec);
    state.entities.set(entity.id, entity);
    state.entityList.push(entity);
    return entity;
  };
  return { state, spawnEntity };
}

function addProj(state, spawnEntity, id, ox, ownerId) {
  const proj = spawnEntity({
    id, type: 'projectile', pos: { x: ox + 390, z: 0 }, vel: { x: 400, z: 0 },
    radius: 1, collides: true, team: 0, ownerId,
    data: { spawnPos: { x: ox, z: 0 }, maxDistance: 2400, flightDistance: 99999, damage: 5 },
  });
  proj.prevPos.x = ox + 360;
  proj.prevPos.z = 0;
  return proj;
}

function addRock(state, ox) {
  return insertAsteroidFieldRock(state, { pos: { x: ox + 400, z: 0 }, radius: 14, hull: 40, hullMax: 40 });
}

test('X05 hard case 1: two hits in one tick keep base order and damage', () => {
  const { state, spawnEntity } = makeWorld();
  const r1 = addRock(state, 0);
  const r2 = addRock(state, 200);
  const p1 = addProj(state, spawnEntity, 50, 0, 90);
  const p2 = addProj(state, spawnEntity, 51, 200, 90);
  const log = [];
  const host = sweepHost(state, {
    emit(name, payload) {
      if (name === 'projectile:hit') log.push([payload.projectileId, payload.targetId, payload.ownerId, payload.damage]);
    },
  }, { spawnEntity });
  host.sweepProjectiles(1 / 60, state);
  assert.deepEqual(log, [[50, 1, 90, 5], [51, 2, 90, 5]]);
  assert.equal(log.reduce((sum, row) => sum + row[3], 0), 10);
  assert.equal(p1.alive, false);
  assert.equal(p2.alive, false);
  assert.equal(getAsteroidFieldRock(state, r1.id), null, 'first rock promoted by its hit');
  assert.equal(getAsteroidFieldRock(state, r2.id), null, 'second rock promoted by its hit');
});

test('X05 hard case 2: owner death does not ground in-flight shots or their attribution', () => {
  const { state, spawnEntity } = makeWorld();
  const owner = spawnEntity({
    id: 90, type: 'ship', pos: { x: -5000, z: 0 }, radius: 10, collides: true, team: 0, hull: 10, hullMax: 10,
  });
  addRock(state, 0);
  addRock(state, 200);
  addProj(state, spawnEntity, 50, 0, 90);
  addProj(state, spawnEntity, 51, 200, 90);
  const log = [];
  const host = sweepHost(state, {
    emit(name, payload) {
      if (name !== 'projectile:hit') return;
      log.push([payload.projectileId, payload.ownerId, payload.damage]);
      if (log.length === 1) owner.alive = false;
    },
  }, { spawnEntity });
  host.sweepProjectiles(1 / 60, state);
  assert.deepEqual(log, [[50, 90, 5], [51, 90, 5]], 'second shot still hits as the dead owner\'s');
  assert.equal(owner.alive, false);
});

test('X05 hard case 3: a shot emitted by a hit callback is swept in the same pass (base live iteration)', () => {
  const { state, spawnEntity } = makeWorld();
  addRock(state, 0);
  const r3 = addRock(state, 400);
  addProj(state, spawnEntity, 50, 0, 90);
  const log = [];
  let spawned = null;
  const host = sweepHost(state, {
    emit(name, payload) {
      if (name !== 'projectile:hit') return;
      log.push([payload.projectileId, payload.damage]);
      if (!spawned) spawned = addProj(state, spawnEntity, 60, 400, 90);
    },
  }, { spawnEntity });
  host.sweepProjectiles(1 / 60, state);
  assert.deepEqual(log, [[50, 5], [60, 5]], 'newborn shot joins this sweep, in lane order');
  assert.equal(spawned.alive, false, 'newborn shot consumed by its own hit this pass');
  assert.equal(getAsteroidFieldRock(state, r3.id), null, 'newborn shot promoted its rock');
});

test('X05 hard case 4: retiring a later projectile mid-sweep skips only it, never its neighbour', () => {
  const { state, spawnEntity } = makeWorld();
  addRock(state, 0);
  addRock(state, 200);
  addRock(state, 400);
  const p1 = addProj(state, spawnEntity, 50, 0, 90);
  const p2 = addProj(state, spawnEntity, 51, 200, 90);
  const p3 = addProj(state, spawnEntity, 52, 400, 90);
  const log = [];
  const host = sweepHost(state, {
    emit(name, payload) {
      if (name !== 'projectile:hit') return;
      log.push(payload.projectileId);
      if (payload.projectileId === 50) p2.alive = false;
    },
  }, { spawnEntity });
  host.sweepProjectiles(1 / 60, state);
  assert.deepEqual(log, [50, 52], 'retired shot never swept; neighbour still swept');
  assert.equal(p2.pos.x, 590, 'retired shot was not stepped');
  assert.equal(p1.alive, false);
  assert.equal(p3.alive, false, 'neighbour hit its rock and was consumed');
  assert.equal(p3.pos.x, 785, 'neighbour stopped at its base-verified contact point');
});

test('X05 reserve: one live-lane read per reserve; aimed shots retire last (base order)', () => {
  const list = [];
  for (let i = 0; i < PROJECTILE_LIVE_CAP; i++) list.push({ id: i, type: 'projectile', alive: true, data: {} });
  list[2].data.targetId = 999;
  const state = { entityList: list, entities: new Map([[12345, { id: 12345, team: 1 }]]), playerId: 12345 };

  const before = projectilePoolStats();
  assert.equal(reserveProjectileCapacity(state, 3), 3);
  const afterOver = projectilePoolStats();
  assert.deepEqual(list.filter((e) => !e.alive).map((e) => e.id), [0, 1, 3], 'unguided oldest first; aimed id 2 spared');
  assert.equal(afterOver.laneReads - before.laneReads, 1, 'over-cap reserve reads the lane once (was twice)');
  assert.equal(afterOver.hostileCounts - before.hostileCounts, 1);

  // Under-cap lanes: exactly one lane read per reserve, nothing retired.
  const small = {
    entityList: [{ id: 1, type: 'projectile', alive: true, data: {} }],
    entities: new Map([[7, { id: 7, team: 1 }]]), playerId: 7,
  };
  const beforeSmall = projectilePoolStats();
  assert.equal(reserveProjectileCapacity(small, 1), 0);
  assert.equal(reserveProjectileCapacity(small, 1), 0);
  assert.equal(projectilePoolStats().laneReads - beforeSmall.laneReads, 2, 'one lane read per under-cap reserve');
  assert.equal(small.entityList[0].alive, true);
});

test('X05 stale-definition mutant killer: retuned merged view recompiles, flavor-only change keeps the digest', () => {
  const def = WEAPONS.find((w) => w.id === 'wpn_pulse_laser_s');
  const low = { ...def, dmg: 10 };
  const high = { ...def, dmg: 25 };
  const lowResult = compileAttackSpec({ weapon: low, modifiers: [] });
  const highResult = compileAttackSpec({ weapon: high, modifiers: [] });
  assert.notEqual(highResult.spec.digest, lowResult.spec.digest, 'damage retune must recompile');
  assert.equal(resolvePayload(lowResult.spec, { targetId: 'a' }).total, 10);
  assert.equal(resolvePayload(highResult.spec, { targetId: 'a' }).total, 25);
  // Heat is compile-read definition data too.
  const hot = compileAttackSpec({ weapon: { ...def, dmg: 10, heatPerShot: 99 }, modifiers: [] });
  assert.notEqual(hot.spec.digest, lowResult.spec.digest);
  // A field the compiler never reads does not fork the spec.
  const flavor = compileAttackSpec({ weapon: { ...def, dmg: 10, name: 'Renamed In Test' }, modifiers: [] });
  assert.equal(flavor.spec.digest, lowResult.spec.digest);
});

test('X05 payload: normalization once per spec bucket; buckets and totals match base values', () => {
  const spec = compileAttackSpec({ weaponId: 'wpn_pulse_laser_s', modifiers: [['mod_incendiary_payload', 1]] }).spec;
  const before = attackPayloadCacheStats();
  const direct = resolvePayload(spec, { targetId: 'a', generation: 0, hasBounced: false });
  for (let i = 0; i < 5; i++) resolvePayload(spec, { targetId: `t${i}`, generation: 0, hasBounced: false });
  const bounced = resolvePayload(spec, { targetId: 'a', generation: 0, hasBounced: true });
  const chained = resolvePayload(spec, { targetId: 'a', generation: 2, hasBounced: true });
  const chainedAgain = resolvePayload(spec, { targetId: 'z', generation: 7, hasBounced: false });
  const after = attackPayloadCacheStats();
  assert.equal(after.normalizations - before.normalizations, 4, 'direct/bank/chain+bounce/chain buckets normalized once each');
  assert.equal(after.hits - before.hits, 5);
  assert.deepEqual(direct, {
    channels: { thermal: 10 }, statuses: [{ id: 'status_burning', stacks: 1 }],
    scale: 1, tags: ['DIRECT', 'STATUS'], total: 10,
  });
  assert.deepEqual(bounced.tags, ['BANK', 'STATUS']);
  assert.equal(bounced.total, 10);
  assert.deepEqual(chained.tags, ['CHAIN', 'STATUS']);
  assert.deepEqual(chainedAgain, chained, 'any generation > 0 is the same chain bucket');
  // Caller mutation cannot poison the cached template.
  direct.channels.thermal = 999;
  direct.statuses.push({ id: 'bogus', stacks: 9 });
  direct.tags.push('BOGUS');
  assert.deepEqual(resolvePayload(spec, { targetId: 'a', generation: 0 }), {
    channels: { thermal: 10 }, statuses: [{ id: 'status_burning', stacks: 1 }],
    scale: 1, tags: ['DIRECT', 'STATUS'], total: 10,
  });
});

test('X05 payload: tether-on and tether-off are separate buckets on the same spec', () => {
  const spec = compileAttackSpec({ weaponId: 'wpn_pulse_laser_s', modifiers: [['mod_tether_capacitor', 1]] }).spec;
  const on = resolvePayload(spec, { targetId: 'hook', tetherAnchorId: 'hook', generation: 0 });
  const off = resolvePayload(spec, { targetId: 'other', tetherAnchorId: 'hook', generation: 0 });
  assert.deepEqual(on, { channels: { thermal: 15 }, statuses: [], scale: 1.5, tags: ['DIRECT', 'TETHER'], total: 15 });
  assert.deepEqual(off, { channels: { thermal: 10 }, statuses: [], scale: 1, tags: ['DIRECT'], total: 10 });
  const before = attackPayloadCacheStats();
  assert.deepEqual(resolvePayload(spec, { targetId: 'hook', tetherAnchorId: 'hook', generation: 0 }), on);
  assert.equal(attackPayloadCacheStats().hits - before.hits, 1);
});

function combatHost(state, events, helpers = {}) {
  const host = Object.create(combat);
  host.state = state;
  host.bus = { emit: (name, payload) => events.push([name, payload]) };
  host.helpers = helpers;
  host._thrownRepairCanisters = new Map();
  return host;
}

test('X05 repair route: canister retiring mid-scan does not skip the next thrown canister', () => {
  const events = [];
  const player = { id: 1, type: 'ship', team: 0, alive: true, radius: 8, hull: 100, hullMax: 100, pos: { x: 0, z: 0 } };
  const fullShip = { id: 2, type: 'ship', team: 0, alive: true, radius: 8, hull: 100, hullMax: 100, pos: { x: 100, z: 0 } };
  const wingman = { id: 3, type: 'ship', team: 0, alive: true, radius: 8, hull: 40, hullMax: 100, pos: { x: 100, z: 0 } };
  const drone = { id: 4, type: 'drone', team: 0, alive: true, radius: 5, hull: 50, hullMax: 100, pos: { x: 300, z: 0 } };
  const canisterA = {
    id: 10, type: 'pickup', alive: true, radius: 5, pos: { x: 100, z: 0 },
    data: { kind: 'repair_canister', repairAmount: 30 },
  };
  const canisterB = {
    id: 11, type: 'pickup', alive: true, radius: 5, pos: { x: 300, z: 0 },
    data: { kind: 'repair_canister', repairAmount: 30 },
  };
  const state = {
    mode: 'flight', tick: 1, simTime: 10, playerId: 1,
    entities: new Map([[1, player], [2, fullShip], [3, wingman], [4, drone], [10, canisterA], [11, canisterB]]),
    entityList: [player, fullShip, wingman, drone, canisterA, canisterB],
    // Lane order is the scan order: full-hull ship is met first and passed over.
    entityIndex: { shipLike: [fullShip, wingman, drone] },
  };
  const host = combatHost(state, events);
  host._armThrownRepairCanister(canisterA, 1);
  host._armThrownRepairCanister(canisterB, 1);
  state.simTime = 11; // past the 0.5 s thrower grace, inside the 6 s window
  host._updateThrownRepairCanisters(state);

  assert.equal(wingman.hull, 70, 'first canister heals 30 past the full-hull ship ahead of it in lane order');
  assert.equal(drone.hull, 80, 'second canister still processed after the first retired mid-scan');
  assert.equal(canisterA.alive, false);
  assert.equal(canisterB.alive, false);
  assert.deepEqual(events.map(([name]) => name), [
    'beam:repaired', 'repair:canisterApplied', 'audio:cue',
    'beam:repaired', 'repair:canisterApplied', 'audio:cue',
  ]);
  assert.deepEqual(events.filter(([name]) => name === 'repair:canisterApplied').map(([, p]) => [p.canisterId, p.targetId, p.healAmount]),
    [[10, 3, 30], [11, 4, 30]]);
});

test('X05 brood remains: live-lane scan counts existing remains and spawns the new body', () => {
  const existing = {
    id: 20, type: 'payload', alive: true, pos: { x: 0, z: 0 },
    data: { payloadType: 'brood_remains', broodRemain: { kind: 'splash', createdTick: 5 } },
  };
  const deadRemain = {
    id: 21, type: 'payload', alive: false, pos: { x: 9, z: 9 },
    data: { payloadType: 'brood_remains', broodRemain: { kind: 'glue', createdTick: 1 } },
  };
  const state = {
    mode: 'flight', tick: 30, simTime: 0.5, playerId: null, run: undefined,
    entities: new Map([[20, existing], [21, deadRemain]]),
    entityList: [existing, deadRemain],
    entityIndex: { payloads: [existing, deadRemain] },
  };
  const spawned = [];
  const host = combatHost(state, [], { spawnEntity: (spec) => spawned.push(spec) });
  host._onBroodRemains({ pos: { x: 50, z: 60 }, vel: { x: 1, z: 2 }, kind: 'splash', mass: 10, radius: 4 });
  assert.equal(spawned.length, 1);
  assert.equal(spawned[0].data.broodRemain.kind, 'splash');
  assert.deepEqual(spawned[0].pos, { x: 50, z: 60 });
});
