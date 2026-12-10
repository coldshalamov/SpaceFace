// fh2-content-first-hour-episode-frame: the episode runner. Exercised through the live
// producer — the real adventureArenaSites tick environmentalMachinery drives, the shipped
// frozen rows, the real composeEncounter plan, real makeEnemySpawnSpec bodies via a
// spawnEntity helper shaped like world's, and the real spawnBudget ledger. No synthetic
// rows: the yard raid and the sluice run are the shipped table.
import assert from 'node:assert/strict';
import test from 'node:test';

import { updateAdventureArenaSites } from '../src/systems/adventureArenaSites.js';
import { ADVENTURE_EPISODES } from '../src/data/adventureEpisodes.js';
import { ADVENTURE_ARENA_SITES } from '../src/data/adventureArenaSites.js';
import { CINDER_SLUICE_LOCAL_POS } from '../src/data/environmentalMachinery.js';
import {
  starterEpisodeOfferReady, starterEpisodeOfferIdsReady, sluiceRunEpisodeOfferReady,
} from '../src/data/starterJobs.js';
import { composeEncounter } from '../src/systems/encounterComposer.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { normalizeFirstHourMissionRows } from '../src/systems/missions.js';

function makeBus() {
  const events = [];
  return {
    events,
    emit(name, payload) { events.push({ name, payload }); },
    on() { return () => {}; },
    find(name) { return events.filter((e) => e.name === name); },
  };
}

function makeState({ sectorId, episodes = {}, healed = true, run = null, docked = false } = {}) {
  const entities = new Map();
  const player = {
    id: 1, type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, mass: 40, alive: true, data: {},
  };
  entities.set(1, player);
  const missions = {
    boards: {}, active: [], completedLog: [], receipts: [], nextId: 1, config: null,
    starterJobStep: { starter_hitch: 1 },
    ...(healed ? { episodes } : {}),
  };
  const state = {
    mode: 'flight',
    playerId: 1,
    simTime: 100,
    tick: 6000,
    run,
    world: { currentSectorId: sectorId },
    ui: docked ? { docked: true } : {},
    entities,
    combat: { attachments: { byId: {} } },
    player: { ownedShips: [{ defId: 'ship_kestrel', fittings: [] }], activeShipIndex: 0 },
    missions: healed ? normalizeFirstHourMissionRows(missions) : missions,
  };
  return state;
}

function makeHelpers(state) {
  let nextId = 100;
  return {
    spawnBudget: makeBudgetApi(state),
    spawnEntity(spec) {
      const entity = { ...spec, id: nextId++, alive: true };
      entity.pos = { ...spec.pos };
      entity.data = spec.data || {};
      state.entities.set(entity.id, entity);
      return entity;
    },
  };
}

function yardSite() {
  return ADVENTURE_ARENA_SITES.find((s) => s.siteId === 'zone_vesta_forge');
}

function castOf(state, episodeId) {
  const out = [];
  state.entities.forEach((entity) => {
    if (entity && entity.data && entity.data.episodeId === episodeId) out.push(entity);
  });
  return out;
}

function killAll(state, episodeId, exceptLast = false) {
  const cast = castOf(state, episodeId).filter((e) => e.alive !== false);
  const victims = exceptLast ? cast.slice(0, -1) : cast;
  for (const entity of victims) entity.alive = false;
  return victims;
}

test('yard raid: nothing outside the ring, one far-rim cast on entry, clear once, board stops offering', () => {
  const row = ADVENTURE_EPISODES.find((r) => r.id === 'episode_yard_raid');
  const site = yardSite();
  const state = makeState({ sectorId: 'sector_vesta_forge' });
  const bus = makeBus();
  const helpers = makeHelpers(state);
  const player = state.entities.get(1);

  // Outside the ring: no spawn, and the board offer is live (first ticket settled).
  player.pos = { x: site.center.x + 2000, z: site.center.z };
  updateAdventureArenaSites(state, bus, 1 / 60, helpers);
  assert.equal(bus.find('episode:spawned').length, 0, 'nothing spawns outside the ring');
  assert.equal(castOf(state, row.id).length, 0);
  assert.equal(starterEpisodeOfferReady(state), true, 'the yard raid is offered before the fight');

  // Inside the 900 WU ring but outside the site's 520 WU activation radius: the runner's tick
  // slot still fires and the cast lands on the far rim, away from the player's face.
  player.pos = { x: site.center.x + 700, z: site.center.z };
  updateAdventureArenaSites(state, bus, 1 / 60, helpers);
  const spawnedEvents = bus.find('episode:spawned');
  assert.equal(spawnedEvents.length, 1, 'crossing in spawns once');
  assert.equal(spawnedEvents[0].payload.id, row.id);
  const cast = castOf(state, row.id);
  assert.equal(cast.length, 6, 'five recipe hulls plus the champion');

  const plan = composeEncounter(row.recipe);
  const planned = {};
  for (const pkg of plan.packages) planned[pkg.enemyId] = (planned[pkg.enemyId] || 0) + pkg.count;
  planned[row.champion.enemyId] = (planned[row.champion.enemyId] || 0) + 1;
  const fielded = {};
  for (const entity of cast) {
    const enemyId = entity.data.lootTableId;
    fielded[enemyId] = (fielded[enemyId] || 0) + 1;
    const fromPlayer = Math.hypot(entity.pos.x - player.pos.x, entity.pos.z - player.pos.z);
    assert.ok(fromPlayer > 500, `cast staged at the far rim, not in the face (${Math.round(fromPlayer)} WU)`);
    const fromCenter = Math.hypot(entity.pos.x - site.center.x, entity.pos.z - site.center.z);
    assert.ok(fromCenter <= row.ring.radiusWu, 'cast stands inside the ring');
  }
  assert.deepEqual(fielded, planned, 'the fielded cast is the composed plan plus the champion');

  const champion = cast.find((e) => e.data.episodeChampion === true);
  assert.ok(champion, 'the champion is fielded');
  assert.equal(champion.data.episodeChampionName, 'Yard Foreman');
  assert.equal(champion.data.name, 'Yard Foreman');
  assert.equal(champion.data.swarmAffix, 'shielded');
  assert.ok(champion.shieldMax >= 70 && champion.shield >= 70, 'the shielded champion carries its bubble');

  // Standing in the ring does not re-spawn; leaving mid-fight does not despawn.
  updateAdventureArenaSites(state, bus, 1 / 60, helpers);
  assert.equal(bus.find('episode:spawned').length, 1, 'no second spawn while standing in the ring');
  player.pos = { x: site.center.x + 3000, z: site.center.z };
  updateAdventureArenaSites(state, bus, 1 / 60, helpers);
  assert.equal(castOf(state, row.id).filter((e) => e.alive !== false).length, 6,
    'leaving the ring mid-fight despawns nobody');

  // All but one down: no clear yet.
  state.simTime = 700;
  killAll(state, row.id, true);
  updateAdventureArenaSites(state, bus, 1 / 60, helpers);
  assert.equal(bus.find('episode:cleared').length, 0, 'one hull standing means no clear');
  assert.equal(state.missions.episodes[row.id], undefined);

  // The last hull goes (removed from the entity map, as combat leaves it): clear exactly once.
  const last = castOf(state, row.id).find((e) => e.alive !== false);
  state.entities.delete(last.id);
  state.simTime = 754;
  updateAdventureArenaSites(state, bus, 1 / 60, helpers);
  const cleared = bus.find('episode:cleared');
  assert.equal(cleared.length, 1, 'episode:cleared fires once');
  assert.equal(cleared[0].payload.id, row.id);
  assert.deepEqual(state.missions.episodes[row.id], { clearedAt: 754 });

  // The clear survives the save carrier, the board stops offering the yard raid, and the
  // sluice tier opens behind it.
  const roundtripped = normalizeFirstHourMissionRows(JSON.parse(JSON.stringify(state.missions)));
  assert.deepEqual(roundtripped.episodes, { episode_yard_raid: { clearedAt: 754 } });
  assert.equal(starterEpisodeOfferReady(state), false, 'a cleared episode is no longer offered');
  assert.deepEqual(starterEpisodeOfferIdsReady(state), ['episode_sluice_run']);

  // Re-entering the worked ring arms nothing and re-fires nothing.
  player.pos = { x: site.center.x + 100, z: site.center.z };
  updateAdventureArenaSites(state, bus, 1 / 60, helpers);
  updateAdventureArenaSites(state, bus, 1 / 60, helpers);
  assert.equal(bus.find('episode:spawned').length, 1, 'the worked ring never re-arms');
  assert.equal(bus.find('episode:cleared').length, 1, 'and never re-clears');
});

test('sluice run: the yard clear gates the ring, then the cast fields and clears', () => {
  const state = makeState({ sectorId: 'sector_ceres_belt' });
  const bus = makeBus();
  const helpers = makeHelpers(state);
  const player = state.entities.get(1);
  player.pos = { x: CINDER_SLUICE_LOCAL_POS.x + 400, z: CINDER_SLUICE_LOCAL_POS.z };

  updateAdventureArenaSites(state, bus, 1 / 60, helpers);
  assert.equal(bus.find('episode:spawned').length, 0, 'no yard clear, no sluice spawn');
  assert.equal(castOf(state, 'episode_sluice_run').length, 0);
  assert.equal(sluiceRunEpisodeOfferReady(state), false);

  state.missions = normalizeFirstHourMissionRows({
    ...state.missions, episodes: { episode_yard_raid: { clearedAt: 754 } },
  });
  assert.equal(sluiceRunEpisodeOfferReady(state), true, 'the yard clear opens the sluice offer');
  updateAdventureArenaSites(state, bus, 1 / 60, helpers);
  assert.equal(bus.find('episode:spawned').length, 1, 'the gated cast fields on entry');
  const cast = castOf(state, 'episode_sluice_run');
  assert.equal(cast.length, 6);
  const fielded = {};
  for (const entity of cast) fielded[entity.data.lootTableId] = (fielded[entity.data.lootTableId] || 0) + 1;
  assert.deepEqual(fielded, { detonator_dart: 3, lancer_sniper: 2, tether_control_raider: 1 });
  const champion = cast.find((e) => e.data.episodeChampion === true);
  assert.equal(champion.data.episodeChampionName, 'Sluice Warden');
  assert.equal(champion.data.swarmAffix, 'rider');

  killAll(state, 'episode_sluice_run');
  state.simTime = 1234;
  updateAdventureArenaSites(state, bus, 1 / 60, helpers);
  assert.equal(bus.find('episode:cleared').length, 1);
  assert.equal(bus.find('episode:cleared')[0].payload.id, 'episode_sluice_run');
  assert.deepEqual(state.missions.episodes.episode_sluice_run, { clearedAt: 1234 });
  assert.equal(sluiceRunEpisodeOfferReady(state), false, 'a cleared sluice run is not re-offered');
});

test('an unhealed pre-episode save clear writes through the normalize path and keeps the chain', () => {
  const site = yardSite();
  const state = makeState({ sectorId: 'sector_vesta_forge', healed: false });
  assert.equal(state.missions.episodes, undefined, 'the old bag has no episodes key yet');
  const bus = makeBus();
  const helpers = makeHelpers(state);
  const player = state.entities.get(1);
  player.pos = { x: site.center.x, z: site.center.z };
  updateAdventureArenaSites(state, bus, 1 / 60, helpers);
  assert.equal(castOf(state, 'episode_yard_raid').length, 6);

  killAll(state, 'episode_yard_raid');
  state.simTime = 900;
  updateAdventureArenaSites(state, bus, 1 / 60, helpers);
  assert.deepEqual(state.missions.episodes, { episode_yard_raid: { clearedAt: 900 } },
    'the open-map episodes bag is healed around the clear');
  assert.equal(state.missions.starterJobStep.starter_hitch, 1, 'the rest of the bag survives');
});

test('swarm runs and docked players never spawn a cast', () => {
  const site = yardSite();

  const swarm = makeState({
    sectorId: 'sector_vesta_forge', run: { kind: 'survival', phase: 'active' },
  });
  const swarmBus = makeBus();
  swarm.entities.get(1).pos = { ...site.center };
  updateAdventureArenaSites(swarm, swarmBus, 1 / 60, makeHelpers(swarm));
  assert.equal(swarmBus.find('episode:spawned').length, 0, 'Swarm never sees the runner');

  const docked = makeState({ sectorId: 'sector_vesta_forge', docked: true });
  const dockedBus = makeBus();
  docked.entities.get(1).pos = { ...site.center };
  updateAdventureArenaSites(docked, dockedBus, 1 / 60, makeHelpers(docked));
  assert.equal(dockedBus.find('episode:spawned').length, 0, 'docked in the ring spawns nothing');
});
