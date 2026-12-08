import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { createSimulation } from '../src/core/sim.js';
import { missionDockAttention, MISSION_ATTENTION_KIND } from '../src/missions/missionAttention.js';
import { stationResidentWork } from '../src/data/stationContactPresence.js';
import { STARTER_JOBS } from '../src/data/starterJobs.js';
import { missions } from '../src/systems/missions.js';
import { economy } from '../src/systems/economy.js';
import { cargo } from '../src/systems/cargo.js';
import { createAttachmentService } from '../src/combat/attachments.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';
import {
  buildConcourseDoors,
  jobsDoorSummary,
  resolveStationIdentity,
} from '../src/ui/station/concourseModel.js';
import { paidFirstShift } from '../src/ui/station/heliosCampaignHandoff.js';
import {
  firstShiftReceipt,
  kesslerStarterWorkChoice,
  kesslerStarterWorkReply,
} from '../src/ui/station/starterWorkdayConversation.js';

const STATION = 'station_helios';
const SECTOR = 'sector_helios_prime';
const CHOICE = 'helios_local_work';
const IRON_JOB = 'starter_hitch';
const MINING_WORDS = /\b(?:cutting|iron|ore|mining)\b/i;

function attentionFixture(cargoQty, offers = []) {
  const state = createGameState(9182);
  state.player.cargo.items = { cmdty_ore_iron: cargoQty };
  state.missions.active = [{
    id: 'job-helios-turn-in', status: 'active', type: 'cargo_delivery',
    stationId: 'station_tethys', destStationId: STATION, destSectorId: SECTOR,
    title: 'Haul repair plate', reward_cr: 300,
    params: { cmdtyId: 'cmdty_ore_iron', qty: 2 },
  }];
  state.missions.boards = { [STATION]: { slots: offers } };
  state.ui.docked = true;
  state.ui.dockedStationId = STATION;
  return state;
}

test('Jobs door, resident work, and MISSION_ATTENTION_KIND share the real dock attention result', () => {
  const offer = {
    id: 'board-open-1', status: 'offered', type: 'cargo_delivery', stationId: STATION,
    destStationId: 'station_tethys', title: 'Open freight', reward_cr: 250, params: {},
  };
  const readyState = attentionFixture(2, [offer]);
  const ready = missionDockAttention(readyState, STATION);
  assert.equal(ready.kind, MISSION_ATTENTION_KIND.TURN_IN);
  assert.equal(ready.kind, 'turn_in');
  assert.equal(jobsDoorSummary(readyState, STATION, ready), '1 job ready to turn in · 1 open');
  const doors = buildConcourseDoors(readyState, STATION, resolveStationIdentity(readyState, STATION));
  assert.equal(doors.find((door) => door.id === 'contracts').summary, '1 job ready to turn in · 1 open');
  assert.equal(stationResidentWork(readyState, STATION).status, 'ready');

  const emptyState = attentionFixture(2, []);
  assert.equal(jobsDoorSummary(emptyState, STATION, missionDockAttention(emptyState, STATION)), '1 job ready to turn in');

  const missingState = attentionFixture(0, [offer]);
  const missing = missionDockAttention(missingState, STATION);
  assert.equal(missing.kind, MISSION_ATTENTION_KIND.ACTIVE);
  const missingSummary = jobsDoorSummary(missingState, STATION, missing);
  assert.ok(missingSummary.startsWith('Haul repair plate'));
  assert.ok(!missingSummary.includes('ready to turn in'));
  assert.equal(stationResidentWork(missingState, STATION).status, 'active');
});

function bootStarter(job) {
  const sim = createSimulation({ seed: 73319, systems: [missions, economy, cargo], updateOrder: [] });
  const state = sim.state;
  state.mode = 'flight';
  state.world.currentSectorId = SECTOR;
  state.ui.screenStack = [];
  state.playerId = sim.spawn({
    type: 'ship', isPlayer: true, team: 0, pos: { x: 0, z: 0 },
    radius: 10, mass: 30, hull: 100, data: {},
  }).id;
  const fittings = [job.requiredModule];
  if (job.id === IRON_JOB) fittings.push('mod_mining_laser_s');
  state.player.ownedShips = [{ defId: job.shipId, fittings }];
  state.player.activeShipIndex = 0;
  state.onboarding = { active: false, finished: true };
  state.simTime = 20;
  const owner = sim.registry.get('missions');
  const board = owner.ensureBoard(STATION);
  const posting = board.slots.find((row) => row.params?.starterJobId === job.id && row.params?.starterStep === 1);
  assert.ok(posting, `${job.id} step 1 is posted`);
  assert.equal(owner.acceptMission(posting.id), true);
  const mission = state.missions.active.find((row) => row.params?.starterJobId === job.id);
  assert.ok(mission);
  sim.registry.get('economy').populateSector({ sectorId: SECTOR });
  return { sim, state, owner, mission, close: () => sim.dispose() };
}

function dockAtHelios(h) {
  h.state.ui.docked = true;
  h.state.ui.dockedStationId = STATION;
  h.state.player.flags = { ...(h.state.player.flags || {}), docked: true };
}

function completeFirstStep(h, job) {
  const step = job.steps[0];
  if (step.type === 'mining_quota') {
    h.sim.bus.emit('mining:yield', {
      minerId: h.state.playerId, commodityId: step.cmdtyId, qty: step.qty, pos: { x: 450, z: 0 },
    });
  } else if (step.type === 'tow_recovery') {
    const buoy = h.state.entities.get(h.mission.targetEntityIds[0]);
    assert.ok(buoy, 'the real buoy target spawned');
    ensureCombatState(h.state);
    const attachments = createAttachmentService({
      state: h.state,
      catalog: createCombatCatalog(),
      bus: h.sim.bus,
      helpers: { combatPhysics: { createAttachment: () => 1, cutAttachment: () => true } },
    });
    const created = attachments.create({ defId: 'tether_standard', ownerId: h.state.playerId, targetId: buoy.id });
    assert.equal(created.ok, true, created.reason);
    h.state.player.tether = { active: true, targetId: buoy.id, attachmentId: created.attachment.id };
    let station = [...h.state.entities.values()].find((entity) => entity.type === 'station'
      && entity.data?.stationId === STATION);
    if (!station) {
      station = h.sim.spawn({
        type: 'station', pos: { x: 80, z: 40 }, radius: 40,
        data: { stationId: STATION, dockRadius: 120 },
      });
    }
    buoy.pos.x = station.pos.x;
    buoy.pos.z = station.pos.z;
    h.sim.bus.emit('tether:latched', { targetId: buoy.id, ownerId: h.state.playerId });
    h.sim.bus.emit('dock:docked', { stationId: STATION, entityId: station.id });
  } else {
    const targetId = h.mission.targetEntityIds[0];
    assert.ok(targetId, 'the real bounty mark spawned');
    h.sim.bus.emit('entity:killed', { id: targetId, killerId: h.state.playerId, weaponId: 'mod_ram_plate' });
  }
  assert.equal(h.mission.status, 'completed', `${job.id} step 1 completed through the mission event`);
  dockAtHelios(h);
  h.owner.ensureBoard(STATION);
  return h.state.missions.receipts.find((receipt) => receipt.missionId === h.mission.id);
}

function completedStarter(jobId) {
  const job = STARTER_JOBS.find((row) => row.id === jobId);
  const h = bootStarter(job);
  const receipt = completeFirstStep(h, job);
  return { ...h, job, step1: job.steps[0], receipt };
}

test('all four starter hulls close their real first shift at Kessler without mining-only wording', () => {
  for (const job of STARTER_JOBS) {
    const h = bootStarter(job);
    try {
      const receipt = completeFirstStep(h, job);
      const step1 = job.steps[0];
      assert.equal(paidFirstShift(h.state), true, `${job.id} receipt counts as a paid first shift`);
      assert.equal(firstShiftReceipt(h.state, STATION), receipt);
      assert.equal(receipt.sourceOfferId, `starter-${job.id}-1`);

      const choice = kesslerStarterWorkChoice(h.state, STATION);
      assert.equal(choice.label, job.id === IRON_JOB ? 'About my first iron ticket.' : 'About my first ticket.');
      const before = JSON.stringify([h.state.player, h.state.missions]);
      const reply = kesslerStarterWorkReply(h.state, STATION, CHOICE);
      assert.equal(reply.firstShiftReceipt, receipt.id);
      assert.ok(reply.text.includes(`${step1.rewardCr} cr paid`));
      const step2Offer = h.state.missions.boards[STATION].slots.find((row) => row.params?.starterJobId === job.id
        && row.params?.starterStep === 2);
      assert.ok(step2Offer, `${job.id} step 2 is on the board`);
      assert.equal(reply.missionOffer, step2Offer);
      assert.equal(JSON.stringify([h.state.player, h.state.missions]), before, 'Kessler is read-only');

      if (job.id !== IRON_JOB) {
        assert.ok(reply.text.includes(receipt.title));
        assert.doesNotMatch(reply.text, MINING_WORDS);
        assert.equal(reply.firstShiftMarket, undefined);
      }
      if (job.id === 'starter_pelican') {
        assert.ok(reply.text.includes('44-C buoy. Tow-in accepted.'));
      }
    } finally {
      h.close();
    }
  }
});

test('blank non-mining receipt titles fall back to the work type label', () => {
  for (const [jobId, fallback] of [['starter_pelican', 'tow recovery'], ['starter_mule', 'bounty hunt']]) {
    const h = completedStarter(jobId);
    try {
      h.receipt.title = '';
      const reply = kesslerStarterWorkReply(h.state, STATION, CHOICE);
      assert.ok(reply.text.includes(`${fallback}: ${h.step1.rewardCr} cr paid`));
      assert.doesNotMatch(reply.text, MINING_WORDS);
    } finally {
      h.close();
    }
  }
});

test('an expired non-mining first shift is read as unpaid and offers step 1 again', () => {
  const job = STARTER_JOBS.find((row) => row.id === 'starter_wasp');
  const h = bootStarter(job);
  try {
    const step1 = job.steps[0];
    h.mission.deadline_s = h.state.simTime - 1;
    h.owner.update(1 / 60, h.state);
    assert.equal(h.mission.status, 'expired');
    dockAtHelios(h);
    h.owner.ensureBoard(STATION);

    const receipt = firstShiftReceipt(h.state, STATION);
    assert.ok(receipt);
    assert.equal(receipt.outcome, 'expired');
    assert.equal(receipt.sourceOfferId, `starter-${job.id}-1`);
    assert.equal(paidFirstShift(h.state), false);
    const reply = kesslerStarterWorkReply(h.state, STATION, CHOICE);
    assert.ok(reply.text.includes(`${step1.title} is expired. No ticket pay`));
    assert.equal(reply.missionOffer?.params?.starterStep, 1);
    assert.doesNotMatch(reply.text, MINING_WORDS);
    assert.equal(reply.firstShiftMarket, undefined);
  } finally {
    h.close();
  }
});

function receiptOnlyState(job, receipt) {
  return {
    simTime: 20,
    world: { currentSectorId: SECTOR },
    ui: { docked: true, dockedStationId: STATION },
    player: {
      activeShipIndex: 0,
      ownedShips: [{ defId: job.shipId, fittings: [job.requiredModule] }],
      cargo: { items: {} },
    },
    missions: {
      starterJobStep: { [job.id]: 1 },
      active: [],
      receipts: [receipt],
      boards: { [STATION]: { slots: [] } },
    },
  };
}

function starterReceiptShape(job, overrides = {}) {
  return {
    id: 'campaign-or-foreign:completed', missionId: 'campaign-or-foreign',
    title: job.steps[0].title, type: job.steps[0].type, outcome: 'completed',
    rewardCr: job.steps[0].rewardCr, at_s: 20,
    stationId: STATION, destStationId: STATION, destSectorId: SECTOR,
    source: 'starterJob', sourceOfferId: `starter-${job.id}-1`,
    ...overrides,
  };
}

test('47-A settlements never count as a desk wage even when spoofed as starter work', () => {
  const job = STARTER_JOBS.find((row) => row.id === 'starter_pelican');
  for (const receipt of [
    starterReceiptShape(job, { sourceOfferId: 'contract_47a_b0_recovery' }),
    starterReceiptShape(job, { storyTag: 'campaign47a:b0:recovery' }),
  ]) {
    const state = receiptOnlyState(job, receipt);
    assert.equal(paidFirstShift(state), false);
    assert.equal(firstShiftReceipt(state, STATION), null);
    assert.equal(kesslerStarterWorkChoice(state, STATION).label, 'Any local work for my ship?');
  }
});

test('a receipt belonging to another starter hull is foreign to the active hull', () => {
  const hitch = STARTER_JOBS.find((row) => row.id === IRON_JOB);
  const wasp = STARTER_JOBS.find((row) => row.id === 'starter_wasp');
  const state = receiptOnlyState(wasp, starterReceiptShape(hitch));
  assert.equal(firstShiftReceipt(state, STATION), null);
});
