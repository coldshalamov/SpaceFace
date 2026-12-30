// fh2-content-first-hour-episode-frame: the episode runner. Exercised through the live
// producer — the real adventureArenaSites tick environmentalMachinery drives, the shipped
// frozen rows, the real composeEncounter plan, real makeEnemySpawnSpec bodies via a
// spawnEntity helper shaped like world's, and the real spawnBudget ledger. No synthetic
// rows: the yard raid and the sluice run are the shipped table.
import assert from 'node:assert/strict';
import test from 'node:test';

import { updateAdventureArenaSites } from '../src/systems/adventureArenaSites.js';
import { ADVENTURE_EPISODES } from '../src/data/adventureEpisodes.js';
import { ADVENTURE_ARENA_WORLD_SITES } from '../src/data/adventureArenaSites.js';
import { CINDER_SLUICE_GLOBAL_POS } from '../src/data/environmentalMachinery.js';
import {
  starterEpisodeOfferReady, starterEpisodeOfferIdsReady, sluiceRunEpisodeOfferReady,
} from '../src/data/starterJobs.js';
import { composeEncounter } from '../src/systems/encounterComposer.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { createBus } from '../src/core/eventBus.js';
import { localFaults } from '../src/core/faultLog.js';
import { createGameState } from '../src/core/gameState.js';
import { economy } from '../src/systems/economy.js';
import { missions, normalizeFirstHourMissionRows } from '../src/systems/missions.js';
import { shouldVirtualizeFarActor } from '../src/world/farActorTable.js';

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
    id: 1, type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, mass: 40,
    alive: true, hull: 1000, hullMax: 1000, data: {},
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
  let nextGeneration = 5000;
  const helpers = {
    spawnBudget: makeBudgetApi(state),
    removeCalls: [],
    spawnEntity(spec) {
      // Shaped like coreSystem's spawnEntity: a fresh body under a fresh id, stamped with
      // its occupant generation (ids recycle; generations are the identity proof).
      const entity = { ...spec, id: nextId++, alive: true, occupantGeneration: nextGeneration++ };
      entity.pos = { ...spec.pos };
      entity.data = spec.data || {};
      state.entities.set(entity.id, entity);
      return entity;
    },
    removeEntity(id) {
      helpers.removeCalls.push(id);
      state.entities.delete(id);
      return true;
    },
  };
  return helpers;
}

function yardSite() {
  return ADVENTURE_ARENA_WORLD_SITES.find((s) => s.siteId === 'zone_vesta_forge');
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

test('both live episode rings and their far-rim enemies share the global flight frame', () => {
  for (const [id, x, z, localX, localZ] of [
    ['episode_yard_raid', -480, 17104, -480, 720],
    ['episode_sluice_run', -10338, 6942, 1950, -1250],
  ]) {
    const row = ADVENTURE_EPISODES.find((episode) => episode.id === id);
    const episodes = id === 'episode_sluice_run' ? { episode_yard_raid: { clearedAt: 45 } } : {};
    const state = makeState({ sectorId: row.sectorId, episodes });
    const helpers = makeHelpers(state);
    const bus = makeBus();
    const flyTo = (px, pz) => {
      state.entities.get(1).pos = { x: px, z: pz };
      updateAdventureArenaSites(state, bus, 1 / 60, helpers);
    };
    flyTo(localX, localZ);
    flyTo(x, z + 901);
    assert.equal(bus.find('episode:spawned').length, 0, id);
    flyTo(x, z + 900);
    assert.equal(bus.find('episode:spawned').length, 1, id);
    assert.equal(bus.find('adventureArenaSite:entered').length, 0, 'the law starts closer than the fight');
    const cast = castOf(state, id);
    assert.equal(cast.length, 6);
    for (const enemy of cast) {
      assert.ok(enemy.pos.z < z, 'each hull waits across the site from the approaching pilot');
      assert.ok(Math.abs(Math.hypot(enemy.pos.x - x, enemy.pos.z - z) - 720) < 1e-6);
    }
    flyTo(x, z + 520);
    assert.equal(bus.find('adventureArenaSite:entered')[0].payload.siteId, row.siteId);
    assert.equal(bus.find('episode:spawned').length, 1, 'entering the inner law does not duplicate the cast');
  }
});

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
  assert.deepEqual(state.missions.episodes[row.id], { clearedAt: 754, rankRewarded: false });

  // The clear survives the save carrier, the board stops offering the yard raid, and the
  // sluice tier opens behind it.
  const roundtripped = normalizeFirstHourMissionRows(JSON.parse(JSON.stringify(state.missions)));
  assert.deepEqual(roundtripped.episodes, { episode_yard_raid: { clearedAt: 754, rankRewarded: false } });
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
  player.pos = { x: CINDER_SLUICE_GLOBAL_POS.x + 400, z: CINDER_SLUICE_GLOBAL_POS.z };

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
  assert.deepEqual(state.missions.episodes.episode_sluice_run, { clearedAt: 1234, rankRewarded: false });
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
  assert.deepEqual(state.missions.episodes, { episode_yard_raid: { clearedAt: 900, rankRewarded: false } },
    'the open-map episodes bag is healed around the clear');
  assert.equal(state.missions.starterJobStep.starter_hitch, 1, 'the rest of the bag survives');
});

test('the cast is pinned resident: far-tier shelving refuses it, and fleeing out never reads as a kill', () => {
  const site = yardSite();
  const state = makeState({ sectorId: 'sector_vesta_forge' });
  const bus = makeBus();
  const helpers = makeHelpers(state);
  const player = state.entities.get(1);
  player.pos = { ...site.center };
  updateAdventureArenaSites(state, bus, 1 / 60, helpers);
  const cast = castOf(state, 'episode_yard_raid');
  assert.equal(cast.length, 6);
  for (const entity of cast) {
    assert.equal(entity.data.missionPinned, true, 'every cast hull carries the residency pin');
  }

  // The exact gate the world tick consults: with the scheduler's far tier on the hull
  // (S3_DORMANT, the tier that shelves), an unpinned twin virtualizes and the pinned cast
  // hull does not — the pin at farActorTable's missionPinned check is the deciding gate.
  const hull = cast[0];
  hull.activity = { simTier: 'S3_DORMANT' };
  hull.pos = { x: site.center.x + 20000, z: site.center.z };
  assert.equal(shouldVirtualizeFarActor(hull, state), false, 'pinned cast refuses shelving');
  const twin = { ...hull, data: { ...hull.data }, flags: { ...(hull.flags || {}) } };
  delete twin.data.missionPinned;
  delete twin.flags.missionPinned;
  delete twin.data.missionId;
  assert.equal(shouldVirtualizeFarActor(twin, state), true, 'the unpinned twin shelves');

  // Fleeing far out of the ring with the cast still alive and resident: no clear, no despawn.
  player.pos = { x: site.center.x - 20000, z: site.center.z };
  updateAdventureArenaSites(state, bus, 1 / 60, helpers);
  assert.equal(bus.find('episode:cleared').length, 0, 'a pinned live cast never reads as killed');
  assert.equal(state.entities.get(hull.id), hull, 'the hull object is still resident and referenced');
  assert.equal(hull.alive, true);
  assert.equal(state.missions.episodes.episode_yard_raid, undefined);
});

test('sector change sweeps the cast: despawned, budget released, entry dropped, ring re-arms whole', () => {
  const site = yardSite();
  const state = makeState({ sectorId: 'sector_vesta_forge' });
  const bus = makeBus();
  const helpers = makeHelpers(state);
  const player = state.entities.get(1);
  player.pos = { ...site.center };
  updateAdventureArenaSites(state, bus, 1 / 60, helpers);
  const castIds = castOf(state, 'episode_yard_raid').map((e) => e.id).sort((a, b) => a - b);
  assert.equal(castIds.length, 6);
  assert.equal(helpers.spawnBudget.current(), 6);

  state.world.currentSectorId = 'sector_ceres_belt';
  updateAdventureArenaSites(state, bus, 1 / 60, helpers);
  assert.deepEqual([...helpers.removeCalls].sort((a, b) => a - b), castIds,
    'every tracked hull is despawned on sector departure');
  assert.equal(castOf(state, 'episode_yard_raid').length, 0);
  assert.equal(helpers.spawnBudget.current(), 0, 'the episode reservation is released');
  assert.equal(state.world.adventureEpisodes.active.episode_yard_raid, undefined, 'the entry is dropped');
  assert.equal(bus.find('episode:cleared').length, 0, 'leaving sector is not a clear');
  assert.equal(state.missions.episodes.episode_yard_raid, undefined);

  // Back in the sector, the ring arms the fight whole again — no phantom clear from the
  // missing bodies of the abandoned cast.
  state.world.currentSectorId = 'sector_vesta_forge';
  player.pos = { ...site.center };
  updateAdventureArenaSites(state, bus, 1 / 60, helpers);
  assert.equal(bus.find('episode:spawned').length, 2, 'the abandoned fight re-arms on return');
  assert.equal(castOf(state, 'episode_yard_raid').length, 6);
  assert.equal(bus.find('episode:cleared').length, 0);
});

test('one hull that fails to spawn hands back its place, and the fault is on record', (t) => {
  t.mock.method(console, 'error', () => {});
  const site = yardSite();
  const state = makeState({ sectorId: site.sectorId });
  const helpers = makeHelpers(state);
  const spawnEntity = helpers.spawnEntity;
  let calls = 0;
  helpers.spawnEntity = (spec) => {
    calls += 1;
    if (calls === 2) throw new Error('no such hull');
    return spawnEntity(spec);
  };
  const player = state.entities.get(1);
  Object.assign(player.pos, { x: site.center.x, z: site.center.z });
  updateAdventureArenaSites(state, makeBus(), 1 / 60, helpers);
  assert.equal(castOf(state, 'episode_yard_raid').length, 5, 'the rest of the cast still comes');
  assert.equal(helpers.spawnBudget.current(), 5);
  const fault = localFaults()?.find((row) => row.site === 'spawn/episode cast');
  assert.deepEqual([fault?.count, fault?.message], [1, 'no such hull']);
});

test('without a remover the sector sweep keeps the entry and releases nothing', () => {
  const site = yardSite();
  const state = makeState({ sectorId: 'sector_vesta_forge' });
  const bus = makeBus();
  const helpers = makeHelpers(state);
  const player = state.entities.get(1);
  player.pos = { ...site.center };
  updateAdventureArenaSites(state, bus, 1 / 60, helpers);
  assert.equal(castOf(state, 'episode_yard_raid').length, 6);

  const noRemover = { spawnEntity: helpers.spawnEntity, spawnBudget: helpers.spawnBudget };
  state.world.currentSectorId = 'sector_ceres_belt';
  updateAdventureArenaSites(state, bus, 1 / 60, noRemover);
  assert.ok(state.world.adventureEpisodes.active.episode_yard_raid, 'the entry survives unswept');
  assert.equal(helpers.spawnBudget.current(), 6, 'and its reservation with it');
  assert.equal(castOf(state, 'episode_yard_raid').length, 6, 'and its cast with it');

  // Returning to the sector resumes the same fight: still tracked, still no clear.
  state.world.currentSectorId = 'sector_vesta_forge';
  player.pos = { x: site.center.x + 3000, z: site.center.z };
  updateAdventureArenaSites(state, bus, 1 / 60, helpers);
  assert.ok(state.world.adventureEpisodes.active.episode_yard_raid);
  assert.equal(bus.find('episode:cleared').length, 0);
});

test('a recycled id under a tracked hull counts down by generation, not by the stranger occupying it', () => {
  const site = yardSite();
  const state = makeState({ sectorId: 'sector_vesta_forge' });
  const bus = makeBus();
  const helpers = makeHelpers(state);
  const player = state.entities.get(1);
  player.pos = { ...site.center };
  updateAdventureArenaSites(state, bus, 1 / 60, helpers);
  const cast = castOf(state, 'episode_yard_raid');
  const live = state.world.adventureEpisodes.active.episode_yard_raid;
  for (const entity of cast) {
    assert.equal(live.generations[String(entity.id)], entity.occupantGeneration,
      'each cast id records its occupant generation at spawn');
  }

  // The first hull dies and its id is recycled by an unrelated live body.
  const victim = cast[0];
  const stranger = {
    id: victim.id, type: 'ship', alive: true, hull: 100, hullMax: 100,
    occupantGeneration: 999999, pos: { ...victim.pos }, vel: { x: 0, z: 0 },
    data: { episodeId: 'episode_yard_raid' },
  };
  state.entities.set(victim.id, stranger);
  updateAdventureArenaSites(state, bus, 1 / 60, helpers);
  assert.equal(bus.find('episode:cleared').length, 0, 'five hulls still stand: no clear yet');

  for (const entity of cast.slice(1)) entity.alive = false;
  state.simTime = 812;
  updateAdventureArenaSites(state, bus, 1 / 60, helpers);
  assert.equal(bus.find('episode:cleared').length, 1,
    'the recycled slot counts as the down hull it replaced, so the clear lands');
  assert.deepEqual(state.missions.episodes.episode_yard_raid, { clearedAt: 812, rankRewarded: false });
});

test('a dead pilot in the ring spawns nothing', () => {
  const site = yardSite();

  const corpse = makeState({ sectorId: 'sector_vesta_forge' });
  const corpseBus = makeBus();
  corpse.entities.get(1).alive = false;
  corpse.entities.get(1).pos = { ...site.center };
  updateAdventureArenaSites(corpse, corpseBus, 1 / 60, makeHelpers(corpse));
  assert.equal(corpseBus.find('episode:spawned').length, 0, 'alive === false arms nothing');

  const spent = makeState({ sectorId: 'sector_vesta_forge' });
  const spentBus = makeBus();
  spent.entities.get(1).hull = 0;
  spent.entities.get(1).pos = { ...site.center };
  updateAdventureArenaSites(spent, spentBus, 1 / 60, makeHelpers(spent));
  assert.equal(spentBus.find('episode:spawned').length, 0, 'hull 0 arms nothing');
  assert.equal(castOf(spent, 'episode_yard_raid').length, 0);
});

test('a corrupt live bag drops its entries once and never throws per tick', () => {
  const site = yardSite();
  const state = makeState({ sectorId: 'sector_vesta_forge' });
  const bus = makeBus();
  const helpers = makeHelpers(state);
  const player = state.entities.get(1);
  player.pos = { x: site.center.x + 3000, z: site.center.z };
  state.world.adventureEpisodes = {
    active: {
      episode_yard_raid: { entityIds: 'nope', sectorId: 'sector_vesta_forge' },
      episode_sluice_run: null,
      episode_bogus: { entityIds: [999], sectorId: 'sector_elsewhere' },
    },
  };
  assert.doesNotThrow(() => updateAdventureArenaSites(state, bus, 1 / 60, helpers));
  assert.deepEqual(state.world.adventureEpisodes.active, {}, 'every corrupt or stale entry is dropped');
  assert.equal(bus.find('episode:cleared').length, 0);
  assert.equal(bus.find('episode:spawned').length, 0);
  assert.doesNotThrow(() => updateAdventureArenaSites(state, bus, 1 / 60, helpers));

  // A corrupt generations map on an otherwise live entry degrades to identity-by-id.
  const liveState = makeState({ sectorId: 'sector_vesta_forge' });
  const liveBus = makeBus();
  const liveHelpers = makeHelpers(liveState);
  liveState.entities.get(1).pos = { x: site.center.x + 3000, z: site.center.z };
  liveState.world.adventureEpisodes = {
    active: { episode_yard_raid: { entityIds: [1], generations: 'garbage', sectorId: 'sector_vesta_forge' } },
  };
  assert.doesNotThrow(() => updateAdventureArenaSites(liveState, liveBus, 1 / 60, liveHelpers));
  assert.ok(liveState.world.adventureEpisodes.active.episode_yard_raid,
    'the live tracked pilot hull keeps the entry; no throw, no phantom clear');
  assert.equal(liveBus.find('episode:cleared').length, 0);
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

// fh2-content-first-hour-episode-settle: through the live runner on a real bus, with the real
// missions settle listener and the real economy credit owner wired in. Crossing the ring and
// killing the cast pays the posted purse exactly once, files the receipt, and Kiln names it.
test('clearing the yard raid pays the posted purse, files the receipt, and Kiln names the clear', () => {
  const row = ADVENTURE_EPISODES.find((r) => r.id === 'episode_yard_raid');
  const site = yardSite();
  const state = createGameState(312);
  state.mode = 'flight';
  state.simTime = 100;
  state.playerId = 1;
  state.world.currentSectorId = 'sector_vesta_forge';
  state.settings.gameplay.tutorialHints = false;
  state.onboarding = { active: false, finished: true };
  state.player.cargo = { items: {}, capVolume: 40, usedVolume: 0, usedMass: 0 };
  const pilot = {
    id: 1, type: 'ship', alive: true, hull: 1000, hullMax: 1000,
    pos: { x: site.center.x + 700, z: site.center.z }, vel: { x: 0, z: 0 }, rot: 0, mass: 40, data: {},
  };
  state.entities.set(1, pilot);
  if (Array.isArray(state.entityList)) state.entityList.push(pilot);

  const bus = createBus();
  const grants = [];
  const toasts = [];
  const cleared = [];
  bus.on('economy:grantCredits', (p) => grants.push({ ...p }));
  bus.on('toast', (p) => toasts.push(p));
  bus.on('episode:cleared', (p) => cleared.push(p));

  const econ = Object.create(economy);
  econ.init({ state, bus, helpers: {}, registry: { get: () => null } });
  const host = Object.create(missions);
  host.init({
    state, bus,
    helpers: {},
    registry: { get: () => null },
  });
  state.player.credits = 500;
  const helpers = makeHelpers(state);

  // Cross the ring: the cast fields, and nothing is paid or spoken yet.
  updateAdventureArenaSites(state, bus, 1 / 60, helpers);
  assert.equal(castOf(state, row.id).length, 6, 'crossing in fields the cast');
  assert.equal(state.player.credits, 500, 'no purse before the clear');
  assert.equal(toasts.filter((p) => p.commsOutcome).length, 0, 'nothing reaches comms before the clear');

  // The last hull goes down: the purse the card posted lands, Kiln names the episode.
  killAll(state, row.id);
  state.simTime = 754;
  updateAdventureArenaSites(state, bus, 1 / 60, helpers);
  assert.equal(cleared.length, 1, 'the runner clears once');
  assert.equal(cleared[0].id, row.id);
  assert.equal(cleared[0].rewardCr, row.rewardCr);
  assert.equal(cleared[0].kilnLine, row.kilnLine);
  assert.deepEqual(grants, [{ amount: row.rewardCr, reason: `episode:${row.id}` }],
    'the purse rides the ordinary credit grant');
  assert.equal(state.player.credits, 500 + row.rewardCr, 'the posted purse lands in credits');

  const receipt = (state.missions.receipts || []).find((r) => r.missionId === row.id);
  assert.ok(receipt, 'the settle receipt is filed');
  assert.equal(receipt.outcome, 'completed');
  assert.equal(receipt.rewardCr, row.rewardCr);
  assert.equal(receipt.title, row.name);
  const [line] = toasts.filter((p) => p.commsOutcome);
  assert.equal(line.commsOutcome, 'complete');
  assert.match(line.text, /1,400 cr/, 'the speaker strip names the purse');
  assert.equal(line.kilnLine, row.kilnLine);

  // Exactly once: standing in the worked ring re-fires nothing, and a replayed clear event
  // pays nothing and speaks nothing a second time.
  updateAdventureArenaSites(state, bus, 1 / 60, helpers);
  bus.emit('episode:cleared', cleared[0]);
  assert.equal(state.player.credits, 500 + row.rewardCr, 'no second purse');
  assert.equal(grants.length, 1);
  assert.equal(toasts.filter((p) => p.commsOutcome).length, 1, 'no second outcome line');
});
