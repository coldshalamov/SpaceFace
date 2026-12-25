// Faults found once reconnected plant moments could fire: state that outlived its world.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { pl86Itemised, PL86_ARRIVED_EVENT } from '../src/systems/plants/pl86Itemised.js';

function boot() {
  const bus = createBus();
  const entities = new Map();
  let nextId = 2;
  const add = (spec) => {
    const e = { id: nextId++, alive: true, data: {}, vel: { x: 0, z: 0 }, ...spec };
    entities.set(e.id, e);
    return e;
  };
  const player = { id: 1, alive: true, team: 0, type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };
  entities.set(1, player);
  const state = { mode: 'flight', simTime: 10, playerId: 1, entities, world: { currentSectorId: 'sector_ceres_belt' } };
  return { bus, state, add, helpers: { spawnEntity: add } };
}

for (const reset of ['game:new', 'game:newGame', 'save:loaded']) {
  test(`PL-86 forgets its list and Tolliver on ${reset}`, () => {
    const h = boot();
    pl86Itemised.init(h);
    const arrived = [];
    h.bus.on(PL86_ARRIVED_EVENT, (p) => arrived.push(p));
    for (let i = 0; i < 3; i++) h.bus.emit('entity:killed', { id: 900 + i, killerId: 1, parked: true });
    pl86Itemised.update(0.2, h.state);
    assert.equal(arrived.length, 1);
    const tolliverId = pl86Itemised._tolliverId;

    h.bus.emit(reset, {});
    assert.equal(h.state.world.pl86ParkedWrecked | 0, 0);
    // Another body now answers to Tolliver's old id: it must not be steered.
    const stranger = { id: tolliverId, alive: true, data: {}, pos: { x: 600, z: 0 }, vel: { x: 0, z: 0 } };
    h.state.entities.set(tolliverId, stranger);
    pl86Itemised.update(0.2, h.state);
    assert.deepEqual(stranger.vel, { x: 0, z: 0 });
    h.bus.emit('dock:docked', { shipId: 1 });
    assert.equal(stranger.alive, true);
    pl86Itemised.destroy();
  });
}
