import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { pl61Stowaway } from '../src/systems/plants/pl61Stowaway.js';
import { plantsRuntime } from '../src/systems/plants/plantsRuntime.js';
import { createRunState, validateRunStateForTick } from '../src/core/runState.js';
import { compactKillCausality } from '../src/combat/killCausality.js';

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
