import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { pl61Stowaway } from '../src/systems/plants/pl61Stowaway.js';
import { plantsRuntime } from '../src/systems/plants/plantsRuntime.js';
import { createRunState, validateRunStateForTick } from '../src/core/runState.js';
import { compactKillCausality } from '../src/combat/killCausality.js';
import {
  capturePhysicsTelemetryLazy,
  ensurePhysicsBodySpec,
  readPhysicsTelemetry,
  setThrusterHealth,
} from '../src/core/physicsAuthority.js';
import { fieldContainsPoint } from '../src/core/fields/fieldKernel.js';
import { lineHeads } from '../src/systems/lineHeads.js';
import { aiPorts } from '../src/systems/aiPorts.js';

function makePlantCtx({ mode = 'swarm', seed = 42 } = {}) {
  let nextId = 100;
  const bus = createBus();
  const entities = new Map();
  const entityList = [];
  const state = {
    mode: 'flight',
    tick: 1,
    simTime: 10,
    playerId: 1,
    entities,
    entityList,
    entityIndex: { __spacefaceEntityIndexV1: true, ready: true, version: 1, ships: [], asteroids: [] },
    run: mode === 'swarm' ? { kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 6 } : null,
    world: { currentSectorId: mode === 'swarm' ? 'swarm_arena' : 'ceres_yard' },
    rng: {
      next: () => 0.1,
    },
  };
  const player = { id: 1, type: 'ship', alive: true, isPlayer: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 12 };
  entities.set(1, player);
  entityList.push(player);

  const helpers = {
    spawnEntity(spec) {
      const id = nextId++;
      const e = {
        id,
        type: spec.type,
        alive: true,
        team: spec.team ?? 0,
        pos: { x: spec.pos?.x ?? 0, z: spec.pos?.z ?? 0 },
        vel: { x: spec.vel?.x ?? 0, z: spec.vel?.z ?? 0 },
        rot: spec.rot ?? 0,
        radius: spec.radius ?? 8,
        mass: spec.mass ?? 12,
        hull: spec.hull ?? 50,
        hullMax: spec.hullMax ?? spec.hull ?? 50,
        collides: spec.collides ?? true,
        physicsBody: spec.physicsBody,
        data: spec.data ? { ...spec.data } : {},
      };
      entities.set(id, e);
      entityList.push(e);
      state.entityIndex.version++;
      return e;
    },
    addContainer(stringId, x, z) {
      const id = nextId++;
      const c = {
        id,
        type: 'asteroid',
        alive: true,
        pos: { x, z },
        vel: { x: 20, z: 0 },
        radius: 20,
        collides: true,
        data: { freightString: stringId, freight: true, freightContainer: true },
      };
      entities.set(id, c);
      entityList.push(c);
      state.entityIndex.version++;
      return c;
    },
    removeEntity(e) {
      e.alive = false;
      entities.delete(e.id);
      const idx = entityList.indexOf(e);
      if (idx >= 0) entityList.splice(idx, 1);
      state.entityIndex.version++;
    },
  };
  return { state, bus, helpers, player };
}

test('pl61Stowaway caps stowaways per freight string and globally, rides passively without collision, and cleans up', () => {
  const ctx = makePlantCtx({ mode: 'swarm' });
  pl61Stowaway.init(ctx);
  try {
    // 5 containers in string 1 approaching from the left -> at most 1 stowaway
    const c1 = [];
    for (let i = 0; i < 5; i++) c1.push(ctx.helpers.addContainer('str-1', -1200 - i * 50, 0));
    pl61Stowaway.update(1 / 60, ctx.state);

    let stowaways = ctx.state.entityList.filter((e) => e.alive && e.data?.pl61Stowaway);
    assert.equal(stowaways.length, 1, 'at most 1 stowaway per freight string');
    const s1 = stowaways[0];
    assert.equal(s1.data.defId, 'ship_wasp', 'stowaway carries an authored hull defId');
    assert.ok(s1.hull > 0 && s1.hullMax > 0, 'stowaway carries finite hull');
    assert.equal(s1.collides, false, 'riding stowaway does not collide with host container');
    assert.equal(s1.physicsBody, false, 'riding stowaway stays out of Rapier while riding');
    assert.equal(s1.data.ai?.passive, true, 'riding stowaway stays passive while riding');

    // Strings 2 and 3 -> global cap of 2 live stowaways
    ctx.helpers.addContainer('str-2', -1400, 100);
    ctx.helpers.addContainer('str-3', -1500, 200);
    pl61Stowaway.update(1 / 60, ctx.state);
    stowaways = ctx.state.entityList.filter((e) => e.alive && e.data?.pl61Stowaway);
    assert.equal(stowaways.length, 2, 'live stowaways capped at 2 globally');

    // Container exits arena -> riding stowaway retires cleanly
    const c2 = ctx.state.entityList.find((e) => e.data?.freightString === 'str-2');
    ctx.helpers.removeEntity(c2);
    pl61Stowaway.update(1 / 60, ctx.state);
    stowaways = ctx.state.entityList.filter((e) => e.alive && e.data?.pl61Stowaway);
    assert.equal(stowaways.length, 1, 'riding stowaway retires when its container exits');

    // Container passes behind player -> stowaway wakes clear of container with finite despawnAt
    c1[0].pos.x = 120;
    c1[0].pos.z = 0;
    pl61Stowaway.update(1 / 60, ctx.state);
    assert.equal(s1.data.ridingContainerId, null, 'stowaway detaches when near player');
    assert.equal(s1.collides, true, 'woken stowaway collides');
    assert.notEqual(s1.physicsBody, false, 'woken stowaway enters physics');
    assert.equal(s1.data.ai?.passive, false, 'woken stowaway becomes active');
    assert.ok(Number.isFinite(s1.data.despawnAt) && s1.data.despawnAt > ctx.state.simTime, 'woken stowaway gets finite despawnAt');

    // Wave clear retires all active stowaways
    ctx.bus.emit('run:waveCleared', { wave: 6 });
    assert.equal(s1.alive, false, 'wave clear retires active stowaway');
  } finally {
    pl61Stowaway.destroy();
  }
});

test('plantsRuntime multiplexes all plant event subscriptions onto one door-aware bus listener per event', () => {
  const bus = createBus();
  const state = {
    mode: 'flight',
    tick: 1,
    simTime: 1,
    playerId: 1,
    entities: new Map(),
    entityList: [],
    run: { kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 1 },
    world: { currentSectorId: 'swarm_arena' },
    rng: { next: () => 0.5 },
  };
  const rt = Object.create(plantsRuntime);
  rt.init({ state, bus, helpers: { spawnEntity: () => null } });
  try {
    assert.equal(bus._listeners.get('entity:killed')?.size, 1, 'all plant entity:killed handlers share 1 bus listener');
    assert.equal(bus._listeners.get('physics:impact')?.size, 1, 'all plant physics:impact handlers share 1 bus listener');
    const killChannel = rt._eventHub.get('entity:killed');
    const impactChannel = rt._eventHub.get('physics:impact');
    assert.ok(killChannel && killChannel.flight.length > killChannel.swarm.length,
      'Swarm dispatch list excludes Adventure-only entity:killed plants');
    assert.ok(impactChannel && impactChannel.flight.length > impactChannel.swarm.length,
      'Swarm dispatch list excludes Adventure-only physics:impact plants');
  } finally {
    rt.destroy();
  }
  assert.equal(bus._listeners.get('entity:killed'), undefined, 'destroy removes multiplexed entity:killed listener');
  assert.equal(bus._listeners.get('physics:impact'), undefined, 'destroy removes multiplexed physics:impact listener');
});

test('eventBus mode-scoped hot events filter by dispatchMode while always delivering non-hot events', () => {
  const bus = createBus();
  const hits = [];
  const offAdvKill = bus.withInitModeScope(['adventure'], () => bus.on('entity:killed', () => hits.push('adv-kill')));
  bus.withInitModeScope(['adventure'], () => bus.on('save:loaded', () => hits.push('adv-save')));
  bus.withInitModeScope(['swarm'], () => bus.on('entity:killed', () => hits.push('swarm-kill')));
  bus.on('entity:killed', () => hits.push('shared-kill'));

  bus.setDispatchMode('swarm');
  bus.emit('entity:killed', {});
  assert.deepEqual(hits, ['swarm-kill', 'shared-kill']);

  hits.length = 0;
  bus.emit('save:loaded', {});
  assert.deepEqual(hits, ['adv-save'], 'non-hot lifecycle events ignore dispatchMode');

  hits.length = 0;
  bus.setDispatchMode('adventure');
  bus.emit('entity:killed', {});
  assert.deepEqual(hits, ['adv-kill', 'shared-kill']);

  hits.length = 0;
  offAdvKill();
  bus.emit('entity:killed', {});
  assert.deepEqual(hits, ['shared-kill'], 'off() invalidates cached mode snapshot');

  hits.length = 0;
  bus.setDispatchMode(null);
  bus.emit('entity:killed', {});
  assert.deepEqual(hits, ['swarm-kill', 'shared-kill'], 'null dispatchMode delivers to all');
});

test('validateRunStateForTick fast-path matches full validator on valid and invalid survival runs', () => {
  const valid = createRunState({ kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 6, seed: 12345 });
  assert.equal(validateRunStateForTick(valid).ok, true);
  assert.equal(validateRunStateForTick({ ...valid, phase: 'bogus' }).ok, false);
  assert.equal(validateRunStateForTick({ ...valid, wave: 1.5 }).ok, false);
  assert.equal(validateRunStateForTick({ ...valid, seed: NaN }).ok, false);
  assert.equal(validateRunStateForTick({ ...valid, modifiers: 'bad' }).ok, false);
  assert.equal(validateRunStateForTick(null).ok, false);
});

test('compactKillCausality memoizes safely per (payload, playerId)', () => {
  const payload = { killerId: 1, victimId: 9, tag: 'massline', provenance: { actorId: 1, tag: 'massline' } };
  const a = compactKillCausality(payload, 1);
  const b = compactKillCausality(payload, 1);
  const c = compactKillCausality(payload, 2);
  assert.equal(a, b, 'same payload and playerId hits cache');
  assert.notEqual(a, c, 'different playerId computes distinct causality');
  assert.equal(a.playerCaused, true);
  assert.equal(c.playerCaused, false);
});

test('lazy physics telemetry materializes identically on read and before thruster damage', () => {
  const e = { id: 7, type: 'ship', alive: true, pos: { x: 1, z: 2 }, vel: { x: 3, z: 4 } };
  capturePhysicsTelemetryLazy(e, 10, 101, true, false, 42, 84, 120, 0, -60, 0, 15, 0, 'assisted');
  const first = readPhysicsTelemetry(e);
  assert.equal(first.tick, 10);
  assert.equal(first.bodyHandle, 101);
  assert.equal(first.mass, 42);
  assert.equal(first.force.x, 120);
  assert.equal(first.force.z, -60);
  assert.equal(first.torque.y, 15);
  assert.equal(first.mode, 'assisted');
  assert.equal(first.authority.forward, 1);

  // Damage all forward thrusters while telemetry is still lazy — setThrusterHealth materializes the pre-damage sample first
  const body = ensurePhysicsBodySpec(e);
  const forwardThrusters = body.thrusters.filter((t) => t.forward > 0);
  assert.ok(forwardThrusters.length > 0, 'ship has authored forward thrusters');
  capturePhysicsTelemetryLazy(e, 11, 101, true, false, 42, 84, 200, 0, 0, 0, 0, 0, 'assisted');
  for (const t of forwardThrusters) setThrusterHealth(e, t.id, 0.25);
  const preDamageSnapshot = readPhysicsTelemetry(e);
  assert.equal(preDamageSnapshot.tick, 11);
  assert.equal(preDamageSnapshot.force.x, 200);
  assert.equal(preDamageSnapshot.authority.forward, 1, 'pre-damage lazy telemetry preserved pre-damage authority');

  // Next lazy capture reflects the damaged thruster authority when read
  capturePhysicsTelemetryLazy(e, 12, 101, true, false, 42, 84, 50, 0, 0, 0, 0, 0, 'assisted');
  const postDamageSnapshot = readPhysicsTelemetry(e);
  assert.equal(postDamageSnapshot.tick, 12);
  assert.equal(postDamageSnapshot.authority.forward, 0.25);
});

test('fieldContainsPoint matches exact circle, annulus, cone, and lane boundaries', () => {
  const well = { kind: 'well', center: { x: 0, z: 0 }, radius: 100 };
  assert.equal(fieldContainsPoint(well, 99.9, 0), true);
  assert.equal(fieldContainsPoint(well, 100, 0), false);

  const annulus = { kind: 'well', center: { x: 0, z: 0 }, radius: 100, innerRadius: 20 };
  assert.equal(fieldContainsPoint(annulus, 19.9, 0), false);
  assert.equal(fieldContainsPoint(annulus, 20, 0), false);
  assert.equal(fieldContainsPoint(annulus, 20.1, 0), true);

  const cone = { kind: 'cone', center: { x: 0, z: 0 }, radius: 100, dir: { x: 1, z: 0 }, halfAngleRad: Math.PI / 4, edgeSoftRad: 0 };
  assert.equal(fieldContainsPoint(cone, 50, 0), true);
  assert.equal(fieldContainsPoint(cone, 50, 49), true);
  assert.equal(fieldContainsPoint(cone, 50, 51), false);
  assert.equal(fieldContainsPoint(cone, -10, 0), false);
  assert.equal(fieldContainsPoint(cone, 0, 0), true);

  const lane = { kind: 'lane', center: { x: 0, z: 0 }, radius: 100, halfWidth: 30, dir: { x: 1, z: 0 } };
  assert.equal(fieldContainsPoint(lane, 80, 29), true);
  assert.equal(fieldContainsPoint(lane, 80, 31), false);
  assert.equal(fieldContainsPoint(lane, -5, 0), false);
});

test('lineHeads single-pass update stays idle cleanly and still clears orphan stamps', () => {
  const rock = { id: 10, type: 'asteroid', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: { trainOf: 99, trainSlot: 1 } };
  const ship = { id: 11, type: 'ship', alive: true, pos: { x: 50, z: 0 }, vel: { x: 0, z: 0 }, data: { barbed: 99, hushHeldBy: 99, signatureHidden: true } };
  const state = {
    mode: 'flight',
    tick: 1,
    simTime: 1,
    entities: new Map([[10, rock], [11, ship]]),
    entityList: [rock, ship],
  };
  lineHeads.update(1 / 60, state);
  assert.equal(rock.data.trainOf, undefined, 'orphan trainOf cleared without a live holder');
  assert.equal(ship.data.barbed, undefined, 'orphan barbed cleared without a live holder');
  assert.equal(ship.data.hushHeldBy, undefined, 'orphan hushHeldBy cleared without a live holder');
  assert.equal(ship.data.signatureHidden, undefined, 'orphan signatureHidden cleared without a live holder');
});

test('aiPorts persistent contactBase reuses stationary pos and never mutates prior pos on movement', () => {
  const rock = {
    id: 50,
    type: 'asteroid',
    alive: true,
    team: null,
    pos: { x: 100, z: 200 },
    vel: { x: 0, z: 0 },
    radius: 14,
    mass: 80,
    collides: true,
    data: { typeId: 'ast_common_rock' },
  };
  const state = {
    tick: 1,
    simTime: 1,
    playerId: 1,
    entities: new Map([[50, rock]]),
    entityList: [rock],
  };
  const ports = Object.create(aiPorts);
  ports.init({ state, bus: createBus(), helpers: {} });
  const attIdx = ports._attachmentIndex();

  const b1 = ports._contactBaseFor(rock, attIdx, 'hazard');
  const pos1 = b1.pos;
  state.tick = 2;
  const b2 = ports._contactBaseFor(rock, attIdx, 'hazard');
  assert.strictEqual(b2.pos, pos1, 'stationary rock reuses identical pos reference');

  rock.pos.x = 125;
  state.tick = 3;
  const b3 = ports._contactBaseFor(rock, attIdx, 'hazard');
  assert.notStrictEqual(b3.pos, pos1, 'moving rock allocates fresh pos object');
  assert.equal(pos1.x, 100, 'prior snapshot pos is never mutated in place');
  assert.equal(b3.pos.x, 125);
});
