// fh2-passage-boulder: the Hitch rope leg survives a dropped or destroyed claim
// boulder without a sector reset and without paying for undone work. Real producer
// route (the hitch-first-ticket harness shape, seed 4242): real Helios board,
// real accept, real spawn path, real core removal helper for the destruction.

import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { SECTORS } from '../src/data/sectors.js';
import { starterJobStepsDone } from '../src/data/starterJobs.js';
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

function acceptRopeStep(h) {
  h.state.missions.starterJobStep = { starter_hitch: 1 };
  const offer = h.missionsSys.ensureBoard(h.info.id).slots.find((row) => row && row.params
    && row.params.starterJobId === 'starter_hitch' && row.params.starterStep === 2);
  assert.ok(offer, 'the rope step is on the board');
  assert.equal(h.missionsSys.acceptMission(offer.id), true);
  const rope = h.state.missions.active.find((row) => row.params && row.params.starterStep === 2);
  assert.ok(rope, 'the rope mission is active');
  const core = h.state.entities.get(rope.targetEntityIds[0]);
  assert.ok(core, 'the claim boulder spawned');
  const hopper = sectorLocalToGlobalForSector(HITCH_CLAIM_STAGE.hopperLocal, HITCH_CLAIM_STAGE.sectorId);
  return { rope, core, hopper };
}

function stillActive(h, mission) {
  return h.state.missions.active.some((row) => row.id === mission.id);
}

function liveBoulders(h, rope) {
  return (rope.targetEntityIds || [])
    .map((id) => h.state.entities.get(id))
    .filter((e) => e && e.alive !== false && e.data && e.data.claimBodyId === HITCH_CLAIM_STAGE.claimBodyId);
}

function deliverAtHopper(h, rope, core, hopper) {
  core.pos.x = hopper.x;
  core.pos.z = hopper.z;
  h.sim.bus.emit('tether:latched', { targetId: core.id, sourceId: h.state.playerId });
  assert.equal(stillActive(h, rope), false, 'the rope ticket settled at the hopper');
  assert.equal(h.ropeDelivered.length, 1, 'objective:rope_delivered fired exactly once');
  assert.ok(h.payouts.some((amount) => amount >= 520), `the rope leg paid once (${h.payouts})`);
  assert.equal(starterJobStepsDone(h.state, 'starter_hitch'), 2);
}

test('release too early: same boulder, same id, destination follows it, then chase and deliver', () => {
  const h = boot();
  try {
    const { rope, core, hopper } = acceptRopeStep(h);
    h.state.ui.trackedMissionId = rope.id;
    h.sim.bus.emit('tether:latched', { targetId: core.id, sourceId: h.state.playerId });
    assert.equal(rope.params.latchedTargetId, core.id);
    h.missionsSys._refreshTrackedMissionNav(rope);
    assert.equal(h.state.nav.waypoint.targetEntityId, core.id);

    // Dropped far from the claim: the marker must move to where it actually lies.
    const dropped = { x: core.pos.x + 5000, z: core.pos.z - 8000 };
    core.pos.x = dropped.x;
    core.pos.z = dropped.z;
    h.sim.bus.emit('tether:detached', { targetId: core.id, ownerId: h.state.playerId });

    assert.equal(stillActive(h, rope), true, 'an early release never settles or fails the ticket');
    assert.deepEqual(rope.targetEntityIds, [core.id], 'the boulder keeps its objective id through unlatch');
    assert.equal(rope.params.latchedTargetId, null);
    assert.equal(h.missionsSys._skillTow, null, 'the stale tow stamp clears with the line');
    assert.equal(h.state.nav.waypoint.targetEntityId, core.id);
    assert.deepEqual(h.state.nav.waypoint.pos, dropped, 'destination updated from the current position');
    assert.equal(h.ropeDelivered.length, 0);
    assert.deepEqual(h.payouts, [], 'no credit for a step not done');

    deliverAtHopper(h, rope, core, hopper);
  } finally { h.sim.dispose(); }
});

test('destroyed boulder: ticket survives, old id retired, exactly one replacement staged and deliverable', () => {
  const h = boot();
  try {
    const { rope, core, hopper } = acceptRopeStep(h);
    h.sim.bus.emit('tether:latched', { targetId: core.id, sourceId: h.state.playerId });
    assert.equal(rope.params.latchedTargetId, core.id);

    // A foreign kill lands first (combat lane), then the core removal sweep.
    core.hull = 0;
    h.sim.bus.emit('entity:killed', { id: core.id, killerId: core.id + 999999, physicalRole: 'slag_core' });
    assert.equal(stillActive(h, rope), true, 'a killed claim boulder does not void the opening ticket');

    // Real removal seam: marks dead, unmaps, queues the destroyed receipt.
    assert.equal(h.missionsSys.helpers.removeEntity(core.id, { immediate: true }), true);
    assert.equal(h.state.entities.get(core.id), undefined);
    h.sim.bus.flush();

    assert.equal(stillActive(h, rope), true, 'destruction reissues instead of failing core_lost');
    assert.equal(starterJobStepsDone(h.state, 'starter_hitch'), 1, 'no progress granted for the lost boulder');
    assert.equal(h.ropeDelivered.length, 0);
    assert.deepEqual(h.payouts, [], 'no credit for a step not done');
    assert.equal(rope.params.latchedTargetId, null, 'the dead latch stamp is retired');
    const live = liveBoulders(h, rope);
    assert.equal(live.length, 1, 'exactly one valid boulder remains');
    assert.equal(rope.targetEntityIds.length, 1, 'the previous objective id is retired');
    const replacement = live[0];
    assert.notEqual(replacement, core, 'the replacement is a newly staged body');
    assert.equal(replacement.data.missionTag, rope.id);
    const centre = sectorLocalToGlobalForSector(HITCH_CLAIM_STAGE.centreLocal, HITCH_CLAIM_STAGE.sectorId);
    const clearance = Math.hypot(replacement.pos.x - centre.x, replacement.pos.z - centre.z);
    assert.ok(clearance >= 160 && clearance <= 220,
      `replacement staged at the claim offset (${clearance.toFixed(0)} WU from centre)`);

    deliverAtHopper(h, rope, replacement, hopper);
  } finally { h.sim.dispose(); }
});

test('a boundary removal receipt is neither destruction nor failure: no reissue, ticket intact', () => {
  const h = boot();
  try {
    const { rope, core } = acceptRopeStep(h);
    h.sim.bus.emit('entity:destroyed', {
      id: core.id, entity: core, pos: { ...core.pos }, reason: 'sector_residency',
    });
    assert.equal(stillActive(h, rope), true, 'a sector-boundary receipt never fails the rope leg');
    assert.deepEqual(rope.targetEntityIds, [core.id], 'no replacement minted for a transient removal');
    assert.equal(h.state.entities.get(core.id), core, 'the live boulder is untouched');
    assert.deepEqual(h.payouts, []);
  } finally { h.sim.dispose(); }
});
