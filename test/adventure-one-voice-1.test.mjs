import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { allocateEntityId, makeEntity, stampOccupantGeneration } from '../src/core/entity.js';
import { hash32, mulberry32 } from '../src/core/rng.js';
import {
  FIRST_TRADE_CONTRACT_SOURCE,
  buildFirstTradeOffer,
} from '../src/data/economyContractTemplates.js';
import { STARTER_JOBS } from '../src/data/starterJobs.js';
import {
  CONTRACT_47A_B0_TAG,
  ONBOARDING_CHOICE_SOURCE,
  missions as missionsProto,
} from '../src/systems/missions.js';
import {
  BEATS,
  CLAIMED_WINDOW_S,
  onboarding as onboardingProto,
} from '../src/systems/onboarding.js';
import { missionBoardOps } from '../src/systems/missionBoardOps.js';
import { missionDockAttention } from '../src/missions/missionAttention.js';
import {
  starterBuoyRouteFocus,
  starterMiningFocus,
  starterMiningRouteFocus,
  starterWorkSite,
  STARTER_WORKDAY_VERSION,
} from '../src/missions/starterWorkday.js';
import { flightDestinationSurface, resolveFlightObjectiveCommand } from '../src/ui/hud.js';
import { objectiveLines } from '../src/ui/kit/objectiveLines.js';
import { activeMissionCount } from '../src/ui/station/stationMissionModel.js';
import { isChoiceDock, stationArrivalDestination } from '../src/presentation/stationBerthStage.js';
import { paidFirstShift } from '../src/ui/station/heliosCampaignHandoff.js';
import { freshRescueState } from '../src/onboarding/rescueOpening.js';
import { missionDossierSummary } from '../src/ui/station/screens/contracts.js';

const HELIOS = 'station_helios';
const beatIndex = (key) => BEATS.findIndex((beat) => beat.key === key);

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
    rescue: freshRescueState(),
  };
}

function makeHarness({ beatKey = 'berth', mode = 'station', seed = 47 } = {}) {
  const state = createGameState(seed);
  state.mode = mode;
  state.simTime = 720;
  state.world.currentSectorId = 'sector_helios_prime';
  state.ui.docked = mode === 'station';
  state.ui.dockedStationId = mode === 'station' ? HELIOS : null;
  state.player.credits = 20000;

  state.playerId = 1;
  state.nextEntityId = 10;
  state.entities.clear();
  state.entityList.length = 0;
  const insertEntity = (entity) => {
    state.entities.set(entity.id, entity);
    state.entityList.push(entity);
    return entity;
  };
  insertEntity(makeEntity({
    id: 1, type: 'ship', isPlayer: true, team: 0,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 12, mass: 30,
    hull: 100, hullMax: 100, data: {},
  }));
  insertEntity(makeEntity({
    id: 2, type: 'station', team: 2, stableId: HELIOS,
    pos: { x: 180, z: 0 }, vel: { x: 0, z: 0 }, radius: 80, mass: 100000,
    hull: 10000, hullMax: 10000, data: { stationId: HELIOS },
  }));
  for (const entity of state.entityList) stampOccupantGeneration(state, entity);

  const bus = createBus();
  const helpers = {
    hash32,
    mulberry32,
    voice: { say: () => true },
    spawnEntity(spec) {
      const entity = makeEntity({ ...spec, id: allocateEntityId(state) });
      stampOccupantGeneration(state, entity);
      insertEntity(entity);
      bus.emit('entity:spawned', { id: entity.id, type: entity.type, entity });
      return entity;
    },
    removeEntity(id) {
      const entity = state.entities.get(id);
      if (!entity) return false;
      state.entities.delete(id);
      const index = state.entityList.indexOf(entity);
      if (index >= 0) state.entityList.splice(index, 1);
      entity.alive = false;
      return true;
    },
  };
  const missions = Object.create(missionsProto);
  const onboarding = Object.create(onboardingProto);
  const registry = { get: (name) => (name === 'missions' ? missions : name === 'onboarding' ? onboarding : null) };
  missions.init({ state, bus, helpers, registry });
  onboarding.init({ state, bus, helpers, registry });
  onboarding._injectStyle = () => {};
  onboarding._buildPanel = () => {};
  onboarding._refreshBeatPanel = () => {};

  state.onboarding = freshOnboarding(beatIndex(beatKey));
  const tutorialFinished = [];
  bus.on('tutorial:finished', () => tutorialFinished.push(state.simTime));
  return { state, bus, missions, onboarding, tutorialFinished };
}

test('onboarding plus installed 47-A speaks in one objective voice and keeps the dock light off it', () => {
  const h = makeHarness({ beatKey: 'tether', mode: 'flight' });
  const { state, missions, onboarding } = h;
  state.onboarding.beatAction = 'Rope the loose rock.';
  missions._installContract47aColdStart();
  const contract = state.missions.active.find((m) => m.storyTag === CONTRACT_47A_B0_TAG);
  assert.ok(contract, 'the cold-start 47-A contract is installed');
  assert.equal(state.ui.trackedMissionId, contract.id);
  state.nav.waypoint = {
    kind: 'nav', onboarding: true, label: 'Rope the loose rock.', reason: 'Rope the loose rock.',
    pos: { x: 100, z: 0 },
  };

  const command = resolveFlightObjectiveCommand(state);
  const surface = flightDestinationSurface(state, command);
  assert.equal(command.owner, 'navigation');
  assert.match(surface.line, /Rope the loose rock/);
  assert.doesNotMatch(surface.line, /47-A/, 'the HUD does not print the background contract over the lesson');

  const lines = objectiveLines(state);
  assert.equal(lines.objective, 'NOW · Rope the loose rock.');
  assert.equal(lines.next, 'Background contract: Bring back the 47-A sample');
  assert.equal(activeMissionCount(state), 0, 'unassigned 47-A is not counted as chosen work');
  assert.equal(missionDockAttention(state, HELIOS), null, 'with no posted board rows the dock light stays off');

  state.missions.boards[HELIOS] = {
    slots: [{ id: 'board-offer', type: 'cargo_delivery', title: 'Haul freight', status: 'offered',
      stationId: HELIOS, destStationId: 'station_tethys', params: {} }],
  };
  const attention = missionDockAttention(state, HELIOS);
  assert.equal(attention.surface, 'board');
  assert.equal(attention.focusMissionId, 'board-offer', 'the light points at the board, not at unassigned 47-A');

  const accepting = makeHarness({ beatKey: 'berth' });
  accepting.missions._installContract47aColdStart();
  const board = accepting.missions.ensureBoard(HELIOS);
  const ordinary = board.slots.find((offer) => offer && !offer.source && !offer.storyTag);
  assert.ok(ordinary, 'the generated Helios board has an ordinary desk job');
  assert.equal(accepting.missions.acceptMission(ordinary.id), true);
  assert.equal(activeMissionCount(accepting.state), 1, 'one accepted desk job counts as one, not one plus 47-A');

  onboarding._finish();
  const finishedCommand = resolveFlightObjectiveCommand(state);
  const finishedSurface = flightDestinationSurface(state, finishedCommand);
  assert.equal(h.tutorialFinished.length, 1, 'tutorial:finished fired');
  assert.equal(finishedCommand.owner, 'tracked-mission');
  assert.equal(finishedSurface.compactAction, 'Bring back the 47-A sample');
  assert.match(objectiveLines(state).objective, /^TRACKED · Bring back the 47-A sample ·/);
  assert.equal(activeMissionCount(state), 1);
});

function installAndAccept(firstTrade = false) {
  const h = makeHarness({ beatKey: 'berth' });
  const { state, missions, onboarding } = h;
  missions._installContract47aColdStart();
  const coldStart = state.missions.active.find((m) => m.storyTag === CONTRACT_47A_B0_TAG);
  const board = missions.ensureBoard(HELIOS);
  let offer;
  if (firstTrade) {
    offer = buildFirstTradeOffer(47);
    board.slots.unshift(offer);
  } else {
    offer = board.slots.find((row) => row && !row.source && !row.storyTag);
  }
  assert.ok(offer, 'a board job is available');

  const events = [];
  const enter = onboarding._enterBeat;
  const beatDone = onboarding._beatDone;
  const finish = onboarding._finish;
  onboarding._enterBeat = function (beat) {
    events.push('enter:' + beat.key);
    const result = enter.call(this, beat);
    if (state.onboarding.beatDoneAt?.[beat.key] != null) events.push('done:' + beat.key);
    return result;
  };
  onboarding._beatDone = function (beat) {
    events.push('done:' + beat.key);
    return beatDone.call(this, beat);
  };
  onboarding._finish = function () {
    events.push('finish');
    return finish.call(this);
  };

  assert.equal(missions.acceptMission(offer.id), true);
  events.push('accept');
  const accepted = state.missions.active[state.missions.active.length - 1];
  return { ...h, events, offer, accepted, coldStart };
}

function enterBeat(h, key) {
  const ob = h.state.onboarding;
  ob.currentBeat = beatIndex(key);
  h.onboarding._enterBeat(BEATS[ob.currentBeat]);
}

function undockAtHelios(h) {
  const { state, bus } = h;
  state.mode = 'flight';
  state.ui.docked = false;
  state.ui.dockedStationId = null;
  bus.emit('dock:undocked', { stationId: HELIOS });
}

function dockAtHelios(h) {
  const { state } = h;
  state.mode = 'station';
  state.ui.docked = true;
  state.ui.dockedStationId = HELIOS;
}

function finishRaidAsKill(h) {
  const { state, onboarding } = h;
  const raid = state.onboarding.raid;
  assert.ok(raid && raid.ids.raider != null, 'the raid stages a live raider');
  assert.ok(raid.ids.throwRock != null, 'the raid stages its throw rock');
  assert.ok(state.entities.get(raid.ids.raider), 'the raider is a real entity');
  if (typeof onboarding._finishRaid === 'function') {
    onboarding._finishRaid('killed');
    return;
  }
  // The live onboarding owner has no _finishRaid helper yet; drive the production whip-impact
  // completion path that a thrown-kill proof takes.
  onboarding._onRaidWhipImpact({
    targetId: raid.ids.raider,
    victimId: raid.ids.throwRock,
    rating: 'solid',
  });
}

function driveTableauAndFinish(h) {
  const { state, onboarding } = h;
  const ob = state.onboarding;

  undockAtHelios(h);
  enterBeat(h, 'raid');
  assert.equal(ob.raid.active, true, 'raid stages its real cast instead of silently resolving');
  assert.equal(ob.finished, false);
  finishRaidAsKill(h);
  assert.ok(ob.beatDoneAt.raid != null, 'raid completes through its live kill proof');

  enterBeat(h, 'claimed');
  assert.equal(ob.claimed.active, true, 'claimed stages its real cast instead of silently resolving');
  assert.equal(ob.finished, false);
  state.simTime += 13;
  onboarding._tickClaimed();
  assert.ok(ob.beatDoneAt.claimed != null, 'the untaken claimed cargo declines on its real clock');

  enterBeat(h, 'seam');
  assert.equal(ob.finished, false);
  onboarding._beatDone(BEATS[beatIndex('seam')]);

  dockAtHelios(h);
  enterBeat(h, 'choice');
  assert.equal(ob.finished, false, 'opening the choice board does not itself finish the rail');
  undockAtHelios(h);
}

test('a first-dock accept waits for the staged tableau, then navigation hands over to that job', () => {
  const h = installAndAccept(false);
  const { state, missions, onboarding, events, accepted, coldStart } = h;
  const ob = state.onboarding;
  assert.equal(ob.finished, false, '_finish is not called by the first-dock accept');
  assert.equal(h.tutorialFinished.length, 0);
  assert.equal(ob.deferredMissionId, accepted.id);
  assert.equal(missions._onboardingOwnsOpeningNav(), true);
  assert.ok(!state.nav.waypoint || state.nav.waypoint.kind !== 'mission', 'the accepted job does not steal nav');

  state.ui.trackedMissionId = coldStart.id; // prove the deferred handoff, not accept-time tracking, owns the result
  driveTableauAndFinish(h);
  assert.deepEqual(events, [
    'accept',
    'enter:raid', 'done:raid',
    'enter:claimed', 'done:claimed',
    'enter:seam', 'done:seam',
    'enter:choice', 'finish',
  ], 'accept precedes the staged tableau and finish in order');
  assert.equal(h.tutorialFinished.length, 1, 'tutorial:finished fires only at the end');
  assert.equal(state.ui.trackedMissionId, accepted.id);
  assert.equal(state.nav.waypoint?.kind, 'mission');
  assert.equal(state.nav.waypoint?.missionId, accepted.id);
  assert.equal(ob.deferredMissionId, null);
});

test('the recommended first-trade offer also defers at the first berth instead of yielding opening nav', () => {
  const h = installAndAccept(true);
  const { state, missions, accepted } = h;
  const ob = state.onboarding;
  assert.equal(accepted.source, FIRST_TRADE_CONTRACT_SOURCE);
  assert.ok(ob.recommendedMissionId == null, 'the berth beat does not arm the legacy B4 nav exception');
  assert.equal(ob.deferredMissionId, accepted.id);
  assert.equal(ob.finished, false);
  assert.equal(missions._onboardingOwnsOpeningNav(), true);

  state.ui.trackedMissionId = h.coldStart.id;
  driveTableauAndFinish(h);
  assert.equal(state.ui.trackedMissionId, accepted.id);
  assert.equal(state.nav.waypoint?.missionId, accepted.id);
});

function claimedHost(taken) {
  const state = createGameState(113);
  const owner = Object.create(onboardingProto);
  owner.state = state;
  state.onboarding = {
    active: true,
    finished: false,
    currentBeat: beatIndex('claimed'),
    beatDoneAt: {},
    firedFollowups: {},
    claimed: {
      active: true,
      resolved: false,
      enteredAt: 0,
      taken,
      takenAt: taken ? 0 : null,
      wantedFired: false,
      clearSince: null,
      ids: { patrol: null, pickups: [] },
    },
  };
  owner.bus = { emit: () => {} };
  owner.milestones = [];
  owner._emitMilestone = (_name, payload) => owner.milestones.push(payload);
  owner._beatDone = (beat) => { state.onboarding.beatDoneAt[beat.key] = state.simTime; };
  owner._removeClaimedActors = () => {};
  return { state, owner, ob: state.onboarding };
}

test('CLAIMED_WINDOW_S is 25 seconds for a taken cargo whose heat never escalates', () => {
  assert.equal(CLAIMED_WINDOW_S, 25);
  const taken = claimedHost(true);
  taken.state.simTime = 24;
  taken.owner._tickClaimed();
  assert.equal(taken.ob.claimed.resolved, false);
  taken.state.simTime = 25.1;
  taken.owner._tickClaimed();
  assert.equal(taken.ob.claimed.resolved, true);
  assert.equal(taken.owner.milestones.at(-1).how, 'noEscalation');

  const declined = claimedHost(false);
  declined.state.simTime = 12;
  declined.owner._tickClaimed();
  assert.equal(declined.ob.claimed.resolved, true);
  assert.equal(declined.owner.milestones.at(-1).how, 'declined');
});

test('the choice dock opens the Jobs tab until the choice is completed or the rail ends', () => {
  const base = () => ({
    onboarding: { active: true, finished: false, beatDoneAt: {}, choiceStationId: HELIOS },
    missions: { active: [], boards: {} },
    story: { beatIndex: 0 },
  });

  const stamped = base();
  stamped.onboarding.beatDoneAt.dock = 12;
  assert.equal(isChoiceDock(stamped, HELIOS), true);
  assert.equal(stationArrivalDestination(stamped, HELIOS), 'contracts');

  const offeredIds = base();
  offeredIds.onboarding.choiceOfferIds = ['choice-a'];
  assert.equal(isChoiceDock(offeredIds, HELIOS), true);
  assert.equal(stationArrivalDestination(offeredIds, HELIOS), 'contracts');

  const boardOffers = base();
  boardOffers.missions.boards[HELIOS] = { slots: [{ id: 'choice-a', source: ONBOARDING_CHOICE_SOURCE }] };
  assert.equal(isChoiceDock(boardOffers, HELIOS), true);
  assert.equal(stationArrivalDestination(boardOffers, HELIOS), 'contracts');

  const withDeskJob = base();
  withDeskJob.onboarding.beatDoneAt.dock = 12;
  withDeskJob.missions.active.push({ id: 'desk', status: 'active', type: 'cargo_delivery' });
  assert.equal(isChoiceDock(withDeskJob, HELIOS), true, 'an earlier first-dock job does not close the choice dock');
  assert.equal(stationArrivalDestination(withDeskJob, HELIOS), 'contracts');

  const chosen = base();
  chosen.onboarding.beatDoneAt = { dock: 12, choice: 30 };
  assert.equal(isChoiceDock(chosen, HELIOS), false);
  assert.equal(stationArrivalDestination(chosen, HELIOS), 'concourse');
  const finished = base();
  finished.onboarding.beatDoneAt.dock = 12;
  finished.onboarding.finished = true;
  assert.equal(isChoiceDock(finished, HELIOS), false);
  assert.equal(stationArrivalDestination(finished, HELIOS), 'concourse');

  const stationSource = readFileSync(new URL('../src/ui/station/stationApp.js', import.meta.url), 'utf8');
  const handler = stationSource.match(/subscribe\('mission:updated', \(payload = \{\}\) => \{([\s\S]*?)\n  \}\);/)[1];
  for (const kiteOpen of [false, true]) {
    let got;
    vm.runInNewContext(`(() => { ${handler} })()`, {
      shown: true,
      kiteOpen,
      payload: { onboardingChoice: true },
      applyDockAttention(options) { got = options; },
    });
    assert.equal(got.choiceDock, !kiteOpen);
    assert.equal(got.allowAutoOpen, !kiteOpen);
    assert.equal(got.refreshActive, !kiteOpen);
  }
});

test('paidFirstShift keys on any starter step-1 paid receipt, never on the campaign receipt', () => {
  const receiptFor = (job, index) => ({
    outcome: 'completed',
    missionId: `m_${job}`,
    id: `m_${job}:completed`,
    sourceOfferId: `starter-${job}-1`,
    rewardCr: 100 + index,
    at_s: 5,
  });
  STARTER_JOBS.forEach((job, index) => {
    const state = { simTime: 10, missions: { receipts: [receiptFor(job.id, index)] } };
    assert.equal(paidFirstShift(state), true, `${job.id} step 1 is a paid first shift`);
  });

  for (const receipt of [
    { sourceOfferId: 'contract_47a_b0_recovery', storyTag: undefined },
    { sourceOfferId: 'campaign47a_offer', storyTag: 'campaign47a:b1:alloy_run' },
  ]) {
    const state = {
      simTime: 10,
      missions: {
        receipts: [{
          outcome: 'completed', missionId: 'campaign', id: 'campaign:completed', rewardCr: 500, at_s: 5,
          ...receipt,
        }],
      },
    };
    assert.equal(paidFirstShift(state), false);
  }
});

test('starter route reasons stay one HUD line while every starter dossier carries the full brief', () => {
  const site = starterWorkSite('starter_hitch', 1);
  const miningMission = {
    id: 'mine', type: 'mining_quota', status: 'active', source: 'starterJob',
    destStationId: HELIOS, destSectorId: 'sector_helios_prime',
    params: {
      starterJobId: 'starter_hitch', starterStep: 1, starterWorkdayVersion: STARTER_WORKDAY_VERSION,
      cmdtyId: 'cmdty_ore_iron',
    },
    targetEntityIds: [],
  };
  const rock = { id: 7, type: 'asteroid', alive: true, pos: { x: 600, z: -300 }, data: { typeId: 'ast_common_rock', oreHP: 10 } };
  const reasons = [
    starterMiningFocus(miningMission, [rock], (pos) => ({ x: pos.x, z: pos.z }), [{ id: 'ast_common_rock', oreTable: { cmdty_ore_iron: 0.4 } }]).reason,
    starterMiningRouteFocus(miningMission, { world: { currentSectorId: 'sector_ceres_belt' } }, (pos) => pos, []).reason,
  ];

  const buoySite = starterWorkSite('starter_pelican', 1);
  const buoyMission = {
    id: 'buoy', type: 'tow_recovery', status: 'active', source: 'starterJob',
    destStationId: HELIOS, destSectorId: 'sector_helios_prime',
    params: {
      starterJobId: 'starter_pelican', starterStep: 1, starterWorkdayVersion: STARTER_WORKDAY_VERSION,
      requiredModule: 'mod_winch_hd',
    },
    targetEntityIds: [],
  };
  reasons.push(starterBuoyRouteFocus(buoyMission, { world: { currentSectorId: 'sector_ceres_belt' } }).reason);
  for (const reason of reasons) {
    assert.ok(reason, 'a route reason exists');
    assert.doesNotMatch(reason, /[\r\n]/, 'the HUD waypoint reason stays one line');
  }
  assert.ok(reasons[0].length < site.brief.length);
  assert.ok(reasons[1].length < site.brief.length);
  assert.ok(reasons[2].length < buoySite.brief.length);

  for (const job of STARTER_JOBS) {
    const step = job.steps[0];
    const state = {
      player: { ownedShips: [{ defId: job.shipId }], activeShipIndex: 0 },
      missions: {},
    };
    const ctx = {
      state,
      _rollOffer: () => ({ params: {}, brief: 'rolled fallback' }),
    };
    const offers = [];
    missionBoardOps._injectStarterJob.call(ctx, { id: HELIOS, sectorId: 'sector_helios_prime' }, offers, 9);
    const offer = offers[0];
    assert.ok(offer, `${job.id} posts`);
    assert.equal(offer.reward_cr, step.rewardCr, 'the starter reward is unchanged');
    assert.equal(missionDossierSummary(offer), offer.summary);
    if (job.id === 'starter_hitch' || job.id === 'starter_pelican') {
      assert.equal(offer.summary, starterWorkSite(job.id, 1).brief);
    } else {
      assert.equal(offer.summary, offer.brief);
      assert.match(offer.summary, new RegExp(step.runnerName));
    }
  }
});
