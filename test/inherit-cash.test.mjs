// Inherit-cash (fh2-inherit-cash): one payment only — the fitted improvement at
// settlement, or the salvage-cash substitute when the pilot is already capped,
// never both. The cash is quoted before acceptance, a rank deferred to the berth
// reconciles to salvage if the cap filled meanwhile, and pre-v42 clears migrate
// to final stamps so Continue can neither re-grant nor re-pay.
//
// Run: node --test test/inherit-cash.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { ADVENTURE_EPISODES } from '../src/data/adventureEpisodes.js';
import { ADVENTURE_ARENA_WORLD_SITES } from '../src/data/adventureArenaSites.js';
import { adventureFittedRank, normalizeAdventurePilot } from '../src/data/pilotAdventure.js';
import { SWARM_RANK_BOUNCE_ID, SWARM_RANK_TRAITS, swarmRankCapFor } from '../src/data/swarmRanks.js';
import { episodeRewardQuote, updateAdventureEpisodes } from '../src/systems/adventureEpisodes.js';
import { economy } from '../src/systems/economy.js';
import { runSession } from '../src/systems/runSession.js';
import { episodeBoardPresentation, episodeDossierHtml } from '../src/ui/station/screens/contracts.js';
import { migrateV41ToV42 } from '../src/save/migrations/v41ToV42.js';
import { checkpointFlight } from './helpers/checkpoint-flight.mjs';
import { campaignStore } from './helpers/campaignStore.mjs';

const ROW = ADVENTURE_EPISODES.find((r) => r.id === 'episode_yard_raid');
const RANK_ID = Object.keys(SWARM_RANK_TRAITS).find((id) => SWARM_RANK_TRAITS[id] === ROW.rewardItemId);
const CAP = swarmRankCapFor(RANK_ID);

function pilotAt(rank) {
  return {
    schema: 1, xp: 0, level: 1, points: {}, nodes: [], banked: 0,
    fitted: rank > 0 ? { [RANK_ID]: rank } : {}, granted: [],
  };
}

function quoteFor(rank) {
  const state = {
    missions: { episodes: {} },
    player: { pilot: pilotAt(rank), ownedShips: [{ fittings: [] }], activeShipIndex: 0 },
  };
  return episodeRewardQuote(state, ROW);
}

function session(receipt, rank) {
  const bus = createBus();
  const credits = [];
  bus.on('economy:grantCredits', (p) => credits.push(p));
  const sess = Object.create(runSession);
  sess.bus = bus;
  sess.state = {
    player: { pilot: pilotAt(rank) },
    missions: { episodes: { [ROW.id]: receipt } },
  };
  sess._adventureDoorOpen = () => true;
  return { sess, credits, receipt };
}

test('the quote shows salvage cash before acceptance only when the pilot is capped', () => {
  assert.ok(ROW.rewardItemId && ROW.salvageCr > 0 && RANK_ID, 'fixture row carries an item reward');
  assert.deepEqual(quoteFor(CAP), { rewardCr: ROW.rewardCr + ROW.salvageCr, salvageCr: ROW.salvageCr },
    'at cap the board quotes base purse plus the salvage substitute');
  assert.deepEqual(quoteFor(0), { rewardCr: ROW.rewardCr, salvageCr: 0 },
    'below cap the board quotes the base purse only — the improvement is the payment');
});

test('below cap at the berth the deferred rank fits and no cash moves', () => {
  const receipt = { clearedAt: 5, rankRewarded: false, purseClaimed: true };
  const { sess, credits } = session(receipt, 0);
  assert.equal(sess.grantEpisodeRank(ROW, true), true);
  assert.equal(sess.state.player.pilot.fitted[RANK_ID], 1, 'the improvement fitted');
  assert.equal(receipt.rankRewarded, true);
  assert.equal(credits.length, 0, 'improvement or cash — never both');
});

test('capped at the berth the deferred rank reconciles to one salvage payment', () => {
  const receipt = { clearedAt: 5, rankRewarded: false, purseClaimed: true };
  const { sess, credits } = session(receipt, CAP);
  assert.equal(sess.grantEpisodeRank(ROW, true), true);
  assert.equal(sess.state.player.pilot.fitted[RANK_ID], CAP, 'the capped stack is untouched');
  assert.deepEqual(credits, [{ amount: ROW.salvageCr, reason: `episode:${ROW.id}:salvage` }],
    'the substitute salvage cash pays exactly once');
  assert.equal(sess.grantEpisodeRank(ROW, true), false, 'a second berth pass cannot pay again');
  assert.equal(credits.length, 1);
});

test('an unclaimed purse pays no top-up from the rank lane (settle owns the purse)', () => {
  const receipt = { clearedAt: 5, rankRewarded: false, purseClaimed: false };
  const { sess, credits } = session(receipt, CAP);
  assert.equal(sess.grantEpisodeRank(ROW, true), true);
  assert.equal(credits.length, 0, 'the missions settle still owns the one purse payment');
});

test('the v41 to v42 migration finalizes stamp-less clears and leaves stamped ones alone', () => {
  const data = {
    missions: {
      episodes: {
        legacy: { clearedAt: 3 },
        current: { clearedAt: 4, rankRewarded: false, purseClaimed: true },
        open: {},
      },
    },
  };
  migrateV41ToV42(data);
  assert.deepEqual(data.missions.episodes.legacy, { clearedAt: 3, purseClaimed: true, rankRewarded: true },
    'a stamp-less clear is final on both stamps — no late rank, no second purse');
  assert.deepEqual(data.missions.episodes.current, { clearedAt: 4, rankRewarded: false, purseClaimed: true },
    'a stamped clear keeps its deferred-rank state for the berth reconcile');
  assert.deepEqual(data.missions.episodes.open, {}, 'uncleared rows are untouched');
  const once = JSON.stringify(data);
  migrateV41ToV42(data);
  assert.equal(JSON.stringify(data), once, 'the migration is re-runnable');
});

// Continue integration (restored from the pre-existing suite): the full lane —
// board quote before acceptance, one settle across save/load/re-emit, rank or
// salvage exactly once.
const cinder = ADVENTURE_EPISODES.find(row => row.id === 'episode_sluice_run');
const cinderSite = ADVENTURE_ARENA_WORLD_SITES.find(row => row.siteId === cinder.siteId);
const cinderCap = swarmRankCapFor(SWARM_RANK_BOUNCE_ID);

for (const capped of [true, false]) test('Cinder pays the posted purse and ' +
  (capped ? 'salvage at the combined cap' : 'one useful rank below cap') + ' once across Continue', async t => {
  const { state, sim, jobs, save } = checkpointFlight(t, [economy, runSession]);
  save.helpers.saveFileStore = (await campaignStore(t)).store;
  state.missions.episodes = { episode_yard_raid: { clearedAt: 3, rankRewarded: true, purseClaimed: true } };
  state.player.pilot = normalizeAdventurePilot({ fitted: { [SWARM_RANK_BOUNCE_ID]: cinderCap - 1 } });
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
  state.entities.get(state.playerId).pos = { ...cinderSite.center };
  const tick = () => updateAdventureEpisodes(state, sim.bus, 1 / 60, { spawnEntity: spec => sim.spawn(spec) });
  tick();
  const cast = state.entityList.filter(e => e.data?.episodeId === cinder.id);
  assert.ok(cast.length > 0);
  for (const enemy of cast) enemy.alive = false;
  tick();
  const check = () => {
    assert.equal(state.player.credits, original + quoted);
    assert.equal(adventureFittedRank(state.player.pilot, SWARM_RANK_BOUNCE_ID), capped ? cinderCap - 1 : cinderCap);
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
