// Row 280 LG-STARTER-JOBS. Seed 4242. Each starter's two-step chain is on the
// Helios board, pays out through the ordinary mission handlers, and is refused
// when another starter's fit tries to take it.

import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { starterJobForShip, starterRamHail } from '../src/data/starterJobs.js';
import { buildKillPresentationReceipt } from '../src/systems/combat.js';
import {
  buildCollisionPresentationProvenance,
  playerRamPlateImpact,
} from '../src/systems/collisionConsequences.js';
import { missions } from '../src/systems/missions.js';
import { missionNavReason, MISSION_MUTATIONS } from '../src/systems/missionShared.js';
import { fittingsFromDefaultModules, getDerivedStats } from '../src/systems/ships.js';
import { missionCommandBrief, objectiveText } from '../src/ui/screens/missionLog.js';
import { resolveWaypointPresentationPosition } from '../src/ui/navigationWaypoint.js';
import { SEED, helios } from './helpers/adventureMarks.mjs';

function boot(starter) {
  const sim = createSimulation({ seed: SEED, systems: [missions], updateOrder: [] });
  const { state } = sim;
  state.mode = 'flight';
  state.player.credits = 5000;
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

function starterOffer(offers, jobId, step) {
  return offers.find((offer) => offer && offer.params
    && offer.params.starterJobId === jobId
    && offer.params.starterStep === step) || null;
}

function stillActive(h, mission) {
  return h.state.missions.active.some((row) => row.id === mission.id);
}

test('Pelican recovery waypoint names and follows the original buoy before delivery', () => {
  const h = boot({ id: 'starter_pelican', shipId: 'ship_pelican', fittedModules: ['mod_winch_hd'] });
  try {
    const offer = starterOffer(h.missionsSys.ensureBoard(h.info.id).slots, 'starter_pelican', 1);
    assert.ok(offer);
    assert.equal(h.missionsSys.acceptMission(offer.id), true);
    const mission = h.state.missions.active.find((row) => row.params?.starterJobId === 'starter_pelican');
    const buoy = h.state.entities.get(mission.targetEntityIds[0]);
    assert.ok(buoy?.pos);
    const waypoint = h.missionsSys._missionWaypoint(mission);
    assert.equal(waypoint.targetEntityId, buoy.id);
    assert.equal(waypoint.stationId, null, 'the HUD must not replace the physical target with the delivery station');
    assert.equal(waypoint.label, '44-C loose lane buoy');
    assert.deepEqual(resolveWaypointPresentationPosition(h.state, waypoint), { x: buoy.pos.x, z: buoy.pos.z });
    buoy.alive = false;
    const destination = h.missionsSys._missionWaypoint(mission);
    // Superseded by 549e828611 (starterBuoyRouteFocus): a lost buoy keeps its
    // tracked label with stationId null until the original is held again;
    // station_helios appears only on the held delivery leg (see
    // test/starter-buoy-route.test.mjs).
    assert.equal(destination.stationId, null, 'a lost buoy does not fall back to the delivery station');
    assert.equal(destination.label, '44-C loose lane buoy');
    assert.match(destination.reason, /Lost sight of 44-C loose lane buoy\. Keep tracking it\./);
  } finally { h.sim.dispose(); }
});

function homeStation(h, mission) {
  return [...h.state.entities.values()].find((entity) => (
    entity && entity.type === 'station' && entity.data && entity.data.stationId === mission.destStationId
  )) || h.sim.spawn({
    type: 'station', pos: { x: 80, z: 40 }, radius: 40,
    data: { stationId: mission.destStationId, dockRadius: 120 },
  });
}

function finish(h, mission) {
  if (mission.type === 'mining_quota') {
    const ship = h.state.player.ownedShips[0];
    const kept = ship.fittings.slice();
    ship.fittings = kept.filter((id) => id !== 'mod_mining_laser_s');
    h.sim.bus.emit('mining:yield', {
      commodityId: mission.params.cmdtyId,
      qty: mission.objectiveTarget,
      minerId: h.state.playerId,
    });
    assert.equal(stillActive(h, mission), true, 'iron cut without the mining laser does not pay the hitch job');
    ship.fittings = kept;
    h.sim.bus.emit('mining:yield', {
      commodityId: mission.params.cmdtyId,
      qty: mission.objectiveTarget,
      minerId: h.state.playerId,
    });
    return;
  }
  if (mission.type === 'tow_recovery') {
    const pelican = mission.params.starterJobId === 'starter_pelican';
    const object = pelican ? /buoy/i : /boulder/i;
    const order = objectiveText(mission);
    assert.ok(order.length <= 56);
    assert.equal(order, missionNavReason(mission));
    assert.match(order, pelican ? /winch.*buoy.*Helios.*attached/i : /boulder.*hopper/i);
    assert.match(h.missionsSys._missionWaypoint(mission).reason, object);
    assert.match(MISSION_MUTATIONS.core_lost.brief('Helios', mission), object);
    assert.match(MISSION_MUTATIONS.core_lost.toast('Recovery', mission), object);
    if (pelican) {
      const legacy = { ...mission, params: { ...mission.params, starterWorkdayVersion: undefined } };
      assert.doesNotMatch(objectiveText(legacy), /buoy/i);
      assert.doesNotMatch(missionNavReason(legacy), /buoy/i);
    }
    const notices = [];
    const off = h.sim.bus.on('toast', row => notices.push(row.text));
    const core = (mission.targetEntityIds || [])
      .map((id) => h.state.entities.get(id))
      .find((entity) => entity && entity.alive !== false);
    assert.ok(core, 'the tow body spawned');
    const station = homeStation(h, mission);
    core.pos.x = station.pos.x;
    core.pos.z = station.pos.z;
    h.sim.bus.emit('dock:docked', { stationId: mission.destStationId });
    off();
    assert.ok(notices.some(text => object.test(text)), JSON.stringify(notices));
    assert.ok(!notices.some(text => /slag core/i.test(text)));
    assert.equal(stillActive(h, mission), true, 'a loose core at the berth does not pay the winch job');
    h.sim.bus.emit('tether:latched', { targetId: core.id });
    h.sim.bus.emit('dock:docked', { stationId: mission.destStationId });
    return;
  }
  if (mission.type === 'rescue_under_fire') {
    const order = objectiveText(mission);
    assert.ok(order.length <= 56);
    assert.match(order, /[Tt]ow.*pod.*Helios.*or.*both raiders.*reel/);
    assert.equal(h.missionsSys._missionWaypoint(mission).reason, order);
    const pod = mission.targetEntityIds.map((id) => h.state.entities.get(id))
      .find((entity) => entity?.data?.physicalRole === 'life_pod');
    assert.ok(pod, 'a pod is out there');
    h.sim.bus.emit('dock:docked', { stationId: mission.destStationId });
    assert.equal(stillActive(h, mission), true, 'coming home without a pod does not pay');
    h.sim.bus.emit('tether:latched', { targetId: pod.id });
    const prevTether = h.state.player.tether;
    h.state.player.tether = { active: true, targetId: pod.id };
    const home = h.missionsSys._missionWaypoint(mission);
    assert.equal(home.stationId, mission.destStationId);
    assert.match(home.reason, /Dock.*pod.*both raiders.*reel/);
    assert.ok(home.reason.length <= 56);
    h.state.player.tether = prevTether;
    h.sim.bus.emit('dock:docked', { stationId: mission.destStationId });
    assert.equal(stillActive(h, mission), true, 'a pod still out at the hulk does not pay');
    const station = homeStation(h, mission);
    pod.pos.x = station.pos.x;
    pod.pos.z = station.pos.z;
    h.sim.bus.emit('dock:docked', { stationId: mission.destStationId });
    return;
  }
  if (mission.type === 'escort') {
    const hauler = h.state.entities.get(mission._escorteeId);
    assert.ok(hauler, 'the hauler is out there');
    h.sim.bus.emit('dock:docked', { stationId: mission.destStationId });
    assert.equal(stillActive(h, mission), true, 'docking ahead of the hauler does not pay');
    const station = homeStation(h, mission);
    // Meet it, then let it reach the berth: the escort code itself marks the arrival.
    h.player.pos.x = hauler.pos.x;
    h.player.pos.z = hauler.pos.z;
    h.missionsSys._steerEscortee(mission, h.state, 1 / 60);
    assert.equal(mission.params.glassUnderway, true, 'the hauler leaves once you join it');
    hauler.pos.x = station.pos.x;
    hauler.pos.z = station.pos.z;
    h.missionsSys._steerEscortee(mission, h.state, 1 / 60);
    h.sim.bus.emit('dock:docked', { stationId: mission.destStationId });
    return;
  }
  const targetId = mission.targetEntityIds && mission.targetEntityIds[0];
  assert.ok(targetId, 'the mark spawned');
  if (mission.type === 'demolition') {
    const tower = mission.targetEntityIds.find((id) => h.state.entities.get(id)?.data?.physicalRole === 'demolition_tower');
    h.sim.bus.emit('entity:killed', { id: tower, killerId: h.state.playerId });
    return;
  }
  h.sim.bus.emit('entity:killed', { id: targetId, killerId: h.state.playerId });
  if (mission.params.starterEncounter === 'blind_pass') return; // Joss pays for guns or the bow
  assert.equal(stillActive(h, mission), true, 'a gun kill does not pay the ram job');
  for (const id of [...mission.targetEntityIds]) {
    h.sim.bus.emit('entity:killed', { id, killerId: h.state.playerId, weaponId: 'mod_ram_plate' });
  }
}

test('seed 4242 each starter flies its chain to payout and the other fits are refused', () => {
  const info = helios();
  assert.ok(info, 'Helios exists');
  for (const starter of NEW_GAME_STARTERS) {
    const job = starterJobForShip(starter.shipId);
    assert.ok(job, starter.id);
    const h = boot(starter);
    const fittings = h.state.player.ownedShips[0].fittings;
    assert.ok(fittings.includes(job.requiredModule), `${starter.id} woke up with ${job.requiredModule}`);
    let paid = 0;
    for (const step of job.steps) {
      const board = h.missionsSys.ensureBoard(info.id);
      assert.ok(board && Array.isArray(board.slots), 'Helios keeps an ordinary board');
      const offer = starterOffer(board.slots, job.id, step.step);
      assert.ok(offer, `${starter.id} step ${step.step} is on the Helios board`);
      assert.equal(offer.reward_cr, step.rewardCr);
      assert.equal(h.missionsSys.acceptMission(offer.id), true, `${starter.id} accepts step ${step.step}`);
      const mission = h.state.missions.active.find((row) => row.params && row.params.starterStep === step.step);
      assert.ok(mission, 'the step is active');
      if (starter.id === 'starter_wasp' && !step.encounter) assertWaspWrit(h, mission, step);
      finish(h, mission);
      assert.equal(h.state.missions.active.some((row) => row.id === mission.id), false, `${starter.id} step ${step.step} settled`);
      paid += step.rewardCr;
    }
    assert.equal(h.payouts.length, job.steps.length, `${starter.id} paid once per step`);
    job.steps.forEach((step, index) => {
      assert.ok(h.payouts[index] >= step.rewardCr, `${starter.id} step ${step.step} paid ${h.payouts[index]}`);
    });
    h.sim.dispose();
  }

  const hitch = NEW_GAME_STARTERS.find((starter) => starter.id === 'starter_hitch');
  const wasp = NEW_GAME_STARTERS.find((starter) => starter.id === 'starter_wasp');
  const saved = boot(hitch);
  const firstBoard = saved.missionsSys.ensureBoard(info.id);
  const first = starterOffer(firstBoard.slots, 'starter_hitch', 1);
  assert.equal(saved.missionsSys.acceptMission(first.id), true);
  const firstMission = saved.state.missions.active.find((row) => row.params && row.params.starterStep === 1);
  finish(saved, firstMission);
  const packed = saved.missionsSys.serialize();
  assert.equal(packed.starterJobStep.starter_hitch, 1);
  delete saved.state.missions.starterJobStep;
  saved.missionsSys.deserialize(packed);
  assert.equal(saved.state.missions.starterJobStep.starter_hitch, 1);
  const secondBoard = saved.missionsSys.ensureBoard(info.id);
  assert.ok(starterOffer(secondBoard.slots, 'starter_hitch', 2), 'step 2 is on the cached Helios board after reload');
  saved.sim.dispose();

  const hitchRun = boot(hitch);
  const waspBoard = boot(wasp).missionsSys.ensureBoard(info.id);
  const waspOffers = waspBoard.slots;
  const waspJob = starterOffer(waspOffers, 'starter_wasp', 1);
  assert.ok(waspJob, 'the wasp chain is on a wasp board');
  hitchRun.state.missions.boards[info.id] = { refreshEpoch: 0, slots: [waspJob] };
  assert.equal(hitchRun.missionsSys.acceptMission(waspJob.id), false, 'the hitch cannot take the ram job');
  hitchRun.sim.dispose();
});

function assertWaspWrit(h, mission, step) {
  const who = step.runnerName;
  assert.equal(mission.title, step.title);
  assert.equal(mission.params.markName, who);
  assert.equal(mission.brief, `${who} is running the Helios gate. Ram them. I don’t pay for bullet holes.`);
  const objective = objectiveText(mission);
  assert.equal(objective, `Ram ${who} — guns do not count`);
  const mark = h.state.entities.get(mission.targetEntityIds[0]);
  assert.ok(mark && mark.data, 'the named runner spawned');
  assert.equal(mark.data.name, who);
  assert.equal(mark.data.scanLabel, `${who.toUpperCase()} — RUNNER`);
  const waypoint = h.missionsSys._missionWaypoint(mission);
  assert.equal(waypoint.reason, objective);
  assert.equal(waypoint.targetEntityId, mark.id);
  const command = missionCommandBrief(mission, h.state);
  assert.equal(command.what, objective);
  assert.equal(command.how, `${objective}.`);
  assert.match(command.why, /Ram them.*bullet holes/);
  mark.pos.x = h.player.pos.x;
  mark.pos.z = h.player.pos.z;
  const hails = [];
  h.sim.bus.on('comms:popup', (payload) => hails.push(payload));
  h.missionsSys._maybeMarkHail(mission, h.state);
  h.missionsSys._maybeMarkHail(mission, h.state);
  assert.equal(hails.length, 1, 'the runner hails once');
  assert.equal(hails[0].sender, who);
  assert.equal(hails[0].text, starterRamHail(mission.params));
  assert.match(
    h.missionsSys._missionSuccessDebriefText(mission),
    new RegExp(`The plate closed ${who.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`),
  );
}

test('seed 4242 a live ram receipt closes the wasp writ and a gun or a flail does not', () => {
  const wasp = NEW_GAME_STARTERS.find((starter) => starter.id === 'starter_wasp');
  const h = boot(wasp);
  const fittings = h.state.player.ownedShips[0].fittings;
  const derived = getDerivedStats(wasp.shipId, fittings);
  assert.ok(derived.ramDamageDealtMult > 1, 'the fitted plate is the live ram');
  h.player.data = h.player.data || {};
  h.player.data.derived = derived;
  const board = h.missionsSys.ensureBoard(h.info.id);
  const offer = starterOffer(board.slots, 'starter_wasp', 1);
  assert.equal(h.missionsSys.acceptMission(offer.id), true);
  const mission = h.state.missions.active.find((row) => row.params && row.params.starterStep === 1);
  const targetId = mission.targetEntityIds[0];
  const mark = h.state.entities.get(targetId);
  assert.equal(mark.data.name, 'Nim Gatecut');

  const gun = buildKillPresentationReceipt(h.state, mark, h.state.playerId, {
    origin: { kind: 'weapon', id: 'wpn_autocannon', weaponId: 'wpn_autocannon' },
    packet: { source: { kind: 'weapon', weaponId: 'wpn_autocannon' } },
  });
  h.sim.bus.emit('entity:killed', {
    id: targetId,
    killerId: h.state.playerId,
    type: mark.type,
    pos: { x: mark.pos.x, z: mark.pos.z },
    presentation: gun,
  });
  assert.equal(stillActive(h, mission), true, 'a gun receipt does not close the writ');

  h.sim.bus.emit('entity:killed', {
    id: targetId,
    killerId: h.state.playerId,
    type: mark.type,
    pos: { x: mark.pos.x, z: mark.pos.z },
    presentation: {
      version: 1,
      cause: 'ship_collision',
      impactLink: { actorId: h.state.playerId, tag: 'tow_flail', appliedTick: 1, holdUntilTick: null },
    },
  });
  assert.equal(stillActive(h, mission), true, 'a tow flail does not close the writ');

  const tick = 12;
  h.player.vel = h.player.vel || { x: 0, z: 0 };
  mark.vel = mark.vel || { x: 0, z: 0 };
  h.player.vel.x = 40;
  h.player.vel.z = 0;
  const impact = playerRamPlateImpact(
    h.player,
    h.state.playerId,
    tick,
    { actorId: h.state.playerId, tag: 'direct_contact', appliedTick: tick },
    h.state,
  );
  assert.ok(impact, 'the plate claims the contact');
  assert.equal(impact.provenance.weaponId, 'mod_ram_plate');
  assert.equal(impact.provenance.tag, 'ram_plate');
  const collisionPresentation = buildCollisionPresentationProvenance(mark, h.player, {
    pos: { x: mark.pos.x, z: mark.pos.z },
    normal: { x: 1, z: 0 },
    surface: 'craft',
    deltaV: 40,
    exchangedMomentum: 800,
    impactDamage: 50,
    provenance: impact.provenance,
  });
  const presentation = buildKillPresentationReceipt(h.state, mark, h.state.playerId, {
    origin: { kind: 'collision', id: 'craft', weaponId: impact.provenance.weaponId },
    packet: {
      source: {
        kind: 'collision_craft',
        weaponId: impact.provenance.weaponId,
        impulseProvenance: impact.provenance,
        collisionPresentation,
      },
    },
  });
  assert.equal(presentation.impactLink && presentation.impactLink.tag, 'ram_plate');
  assert.equal(presentation.weaponId, undefined, 'the live kill drops weaponId and keeps the tag');
  h.sim.bus.emit('entity:killed', {
    id: targetId,
    killerId: h.state.playerId,
    type: mark.type,
    pos: { x: mark.pos.x, z: mark.pos.z },
    presentation,
  });
  assert.equal(stillActive(h, mission), false, 'the live plate receipt closes the writ');
  assert.ok(h.payouts[0] >= 480, 'the board paid the ram');
  h.sim.dispose();
});
