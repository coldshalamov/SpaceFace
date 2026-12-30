// A roadside job is told in the bar, stays done across a save, and waits at its mark again after you leave it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createBus } from '../src/core/eventBus.js';
import { bindPlants } from '../src/runtime/plantRuntime.js';
import { SECTOR_ZONES } from '../src/data/sectorZones.js';
import { planetSitesForSector } from '../src/data/planets.js';
import { ROADSIDE_JOBS, roadsideLead, saveRoadside, restoreRoadside } from '../src/data/roadsideJobs.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';

const DIR = new URL('../src/systems/plants/', import.meta.url);
const plants = [];
for (const file of readdirSync(DIR).filter(name => /^(job|heist)[A-Z].*\.js$/.test(name))) {
  const mod = await import(new URL(file, DIR));
  const tuning = Object.entries(mod).find(([key]) => key.endsWith('_TUNING'))[1];
  const plant = Object.values(mod).find(value => value && typeof value.update === 'function');
  plants.push({ plant, tuning, source: readFileSync(new URL(file, DIR), 'utf8') });
}

test('every roadside job is in the bar table, at its own mark, under its own fact', () => {
  assert.deepEqual(plants.map(row => row.plant.name).sort(), ROADSIDE_JOBS.map(row => row.plant).sort());
  for (const { plant, tuning, source } of plants) {
    const row = ROADSIDE_JOBS.find(job => job.plant === plant.name);
    assert.equal(row.sectorId, tuning.sector);
    assert.deepEqual({ ...row.at }, { ...tuning.anchor }, plant.name);
    for (const fact of row.done) assert.ok(source.includes(`state.world.${fact} = `), `${plant.name} writes ${fact}`);
    assert.ok(Object.values(tuning).includes(row.payCr), `${plant.name} really pays ${row.payCr}`);
  }
});

test('no roadside job waits where a planet pulls its loose bodies away', () => {
  for (const { plant, tuning } of plants) {
    for (const site of planetSitesForSector(tuning.sector)) {
      const zone = SECTOR_ZONES[tuning.sector].find(row => row.id === site.zoneId);
      const planet = sectorLocalToGlobalForSector(zone.center, tuning.sector);
      const far = Math.hypot(tuning.anchor.x - planet.x, tuning.anchor.z - planet.z);
      assert.ok(far > site.field.radius + tuning.activationRadiusWu, `${plant.name} stands ${Math.round(far)} from ${site.name}`);
    }
  }
});

test('the bar talks about open jobs only, and a save keeps the spent ones', () => {
  const state = { simTime: 0, world: { currentSectorId: 'sector_helios_prime' } };
  assert.equal(saveRoadside(state.world), null, 'a save from before the first job keeps its shape');
  assert.equal(roadsideLead(state).id, 'jobFiveMinutesLate');
  state.world.bennyOwesFreeStop = true;
  assert.equal(roadsideLead(state).id, 'jobBorrowedAccordingToYou');
  state.world.cradleReturned = true;
  assert.equal(roadsideLead(state), null);
  const kept = JSON.parse(JSON.stringify(saveRoadside(state.world)));
  const loaded = { ceresBellTrue: true };
  restoreRoadside(loaded, kept);
  assert.deepEqual(loaded, { bennyOwesFreeStop: true, cradleReturned: true }, 'the other career\'s bell is not carried in');
});

test('a job left behind waits at its mark again, once', () => {
  const { plant, tuning } = plants.find(row => row.plant.name === 'jobSecondOwnerHull');
  const bus = createBus();
  const state = { mode: 'flight', simTime: 30, tick: 0, playerId: 1, player: { credits: 0 }, entities: new Map(), run: null,
    world: { currentSectorId: tuning.sector }, combat: { attachments: { byId: {} } } };
  let id = 1;
  const spawnEntity = spec => {
    const body = { ...spec, id: id++, alive: true, pos: { ...spec.pos }, vel: { x: 0, z: 0 }, data: { ...spec.data } };
    state.entities.set(body.id, body);
    return body;
  };
  const player = spawnEntity({ type: 'ship', pos: tuning.anchor });
  const runtime = bindPlants({ 0: plant });
  runtime.init({ state, bus, helpers: { spawnEntity, removeEntity: gone => state.entities.delete(gone) } });
  const run = () => { for (let i = 0; i < 40; i++) { state.tick++; state.simTime += 1 / 60; runtime.update(1 / 60, state); } };
  const hulls = () => [...state.entities.values()].filter(body => body.data.jobChopHull);
  run();
  assert.equal(hulls().length, 1);

  bus.emit('sector:exit', { sectorId: tuning.sector });
  assert.equal(state.entities.size, 1, 'its bodies leave with the sector');
  run();
  assert.equal(hulls().length, 1, 'back again, one of it');

  // A load: the old bodies are gone and a stranger now holds one of their ids.
  const stale = hulls()[0].id;
  bus.emit('save:restoring', {}); // the old world is still here
  state.entities.clear();
  state.entities.set(player.id, player);
  const stranger = { id: stale, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: {} };
  state.entities.set(stale, stranger);
  bus.emit('save:loaded', {});
  assert.equal(state.entities.get(stale), stranger, 'never deletes the ship that took the id');
  run();
  assert.equal(hulls().length, 1);
  runtime.destroy();
});
