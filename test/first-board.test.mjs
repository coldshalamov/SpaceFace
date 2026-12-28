// fh2-content-first-hour-first-board-and-faction-cap: after the opening ticket, the Helios
// board leads with three authored tickets — rope, ram, run — from at most four factions,
// until three starter tickets are settled. Driven through the live producer: real Helios
// board offers from the missions system, real accept/settlement, the landed starter-step
// and episode gates beside it. No five-beats onboarding sequence is invented here: that
// rewrite lives in uncommitted onboarding working-tree files, so "first-board state" reads
// the landed starterJobStep bag exactly as the board sync does.

import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import {
  FIRST_BOARD_DONE_TICKETS, FIRST_BOARD_TICKETS, firstBoardActive, starterJobStepsDone,
} from '../src/data/starterJobs.js';
import {
  FIRST_HOUR_FACTION_CAP, FIRST_HOUR_FACTION_IDS, capFirstHourFactionIds, firstHourFactionAllowed,
} from '../src/data/factionPresence.js';
import { FACTION_KITS } from '../src/data/factions/index.js';
import { missions } from '../src/systems/missions.js';
import { fittingsFromDefaultModules } from '../src/systems/ships.js';
import { SEED, helios } from './helpers/adventureMarks.mjs';

function boot(starterId = 'starter_hitch') {
  const starter = NEW_GAME_STARTERS.find((row) => row.id === starterId);
  const sim = createSimulation({ seed: SEED, systems: [missions], updateOrder: [] });
  const { state } = sim;
  state.mode = 'flight';
  state.player.credits = 5000;
  state.story.beatIndex = 1; // the board opens behind Kessler's turn-in
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, hull: 200, hullMax: 200, radius: 8,
  });
  state.playerId = player.id;
  state.player.activeShipIndex = 0;
  state.player.ownedShips = [{
    defId: starter.shipId,
    fittings: fittingsFromDefaultModules(starter.shipId, starter.fittedModules),
  }];
  const info = helios();
  state.world.currentSectorId = info.sectorId;
  const payouts = [];
  sim.bus.on('economy:grantCredits', (payload) => {
    if (payload && String(payload.reason || '').startsWith('mission:')) payouts.push(payload.amount);
  });
  return { sim, state, player, info, payouts, missionsSys: sim.registry.get('missions') };
}

function firstBoardOffers(slots) {
  return (slots || []).filter((offer) => offer && offer.source === 'firstBoard');
}

function offerByVerb(slots, verb) {
  return (slots || []).find((offer) => offer && offer.params
    && offer.params.firstBoardVerb === verb) || null;
}

test('the first board is three authored tickets, one verb each, inside the four-faction cap', () => {
  assert.equal(FIRST_BOARD_TICKETS.length, 3);
  assert.deepEqual(FIRST_BOARD_TICKETS.map((row) => row.verb), ['rope', 'ram', 'run']);
  assert.deepEqual(FIRST_BOARD_TICKETS.map((row) => row.type),
    ['tow_recovery', 'bounty_hunt', 'race']);
  assert.equal(FIRST_HOUR_FACTION_CAP, 4);
  assert.equal(FIRST_HOUR_FACTION_IDS.length, 4, 'hour one names at most four factions');
  const kitIds = new Set(FACTION_KITS.map((kit) => kit.id));
  assert.equal(kitIds.size, 14, 'the cap is four of the fourteen factions');
  for (const id of FIRST_HOUR_FACTION_IDS) assert.ok(kitIds.has(id), `${id} is a real faction`);
  for (const row of FIRST_BOARD_TICKETS) {
    assert.ok(firstHourFactionAllowed(row.factionId), `${row.id} posts from a capped faction`);
  }
  const distinct = capFirstHourFactionIds(FIRST_BOARD_TICKETS.map((row) => row.factionId));
  assert.ok(distinct.length <= FIRST_HOUR_FACTION_CAP);
  assert.deepEqual(capFirstHourFactionIds([...FIRST_HOUR_FACTION_IDS, 'faction_choir', 'faction_scn']),
    [...FIRST_HOUR_FACTION_IDS], 'a fifth faction never enters the hour-one set');
  assert.equal(firstHourFactionAllowed('faction_choir'), false);
  assert.equal(FIRST_BOARD_DONE_TICKETS, 3);
});

test('live Helios board: starter step pinned first, then rope/ram/run, factions capped', () => {
  const h = boot('starter_mule');
  try {
    const slots = h.missionsSys.ensureBoard(h.info.id).slots;
    const pinnedIndex = slots.findIndex((o) => o.source === 'starterJob');
    assert.ok(pinnedIndex >= 0, 'the landed starter step is posted');
    assert.equal(slots[pinnedIndex].params.starterStep, 1);
    const board = firstBoardOffers(slots);
    assert.deepEqual(board.map((o) => o.params.firstBoardVerb), ['rope', 'ram', 'run'], 'all three post');
    assert.deepEqual(board.map((o) => o.type), ['tow_recovery', 'bounty_hunt', 'race']);
    assert.deepEqual(board.map((o) => o.reward_cr), [520, 500, 420],
      'pays reuse the landed chain rates per verb');
    for (const offer of board) {
      assert.ok(firstHourFactionAllowed(offer.factionId), `${offer.id} faction inside the cap`);
      assert.equal(offer.destStationId, 'station_helios');
    }
    // Whole board: while the first board is up, every ordinary row the Helios board
    // shows — authored, rolled or synced — posts from one of the four first-hour
    // factions. The single observed exception is the B1 alloy story row, recognized
    // here by its exact triple only (storyTag, source, factionId; the row
    // contract-47a-b1-followup posts). No other story row is excused in this test.
    const isB1AlloyStory = (offer) => offer && offer.storyTag === 'campaign47a:b1:alloy_run'
      && offer.source === 'campaign47a.embodied' && offer.factionId === 'faction_mts';
    assert.equal(slots.filter(isB1AlloyStory).length, 1,
      'the B1 alloy story posts exactly once beside the first board');
    const shownFactions = new Set(
      slots.filter((o) => !isB1AlloyStory(o)).map((o) => o.factionId).filter(Boolean));
    assert.ok(shownFactions.size <= FIRST_HOUR_FACTION_CAP,
      `the whole first board shows ${shownFactions.size} ordinary factions (${[...shownFactions].join(', ')}), at most four`);
    for (const offer of slots) {
      if (!offer.factionId || isB1AlloyStory(offer)) continue;
      assert.ok(firstHourFactionAllowed(offer.factionId),
        `${offer.id} (${offer.source || offer.type}) faction ${offer.factionId} inside the cap`);
    }
    // The three tickets sit at the head of the choice: behind the pinned starter step and
    // ahead of the first rolled row (a set-piece row may head the board from another seam).
    const firstBoardIndex = slots.findIndex((o) => o.source === 'firstBoard');
    assert.ok(pinnedIndex < firstBoardIndex, 'starter step posts ahead of the first board');
    const firstRolledIndex = slots.findIndex((o, i) => i > firstBoardIndex && !o.source);
    assert.ok(firstRolledIndex > firstBoardIndex + 2,
      'all three verb tickets post ahead of the rolled rows');
    // An ordinary MTS row is not the story exception: inject one into the retained
    // board and refresh — the hour-one prune must still drop it, while the exact
    // B1 alloy story row survives.
    const retained = h.missionsSys.ensureBoard(h.info.id);
    retained.slots.push({
      id: 'first-board-ordinary-mts', type: 'cargo_delivery', stationId: h.info.id,
      factionId: 'faction_mts', params: {},
    });
    const refreshed = h.missionsSys.ensureBoard(h.info.id).slots;
    assert.equal(refreshed.some((o) => o.id === 'first-board-ordinary-mts'), false,
      'an ordinary faction_mts row cannot slip onto the first board');
    assert.equal(refreshed.filter(isB1AlloyStory).length, 1,
      'the exact B1 alloy story row survives the refresh');
  } finally { h.sim.dispose(); }
});

test('live producer: the run accepts and arms its gates, the Hitch is never shown the ram, rope accepts', () => {
  const h = boot('starter_hitch');
  try {
    const slots = h.missionsSys.ensureBoard(h.info.id).slots;
    // A board saved while iron was still posted here loses that row on the next look.
    slots.push({ id: 'first-board-old', source: 'firstBoard', type: 'mining_quota', params: { firstBoardId: 'first_board_mine', firstBoardVerb: 'mine' } });
    assert.equal(offerByVerb(h.missionsSys.ensureBoard(h.info.id).slots, 'mine'), null);
    const run = offerByVerb(h.missionsSys.ensureBoard(h.info.id).slots, 'run');
    assert.ok(run, 'the run is on the board');
    assert.equal(h.missionsSys.acceptMission(run.id), true);
    const race = h.state.missions.active.find((row) => row.params && row.params.firstBoardVerb === 'run');
    assert.ok(race && race.type === 'race' && race.params.courseId, 'the run names a real gate course');

    // The ram ticket needs a plate: it is there while the hull wears one and gone when it does not.
    const ram = () => offerByVerb(h.missionsSys.ensureBoard(h.info.id).slots, 'ram');
    assert.equal(ram(), null, 'a stock Hitch is not offered a job it cannot take');
    const ship = h.state.player.ownedShips[0];
    const stock = ship.fittings.slice();
    ship.fittings[stock.indexOf('mod_drill_amp')] = 'mod_ram_plate';
    assert.ok(ram(), 'a Hitch that bought the plate is');
    ship.fittings = stock;
    assert.equal(ram(), null);

    const rope = offerByVerb(firstBoardOffers(h.missionsSys.ensureBoard(h.info.id).slots), 'rope');
    assert.ok(rope);
    assert.equal(h.missionsSys.acceptMission(rope.id), true);
    const ropeMission = h.state.missions.active
      .find((row) => row.params && row.params.firstBoardVerb === 'rope');
    assert.ok(ropeMission && ropeMission.type === 'tow_recovery', 'the rope ticket arms as a tow');
  } finally { h.sim.dispose(); }
});

test('the ram ticket accepts on a hull carrying the plate (the Mule)', () => {
  const h = boot('starter_mule');
  try {
    const slots = h.missionsSys.ensureBoard(h.info.id).slots;
    assert.equal(firstBoardOffers(slots).length, 3, 'the Mule sees all three tickets');
    const ram = offerByVerb(slots, 'ram');
    assert.ok(ram);
    assert.equal(h.missionsSys.acceptMission(ram.id), true);
    const mission = h.state.missions.active
      .find((row) => row.params && row.params.firstBoardVerb === 'ram');
    assert.ok(mission && mission.type === 'bounty_hunt');
    assert.equal(mission.params.markName, 'Kestrel Vale');
  } finally { h.sim.dispose(); }
});

test('the first board retires at three settled starter tickets; the episode gate is unchanged', () => {
  const h = boot();
  try {
    h.state.missions.starterJobStep = { starter_hitch: 1 };
    const withEpisode = h.missionsSys.ensureBoard(h.info.id).slots;
    assert.ok(withEpisode.some((o) => o.source === 'starterEpisode'),
      'the landed episode row still posts after ticket one');
    assert.equal(firstBoardOffers(withEpisode).length, 2,
      'the first board still leads beside the episode');

    h.state.missions.starterJobStep = { starter_hitch: 3 };
    for (const board of Object.values(h.state.missions.boards || {})) board.refreshEpoch = -1;
    const after = h.missionsSys.ensureBoard(h.info.id).slots;
    assert.equal(firstBoardOffers(after).length, 0, 'three tickets done: ordinary board again');
    assert.ok(after.some((o) => o.source === 'starterJob' && o.params.starterStep === 4),
      'the Hitch chain continues at step 4 on the ordinary board');
    assert.equal(firstBoardActive(h.state), false);
  } finally { h.sim.dispose(); }
});

test('previous-shape saves load: missing and partial starter bags read the board window honestly', () => {
  const stateWithBag = (bag) => ({
    story: { beatIndex: 1 },
    player: { ownedShips: [{ defId: 'ship_kestrel', fittings: [] }], activeShipIndex: 0 },
    missions: { starterJobStep: bag == null ? {} : { starter_hitch: bag }, episodes: {}, active: [] },
  });
  assert.equal(firstBoardActive(stateWithBag(undefined)), true, 'a fresh save gets the first board');
  assert.equal(firstBoardActive(stateWithBag(2)), true, 'two tickets done: one ticket of window left');
  assert.equal(firstBoardActive(stateWithBag(3)), false, 'three done: window closed');
  assert.equal(firstBoardActive({
    player: { ownedShips: [], activeShipIndex: 0 }, missions: { starterJobStep: {}, active: [] },
  }), false, 'no hull aboard: no authored board');
  assert.equal(firstBoardActive(null), false);
  assert.equal(starterJobStepsDone(stateWithBag(undefined), 'starter_hitch'), 0,
    'the landed bag reader is untouched');
});
