// starter_mule step 2 is an escort home to Helios (800cr), not a ram writ: no pay for
// docking before the escortee arrives, full pay with the raider alive, half at half hull.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { SECTORS } from '../src/data/sectors.js';
import { missions } from '../src/systems/missions.js';
import { authoritativeAssignmentTargetId } from '../src/ai/doctrine.js';
import { fittingsFromDefaultModules } from '../src/systems/ships.js';

const SEED = 4242;

function helios() {
  for (const sector of SECTORS) {
    const station = (sector.stations || []).find((row) => row.id === 'station_helios');
    if (station) return { ...station, sectorId: sector.id };
  }
  return null;
}

function boot() {
  const starter = NEW_GAME_STARTERS.find((row) => row.id === 'starter_mule');
  assert.ok(starter, 'the Mule starter exists');
  const sim = createSimulation({ seed: SEED, systems: [missions], updateOrder: [] });
  const { state } = sim;
  state.mode = 'flight';
  state.player.credits = 5000;
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, hull: 200, hullMax: 200, radius: 8 });
  state.playerId = player.id;
  state.player.activeShipIndex = 0;
  state.player.ownedShips = [{
    defId: starter.shipId,
    fittings: fittingsFromDefaultModules(starter.shipId, starter.fittedModules),
  }];
  const info = helios();
  assert.ok(info, 'Helios exists');
  state.world.currentSectorId = info.sectorId;
  state.missions.starterJobStep = { starter_mule: 1 };
  const station = sim.spawn({ type: 'station', pos: { x: 0, z: 0 }, radius: 40, data: { stationId: info.id, dockRadius: 120 } });
  const payouts = [];
  sim.bus.on('economy:grantCredits', (payload) => {
    if (payload && String(payload.reason || '').startsWith('mission:')) payouts.push(payload.amount);
  });
  return { sim, state, player, info, station, payouts, missionsSys: sim.registry.get('missions') };
}

function acceptMuleEscort(h) {
  const board = h.missionsSys.ensureBoard(h.info.id);
  const offer = board.slots.find((row) => row?.params?.starterJobId === 'starter_mule' && row?.params?.starterStep === 2);
  assert.ok(offer, 'starter_mule step 2 is on the Helios board');
  assert.equal(offer.reward_cr, 800);
  assert.equal(h.missionsSys.acceptMission(offer.id), true);
  const mission = h.state.missions.active.find((row) => row.params?.starterJobId === 'starter_mule' && row.params?.starterStep === 2);
  assert.ok(mission, 'step 2 is active');
  assert.equal(mission.type, 'escort', 'step 2 is an escort, not a bounty hunt');
  assert.equal(mission.reward_cr, 800);
  const targets = (mission.targetEntityIds || []).map((id) => h.state.entities.get(id)).filter(Boolean);
  assert.equal(targets.length, 1, 'one escortee spawned');
  const lead = targets[0];
  assert.ok(lead.data?.escortee, 'the spawned hull is the escortee');
  assert.equal(lead.data.cargoManifest.lines[0].commodityId, 'cmdty_crystal_silica');
  assert.ok(lead.data.cargoManifest.totalQty > 0);
  assert.equal(mission.targetEntityIds.length, 1);
  assert.equal(h.missionsSys._missionWaypoint(mission).targetEntityId, lead.id);
  if (mission._escorteeId != null) assert.equal(lead.id, mission._escorteeId);
  const raiders = [...h.state.entities.values()].filter((e) => e.data?.escortAmbushOf === String(mission.id));
  assert.ok(raiders.length >= 1, 'a hostile raider intercepts the escort');
  assert.ok(raiders.every((e) => e.team === 1), 'the raider is hostile');
  assert.equal(raiders.length, 1);
  const raider = raiders[0];
  h.missionsSys._steerEscortee(mission, h.state, 1 / 60);
  assert.equal(lead.data.intent.moveZ, 0, 'freight waits for its escort before the crossing');
  assert.ok(raider.pos.x < lead.pos.x && raider.pos.z < lead.pos.z, 'cutter is ahead to port');
  h.player.pos = { x: lead.pos.x - 44, z: lead.pos.z - 12 };
  h.missionsSys._steerEscortee(mission, h.state, 1 / 60);
  assert.equal(authoritativeAssignmentTargetId(raider.data.ai.activity), lead.id);
  assert.ok(lead.data.intent.moveZ > 0);
  return { mission, lead, raiders };
}

function arriveAndDock(h, mission, lead) {
  lead.pos = { x: h.station.pos.x, z: h.station.pos.z };
  h.missionsSys._steerEscortee(mission, h.state, 1 / 60);
  assert.equal(mission._escorteeArrived, true, 'steering gates arrival in the dock ring');
  h.sim.bus.emit('dock:docked', { stationId: h.info.id });
}

const stillActive = (h, mission) => h.state.missions.active.some((row) => row.id === mission.id);

test('mule step 2 escorts one hull home: no early pay, 800 once, raider alive', () => {
  const h = boot();
  try {
    const { mission, lead, raiders } = acceptMuleEscort(h);
    h.sim.bus.emit('dock:docked', { stationId: h.info.id });
    assert.deepEqual(h.payouts, [], 'docking before the escortee arrives pays nothing');
    assert.equal(stillActive(h, mission), true);
    arriveAndDock(h, mission, lead);
    assert.ok(raiders.every((e) => e.alive !== false), 'no kill required — the raider still flies');
    assert.deepEqual(h.payouts, [800]);
    assert.equal(stillActive(h, mission), false, 'the escort settled');
    assert.equal(h.state.missions.starterJobStep.starter_mule, 2, 'the starter step advances');
    h.sim.bus.emit('dock:docked', { stationId: h.info.id });
    assert.deepEqual(h.payouts, [800], 'a second docking pays nothing more');
  } finally { h.sim.dispose(); }
});

test('mule step 2 brought home at half hull settles for 400', () => {
  const h = boot();
  try {
    const { mission, lead } = acceptMuleEscort(h);
    assert.ok(lead.hullMax > 0, 'the lead carries a real hull');
    lead.hull = lead.hullMax * 0.5;
    arriveAndDock(h, mission, lead);
    assert.deepEqual(h.payouts, [400], 'half hull costs half the fee');
    assert.equal(stillActive(h, mission), false);
    assert.equal(h.state.missions.starterJobStep.starter_mule, 2, 'the starter step advances');
  } finally { h.sim.dispose(); }
});
