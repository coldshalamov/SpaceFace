// fh2-content-first-hour-yard-raid-round: episode one, the Forge yard raid. The row ships IN
// the frozen ADVENTURE_EPISODES table (no test-injected rows): the real validator, the real
// episodeForSite, the real composer, the landed board-card builders and the real starter-board
// sync read it. Deps hitch-iron-then-rope and first-board-and-faction-cap are unlanded, so the
// offer gate reads the landed starter chain (first ticket step settled); the episode-frame
// runner is unlanded, so ring arming and the `episode:cleared` emission are not claimed here —
// the gate is proven at the offer surface the runner will consume.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import {
  ADVENTURE_EPISODES, episodeForSite, validateEpisode,
} from '../src/data/adventureEpisodes.js';
import { ADVENTURE_ARENA_SITES } from '../src/data/adventureArenaSites.js';
import { enemyJobFor } from '../src/data/enemyJobs.js';
import { SWARM_AFFIX_BY_ID } from '../src/data/swarmThreats.js';
import {
  STARTER_EPISODE_ID, starterEpisodeOfferReady, starterJobStepsDone,
} from '../src/data/starterJobs.js';
import { composeEncounter, describeCast, castAnswer } from '../src/systems/encounterComposer.js';
import { missionBoardOps } from '../src/systems/missionBoardOps.js';
import { normalizeFirstHourMissionRows } from '../src/systems/missions.js';
import {
  episodeBoardPresentation, episodeDossierHtml, episodeIdOfOffer,
} from '../src/ui/station/screens/contracts.js';

const HELIOS = { id: 'station_helios', sectorId: 'sector_helios_prime' };

function yardRow() {
  return ADVENTURE_EPISODES.find((row) => row.id === 'episode_yard_raid');
}

// A real save-shaped state: the landed starter chain + mission bags the gate and board read.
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

test('the shipped frozen table holds the yard raid and the real validator passes it', () => {
  assert.equal(ADVENTURE_EPISODES.filter((row) => row.id === 'episode_yard_raid').length, 1,
    'episode one shipped once (episode two followed in fh2-content-first-hour-sluice-run-episode)');
  const row = yardRow();
  assert.ok(row, 'episode_yard_raid is in ADVENTURE_EPISODES');
  assert.deepEqual(validateEpisode(row), [], 'the row validates through the landed validator');
  assert.equal(episodeForSite('zone_vesta_forge'), row, 'episodeForSite finds it at its site with no rows argument');
  assert.equal(episodeForSite('station_coalition'), undefined, 'no episode at the Coalition range');
  assert.ok(Object.isFrozen(ADVENTURE_EPISODES), 'the table is frozen');
  assert.ok(Object.isFrozen(row) && Object.isFrozen(row.ring) && Object.isFrozen(row.recipe)
    && Object.isFrozen(row.recipe.groups) && Object.isFrozen(row.recipe.groups[0].cast)
    && Object.isFrozen(row.champion) && Object.isFrozen(row.requires), 'every nested part is frozen');
});

test('the row names the Forge site, the 900 WU ring, Kiln’s line and 1,400 cr', () => {
  const row = yardRow();
  assert.equal(row.sectorId, 'sector_vesta_forge');
  assert.equal(row.siteId, 'zone_vesta_forge');
  assert.equal(row.ring.radiusWu, 900);
  assert.equal(row.rewardCr, 1400, 'above the Hitch chain’s 840 top step: a fight outranks a haul');
  assert.equal(row.kilnLine, 'Raiders in my scrap. Keep the plate, ruin the rest.');
  assert.equal(row.rewardItemId, null, 'no item claimed: god-build-bridge owns the grant and its ids are unlanded');
  assert.deepEqual([...row.requires], []);
  const site = ADVENTURE_ARENA_SITES.find((entry) => entry.siteId === row.siteId);
  assert.ok(site, 'the site exists in adventureArenaSites.js');
  assert.equal(site.name, 'The Forge');
  assert.equal(site.sectorId, row.sectorId);
  assert.equal(site.standingPhase, 'loose_plate', 'the loose-plate yard stands when the ring arms');
  assert.deepEqual({ ...site.center }, { x: -480, z: 720 });
});

test('the cast is four rushers, one strafing raider and the named wall champion — six hulls', () => {
  const row = yardRow();
  const plan = composeEncounter(row.recipe);
  assert.equal(plan.id, row.id);
  assert.equal(plan.packages.reduce((sum, pkg) => sum + pkg.count, 0), 5, 'recipe hulls');
  const byJob = {};
  for (const member of plan.groups.flatMap((group) => [...group.cast])) {
    const job = enemyJobFor(member.enemyId)?.job;
    byJob[job] = (byJob[job] || 0) + member.count;
  }
  assert.deepEqual(byJob, { rush: 4, skirmish: 1 });
  assert.equal(row.recipe.groups[0].formation, 'river', 'the rushing pack flows in formation');
  assert.equal(row.champion.name, 'Yard Foreman');
  assert.equal(enemyJobFor(row.champion.enemyId)?.job, 'wall', 'the champion is a wall-job hull');
  assert.ok(SWARM_AFFIX_BY_ID[row.champion.affixId], `affix ${row.champion.affixId} is a real swarmThreats affix`);
  const total = plan.packages.reduce((sum, pkg) => sum + pkg.count, 0) + 1;
  assert.equal(total, 6, 'five recipe hulls plus the champion');
});

test('the board card reads the shipped row with no rows argument: place, cast, answer, pay', () => {
  const row = yardRow();
  const offer = { id: row.id, kind: 'episode', type: 'episode', params: { episodeId: row.id } };
  assert.equal(episodeIdOfOffer(offer), row.id);
  const state = saveState({ starterStep: 1 });
  const presentation = episodeBoardPresentation(offer, { state });
  assert.ok(presentation, 'the landed board-card builder resolves the shipped row');
  assert.equal(presentation.name, row.name);
  assert.equal(presentation.placeName, 'The Forge');
  assert.equal(presentation.sectorName, 'Vesta Forge');
  const plan = composeEncounter(row.recipe);
  const cast = plan.groups.flatMap((group) => [...group.cast]);
  cast.push({ enemyId: row.champion.enemyId, count: 1 });
  assert.equal(presentation.castLine, describeCast(cast), 'cast words come from the encounter grammar');
  assert.match(presentation.castLine, /rushing pack/);
  assert.match(presentation.castLine, /strafing passes/);
  assert.match(presentation.castLine, /heavy that is terrain/, 'the Yard Foreman is on the card');
  assert.equal(presentation.answerLine, castAnswer(plan));
  assert.equal(presentation.rewardCr, 1400);
  assert.equal(presentation.rewardItemName, null, 'no item reward is claimed on the card today');
  assert.equal(presentation.clearedAt, null);
  assert.equal(presentation.accepted, false);
  const html = episodeDossierHtml(offer, state);
  assert.match(html, /The Forge yard raid/);
  assert.match(html, /1,400/);
  assert.match(html, /Take it and your chart marks the ring/);
  assert.match(html, /data-accept="episode_yard_raid"/, 'the ticket accept key takes the episode (fh2-content-first-hour-episode-take); entering is still flying in');
});

test('the starter-board offer posts only after the first ticket step is settled, once', () => {
  assert.equal(STARTER_EPISODE_ID, 'episode_yard_raid');
  const fresh = saveState();
  assert.equal(starterEpisodeOfferReady(fresh), false, 'no ticket settled yet, no episode offer');
  const settled = saveState({ starterStep: 1 });
  assert.equal(starterJobStepsDone(settled, 'starter_hitch'), 1);
  assert.equal(starterEpisodeOfferReady(settled), true, 'step 1 settled opens the episode offer');

  const ctx = Object.assign({}, missionBoardOps, {
    state: settled, _rollOffer: () => ({ params: {}, brief: 'old' }),
  });
  const board = { slots: [{ id: 'rolled_1', params: {} }] };
  assert.equal(missionBoardOps._syncStarterJobOffer.call(ctx, HELIOS, board), true, 'the sync posts');
  const slot = board.slots.find((offer) => offer && offer.params && offer.params.episodeId === STARTER_EPISODE_ID);
  assert.ok(slot, 'the episode slot is on the real Helios board');
  assert.equal(slot.kind, 'episode');
  assert.equal(slot.id, 'episode_yard_raid');
  assert.equal(slot.reward_cr, 1400);
  assert.equal(missionBoardOps._syncStarterJobOffer.call(ctx, HELIOS, board), false, 'a second sync posts nothing new');
  assert.equal(board.slots.filter((offer) => offer.id === STARTER_EPISODE_ID).length, 1, 'exactly one episode slot');

  // The posted slot becomes the card through the landed builders, still on the shipped table.
  const presentation = episodeBoardPresentation(slot, { state: settled });
  assert.ok(presentation, 'the board slot renders as the yard-raid card');
  assert.equal(presentation.id, 'episode_yard_raid');
  assert.match(presentation.castLine, /rushing pack/);
});

test('a cleared yard raid is no longer offered, and its card keeps the cleared state through a save roundtrip', () => {
  const clearedBag = normalizeFirstHourMissionRows({
    boards: {}, active: [], completedLog: [], receipts: [], nextId: 1, config: null,
    episodes: { episode_yard_raid: { clearedAt: 754 } },
  });
  const roundtripped = normalizeFirstHourMissionRows(JSON.parse(JSON.stringify(clearedBag)));
  assert.deepEqual(roundtripped.episodes, { episode_yard_raid: { clearedAt: 754 } }, 'the clear survives the save carrier');

  const state = saveState({ starterStep: 1, episodes: roundtripped.episodes });
  assert.equal(starterEpisodeOfferReady(state), false, 'cleared episodes are not re-offered');
  const presentation = episodeBoardPresentation(
    { id: 'episode_yard_raid', kind: 'episode' },
    { state },
  );
  assert.ok(presentation);
  assert.equal(presentation.clearedAt, 754);
  const html = episodeDossierHtml({ id: 'episode_yard_raid', kind: 'episode' }, state);
  assert.match(html, /line-through/);
  assert.match(html, /Cleared 12m 34s into this run/);
});
