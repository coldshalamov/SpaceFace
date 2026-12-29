import test from 'node:test';
import assert from 'node:assert/strict';
import { checkpointFlight } from './helpers/checkpoint-flight.mjs';
import { campaignStore } from './helpers/campaignStore.mjs';
import { ADVENTURE_EPISODES } from '../src/data/adventureEpisodes.js';
import { ADVENTURE_ARENA_WORLD_SITES } from '../src/data/adventureArenaSites.js';
import { adventureFittedRank, normalizeAdventurePilot } from '../src/data/pilotAdventure.js';
import { SWARM_RANK_BOUNCE_ID, swarmRankCapFor } from '../src/data/swarmRanks.js';
import { updateAdventureEpisodes } from '../src/systems/adventureEpisodes.js';
import { economy } from '../src/systems/economy.js';
import { runSession } from '../src/systems/runSession.js';
import { episodeBoardPresentation, episodeDossierHtml } from '../src/ui/station/screens/contracts.js';

const cinder = ADVENTURE_EPISODES.find(row => row.id === 'episode_sluice_run');
const site = ADVENTURE_ARENA_WORLD_SITES.find(row => row.siteId === cinder.siteId);
const cap = swarmRankCapFor(SWARM_RANK_BOUNCE_ID);

for (const capped of [true, false]) test('Cinder pays the posted purse and ' +
  (capped ? 'salvage at the combined cap' : 'one useful rank below cap') + ' once across Continue', async t => {
  const { state, sim, jobs, save } = checkpointFlight(t, [economy, runSession]);
  save.helpers.saveFileStore = (await campaignStore(t)).store;
  state.missions.episodes = { episode_yard_raid: { clearedAt: 3, rankRewarded: true, purseClaimed: true } };
  state.player.pilot = normalizeAdventurePilot({ fitted: { [SWARM_RANK_BOUNCE_ID]: cap - 1 } });
  state.player.ownedShips = [{ defId: 'ship_kestrel', fittings: capped ? [cinder.rewardItemId] : [] }];
  state.player.activeShipIndex = 0;
  const offers = [];
  jobs._injectStarterEpisodeOffer({ id: 'station_helios', sectorId: 'sector_helios_prime' }, offers, 5);
  const offer = offers.find(item => item.id === cinder.id);
  const quoted = cinder.rewardCr + (capped ? cinder.salvageCr : 0);
  assert.equal(offer.reward_cr, quoted);
  const display = () => episodeBoardPresentation(offer, { state });
  assert.equal(display().rewardCr, quoted);
  if (capped) {
    assert.equal(display().rewardItemName, null);
    assert.match(episodeDossierHtml(offer, state), /750.*salvage/);
  } else assert.match(display().rewardItemName, /bank shot/i);

  const original = state.player.credits;
  state.world.currentSectorId = cinder.sectorId;
  state.entities.get(state.playerId).pos = { ...site.center };
  const tick = () => updateAdventureEpisodes(state, sim.bus, 1 / 60, { spawnEntity: spec => sim.spawn(spec) });
  tick();
  const cast = state.entityList.filter(e => e.data?.episodeId === cinder.id);
  assert.ok(cast.length > 0);
  for (const enemy of cast) enemy.alive = false;
  tick();
  const check = () => {
    assert.equal(state.player.credits, original + quoted);
    assert.equal(adventureFittedRank(state.player.pilot, SWARM_RANK_BOUNCE_ID), capped ? cap - 1 : cap);
    assert.equal(display().rewardCr, quoted);
    assert.equal(display().salvageCr, capped ? cinder.salvageCr : 0);
  };
  check();
  assert.ok(await save.saveAsync('quick'));
  assert.ok(await save.load('quick'));
  // Re-read the actual receipt with a different hull, even after a repeated callback.
  state.player.ownedShips[state.player.activeShipIndex].fittings = [];
  sim.bus.emit('episode:cleared', { ...cinder, salvaged: true });
  sim.bus.emit('dock:docked', { stationId: 'station_helios' });
  check();
  assert.match(episodeDossierHtml(offer, state), /cr paid/);
});
