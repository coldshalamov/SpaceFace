import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { hash32, mulberry32 } from '../src/core/rng.js';
import { LOOP_FIXED_DT } from '../src/core/loop.js';
import { combat } from '../src/systems/combat.js';
import { weapons } from '../src/systems/weapons.js';

function vec(x, z) {
  return { x, y: 0, z };
}

function makePlayer(overrides = {}) {
  return {
    id: 1,
    type: 'ship',
    alive: true,
    hull: 10,
    hullMax: 100,
    armorHp: 3,
    armorMax: 40,
    shield: 4,
    shieldMax: 50,
    cap: 2,
    capMax: 20,
    heat: 8,
    pos: vec(0, 0),
    vel: vec(0, 0),
    flags: { invuln: false, docked: false },
    data: {
      weapons: [
        { defId: 'gun_a', _heat: 55 },
        { defId: 'gun_b', _heat: 12 },
      ],
    },
    ...overrides,
  };
}

function makeLabState(overrides = {}) {
  const player = overrides.player || makePlayer();
  const npc = overrides.npc || {
    id: 3,
    type: 'ship',
    alive: true,
    hull: 9,
    hullMax: 30,
    armorHp: 1,
    armorMax: 8,
    shield: 1,
    shieldMax: 6,
    cap: 1,
    capMax: 10,
    heat: 4,
    flags: { invuln: false },
    data: { weapons: [{ defId: 'npc_gun', _heat: 90 }] },
  };
  const entities = new Map([[player.id, player], [npc.id, npc]]);
  const state = {
    playerId: player.id,
    tick: 0,
    simTime: 5,
    timeScale: 1,
    accumulator: 0,
    mode: 'flight',
    meta: { seed: 7 },
    player: { heat: 0.42, credits: 100 },
    run: { kind: 'lab', phase: 'active', seed: 7, score: 0 },
    entities,
    entityList: [player, npc],
    entityIndex: { ships: [player, npc] },
    combat: {},
    input: {
      moveX: 0,
      moveZ: 0,
      turnIntent: 0,
      aimWorld: { x: 0, z: 0 },
      mouseNdc: { x: 0, y: 0 },
      pointerScreen: { x: 0, y: 0, active: false },
      actions: {},
    },
    ...overrides.state,
  };
  if (overrides.run !== undefined) state.run = overrides.run;
  return { state, player, npc };
}

function initCombat(state) {
  const bus = createBus();
  combat.init({
    state,
    bus,
    helpers: {},
    registry: { get() { return null; } },
  });
  return bus;
}

function initWeapons(state, bus) {
  weapons.init({
    state,
    bus,
    helpers: {
      hash32,
      mulberry32,
      getEntity(id) { return state.entities.get(id); },
    },
  });
}

test('debug:refillPlayer restores combat vitals and clears entity heat without changing maxima', () => {
  const { state, player, npc } = makeLabState();
  const bus = initCombat(state);
  initWeapons(state, bus);

  bus.emit('debug:refillPlayer', {});

  assert.equal(player.hull, 100);
  assert.equal(player.armorHp, 40);
  assert.equal(player.shield, 50);
  assert.equal(player.cap, 20);
  assert.equal(player.heat, 0);
  assert.equal(player.hullMax, 100);
  assert.equal(player.armorMax, 40);
  assert.equal(player.shieldMax, 50);
  assert.equal(player.capMax, 20);
  assert.equal(player.data.weapons[0]._heat, 0);
  assert.equal(player.data.weapons[1]._heat, 0);
  assert.equal(state.player.heat, 0.42, 'WANTED heat is not combat-owned');
  assert.equal(npc.hull, 9);
  assert.equal(npc.heat, 4);
  assert.equal(npc.data.weapons[0]._heat, 90);
});

test('debug:refillPlayer is a no-op without a live Lab session, player, or finite maxima', () => {
  const missingRun = makeLabState({ run: null });
  const busA = initCombat(missingRun.state);
  initWeapons(missingRun.state, busA);
  busA.emit('debug:refillPlayer', {});
  assert.equal(missingRun.player.hull, 10);
  assert.equal(missingRun.player.data.weapons[0]._heat, 55);

  const adventure = makeLabState({
    run: { kind: 'adventure', phase: 'active', seed: 1, score: 0 },
  });
  const busB = initCombat(adventure.state);
  initWeapons(adventure.state, busB);
  busB.emit('debug:refillPlayer', {});
  assert.equal(adventure.player.hull, 10);
  assert.equal(adventure.player.data.weapons[0]._heat, 55);

  const inactive = makeLabState({
    run: { kind: 'lab', phase: 'inactive', seed: 1, score: 0 },
  });
  const busC = initCombat(inactive.state);
  initWeapons(inactive.state, busC);
  busC.emit('debug:refillPlayer', {});
  assert.equal(inactive.player.hull, 10);

  const { state, player } = makeLabState();
  state.playerId = 99;
  const busD = initCombat(state);
  initWeapons(state, busD);
  busD.emit('debug:refillPlayer', {});
  assert.equal(player.hull, 10);

  const broken = makeLabState();
  broken.player.hullMax = NaN;
  broken.player.armorMax = Infinity;
  broken.player.shieldMax = undefined;
  broken.player.capMax = null;
  const hullBefore = broken.player.hull;
  const armorBefore = broken.player.armorHp;
  const shieldBefore = broken.player.shield;
  const capBefore = broken.player.cap;
  const busE = initCombat(broken.state);
  busE.emit('debug:refillPlayer', {});
  assert.equal(broken.player.hull, hullBefore);
  assert.equal(broken.player.armorHp, armorBefore);
  assert.equal(broken.player.shield, shieldBefore);
  assert.equal(broken.player.cap, capBefore);
});

test('debug:invulnerable { on: true } survives an expired _invulnUntil after combat.update', () => {
  const { state, player } = makeLabState();
  player.flags.invuln = false;
  player._invulnUntil = 1;
  state.simTime = 10;
  const bus = initCombat(state);

  bus.emit('debug:invulnerable', { on: true });
  assert.equal(player.flags.invuln, true);
  assert.equal(player._invulnUntil, Infinity);

  combat.update(LOOP_FIXED_DT, state);
  assert.equal(player.flags.invuln, true, 'Infinity sentinel must outlive the stale deadline');
  assert.equal(player._invulnUntil, Infinity);
});

test('debug:invulnerable { on: false } clears both the flag and the deadline', () => {
  const { state, player } = makeLabState();
  player.flags.invuln = true;
  player._invulnUntil = Infinity;
  const bus = initCombat(state);
  bus.emit('debug:invulnerable', { on: false });
  assert.equal(player.flags.invuln, false);
  assert.equal(player._invulnUntil, null);

  bus.emit('debug:invulnerable', { on: 'yes' });
  assert.equal(player.flags.invuln, false);
  assert.equal(player._invulnUntil, null);
});

test('debug:invulnerable is a no-op outside a live Lab session', () => {
  const { state, player } = makeLabState({
    run: { kind: 'adventure', phase: 'active', seed: 1, score: 0 },
  });
  player.flags.invuln = false;
  player._invulnUntil = 1;
  const bus = initCombat(state);
  bus.emit('debug:invulnerable', { on: true });
  assert.equal(player.flags.invuln, false);
  assert.equal(player._invulnUntil, 1);
});

test('Lab Step advances exactly one worker tick and leaves the clock accumulator alone', async () => {
  const { createSimTestHost } = await import('../src/testing/simTestHost.js');
  const { createTimeEffects } = await import('../src/core/timeEffects.js');
  const host = await createSimTestHost({ seed: 47 });
  try {
    createTimeEffects(host.state).set('ui:pause', { scale: 0 });
    const before = { tick: host.state.tick, accumulator: host.state.accumulator };
    const reply = await host.send(1);
    assert.equal(reply.stepsExecuted, 1);
    assert.equal(host.state.tick, before.tick + 1);
    assert.equal(host.state.accumulator, before.accumulator, 'Lab Step must not touch the frame accumulator');
    assert.equal(host.state.timeScale, 0, 'a player pause still holds while the single Lab step runs');
  } finally { host.dispose(); }
});

test('two hand-stepped worker ticks advance tick by exactly 2 and publish two input snapshots', async () => {
  const { createSimTestHost } = await import('../src/testing/simTestHost.js');
  const host = await createSimTestHost({ seed: 47 });
  try {
    const before = host.state.tick;
    const first = await host.send(1);
    const second = await host.send(1);
    assert.equal(first.stepsExecuted, 1);
    assert.equal(second.stepsExecuted, 1);
    assert.equal(host.state.tick, before + 2);
    assert.equal(first.inputPublishes.length, 1);
    assert.equal(second.inputPublishes.length, 1);
    assert.equal(first.inputPublishes[0].actualTick, before + 1);
    assert.equal(second.inputPublishes[0].actualTick, before + 2);
  } finally { host.dispose(); }
});
