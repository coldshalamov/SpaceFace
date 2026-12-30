// Death makes a job (fh2-content-first-hour-death-makes-a-job): dying in Adventure after the
// opening wakes the pilot at the berth with a wreck-recovery claim on their own wreck — the
// berth fee's at-risk slice (WRECK_LOSS_FRAC of carried credits, capped by the recovery cost)
// can be reeled back within the claim window before a salvor takes the pod. Plain respawn
// stays the fallback whenever the claim cannot be made (opening death, nothing at stake).
//
// Run: node --test test/death-makes-a-job.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { combat } from '../src/systems/combat.js';
import { economy } from '../src/systems/economy.js';
import { missions } from '../src/systems/missions.js';
import { survivorPod } from '../src/systems/survivorPod.js';
import { aftermathWrecks } from '../src/systems/aftermathWrecks.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { world } from '../src/systems/world.js';

const AFTER_OPENING = () => ({ active: false, finished: true, currentBeat: 4, beatDoneAt: { rope: 5, raider: 10, dock: 20, ticket: 25 } });
const OPENING = () => ({ active: true, finished: false, currentBeat: 0, beatDoneAt: {} });

function boot(t, { onboarding = AFTER_OPENING(), credits = 10000 } = {}) {
  const sim = createSimulation({ seed: 47, systems: [world, economy, combat, missions, survivorPod, aftermathWrecks] });
  const { state, bus } = sim;
  state.mode = 'flight';
  sim.registry.get('world').enterSector('sector_helios_prime');
  const ship = sim.spawn(makeShipEntitySpec('ship_kestrel', { isPlayer: true, team: 0, pos: { x: 120, z: 40 } }));
  state.playerId = ship.id;
  state.player.insurance.lastStationId = 'station_helios';
  state.player.credits = credits;
  state.onboarding = onboarding;
  const popups = [];
  bus.on('comms:popup', (p) => popups.push(p));
  t.after(() => sim.dispose());
  return { sim, state, bus, ship, popups };
}

function dieAndRecover(h) {
  h.sim.registry.get('combat').kill(h.ship, null, { origin: { kind: 'hazard_radiation' } });
  const defeat = h.state.combat.lastPlayerDefeat;
  assert.ok(defeat, 'the death leaves a defeat receipt');
  h.bus.emit('player:recoveryRequested', { source: 'after_action' });
  assert.equal(h.ship.alive, true, 'the pilot wakes at the berth');
  return defeat;
}

const wreckClaims = (h) => (h.state.missions?.active || []).filter((m) => m.type === 'wreck_recovery');

test('an Adventure death after the opening stakes the wreck claim at the berth', (t) => {
  const h = boot(t);
  const defeat = dieAndRecover(h);
  const stake = defeat.recovery.wreckStakeCr;
  assert.ok(stake > 0, 'the receipt stakes part of the berth fee on the wreck');
  const claims = wreckClaims(h);
  assert.equal(claims.length, 1, 'exactly one wreck-recovery claim is made');
  const claim = claims[0];
  assert.equal(claim.status, 'active');
  assert.equal(claim.reward_cr, stake, 'reeling the pod back returns the stake');
  assert.equal(claim.stationId, 'station_helios', 'the claim is issued at the berth');
  assert.equal(claim.destSectorId, 'sector_helios_prime', 'the wreck waypoint sits in the death sector');
  assert.deepEqual({ x: claim.params.wreckPos.x, z: claim.params.wreckPos.z }, { x: 120, z: 40 },
    'the waypoint marks where the pilot died');
  assert.equal(claim.deadline_s - h.state.simTime, 180, 'the claim window is three minutes');
  assert.equal(h.state.ui.trackedMissionId, claim.id, 'the claim is the tracked waypoint');
});

test('the stake is 15% of carried credits, never more than the recovery cost', (t) => {
  const rich = boot(t, { credits: 10000 });
  const richDefeat = dieAndRecover(rich);
  const capped = wreckClaims(rich)[0].reward_cr;
  assert.equal(capped, richDefeat.recovery.wreckStakeCr);
  assert.ok(capped <= 1500, 'the stake never exceeds 15% of 10000 cr');
  assert.equal(rich.state.player.credits, 10000 - richDefeat.recovery.costCr, 'the full berth fee is paid up front');

  const poor = boot(t, { credits: 2000 });
  const poorDefeat = dieAndRecover(poor);
  assert.equal(poorDefeat.recovery.wreckStakeCr, 300, '15% of 2000 cr binds below the recovery cost');
  assert.equal(wreckClaims(poor)[0].reward_cr, 300);
});

test('a salvor races the claim at nine tenths of the player hull speed', (t) => {
  const h = boot(t);
  dieAndRecover(h);
  const claim = wreckClaims(h)[0];
  for (let i = 0; i < 5 && claim.targetEntityIds[0] == null; i++) h.sim.step();
  const salvor = h.state.entities.get(claim.targetEntityIds[0]);
  assert.ok(salvor?.alive, 'the race spawns a rival hull');
  assert.equal(salvor.data.wreckClaim, claim.id, 'the rival flies for this claim');
  const playerSpeed = h.ship.maxSpeed || h.ship.combatSpeed;
  assert.ok(Math.abs((salvor.maxSpeed || salvor.combatSpeed) - playerSpeed * 0.9) < 0.01,
    'the salvor runs at 90% of the player hull speed');
});

test('an opening death keeps plain respawn: no claim is made', (t) => {
  const h = boot(t, { onboarding: OPENING() });
  dieAndRecover(h);
  assert.deepEqual(wreckClaims(h), [], 'the opening owns the nav; the wreck makes no job yet');
});

test('nothing at stake, no claim: a broke pilot just respawns', (t) => {
  const h = boot(t, { credits: 0 });
  dieAndRecover(h);
  assert.deepEqual(wreckClaims(h), [], 'a zero stake cannot be reeled back, so no claim is made');
});

test('a second death replaces the first claim instead of stacking rivals', (t) => {
  const h = boot(t);
  dieAndRecover(h);
  const first = wreckClaims(h)[0];
  dieAndRecover(h);
  const claims = wreckClaims(h);
  assert.equal(claims.length, 1, 'only one wreck claim rides at a time');
  assert.notEqual(claims[0].id, first.id, 'the new wreck carries the claim');
});

test('letting the claim window lapse loses the stake with no further charge', (t) => {
  const h = boot(t);
  dieAndRecover(h);
  const claim = wreckClaims(h)[0];
  const creditsAfterRespawn = h.state.player.credits;
  h.state.simTime = claim.deadline_s + 1;
  h.sim.step();
  assert.deepEqual(wreckClaims(h), [], 'the expired claim leaves the active board');
  assert.equal(h.state.player.credits, creditsAfterRespawn, 'expiry charges nothing beyond the berth fee already paid');
  assert.ok(h.popups.some((p) => p.id === 'wreck_claim' && /Claim expired\./.test(p.text)),
    'the pilot is told the claim lapsed');
});
