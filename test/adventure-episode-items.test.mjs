import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { updateAdventureEpisodes } from '../src/systems/adventureEpisodes.js';
import { ADVENTURE_ARENA_WORLD_SITES } from '../src/data/adventureArenaSites.js';
import { runSession } from '../src/systems/runSession.js';
import { bandRadio } from '../src/systems/bandRadio.js';
import { readProfileSettings } from '../src/core/graphicsProfileBootstrap.js';
import { adventureFittedRank } from '../src/data/pilotAdventure.js';

 test('clearing both shipped episodes grants each fitted rank once', () => {
  const bus = createBus();
  const player = { id: 1, pos: { x: 0, z: 0 }, alive: true, hull: 100, hullMax: 100 };
  const state = { mode: 'flight', playerId: 1, player: {}, entities: new Map([[1, player]]),
    simTime: 10, tick: 600, missions: { episodes: {} }, world: {}, ui: {} };
  const session = Object.create(runSession);
  session.init({ state, bus });
  let nextId = 2;
  const helpers = { spawnEntity(spec) { const entity = { ...spec, id: nextId++, alive: true }; state.entities.set(entity.id, entity); return entity; } };
  for (const [episode, sector, siteId, rankId] of [
    ['episode_yard_raid', 'sector_vesta_forge', 'zone_vesta_forge', 'gunner_plus_shot'],
    ['episode_sluice_run', 'sector_ceres_belt', 'world_site_ceres_cinder_sluice', 'gunner_bounce'],
  ]) {
    state.world.currentSectorId = sector;
    player.pos = { ...ADVENTURE_ARENA_WORLD_SITES.find((site) => site.siteId === siteId).center };
    updateAdventureEpisodes(state, bus, 1 / 60, helpers);
    const cast = [...state.entities.values()].filter((entity) => entity.data?.episodeId === episode);
    assert.ok(cast.length > 0);
    for (const hull of cast) hull.alive = false;
    updateAdventureEpisodes(state, bus, 1 / 60, helpers);
    assert.equal(adventureFittedRank(state.player.pilot, rankId), 1);
    bus.emit('episode:cleared', { id: episode });
    updateAdventureEpisodes(state, bus, 1 / 60, helpers);
    assert.equal(adventureFittedRank(state.player.pilot, rankId), 1);
  }
  session.destroy();
});

test('old profiles get an empty build (no name, no ranks); Static speaks the saved build at dock', () => {
  // The record carries the build's own ranks beside its name (fh2-gap-build-round-trip): a
  // profile from before that has none.
  assert.deepEqual(readProfileSettings({ getItem: () => JSON.stringify({ settings: { completedFirstHour: true } }) }).bestSwarmBuild,
    { name: '', score: 0, ranks: {}, pending: false });
  const bus = createBus();
  const voices = [];
  const state = { settings: { bestSwarmBuild: { name: 'Gunline', score: 40, pending: true } },
    mode: 'flight', simTime: 0, ui: {}, world: {}, meta: {} };
  const system = Object.create(bandRadio);
  system.init({ state, bus, helpers: { voice: { say(line) { voices.push(line); return true; } } } });
  bus.emit('dock:docked', { stationId: 'station_helios' });
  assert.equal(voices[0].text, 'Heard on the Pit loop: Gunline.');
  assert.match(voices[0].id, /^band:the_static:/);
  bus.emit('dock:docked', { stationId: 'station_helios' });
  assert.equal(voices.length, 1);
  system.destroy();
});
