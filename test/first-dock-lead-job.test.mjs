// FIRST-DOCK-BOARD-1: a pilot's first Helios dock leads with ONE job, the pilot's own starter job.
// The dock's attention focus, the board's badge/lead and the row the board opens on are one owner.
import test from 'node:test';
import assert from 'node:assert/strict';

import { missionDockAttention } from '../src/ui/station/missionDockAttention.js';
import {
  boardLeadOfferId,
  boardOpeningOfferId,
  firstHourBoardOfferPresentation,
  missionBoardDispatchLabel,
} from '../src/ui/station/screens/contracts.js';

const HELIOS = 'station_helios';

function raceRow() {
  return {
    id: 'offer_speed_helios_cold_chain', source: 'adventureSpeedContract', type: 'race', status: 'offered',
    stationId: HELIOS, title: 'The Cold Chain', reward_cr: 2400, riskTier: 1, featured: true,
    params: { adventureSpeedId: 'speed_helios_cold_chain' },
  };
}

function warmRow() {
  return {
    id: 'warm_cargo_station_helios', source: 'warmCargoContract', type: 'cargo_delivery', status: 'offered',
    stationId: HELIOS, title: 'Ice Volatiles for Ceres Refinery', reward_cr: 900, riskTier: 0, params: {},
  };
}

function starterRow(jobId, step, title) {
  return {
    id: `starter-${jobId}-${step}`, source: 'starterJob', type: 'mining_quota', status: 'offered',
    stationId: HELIOS, title, reward_cr: 420, riskTier: 0,
    params: { starterJobId: jobId, starterStep: step, requiredModule: 'mod_drill_amp' },
  };
}

function firstHourState({ defId = 'ship_kestrel', fittings = ['mod_drill_amp', 'mod_mining_laser_s'], slots } = {}) {
  return {
    onboarding: { active: true, finished: false, choiceOfferIds: [] },
    // The pilot already flies the opening's 47-A job (hints off, so it counts as held work).
    settings: { gameplay: { tutorialHints: false } },
    player: { ownedShips: [{ defId, fittings }], activeShipIndex: 0, cargo: { items: {}, usedVolume: 0 } },
    ui: { docked: true, dockedStationId: HELIOS },
    missions: {
      active: [{
        id: 'contract-47a', status: 'active', type: 'salvage_retrieval', storyTag: 'campaign47a:b0:recovery',
        title: 'Bring back the 47-A sample', stationId: 'station_tethys', params: {},
      }],
      boards: { [HELIOS]: { slots } },
      starterJobStep: {},
    },
  };
}

test('a Hitch first dock: the attention focus, the badge lead and the opening row are the Hitch starter job', () => {
  const race = raceRow();
  const warm = warmRow();
  const starter = starterRow('starter_hitch', 1, 'Cut iron for the dock repairs');
  const slots = [race, warm, { id: 'routine-haul', type: 'cargo_delivery', status: 'offered', stationId: HELIOS, reward_cr: 300, params: {} }, starter];
  const state = firstHourState({ slots });

  assert.deepEqual(firstHourBoardOfferPresentation(state, starter), { label: 'RECOMMENDED', rank: -3, kind: 'recommended' });
  assert.equal(firstHourBoardOfferPresentation(state, warm), null, 'Ice Volatiles yields its badge while the starter job is posted');
  assert.equal(boardLeadOfferId(slots, state), starter.id);
  assert.equal(boardOpeningOfferId(slots, state), starter.id, 'the board opens on the lead, never on the race');
  const attention = missionDockAttention(state, HELIOS);
  assert.equal(attention.focusMissionId, starter.id, 'the dock attention names the same row as the badge');
  assert.equal(missionBoardDispatchLabel(state, HELIOS, slots.length), 'FIRST FLIGHT / RECOMMENDED JOB');
});

test('once starter step 1 is accepted, Ice Volatiles leads again', () => {
  const race = raceRow();
  const warm = warmRow();
  const slots = [race, warm];
  const state = firstHourState({ slots });
  state.missions.active.push({
    id: 'starter-starter_hitch-1', status: 'active', type: 'mining_quota', source: 'starterJob',
    params: { starterJobId: 'starter_hitch', starterStep: 1 },
  });
  assert.equal(boardLeadOfferId(slots, state), warm.id);
  assert.equal(missionDockAttention(state, HELIOS).focusMissionId, warm.id);

  // A board re-roll that posts step 1 again while it is held does not take the lead back.
  const reposted = starterRow('starter_hitch', 1, 'Cut iron for the dock repairs');
  const rerolled = [race, warm, reposted];
  state.missions.boards[HELIOS].slots = rerolled;
  assert.equal(firstHourBoardOfferPresentation(state, reposted), null);
  assert.equal(boardLeadOfferId(rerolled, state), warm.id);
  assert.equal(missionDockAttention(state, HELIOS).focusMissionId, warm.id);
});

test('a completed starter step 1 no longer leads', () => {
  const warm = warmRow();
  const starter = starterRow('starter_hitch', 1, 'Cut iron for the dock repairs');
  const slots = [warm, starter];
  const state = firstHourState({ slots });
  state.missions.starterJobStep = { starter_hitch: 1 };
  assert.equal(boardLeadOfferId(slots, state), warm.id);
});

test('a Pelican pilot leads with the Pelican step 1, not the Hitch row', () => {
  const race = raceRow();
  const warm = warmRow();
  const pelican = { ...starterRow('starter_pelican', 1, 'Recover the loose 44-C lane buoy'), type: 'tow_recovery',
    params: { starterJobId: 'starter_pelican', starterStep: 1, requiredModule: 'mod_winch_hd' } };
  const hitch = starterRow('starter_hitch', 1, 'Cut iron for the dock repairs');
  const slots = [race, warm, hitch, pelican];
  const state = firstHourState({ defId: 'ship_pelican', fittings: ['mod_winch_hd'], slots });
  assert.equal(firstHourBoardOfferPresentation(state, hitch), null, 'another hull\'s starter job is not this pilot\'s lead');
  assert.equal(boardLeadOfferId(slots, state), pelican.id);
  assert.equal(missionDockAttention(state, HELIOS).focusMissionId, pelican.id);
});

test('a Mule leads with the Mule ram writ even though the Wasp row shares its plate', () => {
  const ram = (jobId) => ({ ...starterRow(jobId, 1, jobId), type: 'bounty_hunt',
    params: { starterJobId: jobId, starterStep: 1, requiredModule: 'mod_ram_plate' } });
  const wasp = ram('starter_wasp');
  const mule = ram('starter_mule');
  const slots = [warmRow(), wasp, mule];
  const state = firstHourState({ defId: 'ship_mule', fittings: ['mod_ram_plate'], slots });
  assert.equal(boardLeadOfferId(slots, state), mule.id);
});

test('without a starter row a race never opens selected on a first-hour board', () => {
  const race = raceRow();
  const haul = { id: 'routine-haul', type: 'cargo_delivery', status: 'offered', stationId: HELIOS, reward_cr: 300, params: {} };
  const warm = warmRow();
  const slots = [race, haul, warm];
  const state = firstHourState({ slots });
  assert.equal(boardOpeningOfferId(slots, state), warm.id);
  assert.equal(missionDockAttention(state, HELIOS).focusMissionId, warm.id);
});

test('the hub strip never tells a docked pilot to dock, and yields its Next line to the next-step guide', async () => {
  const { journalStripLines } = await import('../src/ui/kit/journalStrip.js');
  const lines = {
    objective: 'Background contract · Bring back the 47-A sample',
    next: 'Next: dock at a station, accept and track a job, then undock.',
  };
  const docked = { ui: { docked: true, dockedStationId: HELIOS } };
  assert.deepEqual(journalStripLines(docked, lines), {
    now: 'Background contract · Bring back the 47-A sample',
    next: 'Next: accept and track a job, then undock.',
  });
  assert.equal(journalStripLines(docked, lines, { guideShowing: true }).next, '', 'one ask: the guide carries it');
  assert.equal(journalStripLines(docked, lines, { guideShowing: true }).now, 'Background contract · Bring back the 47-A sample');
  const flying = { ui: { docked: false, dockedStationId: null } };
  assert.equal(journalStripLines(flying, lines).next, 'Next: dock at a station, accept and track a job, then undock.');
});

test('the first hub Jobs door names the starter job the board leads with, not the 47-A', async () => {
  const { buildConcourseDoors } = await import('../src/ui/station/concourseModel.js');
  const race = raceRow();
  const warm = warmRow();
  const starter = starterRow('starter_hitch', 1, 'Cut iron for the dock repairs');
  const slots = [race, warm, starter];
  const state = firstHourState({ slots });
  // The real opening: hints on (the 47-A is installed but not yet sent for) and the 47-A tracked.
  state.settings.gameplay.tutorialHints = true;
  state.ui.trackedMissionId = 'contract-47a';
  const doorSummary = () => buildConcourseDoors(state, HELIOS, { id: HELIOS })
    .find((door) => door.id === 'contracts').summary;
  assert.ok(doorSummary().startsWith('Recommended: Cut iron for the dock repairs'),
    `one next job on the first hub, got '${doorSummary()}'`);

  // Starter job taken but not tracked: the door names the job the pilot holds, not the 47-A
  // and not the next board recommendation.
  state.missions.active.push({
    id: 'starter-starter_hitch-1', status: 'active', type: 'mining_quota', source: 'starterJob',
    title: 'Cut iron for the dock repairs', stationId: HELIOS,
    params: { starterJobId: 'starter_hitch', starterStep: 1 },
  });
  state.missions.boards[HELIOS].slots = [race, warm];
  assert.ok(doorSummary().startsWith('Cut iron for the dock repairs'), `held job leads, got '${doorSummary()}'`);
});
