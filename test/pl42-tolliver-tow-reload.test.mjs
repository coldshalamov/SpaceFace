// PL-42 holds bare body ids. After a load or a new game those ids name other bodies, and the tow
// must neither push them nor pay the pilot for where they happen to be.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { pl42TolliverTow, PL42_TUNING } from '../src/systems/plants/pl42TolliverTow.js';
import { carryBodies } from './helpers/plantPhysics.mjs';

// What the moment host does to a moment on New Game and on a load: tear it down and boot it again
// (test/plants-restart-owner drives the real paths).
function startOver(plant, ctx) {
  plant.destroy();
  plant.init(ctx);
}

function boot() {
  const bus = createBus();
  const grants = [];
  bus.on('economy:grantCredits', (p) => grants.push(p));
  const at = PL42_TUNING.anchor;
  const player = { id: 1, type: 'ship', alive: true, pos: { x: at.x, z: at.z }, vel: { x: 0, z: 0 }, data: {} };
  const state = {
    mode: 'flight', simTime: 30, playerId: 1,
    world: { currentSectorId: 'sector_charon_expanse' }, entities: new Map([[1, player]]),
  };
  let nextId = 100;
  const helpers = {
    spawnEntity(spec) {
      const e = { ...spec, id: nextId++, alive: true };
      state.entities.set(e.id, e);
      return e;
    },
  };
  pl42TolliverTow.init({ state, bus, helpers });
  const run = (seconds) => {
    for (let t = 0; t < seconds; t += 0.25) { state.simTime += 0.25; carryBodies(state, 0.25); pl42TolliverTow.update(0.25, state); }
  };
  const towed = () => [...state.entities.values()].filter((e) => e.data.pl42TowedShip).at(-1);
  return { bus, state, player, grants, run, towed, helpers };
}

// Puts an unrelated hull on a recycled id, far enough sideways to look "pulled free".
function recycle(h, id) {
  const pos = { x: h.player.pos.x, z: h.player.pos.z + PL42_TUNING.freeDistanceWu + 20 };
  const stranger = { id, type: 'ship', alive: true, pos: { ...pos }, vel: { x: 0, z: 0 }, data: {} };
  h.state.entities.set(id, stranger);
  return { stranger, pos };
}

for (const boundary of ['a load', 'New Game']) {
  test(`PL-42: after ${boundary} a recycled id is neither pushed nor paid for, and the tow is set again`, () => {
    const h = boot();
    h.run(1);
    const oldId = h.towed().id;
    startOver(pl42TolliverTow, h);
    h.state.entities.delete(oldId);
    const { stranger, pos } = recycle(h, oldId);
    h.run(2);
    assert.deepEqual(stranger.pos, pos);
    assert.equal(h.grants.length, 0);
    assert.notEqual(h.towed().id, oldId, 'the scene is set again');
    pl42TolliverTow.destroy();
  });
}

test('PL-42: a recycled id without the tow stamp is left alone', () => {
  const h = boot();
  h.run(1);
  const { stranger, pos } = recycle(h, h.towed().id);
  h.run(2);
  assert.deepEqual(stranger.pos, pos);
  assert.equal(h.grants.length, 0);
  pl42TolliverTow.destroy();
});

test('PL-42: loading does not pay a resolved tow again; a new game does', () => {
  const h = boot();
  const resolve = () => {
    h.run(1);
    const ship = h.towed();
    ship.pos.z += PL42_TUNING.freeDistanceWu + 5;
    h.player.pos.x = ship.pos.x;
    h.player.pos.z = ship.pos.z;
    h.run(1);
    h.player.pos.x = PL42_TUNING.anchor.x;
    h.player.pos.z = PL42_TUNING.anchor.z;
  };
  resolve();
  assert.equal(h.grants.length, 1);
  startOver(pl42TolliverTow, h);
  resolve();
  assert.equal(h.grants.length, 1);
  delete h.state.story; // New Game starts the story over
  startOver(pl42TolliverTow, h);
  resolve();
  assert.equal(h.grants.length, 2);
  pl42TolliverTow.destroy();
});
