// fh2-content-first-hour-hitch-iron-then-rope: Ticket 1 for the Hitch is cut-then-rope —
// cut 2 iron (420), then rope the claim boulder into the claim hopper (520), then the two
// remaining mining tickets at their unchanged pays (640/840). Driven through the live
// starter-job producer: real Helios board offers, real accept, real mining/tether receipts
// against the real missions system (the lg-starter-jobs harness shape, seed 4242).

import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { SECTORS } from '../src/data/sectors.js';
import {
  starterJobForShip, nextStarterStep, starterJobStepsDone, starterEpisodeOfferReady,
} from '../src/data/starterJobs.js';
import { HITCH_CLAIM_STAGE } from '../src/data/claimableBodies.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { missions } from '../src/systems/missions.js';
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
  const starter = NEW_GAME_STARTERS.find((row) => row.id === 'starter_hitch');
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
  const ropeDelivered = [];
  sim.bus.on('economy:grantCredits', (payload) => {
    if (payload && String(payload.reason || '').startsWith('mission:')) payouts.push(payload.amount);
  });
  sim.bus.on('objective:rope_delivered', (payload) => ropeDelivered.push(payload));
  return { sim, state, player, info, payouts, ropeDelivered, missionsSys: sim.registry.get('missions') };
}

function starterOffer(offers, step) {
  return offers.find((offer) => offer && offer.params
    && offer.params.starterJobId === 'starter_hitch'
    && offer.params.starterStep === step) || null;
}

function stillActive(h, mission) {
  return h.state.missions.active.some((row) => row.id === mission.id);
}

function finishIronStep(h, mission) {
  const ship = h.state.player.ownedShips[0];
  const kept = ship.fittings.slice();
  ship.fittings = kept.filter((id) => id !== 'mod_drill_amp');
  h.sim.bus.emit('mining:yield', {
    commodityId: mission.params.cmdtyId, qty: mission.objectiveTarget, minerId: h.state.playerId,
  });
  assert.equal(stillActive(h, mission), true, 'iron cut without the drill amp does not pay the hitch job');
  ship.fittings = kept;
  h.sim.bus.emit('mining:yield', {
    commodityId: mission.params.cmdtyId, qty: mission.objectiveTarget, minerId: h.state.playerId,
  });
  assert.equal(stillActive(h, mission), false, 'the iron ticket settled with the fit aboard');
}

test('the chain is iron, rope, iron, iron — mining pays frozen at 420/640/840, iron qty 2', () => {
  const job = starterJobForShip('ship_kestrel');
  assert.ok(job && job.id === 'starter_hitch');
  assert.deepEqual(job.steps.map((s) => s.step), [1, 2, 3, 4]);
  assert.deepEqual(
    job.steps.filter((s) => s.type === 'mining_quota').map((s) => s.rewardCr),
    [420, 640, 840],
    'the three mining steps keep their pays',
  );
  for (const step of job.steps.filter((s) => s.type === 'mining_quota')) {
    assert.equal(step.cmdtyId, 'cmdty_ore_iron');
    assert.equal(step.qty, 2, 'iron amount unchanged');
  }
  const rope = job.steps[1];
  assert.equal(rope.type, 'tow_recovery');
  assert.equal(rope.objectiveOp, 'rope_deliver');
  assert.equal(rope.claimBodyId, HITCH_CLAIM_STAGE.claimBodyId);
  assert.equal(rope.rewardCr, 520, 'the rope leg pays at the first-tow rate, once per step');
});

test('the claim stage: heavy boulder, hopper 400 WU from the claim centre toward Helios', () => {
  const stage = HITCH_CLAIM_STAGE;
  assert.equal(stage.sectorId, 'sector_helios_prime');
  assert.equal(stage.claimBodyId, 'helios_boulder_mass');
  assert.equal(stage.massClass, 'heavy');
  const centre = stage.centreLocal;
  const hopper = stage.hopperLocal;
  const station = { x: 1280, z: -420 };
  const dist = Math.hypot(hopper.x - centre.x, hopper.z - centre.z);
  assert.ok(Math.abs(dist - 400) < 1e-6, `hopper stands ${dist} WU out, the brief's 400`);
  const toStation = { x: station.x - centre.x, z: station.z - centre.z };
  const toHopper = { x: hopper.x - centre.x, z: hopper.z - centre.z };
  assert.ok(toHopper.x * toStation.x + toHopper.z * toStation.z > 0, 'hopper lies toward Helios');
  const cross = toHopper.x * toStation.z - toHopper.z * toStation.x;
  assert.ok(Math.abs(cross) < 1e-6, 'hopper lies on the claim-to-Helios line');
});

test('live route: cut iron off the board, then reel the claim boulder into the hopper', () => {
  const h = boot();
  try {
    const ship = h.state.player.ownedShips[0];
    assert.ok(ship.fittings.includes('mod_drill_amp'), 'the hitch wakes with its fit aboard');

    // Step 1: the iron ticket, off the real Helios board.
    const firstOffer = starterOffer(h.missionsSys.ensureBoard(h.info.id).slots, 1);
    assert.ok(firstOffer, 'step 1 is on the Helios board');
    assert.equal(h.missionsSys.acceptMission(firstOffer.id), true);
    const iron = h.state.missions.active.find((row) => row.params && row.params.starterStep === 1);
    assert.ok(iron && iron.type === 'mining_quota');
    finishIronStep(h, iron);
    assert.equal(starterJobStepsDone(h.state, 'starter_hitch'), 1);
    assert.ok(h.payouts.includes(420), 'the iron leg paid 420');

    // Step 2: the rope ticket posts next on the ordinary board.
    const ropeOffer = starterOffer(h.missionsSys.ensureBoard(h.info.id).slots, 2);
    assert.ok(ropeOffer, 'the rope step is on the Helios board after the iron settles');
    assert.equal(ropeOffer.type, 'tow_recovery');
    assert.equal(ropeOffer.reward_cr, 520);
    assert.equal(h.missionsSys.acceptMission(ropeOffer.id), true);
    const rope = h.state.missions.active.find((row) => row.params && row.params.starterStep === 2);
    assert.ok(rope, 'the rope mission is active');
    const core = (rope.targetEntityIds || [])
      .map((id) => h.state.entities.get(id))
      .find((entity) => entity && entity.alive !== false);
    assert.ok(core, 'the claim boulder spawned as the mission body');
    assert.equal(core.data.claimBodyId, 'helios_boulder_mass');
    assert.equal(core.data.physicalRole, 'slag_core');
    assert.equal(core.mass, HITCH_CLAIM_STAGE.massU);
    const centre = sectorLocalToGlobalForSector(HITCH_CLAIM_STAGE.centreLocal, HITCH_CLAIM_STAGE.sectorId);
    assert.ok(
      Math.hypot(core.pos.x - centre.x, core.pos.z - centre.z) < 1,
      'the boulder stands at the claim centre',
    );

    // Latched at the claim, far from the hopper: no delivery.
    h.sim.bus.emit('tether:latched', { targetId: core.id });
    assert.equal(stillActive(h, rope), true, 'latching the boulder at the claim does not deliver it');

    // At the hopper but reeled by someone else: no delivery.
    const hopper = sectorLocalToGlobalForSector(HITCH_CLAIM_STAGE.hopperLocal, HITCH_CLAIM_STAGE.sectorId);
    core.pos.x = hopper.x;
    core.pos.z = hopper.z;
    h.sim.bus.emit('tether:reel', { actorId: core.id + 999999, targetId: core.id });
    assert.equal(stillActive(h, rope), true, "another hand's reel does not deliver the boulder");

    // The player's own reel with the boulder inside the hopper radius settles the ticket.
    h.sim.bus.emit('tether:reel', { actorId: h.state.playerId, targetId: core.id });
    assert.equal(stillActive(h, rope), false, 'the rope ticket settled at the hopper');
    assert.ok(h.payouts.some((amount) => amount >= 520), `the rope leg paid its board rate (settled ${h.payouts})`);
    assert.equal(h.ropeDelivered.length, 1, 'objective:rope_delivered fired once');
    assert.equal(h.ropeDelivered[0].missionId, rope.id);
    assert.equal(h.ropeDelivered[0].claimBodyId, 'helios_boulder_mass');
    assert.equal(h.ropeDelivered[0].via, 'reel');
    assert.equal(starterJobStepsDone(h.state, 'starter_hitch'), 2);

    const next = nextStarterStep(h.state, 'ship_kestrel');
    assert.ok(next && next.step.step === 3 && next.step.type === 'mining_quota' && next.step.rewardCr === 640,
      'the chain continues to the replacement-stock iron ticket');
  } finally { h.sim.dispose(); }
});

test('the landed tow dock settle still brings the rope ticket home', () => {
  const h = boot();
  try {
    h.state.missions.starterJobStep = { starter_hitch: 1 };
    const ropeOffer = starterOffer(h.missionsSys.ensureBoard(h.info.id).slots, 2);
    assert.ok(ropeOffer);
    assert.equal(h.missionsSys.acceptMission(ropeOffer.id), true);
    const rope = h.state.missions.active.find((row) => row.params && row.params.starterStep === 2);
    const core = h.state.entities.get(rope.targetEntityIds[0]);
    let station = [...h.state.entities.values()].find((entity) => (
      entity && entity.type === 'station' && entity.data && entity.data.stationId === rope.destStationId
    ));
    if (!station) {
      station = h.sim.spawn({
        type: 'station', pos: { x: 80, z: 40 }, radius: 40,
        data: { stationId: rope.destStationId, dockRadius: 120 },
      });
    }
    core.pos.x = station.pos.x;
    core.pos.z = station.pos.z;
    h.sim.bus.emit('dock:docked', { stationId: rope.destStationId });
    assert.equal(stillActive(h, rope), true, 'a loose boulder at the berth does not pay');
    h.sim.bus.emit('tether:latched', { targetId: core.id });
    h.sim.bus.emit('dock:docked', { stationId: rope.destStationId });
    assert.equal(stillActive(h, rope), false, 'latched at the berth, the tow settles as every tow_recovery does');
    assert.ok(h.payouts.some((amount) => amount >= 520), `the rope leg paid its board rate (settled ${h.payouts})`);
    assert.equal(h.ropeDelivered.length, 1);
    assert.equal(h.ropeDelivered[0].via, 'dock');
  } finally { h.sim.dispose(); }
});

test('previous-shape saves load and keep progressing; the landed episode gate is unchanged', () => {
  const stateWithBag = (bag) => ({
    player: { ownedShips: [{ defId: 'ship_kestrel', fittings: [] }], activeShipIndex: 0 },
    missions: {
      starterJobStep: bag == null ? {} : { starter_hitch: bag },
      episodes: {},
      active: [],
    },
  });
  // Pre-rope saves carry bag 0..3 over the old three-ticket chain. Every shape loads: fresh and
  // step-1 saves take the new rope leg next; bag 2/3 saves repeat one mining ticket (the honest
  // cost of inserting a step) and never strand.
  const expectedNext = [1, 2, 3, 4, null];
  for (let bag = 0; bag <= 4; bag++) {
    const state = stateWithBag(bag);
    assert.equal(starterJobStepsDone(state, 'starter_hitch'), bag);
    const next = nextStarterStep(state, 'ship_kestrel');
    assert.equal(next ? next.step.step : null, expectedNext[bag], `bag ${bag} loads and progresses`);
  }
  assert.equal(starterJobStepsDone(stateWithBag(undefined), 'starter_hitch'), 0, 'a missing bag reads as fresh');
  assert.equal(
    starterEpisodeOfferReady(stateWithBag(1)), true,
    'episode one still posts on step 1 settled (landed gate, unchanged)',
  );
  assert.equal(starterEpisodeOfferReady(stateWithBag(0)), false);
});
