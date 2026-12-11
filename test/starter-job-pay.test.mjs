// fh2-content-first-hour-hull-first-chains: each starter hull's identity job pays best, and
// the Pelican and Mule have a designed first hour. Pays per step: Hitch mining 420/640/1000
// (third mining ticket lifted 840 -> 1000), Pelican tow 520/760/960 (kept), Mule ram
// 560/800/1000 (raised from 500/740/940). Pelican step 2 carries the hazard-lane param;
// Mule step 1 carries ramCount 3. Driven through the live Helios board producer (real
// missions system, real starter offers), seed 4242 — the lg-starter-jobs harness shape.

import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { SECTORS } from '../src/data/sectors.js';
import { starterJobForShip } from '../src/data/starterJobs.js';
import { missions } from '../src/systems/missions.js';
import { fittingsFromDefaultModules } from '../src/systems/ships.js';

const SEED = 4242;

// The board pays these rows, step by step, in chain order.
const EXPECTED_BOARD_PAYS = {
  starter_hitch: [420, 520, 640, 1000],
  starter_pelican: [520, 760, 960],
  starter_mule: [560, 800, 1000],
  starter_wasp: [480, 720, 920],
};

function helios() {
  for (const sector of SECTORS) {
    const station = (sector.stations || []).find((row) => row.id === 'station_helios');
    if (station) return { ...station, sectorId: sector.id };
  }
  return null;
}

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
  return { sim, state, player, info, missionsSys: sim.registry.get('missions') };
}

function starterOffer(offers, jobId, step) {
  return offers.find((offer) => offer && offer.params
    && offer.params.starterJobId === jobId
    && offer.params.starterStep === step) || null;
}

test('live Helios board pays each starter chain at its hull-first-chains rate', () => {
  const info = helios();
  assert.ok(info, 'Helios exists');
  // The Pelican is no longer a new-game starter row, but its chain still posts for a
  // Pelican hull, so drive it by shipId alongside the three starter rows.
  const starters = [...NEW_GAME_STARTERS,
    { id: 'starter_pelican', shipId: 'ship_pelican', fittedModules: ['mod_winch_hd'] }];
  for (const starter of starters) {
    const job = starterJobForShip(starter.shipId);
    assert.ok(job, starter.id);
    const expected = EXPECTED_BOARD_PAYS[job.id];
    assert.ok(expected, `${job.id} has an expected pay row`);
    assert.deepEqual(job.steps.map((step) => step.rewardCr), expected,
      `${job.id} step rows carry the board pays`);
    const h = boot(starter);
    try {
      job.steps.forEach((step, index) => {
        h.state.missions.starterJobStep = { [job.id]: index };
        const board = h.missionsSys.ensureBoard(info.id);
        const offer = starterOffer(board.slots, job.id, step.step);
        assert.ok(offer, `${starter.id} step ${step.step} is on the Helios board`);
        assert.equal(offer.reward_cr, expected[index],
          `${starter.id} step ${step.step} posts at ${expected[index]} cr`);
      });
    } finally { h.sim.dispose(); }
  }
});

test('identity-job pay per step is not lowest: Mule ram >= Pelican tow at every step, mining completes at the top', () => {
  const mining = starterJobForShip('ship_kestrel').steps
    .filter((step) => step.type === 'mining_quota').map((step) => step.rewardCr);
  const tow = starterJobForShip('ship_pelican').steps.map((step) => step.rewardCr);
  const muleRam = starterJobForShip('ship_mule').steps.map((step) => step.rewardCr);
  const waspRam = starterJobForShip('ship_wasp').steps.map((step) => step.rewardCr);
  assert.deepEqual(mining, [420, 640, 1000], 'Hitch mining tickets 420/640/1000');
  // The raised Mule ram chain is paid at or above the Pelican tow chain at each step —
  // the ram identity job is no longer the lowest-paid of the two at any step.
  tow.forEach((pay, index) => {
    assert.ok(muleRam[index] >= pay,
      `step ${index + 1}: Mule ram ${muleRam[index]} is not below Pelican tow ${pay}`);
  });
  // Mining's completing (third) ticket ties the top final-step pay instead of sitting
  // lowest (it paid 840, below every other chain's final step, before this change).
  const finalPays = [tow.at(-1), muleRam.at(-1), waspRam.at(-1)];
  for (const pay of finalPays) {
    assert.ok(mining.at(-1) >= pay,
      `mining third ticket ${mining.at(-1)} is not below a final-step pay of ${pay}`);
  }
});

test('Pelican step 2 carries the hazard-lane twist and Mule step 1 requires 3 rams', () => {
  const pelican = starterJobForShip('ship_pelican');
  const pelicanStep2 = pelican.steps.find((step) => step.step === 2);
  assert.equal(pelicanStep2.hazardLane, true,
    'Pelican step 2 buoy drifts inside a hazard lane');
  for (const step of pelican.steps) {
    if (step.step !== 2) assert.equal(step.hazardLane, undefined,
      `Pelican step ${step.step} carries no hazard lane`);
  }
  const mule = starterJobForShip('ship_mule');
  const muleStep1 = mule.steps.find((step) => step.step === 1);
  assert.equal(muleStep1.ramCount, 3, 'Mule step 1 requires 3 rams');
  for (const step of mule.steps) {
    if (step.step !== 1) assert.equal(step.ramCount, undefined,
      `Mule step ${step.step} carries no ram count`);
  }
});
