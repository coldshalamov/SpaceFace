import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { hash32, mulberry32 } from '../src/core/rng.js';
import { racingOfferFor, startLineFor } from '../src/data/raceLevels.js';
import {
  FIRST_TRADE_CONTRACT_SOURCE,
  buildFirstTradeOffer,
} from '../src/data/economyContractTemplates.js';
import {
  ONBOARDING_CHOICE_SOURCE,
  missions as missionsProto,
} from '../src/systems/missions.js';
import { BEATS, onboarding as onboardingProto } from '../src/systems/onboarding.js';

// The demo route docked and took a real delivery job while the rail still sat on beat 1, and
// the "n/12" status plus the stale derelict objective stayed up for the rest of the session.
// The rail's own recommended contract is the one accept that keeps it alive; any other job ends
// it through the same _finish() the choice beat uses.
const TETHER_BEAT = BEATS.findIndex((beat) => beat.key === 'rope');
const DOCK_BEAT = BEATS.findIndex((beat) => beat.key === 'dock');
const HELIOS = 'station_helios';

function freshOnboarding(currentBeat) {
  return {
    active: true,
    finished: false,
    currentBeat,
    beatDoneAt: {},
    firedFollowups: {},
    tutorialLog: [],
    oreCollected: 0,
    trainingOre: 0,
    tetherReeled: false,
    tetherBreaks: 0,
    beatAction: '',
    burstShots: 0,
    burstPeakHeat: 0,
    burstCooling: false,
  };
}

function makeHarness(currentBeat, seed = 4242) {
  const state = createGameState(seed);
  state.mode = 'station';
  state.simTime = 720;
  state.world.currentSectorId = 'sector_helios_prime';
  state.ui.docked = true;
  state.ui.dockedStationId = HELIOS;
  state.player.credits = 20000;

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

  // init() does not replace an active tutorial bag, but keep the fixture explicit and pin the
  // stale objective marker the bug left on the glass.
  state.onboarding = freshOnboarding(currentBeat);
  state.nav.waypoint = {
    onboarding: true,
    label: 'Training Derelict',
    reason: 'Target the marked derelict.',
    markerId: 'onboarding:tether',
    pos: { x: 40, z: 0 },
  };
  const events = [];
  bus.on('tutorial:finished', (p) => events.push(p || {}));
  return { state, bus, missions, onboarding, tutorialFinished: events };
}

test('accepting a non-rail contract mid-rail keeps the rail; finishing the rail then hands over to the tracked job', () => {
  const h = makeHarness(TETHER_BEAT);
  // FND-PLAY-ONE-OPENER (5c5db013b7) holds the Helios board to the story spine while the
  // 47-A ticket is live; settle that ticket so an ordinary contract can post beside the rail.
  h.state.story.flags.contract_47a_b0_delivered = true;
  const board = h.missions.ensureBoard(HELIOS);
  const offer = board.slots.find((row) => row
    && row.source !== FIRST_TRADE_CONTRACT_SOURCE
    && row.source !== ONBOARDING_CHOICE_SOURCE);
  assert.ok(offer, 'the Helios board posts an ordinary contract alongside the rail');

  assert.equal(h.missions.acceptMission(offer.id), true);
  const ob = h.state.onboarding;
  // Owner call (2026-12-07): a job taken mid-rail does not end the rail. The pilot keeps the beats
  // they have not met (the raid, the claimed cargo, the seam, the drills); the HUD shows the rail
  // step first, and the accepted job is the tracked job they meet when the rail finishes.
  assert.equal(ob.finished, false, 'a job taken mid-rail leaves the rail running');
  assert.equal(ob.active, true);
  assert.equal(h.tutorialFinished.length, 0, 'tutorial:finished has not fired');
  const accepted = h.state.missions.active.find((m) => m && m.status === 'active');
  assert.ok(accepted, 'the accepted contract is the live mission');
  assert.equal(ob.deferredMissionId, accepted.id, 'the rail remembers the job it will hand over to');
  const wpNow = h.state.nav.waypoint;
  assert.ok(!wpNow || wpNow.kind !== 'mission', 'the job does not take the objective marker from the rail step');

  h.onboarding._finish();
  assert.equal(ob.finished, true);
  assert.equal(h.tutorialFinished.length, 1, 'tutorial:finished fires once via _finish()');
  assert.equal(h.state.ui.trackedMissionId, accepted.id, 'the HUD objective slot follows the accepted job');
  assert.ok(!h.state.nav.waypoint || h.state.nav.waypoint.onboarding !== true,
    'the stale onboarding objective marker is cleared');
  assert.equal(ob.deferredMissionId, null);
});

test('a job taken before the rope lesson leaves the lesson its arrow: the objective slot never goes empty', () => {
  // Ember trace 12-07: dock at Helios before roping, accept Hitch, and the accept auto-track
  // made the tether beat yield to a job arrow the deferral had already cleared: no arrow anywhere.
  const h = makeHarness(TETHER_BEAT);
  h.state.story.flags.contract_47a_b0_delivered = true; // ONE-OPENER gate lifted, see above
  const rock = {
    id: 9001, type: 'asteroid', alive: true, occupantGeneration: 7,
    pos: { x: 40, z: 0 }, vel: { x: 0, z: 0 }, data: { onboarding: true, rescueRole: 'rock' },
  };
  h.state.entities.set(rock.id, rock);
  h.onboarding._derelictId = rock.id;
  h.onboarding._derelictBody = rock;
  h.onboarding._derelictGeneration = 7;
  const board = h.missions.ensureBoard(HELIOS);
  const offer = board.slots.find((row) => row
    && row.source !== FIRST_TRADE_CONTRACT_SOURCE
    && row.source !== ONBOARDING_CHOICE_SOURCE);
  assert.ok(offer);
  assert.equal(h.missions.acceptMission(offer.id), true);
  const accepted = h.state.missions.active.find((m) => m && m.status === 'active');
  assert.equal(h.state.onboarding.deferredMissionId, accepted.id);
  assert.equal(h.state.nav.waypoint?.markerId, 'onboarding:tether',
    'the rope lesson keeps its arrow after a job is taken early');
  h.onboarding._setObjectiveWaypoint(false);
  assert.equal(h.state.nav.waypoint?.markerId, 'onboarding:tether', 'and keeps it on the next update');
  // An explicit Track click still outranks the rail.
  h.missions.trackMission(accepted.id);
  h.onboarding._setObjectiveWaypoint(false);
  const wp = h.state.nav.waypoint;
  assert.ok(wp && wp.kind === 'mission' && wp.missionId === accepted.id && !wp.onboarding,
    'a Track click on the job puts its arrow up and the lesson yields to it');
});

test('accepting a racing circuit before the first beat releases approach and handoff navigation', () => {
  const h = makeHarness(-1);
  h.state.settings.gameplay.tutorialHints = true;
  h.state.mode = 'flight';
  h.state.ui.docked = false;
  const offer = racingOfferFor('contract_junction_jam');
  h.state.world.currentSectorId = offer.params.courseSectorId;
  const tutorialHints = h.state.settings.gameplay.tutorialHints;
  const published = [];
  h.bus.on('nav:waypoint', (waypoint) => published.push(waypoint));

  const result = h.missions.postAndAcceptAuthoredOffer(offer);

  assert.equal(result.ok, true);
  const mission = h.state.missions.active.find((row) => row && row.id === result.missionId);
  assert.ok(mission);
  assert.equal(h.state.onboarding.finished, true);
  assert.equal(h.state.onboarding.active, false);
  assert.equal(h.tutorialFinished.length, 1);
  assert.equal(h.state.settings.gameplay.tutorialHints, tutorialHints);
  const approach = h.state.nav.waypoint;
  const start = startLineFor(mission.params);
  assert.equal(approach.kind, 'mission');
  assert.equal(approach.missionId, mission.id);
  assert.equal(approach.stationId, null);
  assert.deepEqual(approach.pos, { x: start.x, z: start.z });
  assert.ok(published.some((waypoint) => waypoint && waypoint.missionId === mission.id
    && waypoint.stationId === null && waypoint.pos?.x === start.x && waypoint.pos?.z === start.z));

  mission.params.phase = 'handoff';
  h.missions._refreshTrackedMissionNav(mission);
  const handoff = h.state.nav.waypoint;
  assert.equal(handoff.kind, 'mission');
  assert.equal(handoff.missionId, mission.id);
  assert.equal(handoff.stationId, mission.destStationId);
  assert.ok(published.some((waypoint) => waypoint && waypoint.missionId === mission.id
    && waypoint.stationId === mission.destStationId));
});

test('accepting the rail recommended contract hands off to the real delivery job', () => {
  const h = makeHarness(DOCK_BEAT);
  const offer = buildFirstTradeOffer(4242);
  const board = h.missions.ensureBoard(HELIOS);
  board.slots.unshift(offer);

  assert.equal(h.missions.acceptMission(offer.id), true);
  const ob = h.state.onboarding;
  assert.equal(ob.finished, false, 'the rail keeps its remaining beats when the delivery is accepted');
  assert.equal(ob.active, true);
  assert.equal(h.tutorialFinished.length, 0);

  const accepted = h.state.missions.active.find((m) => m && m.source === FIRST_TRADE_CONTRACT_SOURCE);
  assert.ok(accepted);
  assert.equal(ob.recommendedMissionId, accepted.id,
    'the dock beat tracks the recommended delivery as before');
});

test('posting a tagless authored freight returns its live mission and loads its hold once', () => {
  const h = makeHarness(DOCK_BEAT);
  const offer = buildFirstTradeOffer(4242);
  const result = h.missions.postAndAcceptAuthoredOffer(offer);
  assert.equal(result.ok, true);
  const freight = h.state.missions.active.find(mission => mission.id === result.missionId);
  assert.equal(freight?.sourceOfferId, offer.id);
  assert.equal(h.state.player.cargo.items.cmdty_fuel_cells, offer.params.qty);
  assert.deepEqual(h.missions.postAndAcceptAuthoredOffer(offer), { ...result, reused: true });
  assert.equal(h.state.player.cargo.items.cmdty_fuel_cells, offer.params.qty);
});

test("a job taken mid-rail survives a save and reload, and the rail still hands over to it", () => {
  const h = makeHarness(TETHER_BEAT);
  h.state.story.flags.contract_47a_b0_delivered = true; // ONE-OPENER gate lifted, see above
  const offer = h.missions.ensureBoard(HELIOS).slots.find((row) => row
    && row.source !== FIRST_TRADE_CONTRACT_SOURCE && row.source !== ONBOARDING_CHOICE_SOURCE);
  assert.ok(offer);
  assert.equal(h.missions.acceptMission(offer.id), true);
  const accepted = h.state.missions.active.find((m) => m && m.status === "active");
  const record = JSON.parse(JSON.stringify(h.onboarding.serialize()));
  assert.equal(record.deferredMissionId, accepted.id, "the save carries the waiting job");
  h.state.onboarding = freshOnboarding(TETHER_BEAT);
  h.onboarding.deserialize(record);
  assert.equal(h.state.onboarding.deferredMissionId, accepted.id, "the reload brings the waiting job back");
  h.onboarding.deserialize({ ...record, deferredMissionId: undefined });
  assert.equal(h.state.onboarding.deferredMissionId, null, "an older save with no waiting job loads clean");
  h.onboarding.deserialize(record);
  h.onboarding._finish();
  assert.equal(h.state.ui.trackedMissionId, accepted.id, "finishing the rail after a reload tracks the job");
});
