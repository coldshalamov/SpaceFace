// fh2-content-first-hour-sluice-run-episode: episode two, the Cinder Sluice run. The row ships
// IN the frozen ADVENTURE_EPISODES table (no test-injected rows): the real validator, the real
// episodeForSite, the real composer, the landed board-card builders and the real starter-board
// sync read it. The episode-frame runner is unlanded, so ring arming and the `episode:cleared`
// emission are not claimed here — the gate is proven at the offer surface the runner will
// consume (exactly as episode one was proven in test/adventure-episode-yard-raid.test.mjs).
import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import {
  ADVENTURE_EPISODES, episodeForSite, validateEpisode,
} from '../src/data/adventureEpisodes.js';
import { ADVENTURE_ARENA_SITES } from '../src/data/adventureArenaSites.js';
import { CINDER_SLUICE_LOCAL_POS, CINDER_SLUICE_SITE_ID } from '../src/data/environmentalMachinery.js';
import { enemyJobFor } from '../src/data/enemyJobs.js';
import { SWARM_AFFIX_BY_ID } from '../src/data/swarmThreats.js';
import {
  SLUICE_RUN_EPISODE_ID, sluiceRunEpisodeOfferReady, starterEpisodeOfferIdsReady,
  starterEpisodeOfferReady, starterJobStepsDone, STARTER_EPISODE_ID,
} from '../src/data/starterJobs.js';
import { composeEncounter, describeCast, castAnswer } from '../src/systems/encounterComposer.js';
import { missionBoardOps } from '../src/systems/missionBoardOps.js';
import { normalizeFirstHourMissionRows } from '../src/systems/missions.js';
import {
  episodeBoardPresentation, episodeDossierHtml, episodeIdOfOffer,
} from '../src/ui/station/screens/contracts.js';
import { episodeRingMarkers } from '../src/ui/chart/chartObjective.js';

const HELIOS = { id: 'station_helios', sectorId: 'sector_helios_prime' };

function sluiceRow() {
  return ADVENTURE_EPISODES.find((row) => row.id === 'episode_sluice_run');
}

// A real save-shaped state: the landed starter chain + mission bags the gates and board read.
function saveState({ starterStep = 0, episodes = {}, active = [] } = {}) {
  const state = createGameState(4242);
  state.player.ownedShips = [{ defId: 'ship_kestrel', fittings: [] }];
  state.player.activeShipIndex = 0;
  universalMissions(state);
  state.missions.starterJobStep = starterStep ? { starter_hitch: starterStep } : {};
  state.missions.episodes = episodes;
  state.missions.active = active;
  return state;
}

function universalMissions(state) {
  state.missions = {
    ...(state.missions || {}),
    boards: {}, active: [], completedLog: [], receipts: [], nextId: 1, config: null,
  };
}

const YARD_CLEARED = { episode_yard_raid: { clearedAt: 754 } };

test('the shipped frozen table holds the sluice run and the real validator passes it', () => {
  assert.deepEqual(ADVENTURE_EPISODES.map((row) => row.id),
    ['episode_yard_raid', 'episode_sluice_run'], 'episode two shipped behind episode one');
  const row = sluiceRow();
  assert.ok(row, 'episode_sluice_run is in ADVENTURE_EPISODES');
  assert.deepEqual(validateEpisode(row), [], 'the row validates through the landed validator');
  assert.equal(episodeForSite(CINDER_SLUICE_SITE_ID), row,
    'episodeForSite finds it at the Cinder site with no rows argument');
  assert.equal(episodeForSite('zone_vesta_forge')?.id, 'episode_yard_raid',
    'episode one still owns the Forge site');
  assert.ok(Object.isFrozen(ADVENTURE_EPISODES), 'the table is frozen');
  assert.ok(Object.isFrozen(row) && Object.isFrozen(row.ring) && Object.isFrozen(row.recipe)
    && Object.isFrozen(row.recipe.groups) && Object.isFrozen(row.recipe.groups[0].cast)
    && Object.isFrozen(row.champion) && Object.isFrozen(row.requires), 'every nested part is frozen');
});

test('the row names the Cinder site in Ceres, the 900 WU ring, Kiln’s line and 2,200 cr', () => {
  const row = sluiceRow();
  assert.equal(row.sectorId, 'sector_ceres_belt');
  assert.equal(row.siteId, CINDER_SLUICE_SITE_ID, 'the ring site is the Cinder Sluice site');
  assert.equal(row.siteId, 'world_site_ceres_cinder_sluice');
  assert.equal(row.ring.radiusWu, 900);
  assert.equal(row.rewardCr, 2200, 'above the yard raid’s 1,400: the second fight outranks the first');
  assert.equal(row.kilnLine, 'The river keeps the change. Make it keep them.');
  assert.equal(row.rewardItemId, null, 'no item claimed: god-build-bridge owns the grant and its ids are unlanded');
  assert.deepEqual([...row.requires], ['episode_yard_raid'], 'gated on episode one being cleared');
  const site = ADVENTURE_ARENA_SITES.find((entry) => entry.siteId === row.siteId);
  assert.ok(site, 'the site exists in adventureArenaSites.js');
  assert.equal(site.name, 'Cinder Sluice');
  assert.equal(site.sectorId, 'sector_ceres_belt');
  assert.equal(site.law, 'current', 'the sluice cone current is the room’s law');
  assert.deepEqual({ ...site.center }, { ...CINDER_SLUICE_LOCAL_POS });
});

test('the cast is three burst darts, two rim snipers and the named seize champion — six hulls', () => {
  const row = sluiceRow();
  const plan = composeEncounter(row.recipe);
  assert.equal(plan.id, row.id);
  assert.equal(plan.packages.reduce((sum, pkg) => sum + pkg.count, 0), 5, 'recipe hulls');
  const byJob = {};
  for (const member of plan.groups.flatMap((group) => [...group.cast])) {
    const job = enemyJobFor(member.enemyId)?.job;
    byJob[job] = (byJob[job] || 0) + member.count;
  }
  assert.deepEqual(byJob, { burst: 3, reach: 2 });
  assert.deepEqual(row.recipe.groups.map((group) => group.formation), ['line', 'line'],
    'the convoy works upstream in line formation, snipers on the rim');
  assert.equal(row.champion.name, 'Sluice Warden');
  assert.equal(enemyJobFor(row.champion.enemyId)?.job, 'seize', 'the champion is a seize-job hull');
  assert.ok(SWARM_AFFIX_BY_ID[row.champion.affixId], `affix ${row.champion.affixId} is a real swarmThreats affix`);
  assert.equal(row.champion.affixId, 'rider', 'the Warden rides the room current');
  const total = plan.packages.reduce((sum, pkg) => sum + pkg.count, 0) + 1;
  assert.equal(total, 6, 'five recipe hulls plus the champion');
});

test('the board card reads the shipped row with no rows argument: place, cast, answer, pay', () => {
  const row = sluiceRow();
  const offer = { id: row.id, kind: 'episode', type: 'episode', params: { episodeId: row.id } };
  assert.equal(episodeIdOfOffer(offer), row.id);
  const state = saveState({ starterStep: 1, episodes: YARD_CLEARED });
  const presentation = episodeBoardPresentation(offer, { state });
  assert.ok(presentation, 'the landed board-card builder resolves the shipped row');
  assert.equal(presentation.name, row.name);
  assert.equal(presentation.placeName, 'Cinder Sluice');
  assert.equal(presentation.sectorName, 'Ceres Belt');
  const plan = composeEncounter(row.recipe);
  const cast = plan.groups.flatMap((group) => [...group.cast]);
  cast.push({ enemyId: row.champion.enemyId, count: 1 });
  assert.equal(presentation.castLine, describeCast(cast), 'cast words come from the encounter grammar');
  assert.match(presentation.castLine, /Darts that dive and blow/);
  assert.match(presentation.castLine, /sniper on the rim/);
  assert.match(presentation.castLine, /ship that grabs you/, 'the Sluice Warden is on the card');
  assert.equal(presentation.answerLine, castAnswer(plan));
  assert.equal(presentation.rewardCr, 2200);
  assert.equal(presentation.rewardItemName, null, 'no item reward is claimed on the card today');
  assert.equal(presentation.clearedAt, null);
  assert.equal(presentation.accepted, false);
  const html = episodeDossierHtml(offer, state);
  assert.match(html, /The Cinder Sluice run/);
  assert.match(html, /2,200/);
  assert.match(html, /Take it and your chart marks the ring/);
  assert.match(html, /data-accept="episode_sluice_run"/, 'the ticket accept key takes the episode (fh2-content-first-hour-episode-take); entering is still flying in');
});

test('the sluice offer posts only after the yard raid is cleared, once, and stops when cleared', () => {
  assert.equal(SLUICE_RUN_EPISODE_ID, 'episode_sluice_run');
  assert.equal(STARTER_EPISODE_ID, 'episode_yard_raid');

  const fresh = saveState();
  assert.equal(sluiceRunEpisodeOfferReady(fresh), false, 'no yard clear, no sluice offer');
  assert.deepEqual(starterEpisodeOfferIdsReady(fresh), []);

  const ticketSettled = saveState({ starterStep: 1 });
  assert.equal(starterJobStepsDone(ticketSettled, 'starter_hitch'), 1);
  assert.equal(starterEpisodeOfferReady(ticketSettled), true, 'episode one is the first tier');
  assert.equal(sluiceRunEpisodeOfferReady(ticketSettled), false, 'yard raid uncleared keeps tier two shut');
  assert.deepEqual(starterEpisodeOfferIdsReady(ticketSettled), ['episode_yard_raid']);

  const yardCleared = saveState({ starterStep: 1, episodes: YARD_CLEARED });
  assert.equal(starterEpisodeOfferReady(yardCleared), false, 'a cleared episode one stops posting');
  assert.equal(sluiceRunEpisodeOfferReady(yardCleared), true, 'the yard clear opens tier two');
  assert.deepEqual(starterEpisodeOfferIdsReady(yardCleared), ['episode_sluice_run']);

  const bothCleared = saveState({
    starterStep: 1,
    episodes: { ...YARD_CLEARED, episode_sluice_run: { clearedAt: 1234 } },
  });
  assert.equal(sluiceRunEpisodeOfferReady(bothCleared), false, 'a cleared sluice run is not re-offered');
  assert.deepEqual(starterEpisodeOfferIdsReady(bothCleared), []);
});

test('the starter-board sync posts the sluice run on the ordinary Helios board, deduped', () => {
  const state = saveState({ starterStep: 1, episodes: YARD_CLEARED });
  const ctx = Object.assign({}, missionBoardOps, {
    state, _rollOffer: () => ({ params: {}, brief: 'old' }),
  });
  const ordinary = { id: 'rolled_1', type: 'cargo_delivery', params: {} };
  const board = { slots: [ordinary] };
  assert.equal(missionBoardOps._syncStarterJobOffer.call(ctx, HELIOS, board), true, 'the sync posts');
  assert.ok(board.slots.includes(ordinary), 'ordinary offers are untouched');
  const slot = board.slots.find((offer) => offer && offer.params && offer.params.episodeId === SLUICE_RUN_EPISODE_ID);
  assert.ok(slot, 'the sluice slot is on the real Helios board');
  assert.equal(slot.kind, 'episode');
  assert.equal(slot.id, 'episode_sluice_run');
  assert.equal(slot.reward_cr, 2200);
  assert.equal(board.slots.some((offer) => offer && offer.id === 'episode_yard_raid'), false,
    'the cleared yard raid no longer posts beside it');
  assert.equal(missionBoardOps._syncStarterJobOffer.call(ctx, HELIOS, board), false, 'a second sync posts nothing new');
  assert.equal(board.slots.filter((offer) => offer.id === SLUICE_RUN_EPISODE_ID).length, 1, 'exactly one sluice slot');

  // The posted slot becomes the card through the landed builders, still on the shipped table.
  const presentation = episodeBoardPresentation(slot, { state });
  assert.ok(presentation, 'the board slot renders as the sluice-run card');
  assert.equal(presentation.id, 'episode_sluice_run');
  assert.match(presentation.castLine, /sniper on the rim/);

  // Before the yard clear the same sync posts episode one and never episode two.
  const early = saveState({ starterStep: 1 });
  const earlyCtx = Object.assign({}, missionBoardOps, {
    state: early, _rollOffer: () => ({ params: {}, brief: 'old' }),
  });
  const earlyBoard = { slots: [{ id: 'rolled_1', params: {} }] };
  missionBoardOps._syncStarterJobOffer.call(earlyCtx, HELIOS, earlyBoard);
  assert.ok(earlyBoard.slots.some((offer) => offer && offer.id === 'episode_yard_raid'), 'tier one posts first');
  assert.equal(earlyBoard.slots.some((offer) => offer && offer.id === 'episode_sluice_run'), false,
    'tier two stays shut until the yard raid is cleared');
});

test('a cleared sluice run survives the save roundtrip and reads cleared on its card', () => {
  const clearedBag = normalizeFirstHourMissionRows({
    boards: {}, active: [], completedLog: [], receipts: [], nextId: 1, config: null,
    episodes: { episode_yard_raid: { clearedAt: 754 }, episode_sluice_run: { clearedAt: 1234 } },
  });
  const roundtripped = normalizeFirstHourMissionRows(JSON.parse(JSON.stringify(clearedBag)));
  assert.deepEqual(roundtripped.episodes,
    { episode_yard_raid: { clearedAt: 754 }, episode_sluice_run: { clearedAt: 1234 } },
    'both clears survive the save carrier');

  const state = saveState({ starterStep: 1, episodes: roundtripped.episodes });
  assert.equal(sluiceRunEpisodeOfferReady(state), false, 'cleared episodes are not re-offered');
  const presentation = episodeBoardPresentation(
    { id: 'episode_sluice_run', kind: 'episode' },
    { state },
  );
  assert.ok(presentation);
  assert.equal(presentation.clearedAt, 1234);
  const html = episodeDossierHtml({ id: 'episode_sluice_run', kind: 'episode' }, state);
  assert.match(html, /line-through/);
  assert.match(html, /Cleared 20m 34s into this run/);
});

test('an ordinary offer is untouched, and a taken sluice run marks the Cinder ring', () => {
  const ordinary = {
    id: 'offer_ice', type: 'cargo_delivery', title: 'Ice Volatiles for Ceres Refinery',
    reward_cr: 1000, params: { commodityId: 'cmdty_volatiles', qty: 10 },
  };
  assert.equal(episodeIdOfOffer(ordinary), null);
  assert.equal(episodeBoardPresentation(ordinary, { state: saveState() }), null);
  assert.equal(episodeDossierHtml(ordinary, saveState()), '', 'the dossier falls through to ordinary contracts');

  const state = saveState({
    starterStep: 1,
    episodes: YARD_CLEARED,
    active: [{ id: 'm_episode', episodeId: 'episode_sluice_run' }],
  });
  const markers = episodeRingMarkers({ state });
  assert.equal(markers.length, 1, 'the taken sluice run carries one ring marker');
  assert.equal(markers[0].episodeId, 'episode_sluice_run');
  assert.equal(markers[0].placeName, 'Cinder Sluice');
  assert.deepEqual({ ...markers[0].center }, { ...CINDER_SLUICE_LOCAL_POS });
  assert.equal(markers[0].radiusWu, 900);
});
