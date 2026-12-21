// Exercise the real tug on the maintained ship lane and before the index is ready.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import { insertFarActor } from '../src/world/farActorTable.js';
import { traffic } from '../src/systems/traffic.js';

function spawnShip(helpers, { x, z, id, radius = 8, disabled = false, type = 'ship' }) {
  return helpers.spawnEntity({
    ...(id != null ? { id } : {}),
    type, pos: { x, z }, vel: { x: 0, z: 0 }, radius, mass: 100,
    hull: 100, hullMax: 100, collides: true,
    data: disabled ? { disabled: true } : {},
  });
}

function boot(t, seed) {
  const state = createGameState(seed);
  state.mode = 'flight';
  const bus = createBus();
  const helpers = {};
  core.init({ state, bus, helpers, registry: null });
  t.after(() => core.destroy());
  const player = spawnShip(helpers, { x: 0, z: 0 });
  state.playerId = player.id;
  player.isPlayer = true;
  state.traffic = { freighters: [] };
  const owner = { ...traffic, state, bus, helpers };
  return { state, helpers, owner };
}

function stepTug(owner, state, tug) {
  const rec = { id: tug.id, role: 'tug' };
  const stepped = owner._stepTug(tug, rec, [], state, 0.1);
  return { rec, stepped };
}

test('X42 populated roster: nearest disabled by centre distance, radius bound strict, body radius ignored', (t) => {
  const { state, helpers, owner } = boot(t, 4201);
  const tug = spawnShip(helpers, { x: 0, z: 0 });
  for (let i = 0; i < 24; i++) spawnShip(helpers, { x: 10000 + i * 97, z: 4000 });
  const drone = spawnShip(helpers, { x: 100, z: 0, disabled: true, type: 'drone' });
  const boundary = spawnShip(helpers, { x: 1500, z: 0, disabled: true });
  const bigHull = spawnShip(helpers, { x: 1600, z: 0, disabled: true, radius: 500 });
  const farther = spawnShip(helpers, { x: 900, z: 0, disabled: true });
  const near = spawnShip(helpers, { x: 300, z: 0, disabled: true });
  core.preStep(1 / 60, state);
  assert.equal(owner._findNearbyDisabledShip(state, tug, 300), null, 'radius is exclusive');
  const { rec, stepped } = stepTug(owner, state, tug);
  assert.equal(stepped, true);
  assert.equal(rec.assistingShipId, near.id);
  assert.notEqual(rec.assistingShipId, boundary.id, 'centre distance == maxRadius was never picked by the lane walk');
  assert.notEqual(rec.assistingShipId, bigHull.id, 'a wide hull reaching into the disc does not count');
  assert.notEqual(rec.assistingShipId, drone.id);
  assert.notEqual(rec.assistingShipId, farther.id);
});

test('X42 tie at equal distance: earlier live ship wins over smaller id', (t) => {
  const { state, helpers, owner } = boot(t, 4202);
  const tug = spawnShip(helpers, { x: 0, z: 0 });
  // Spawned first (earlier in entityList) but carries the larger id, so the grid's id order
  // presents the other tied victim first; the lane walk's first-wins tie must still hold.
  const first = spawnShip(helpers, { x: 300, z: 0, id: 9002, disabled: true });
  const second = spawnShip(helpers, { x: 0, z: 300, id: 9001, disabled: true });
  assert.ok(state.entityList.indexOf(first) < state.entityList.indexOf(second), 'rig: list order');
  core.preStep(1 / 60, state);
  const { rec } = stepTug(owner, state, tug);
  assert.equal(rec.assistingShipId, first.id);
});

test('X42 victim spawned after the prelude is found the same tick', (t) => {
  const { state, helpers, owner } = boot(t, 4203);
  const tug = spawnShip(helpers, { x: 0, z: 0 });
  spawnShip(helpers, { x: 900, z: 0, disabled: true });
  core.preStep(1 / 60, state);
  const late = spawnShip(helpers, { x: 200, z: 0, disabled: true });
  const { rec, stepped } = stepTug(owner, state, tug);
  assert.equal(stepped, true);
  assert.equal(rec.assistingShipId, late.id);
});

test('X42 a shelved far-row victim is not picked from the live search', (t) => {
  const { state, helpers, owner } = boot(t, 4204);
  const tug = spawnShip(helpers, { x: 0, z: 0 });
  const victim = spawnShip(helpers, { x: 200, z: 0, disabled: true });
  const row = insertFarActor(state, victim, 0, helpers);
  assert.ok(row, 'rig: far row shelved');
  helpers.removeEntity(victim.id, { immediate: true });
  assert.equal(state.entities.has(victim.id), false, 'rig: live body gone, only the far row remains');
  core.preStep(1 / 60, state);
  const { rec, stepped } = stepTug(owner, state, tug);
  assert.equal(stepped, false);
  assert.equal(rec.assistingShipId, null);
});

test('X42 no-index sector: the entityList walk still answers through the tug step', () => {
  const tug = { id: 7, type: 'ship', alive: true, pos: { x: 0, z: 0 }, data: {} };
  const healthy = { id: 10, type: 'ship', alive: true, pos: { x: 100, z: 0 }, data: {} };
  const near = { id: 8, type: 'ship', alive: true, pos: { x: 250, z: 0 }, data: { disabled: true } };
  const far = { id: 9, type: 'ship', alive: true, pos: { x: 800, z: 0 }, data: { disabled: true } };
  const state = {
    entities: new Map([[tug.id, tug], [healthy.id, healthy], [near.id, near], [far.id, far]]),
    entityList: [tug, healthy, near, far],
    playerId: 99, simTime: 0,
    traffic: { freighters: [] },
  };
  const owner = { ...traffic, state, helpers: {} };
  const { rec, stepped } = stepTug(owner, state, tug);
  assert.equal(stepped, true);
  assert.equal(rec.assistingShipId, near.id);
});
