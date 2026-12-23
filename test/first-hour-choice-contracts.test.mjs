import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { hash32, mulberry32 } from '../src/core/rng.js';
import {
  FIRST_TRADE_CONTRACT_DEST_STATION_ID,
  FIRST_TRADE_CONTRACT_SOURCE,
  buildFirstTradeOffer,
} from '../src/data/economyContractTemplates.js';
import {
  ONBOARDING_CHOICE_LOOPS,
  ONBOARDING_CHOICE_SOURCE,
  missions as missionsProto,
} from '../src/systems/missions.js';
import { CONTRACT_47A_B0_TAG } from '../src/systems/missionShared.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { BEATS, onboarding as onboardingProto } from '../src/systems/onboarding.js';
import { fittingsFromDefaultModules } from '../src/systems/ships.js';
import {
  firstHourBoardOfferPresentation,
  missionBoardDispatchLabel,
} from '../src/ui/station/screens/contracts.js';

// Drive the beat FSM by key: the rail has been reauthored before, and a literal index silently
// points at a different lesson. The choice beat is the rail's 'ticket' (B5).
const DOCK_BEAT = BEATS.findIndex((beat) => beat.key === 'dock');
const CHOICE_BEAT = BEATS.findIndex((beat) => beat.key === 'ticket');

function freshOnboarding(currentBeat = DOCK_BEAT) {
  return {
    active: true,
    finished: false,
    currentBeat,
    beatDoneAt: {},
    firedFollowups: {},
    tutorialLog: [],
    oreCollected: 3,
    trainingOre: 3,
    tetherReeled: true,
    tetherBreaks: 0,
    beatAction: '',
  };
}

function makeHarness(seed = 47) {
  const state = createGameState(seed);
  state.mode = 'station';
  state.simTime = 720;
  state.world.currentSectorId = 'sector_ceres_belt';
  state.ui.dockedStationId = FIRST_TRADE_CONTRACT_DEST_STATION_ID;
  // Fresh-run bankroll (5000) plus the authored first delivery (420).
  state.player.credits = 5420;
  // The starter hull: the Helios board posts its ticket at the first dock (the ticket beat).
  const starter = NEW_GAME_STARTERS.find((row) => row.id === 'starter_hitch');
  state.player.activeShipIndex = 0;
  state.player.ownedShips = [{
    defId: starter.shipId,
    fittings: fittingsFromDefaultModules(starter.shipId, starter.fittedModules),
  }];
  state.onboarding = freshOnboarding();

  const bus = createBus();
  const helpers = {
    hash32,
    mulberry32,
    voice: { say: () => true },
  };
  const missions = Object.create(missionsProto);
  missions.init({ state, bus, helpers, registry: { get: () => null } });
  const registry = { get: (name) => (name === 'missions' ? missions : null) };
  const onboarding = Object.create(onboardingProto);
  onboarding.init({ state, bus, helpers, registry });
  // init() does not replace the active tutorial bag, but keep the fixture explicit for future
  // initialization changes.
  state.onboarding = freshOnboarding();
  return { state, bus, missions, onboarding };
}

test('B4 resolves at the Helios berth; the live 47-A leg holds the ticket beat until it is turned in', () => {
  const h = makeHarness();
  h.state.world.currentSectorId = 'sector_helios_prime';
  // The authored first delivery keeps its truthful Tethys terms, and taking it during the
  // dock beat still records it as the recommendation (missions owns its navigation).
  const firstTrade = h.missions._instanceFromOffer(buildFirstTradeOffer(47));
  assert.equal(firstTrade.destStationId, FIRST_TRADE_CONTRACT_DEST_STATION_ID,
    'the authored delivery keeps its truthful Tethys terms');
  h.state.missions.active.push(firstTrade);
  h.bus.emit('mission:accepted', {
    missionId: firstTrade.id,
    source: FIRST_TRADE_CONTRACT_SOURCE,
  });
  assert.equal(h.state.onboarding.recommendedMissionId, firstTrade.id);
  assert.equal(h.state.onboarding.finished, false, 'recommending work does not retire the rail');

  // Kessler's sample leg in hand: the berth hands to the ticket beat, and no B5 choice
  // rail opens there any more.
  const sampleLeg = { id: 'job-47a', storyTag: CONTRACT_47A_B0_TAG, status: 'active' };
  h.state.missions.active.push(sampleLeg);
  // Live order: input emits the dock intent before uiRoot commits ui.dockedStationId.
  h.state.ui.dockedStationId = null;
  h.bus.emit('dock:docked', { stationId: 'station_helios' });
  assert.ok(h.state.onboarding.beatDoneAt.dock != null,
    'docking is the lesson: selling, fitting and the next job are local and never wait on Ceres');
  assert.equal(h.state.onboarding.choiceStationId, undefined,
    'no choice rail opens at the berth: the ticket beat holds Kessler\'s job');
  assert.equal(h.state.onboarding.currentBeat, CHOICE_BEAT,
    'the berth hands straight to the ticket while the sample leg is live');

  // Turning Kessler's job in at the berth ends the rail.
  h.bus.emit('mission:completed', { missionId: sampleLeg.id, source: 'storyInstalled' });
  assert.equal(h.state.onboarding.finished, true,
    'turning in the sample leg retires the rail: no stale tutorial objective rides along');
});

test('starter-progression: undocking from B5 without a job retires the rail and keeps the offers', () => {
  const h = makeHarness();
  h.state.ui.dockedStationId = 'station_helios';
  h.state.onboarding.currentBeat = CHOICE_BEAT;
  h.state.onboarding.choiceStationId = 'station_helios';
  const choices = h.missions.ensureOnboardingChoiceOffers('station_helios');
  h.state.ui.dockedStationId = null;
  h.bus.emit('dock:undocked', { stationId: 'station_helios' });
  assert.equal(h.state.onboarding.finished, true, 'declining is a plan too; the rail yields');
  const board = h.state.missions.boards.station_helios;
  assert.ok(choices.every((offer) => board.slots.some((row) => row.id === offer.id)),
    'the declined offers stay on the board as ordinary work');
  h.bus.emit('mission:accepted', { missionId: 'later', source: 'economyContract' });
  assert.equal(h.state.onboarding.finished, true);
});

test('starter-progression: docking at Helios with no live sample leg ends the rail at the berth', () => {
  const h = makeHarness();
  h.state.world.currentSectorId = 'sector_helios_prime';
  // Live order: input emits the dock intent before uiRoot commits ui.dockedStationId.
  h.state.ui.dockedStationId = null;
  h.bus.emit('dock:docked', { stationId: 'station_helios' });
  assert.ok(h.state.onboarding.beatDoneAt.dock != null);
  assert.equal(h.state.onboarding.currentBeat, BEATS.findIndex((beat) => beat.key === 'free'),
    'with no 47-A leg live, the berth hands straight past the ticket to free');
  assert.equal(h.state.onboarding.finished, true, 'the rail retires at the berth');
  h.state.ui.dockedStationId = null;
  h.bus.emit('dock:undocked', { stationId: 'station_helios' });
  assert.equal(h.state.onboarding.finished, true,
    'the finished rail never rides along into flight after the player left the berth');
});

test('starter-progression: a docked save on the ticket beat keeps the berth and its legacy choice offers', () => {
  const h = makeHarness();
  h.state.world.currentSectorId = 'sector_helios_prime';
  // Legacy B5 save shape: the fields still round-trip even though no rail opens them now.
  h.state.onboarding.currentBeat = CHOICE_BEAT;
  h.state.onboarding.choiceStationId = 'station_helios';
  h.state.onboarding.choiceOfferIds = ['choice-haul', 'choice-bounty', 'choice-survey'];
  const saved = JSON.parse(JSON.stringify(h.onboarding.serialize()));
  assert.equal(saved.choiceStationId, 'station_helios');
  assert.deepEqual(saved.choiceOfferIds, ['choice-haul', 'choice-bounty', 'choice-survey']);
  h.state.onboarding = { active: false, finished: false };
  h.onboarding.deserialize(saved);
  assert.equal(h.state.onboarding.currentBeat, CHOICE_BEAT);
  assert.equal(h.state.onboarding.choiceStationId, 'station_helios');
  assert.deepEqual(h.state.onboarding.choiceOfferIds, ['choice-haul', 'choice-bounty', 'choice-survey']);
});

test('B5 posts three normal starter-risk offers and accepts exactly one choice', () => {
  const h = makeHarness();
  h.state.onboarding.currentBeat = CHOICE_BEAT;
  h.state.onboarding.choiceStationId = FIRST_TRADE_CONTRACT_DEST_STATION_ID;

  const choices = h.missions.ensureOnboardingChoiceOffers(FIRST_TRADE_CONTRACT_DEST_STATION_ID);
  assert.deepEqual(choices.map((offer) => offer.type), ONBOARDING_CHOICE_LOOPS.map((loop) => loop.type));
  assert.deepEqual(choices.map((offer) => offer.onboardingChoice.label), ['HAUL', 'BOUNTY', 'SURVEY']);
  assert.ok(choices.every((offer) => offer.source === ONBOARDING_CHOICE_SOURCE));
  assert.ok(choices.every((offer) => offer.riskTier <= 1),
    'every first-hour choice must come from a normal starter-risk roll');
  assert.ok(choices.every((offer) => offer.reward_cr <= 10000),
    'first-hour choices must not surface jackpot-scale exotic trade rolls');
  assert.ok(choices.every((offer) => offer.collateral_cr <= 2000),
    'each choice must remain accept-ready inside the earned first-hour bankroll');
  assert.equal(new Set(choices.map((offer) => offer.id)).size, 3);

  const board = h.state.missions.boards[FIRST_TRADE_CONTRACT_DEST_STATION_ID];
  assert.deepEqual(board.slots.slice(0, 3).map((offer) => offer.id), choices.map((offer) => offer.id),
    'the three choices stay adjacent at the head of the horizontal mission rail');
  const ordinaryCount = board.slots.filter((offer) => offer.source !== ONBOARDING_CHOICE_SOURCE).length;
  assert.ok(ordinaryCount > 0, 'the ordinary station board remains available after the choice rail');

  const again = h.missions.ensureOnboardingChoiceOffers(FIRST_TRADE_CONTRACT_DEST_STATION_ID);
  assert.deepEqual(again, choices, 're-entering B5 is idempotent within the same run');

  h.bus.emit('ship:purchased', { shipId: 'ship_lark' });
  assert.equal(h.state.onboarding.finished, false,
    'a ship purchase cannot end the tutorial choice');
  // The ticket beat now ends only on Kessler's turn-in: accepting other work
  // leaves the rail standing (the offers API below stays a missions contract).
  h.bus.emit('mission:accepted', { missionId: 'unrelated', source: 'economyContract' });
  assert.equal(h.state.onboarding.finished, false,
    'accepting a contract outside the rail does not end the ticket beat');

  assert.equal(h.missions.acceptMission(choices[0].id), true);
  assert.equal(h.state.onboarding.finished, false,
    'accepting one posted B5 offer activates it without ending the ticket beat');
  assert.equal(h.state.onboarding.active, true);
  assert.equal(board.slots.some((offer) => offer.source === ONBOARDING_CHOICE_SOURCE), false,
    'the two unchosen tutorial siblings withdraw atomically');
  const active = h.state.missions.active.find((mission) => mission.source === ONBOARDING_CHOICE_SOURCE);
  assert.ok(active && active.type === 'bulk_trade', 'the selected choice remains an ordinary active mission');
});

test('first-hour mission rail labels the recommendation and all three choices', () => {
  const h = makeHarness();
  const firstTrade = { id: 'first_trade', source: FIRST_TRADE_CONTRACT_SOURCE };
  assert.deepEqual(firstHourBoardOfferPresentation(h.state, firstTrade), {
    label: 'RECOMMENDED', rank: -1, kind: 'recommended',
  });

  h.state.onboarding.currentBeat = CHOICE_BEAT;
  const choices = h.missions.ensureOnboardingChoiceOffers(FIRST_TRADE_CONTRACT_DEST_STATION_ID);
  assert.deepEqual(
    choices.map((offer) => firstHourBoardOfferPresentation(h.state, offer).label),
    ['HAUL', 'BOUNTY', 'SURVEY'],
  );
  // The act is named only by the board's Posted-here header; the dispatch line never repeats it.
  assert.equal(
    missionBoardDispatchLabel(h.state, FIRST_TRADE_CONTRACT_DEST_STATION_ID, 3),
    'FIRST FLIGHT / PICK ONE · HAUL / BOUNTY / SURVEY',
  );
});

test('B5 offer identities and terms reproduce from the run seed', () => {
  const a = makeHarness(2026);
  const b = makeHarness(2026);
  a.state.onboarding.currentBeat = CHOICE_BEAT;
  b.state.onboarding.currentBeat = CHOICE_BEAT;
  const left = a.missions.ensureOnboardingChoiceOffers(FIRST_TRADE_CONTRACT_DEST_STATION_ID);
  const right = b.missions.ensureOnboardingChoiceOffers(FIRST_TRADE_CONTRACT_DEST_STATION_ID);
  assert.deepEqual(left, right);
});
