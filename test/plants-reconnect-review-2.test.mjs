// Faults found once reconnected plant moments could fire: state that outlived its world.
import { bindPlants } from '../src/runtime/plantRuntime.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { pl86Itemised, PL86_ARRIVED_EVENT } from '../src/systems/plants/pl86Itemised.js';
import { pl75SnaggedTender, PL75_TUNING } from '../src/systems/plants/pl75SnaggedTender.js';
import { pl40TailInRock, PL40_TUNING } from '../src/systems/plants/pl40TailInRock.js';
import { pl68Leftovers } from '../src/systems/plants/pl68Leftovers.js';
import { jobBorrowedAccordingToYou, J13_BORROWED_TUNING } from '../src/systems/plants/jobBorrowedAccordingToYou.js';

// What the moment host does to a moment on New Game and on a load: tear it down and boot it again
// (test/plants-restart-owner drives the real paths).
function startOver(plant, ctx) {
  plant.destroy();
  plant.init(ctx);
}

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

for (const [boundary, cross] of [['New Game', (h, hub) => hub.newGame()], ['a load', (h) => h.bus.emit('save:restoring', {})]]) {
  test(`PL-86 forgets its list and Tolliver on ${boundary}`, () => {
    const h = boot();
    const hub = bindPlants({ 1: pl86Itemised });
    hub.init(h);
    const arrived = [];
    h.bus.on(PL86_ARRIVED_EVENT, (p) => arrived.push(p));
    for (let i = 0; i < 3; i++) h.bus.emit('entity:killed', { id: 900 + i, killerId: 1, parked: true });
    pl86Itemised.update(0.2, h.state);
    const tol0 = h.state.entities.get(pl86Itemised._tolliverId);
    assert.ok(tol0, 'Tolliver spawned from out of sight');
    tol0.pos = { x: 100, z: 0 };
    pl86Itemised.update(0.2, h.state);
    assert.equal(arrived.length, 1, 'Tolliver arrives alongside');
    const tolliverId = pl86Itemised._tolliverId;

    cross(h, hub);
    assert.equal(h.state.world.pl86ParkedWrecked | 0, 0);
    // Another body now answers to Tolliver's old id: it must not be steered.
    const stranger = { id: tolliverId, alive: true, data: {}, pos: { x: 600, z: 0 }, vel: { x: 0, z: 0 } };
    h.state.entities.set(tolliverId, stranger);
    pl86Itemised.update(0.2, h.state);
    assert.deepEqual(stranger.vel, { x: 0, z: 0 });
    h.bus.emit('dock:docked', { shipId: 1 });
    assert.equal(stranger.alive, true);
    hub.destroy();
  });
}

test('PL-86: Tolliver comes once; shooting him does not bring another, and he is not a parked ship', () => {
  const h = boot();
  pl86Itemised.init(h);
  const arrived = [];
  h.bus.on(PL86_ARRIVED_EVENT, (p) => arrived.push(p));
  for (let i = 0; i < 3; i++) h.bus.emit('entity:killed', { id: 900 + i, killerId: 1, parked: true });
  pl86Itemised.update(0.2, h.state);
  const tol = h.state.entities.get(pl86Itemised._tolliverId);
  assert.ok(tol, 'Tolliver spawned');
  tol.pos = { x: 100, z: 0 };
  pl86Itemised.update(0.2, h.state);
  h.bus.emit('entity:killed', { id: tol.id, killerId: 1, parked: true });
  assert.equal(h.state.world.pl86ParkedWrecked, 3);
  tol.alive = false;
  pl86Itemised.update(0.2, h.state);
  pl86Itemised.update(0.2, h.state);
  assert.equal(arrived.length, 1);
  pl86Itemised.destroy();
});

for (const [name, plant, sectorId, anchor, marker] of [
  ['PL-75', pl75SnaggedTender, 'sector_charon_expanse', PL75_TUNING.anchor, 'pl75Tender'],
  ['PL-40', pl40TailInRock, 'sector_pallas_drift', PL40_TUNING.anchor, 'pl40Tail'],
]) {
  test(`${name} leaves a recycled id alone and sets its scene again after a load`, () => {
    const h = boot();
    h.state.world.currentSectorId = sectorId;
    h.state.entities.get(1).pos = { x: anchor.x, z: anchor.z };
    plant.init(h);
    plant.update(0.2, h.state);
    const body = () => [...h.state.entities.values()].find(e => e.data?.[marker]);
    const oldId = body()?.id;
    assert.ok(oldId);
    const stranger = { id: oldId, alive: true, data: {}, pos: { x: anchor.x + 500, z: anchor.z }, vel: { x: 4, z: 0 } };
    h.state.entities.set(oldId, stranger);
    h.bus.emit('tether:releaseRated', { targetId: oldId, sourceId: 1, playerSpeed: 90 });
    plant.update(0.2, h.state);
    assert.deepEqual(stranger.vel, { x: 4, z: 0 });
    startOver(plant, h);
    plant.update(0.2, h.state);
    assert.ok(body() && body().id !== oldId, 'a fresh body spawns after the load');
    plant.destroy();
  });
}

test('PL-68: an escort or slab of the Maw leaves no jaw; the hull does, and it bites a team-1 enemy', () => {
  const h = boot();
  const routed = [];
  h.helpers.routeCombatDamage = (req) => { routed.push(req); return { ok: true }; };
  pl68Leftovers.init(h);
  const slab = h.add({ type: 'ship', team: 1, pos: { x: 0, z: 0 },
    data: { capitalBossEncounterId: 'capital_boss_hulk', physicalRole: 'throw_mass' } });
  h.bus.emit('entity:killed', { id: slab.id });
  assert.equal(pl68Leftovers._jawId, null);
  const hull = h.add({ type: 'ship', team: 1, pos: { x: 200, z: 0 }, data: { capitalBodyId: 'iron_maw' } });
  h.bus.emit('entity:killed', { id: hull.id });
  assert.ok(pl68Leftovers._jawId);
  hull.alive = false;
  h.add({ type: 'ship', team: 1, pos: { x: 205, z: 0 }, vel: { x: 25, z: 0 } });
  h.state.entityList = [...h.state.entities.values()];
  pl68Leftovers.update(0.1, h.state);
  assert.equal(routed.length, 1);
  pl68Leftovers.destroy();
});

test('the borrowed cradle ignores a rope cut on something else', () => {
  const h = boot();
  h.state.world.currentSectorId = J13_BORROWED_TUNING.sector;
  h.state.entities.get(1).pos = { x: J13_BORROWED_TUNING.anchor.x, z: J13_BORROWED_TUNING.anchor.z };
  jobBorrowedAccordingToYou.init(h);
  jobBorrowedAccordingToYou.update(0.2, h.state);
  h.bus.emit('tether:cut', { targetId: 555 });
  assert.equal(jobBorrowedAccordingToYou._lineCut, false);
  h.bus.emit('tether:cut', { targetId: jobBorrowedAccordingToYou._cradleId });
  assert.equal(jobBorrowedAccordingToYou._lineCut, true);
  jobBorrowedAccordingToYou.destroy();
});
