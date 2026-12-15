// fh2-content-first-hour-hitch-iron-then-rope: Ticket 1 for the Hitch is cut-then-rope —
// cut 2 iron (420), then rope the claim boulder into the claim hopper (520), then the two
// remaining mining tickets at pays (640/1000; the third mining ticket was lifted 840 -> 1000
// by fh2-content-first-hour-hull-first-chains so mining's completing step is not lowest). Driven through the live
// starter-job producer: real Helios board offers, real accept, real mining/tether receipts
// against the real missions system (the lg-starter-jobs harness shape, seed 4242).

import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { observeBridgeTraffic, projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import { ASTEROIDS } from '../src/data/mining.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { SECTORS } from '../src/data/sectors.js';
import {
  starterJobForShip, nextStarterStep, starterJobStepsDone, starterEpisodeOfferReady,
} from '../src/data/starterJobs.js';
import { HITCH_CLAIM_STAGE } from '../src/data/claimableBodies.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { missions } from '../src/systems/missions.js';
import { cargo, addCargo, removeCargo, unitsPerSlotFor } from '../src/systems/cargo.js';
import { mining } from '../src/systems/mining.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/ships.js';
import { starterWorkSite } from '../src/missions/starterWorkday.js';

const SEED = 4242;

function helios() {
  for (const sector of SECTORS) {
    const station = (sector.stations || []).find((row) => row.id === 'station_helios');
    if (station) return { ...station, sectorId: sector.id };
  }
  return null;
}

function boot({ mine = false } = {}) {
  const starter = NEW_GAME_STARTERS.find((row) => row.id === 'starter_hitch');
  const sim = createSimulation({ seed: SEED, systems: mine ? [cargo, mining, missions] : [missions], updateOrder: [] });
  const { state } = sim;
  state.mode = 'flight';
  state.player.credits = 5000;
  const fittings = fittingsFromDefaultModules(starter.shipId, starter.fittedModules);
  const player = sim.spawn(mine ? makeShipEntitySpec(starter.shipId, { fittings, isPlayer: true }) : {
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, hull: 200, hullMax: 200, radius: 8,
  });
  state.playerId = player.id;
  state.player.activeShipIndex = 0;
  state.player.ownedShips = [{
    defId: starter.shipId,
    fittings,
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

function acceptRopeStep(h) {
  h.state.missions.starterJobStep = { starter_hitch: 1 };
  const offer = starterOffer(h.missionsSys.ensureBoard(h.info.id).slots, 2);
  assert.ok(offer, 'the rope step is on the board');
  assert.equal(h.missionsSys.acceptMission(offer.id), true);
  const rope = h.state.missions.active.find((row) => row.params && row.params.starterStep === 2);
  assert.ok(rope, 'the rope mission is active');
  const core = h.state.entities.get(rope.targetEntityIds[0]);
  assert.ok(core, 'the claim boulder spawned');
  const hopper = sectorLocalToGlobalForSector(HITCH_CLAIM_STAGE.hopperLocal, HITCH_CLAIM_STAGE.sectorId);
  return { rope, core, hopper };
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

test('the chain is iron, rope, iron, iron — mining pays 420/640/1000, iron qty 2', () => {
  const job = starterJobForShip('ship_kestrel');
  assert.ok(job && job.id === 'starter_hitch');
  assert.deepEqual(job.steps.map((s) => s.step), [1, 2, 3, 4]);
  assert.deepEqual(
    job.steps.filter((s) => s.type === 'mining_quota').map((s) => s.rewardCr),
    [420, 640, 1000],
    'the three mining steps pay 420/640/1000 (third lifted by hull-first-chains)',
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

test('Hitch and the worker receipt credit only the iron that actually entered the hold', () => {
  const h = boot({ mine: true });
  const { state, sim, player, missionsSys } = h;
  const receipts = [], overflow = [];
  sim.bus.on('loot:overflowConverted', p => overflow.push(p.units));
  const detach = observeBridgeTraffic(sim.bus, {
    source: 'worker', state, incarnation: 1, suppressedTypes: new Map(),
  }, ({ type, payload }) => {
    if (type === 'pickup:collected') receipts.push(projectBridgeEvent(type, payload).flat);
  });
  try {
    const offer = starterOffer(missionsSys.ensureBoard(h.info.id).slots, 1);
    assert.equal(missionsSys.acceptMission(offer.id), true);
    const job = state.missions.active.find(m => m.id === state.ui.trackedMissionId);
    assert.equal(job.params.starterJobId, 'starter_hitch');
    const ore = job.params.cmdtyId;
    state.player.cargo.slotCount = 1;
    const previous = unitsPerSlotFor(state, ore) - 1;
    assert.equal(addCargo(state, ore, previous), previous);
    const cutter = sim.registry.get('mining');
    // A tier-zero metallic face can roll only iron. Use the starter laser's real
    // loose-chip path so its ticket is minted at extraction, before collection.
    const def = ASTEROIDS.find(row => row.id === 'ast_metallic');
    const rock = sim.spawn({ type: 'asteroid', pos: { x: 60, z: 0 }, radius: 8,
      data: { typeId: def.id, tierCap: 0, oreHP: 320 } });
    cutter._releaseOre(rock, def, 2, player);
    const chip = state.entityList.find(e => e.type === 'pickup' && e.data?.cutTicket === job.id);
    assert.equal(chip.data.amount, 2);
    assert.equal(job.objectiveProgress, 0, 'loose ore and old stock do not count');
    cutter._collectPickupViaEvent(chip, player);
    assert.deepEqual(overflow, [1], 'the unaccepted unit paid scrap credits, not mission credit');
    assert.equal(chip.alive, false);
    assert.equal(job.objectiveProgress, 1);
    assert.equal(removeCargo(state, ore, 1), 1);
    cutter._releaseOre(rock, def, 1, player);
    const next = state.entityList.find(e => e.alive && e.type === 'pickup' && e.data?.cutTicket === job.id);
    cutter._collectPickupViaEvent(next, player);
    assert.deepEqual(receipts.map(p => [p.amount, p.acceptedAmount, p.rejectedAmount]), [[2, 1, 1], [1, 1, 0]]);
    assert.equal(stillActive(h, job), false);
    assert.equal(h.payouts.filter(cr => cr === 420).length, 1);
  } finally { detach(); sim.dispose(); }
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
    // The board dossier for the rope leg speaks rope/hopper, never the old claim-rim iron brief.
    assert.match(ropeOffer.summary, /hopper/i, 'step-2 offer summary names the hopper');
    assert.match(ropeOffer.summary, /Rope the heavy claim boulder/);
    assert.doesNotMatch(ropeOffer.summary, /more iron|replacement rails|Mine 2 iron/i,
      'step-2 offer summary is not the iron brief');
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
    const hopperNow = sectorLocalToGlobalForSector(HITCH_CLAIM_STAGE.hopperLocal, HITCH_CLAIM_STAGE.sectorId);
    const dirX = hopperNow.x - centre.x;
    const dirZ = hopperNow.z - centre.z;
    const dirLen = Math.hypot(dirX, dirZ);
    const expectedSpawn = {
      x: centre.x + (dirX / dirLen) * HITCH_CLAIM_STAGE.spawnOffsetWu,
      z: centre.z + (dirZ / dirLen) * HITCH_CLAIM_STAGE.spawnOffsetWu,
    };
    assert.ok(
      Math.hypot(core.pos.x - expectedSpawn.x, core.pos.z - expectedSpawn.z) < 1,
      'the boulder spawns offset toward the hopper, clear of the pinned field rock at the centre',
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

test('rope receipts carry provenance: foreign latch, actorless reel, foreign release never deliver', () => {
  const h = boot();
  try {
    const { rope, core, hopper } = acceptRopeStep(h);
    core.pos.x = hopper.x;
    core.pos.z = hopper.z;
    const foreign = core.id + 999999;
    h.sim.bus.emit('tether:latched', { targetId: core.id, sourceId: foreign });
    assert.equal(stillActive(h, rope), true, "another hand's latch at the hopper does not deliver");
    h.sim.bus.emit('tether:reel', { targetId: core.id });
    assert.equal(stillActive(h, rope), true, 'an actorless reel at the hopper does not deliver');
    h.sim.bus.emit('tether:releaseRated', { targetId: core.id, sourceId: foreign });
    assert.equal(stillActive(h, rope), true, "another hand's clean release at the hopper does not deliver (no generic tow fallthrough)");
    assert.equal(h.ropeDelivered.length, 0);
    h.sim.bus.emit('tether:latched', { targetId: core.id });
    assert.equal(stillActive(h, rope), false, 'the player\'s own latch at the hopper delivers');
    assert.equal(h.ropeDelivered.length, 1);
    assert.equal(h.ropeDelivered[0].via, 'latched');
    assert.ok(h.payouts.some((amount) => amount >= 520));
  } finally { h.sim.dispose(); }
});

test('a foreign latch at the berth never stamps the rope leg, so dock:docked cannot deliver it', () => {
  const h = boot();
  try {
    const { rope, core } = acceptRopeStep(h);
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
    h.sim.bus.emit('tether:latched', { targetId: core.id, sourceId: core.id + 999999 });
    assert.equal(rope.params.latchedTargetId, undefined, 'the foreign latch left no stamp behind');
    h.sim.bus.emit('dock:docked', { stationId: rope.destStationId });
    assert.equal(stillActive(h, rope), true, 'foreign latch + dock does not complete the rope ticket');
    assert.equal(h.ropeDelivered.length, 0);
    h.sim.bus.emit('tether:latched', { targetId: core.id });
    assert.equal(rope.params.latchedTargetId, core.id, "the player's own latch still stamps");
    h.sim.bus.emit('dock:docked', { stationId: rope.destStationId });
    assert.equal(stillActive(h, rope), false, 'player latch + dock completes as before');
    assert.equal(h.ropeDelivered.length, 1);
    assert.equal(h.ropeDelivered[0].via, 'dock');
  } finally { h.sim.dispose(); }
});

test("the player's own clean release into the hopper delivers", () => {
  const h = boot();
  try {
    const { rope, core, hopper } = acceptRopeStep(h);
    core.pos.x = hopper.x;
    core.pos.z = hopper.z;
    h.sim.bus.emit('tether:releaseRated', { targetId: core.id, sourceId: h.state.playerId });
    assert.equal(stillActive(h, rope), false, 'own clean release at the hopper settles the rope ticket');
    assert.equal(h.ropeDelivered.length, 1);
    assert.equal(h.ropeDelivered[0].via, 'release');
  } finally { h.sim.dispose(); }
});

test('the mission boulder spawns clear of the pinned field rock; the tracker follows the stamped copy', () => {
  const h = boot();
  try {
    const centre = sectorLocalToGlobalForSector(HITCH_CLAIM_STAGE.centreLocal, HITCH_CLAIM_STAGE.sectorId);
    const pinned = h.sim.spawn({
      type: 'asteroid', team: 2, pos: { x: centre.x, z: centre.z }, vel: { x: 0, z: 0 }, rot: 0,
      radius: 20, hull: 860, hullMax: 860, collides: true,
      data: { authoredBoulderId: 'helios_boulder_mass' },
    });
    assert.ok(pinned && pinned.pos);
    const { rope, core } = acceptRopeStep(h);
    assert.notEqual(core.id, pinned.id);
    const clearance = Math.hypot(core.pos.x - pinned.pos.x, core.pos.z - pinned.pos.z);
    assert.ok(clearance >= 160, `stamped boulder stands ${clearance.toFixed(0)} WU clear of the pinned rock`);
    const waypoint = h.missionsSys._missionWaypoint(rope);
    assert.equal(waypoint.targetEntityId, core.id, 'the tracker targets the stamped mission copy');
    assert.notEqual(waypoint.targetEntityId, pinned.id);
  } finally { h.sim.dispose(); }
});

test('board sync never reposts a starter step already active', () => {
  const h = boot();
  try {
    const firstOffer = starterOffer(h.missionsSys.ensureBoard(h.info.id).slots, 1);
    assert.ok(firstOffer);
    assert.equal(h.missionsSys.acceptMission(firstOffer.id), true);
    const iron = h.state.missions.active.find((row) => row.params && row.params.starterStep === 1);
    assert.ok(iron, 'the iron ticket is active');
    const whileActive = [];
    h.missionsSys._injectStarterJob(h.info, whileActive, 9);
    assert.equal(whileActive.length, 0, 'no offer reposts while the starter job is active');
    finishIronStep(h, iron);
    const afterSettle = [];
    h.missionsSys._injectStarterJob(h.info, afterSettle, 9);
    assert.equal(afterSettle.length, 1, 'the next step posts once the active job settles');
    assert.equal(afterSettle[0].params.starterStep, 2);
  } finally { h.sim.dispose(); }
});

test('the work-site table follows the chain: rope at the hopper, iron sites on steps 3/4', () => {
  const ropeSite = starterWorkSite('starter_hitch', 2);
  assert.ok(ropeSite, 'step 2 carries a work site');
  assert.deepEqual(ropeSite.pos, { ...HITCH_CLAIM_STAGE.hopperLocal }, 'the rope site stands at the hopper');
  assert.equal(ropeSite.radius, HITCH_CLAIM_STAGE.hopperRadiusWu);
  assert.match(ropeSite.line, /Rope the claim boulder into the hopper/);
  assert.match(ropeSite.brief, /hopper/);
  assert.doesNotMatch(ropeSite.brief, /Mine 2 iron|more iron/i);

  const rimSite = starterWorkSite('starter_hitch', 3);
  assert.ok(rimSite && /Claim rim/.test(rimSite.label), 'step 3 carries the claim-rim iron site');
  assert.deepEqual(rimSite.pos, { x: 830, z: -180 });

  const outerSite = starterWorkSite('starter_hitch', 4);
  assert.ok(outerSite, 'step 4 carries a work site');
  assert.match(outerSite.label, /Outer seam/, 'step 4 carries the outer-seam site');
  assert.deepEqual(outerSite.pos, { x: -900, z: 640 });

  const firstSite = starterWorkSite('starter_hitch', 1);
  assert.ok(firstSite && /Inner claim/.test(firstSite.label), 'step 1 keeps the inner-claim iron site');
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
