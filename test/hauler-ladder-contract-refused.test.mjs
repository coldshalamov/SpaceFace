import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import { missions } from '../src/systems/missions.js';
import { createCareerLaddersSystem } from '../src/careers/ladders/careerLadders.js';
import { createLiveCareerLadderBranchesSystem } from '../src/careers/ladders/liveCareerLadderBranches.js';
import { HAULER_STEP_PARAMS, HAULER_SKILL_PROOF_KEY } from '../src/careers/ladders/haulerLadderDefs.js';

test('a full mission log refuses Broker Desk on the first tick and RETRY keeps full pay', () => {
  const state = createGameState(7212);
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_helios_prime';
  const bus = createBus();
  const board = Object.create(missions);
  const ladders = createCareerLaddersSystem();
  const branches = createLiveCareerLadderBranchesSystem();
  const registry = new Map([['missions', board], ['careerLadders', ladders]]);
  const ctx = { state, bus, helpers: {}, registry };
  core.init(ctx);
  state.playerId = ctx.helpers.spawnEntity({ type: 'ship', team: 0, pos: { x: 0, z: 0 } }).id;
  board.init(ctx);
  ladders.init(ctx);
  branches.init(ctx);
  ladders.noteSkillProof(HAULER_SKILL_PROOF_KEY);
  for (let i = 0; i < 8; i++) {
    const posted = board.postAndAcceptAuthoredOffer({
      id: `pending_${i}`, title: 'Freight', type: 'cargo_delivery', stationId: 'station_helios',
      destStationId: 'station_coalition', destSectorId: state.world.currentSectorId,
      riskTier: 0, reward_cr: 120, collateral_cr: 0, time_limit_s: 600,
      params: { cmdtyId: 'cmdty_food', qty: 1 },
    });
    assert.ok(posted.ok, posted.reason);
  }

  const lines = [];
  const toasts = [];
  const failures = [];
  bus.on('toast', p => { lines.push(p.text); toasts.push(p); });
  bus.on('career:ladder:stepFailed', p => failures.push(p));
  const leaf = () => state.careers.ladders.hauler;
  const step = () => leaf().steps.broker_desk;
  bus.emit('career:ladder:accept', { careerId: 'hauler' });
  assert.equal(leaf().status, 'active', 'no re-entrant failure during acceptance');
  assert.equal(step().payload.deadlineS, null);
  assert.equal(toasts.length, 1, 'the refusal is told to the pilot');
  assert.equal(toasts[0].kind, 'error');
  assert.ok(toasts[0].text.length > 0);
  state.simTime += 1 / 60;
  branches.update(1 / 60, state);
  assert.deepEqual(failures.map(p => p.code), ['contract_refused']);
  assert.equal(leaf().status, 'recovering');
  assert.equal(step().failures, 0);
  assert.equal(leaf().attemptMult, 1);
  assert.equal(leaf().recoverReadyAtS, state.simTime + HAULER_STEP_PARAMS.broker_desk.recoveryCooldownS);

  board.abandonMission(state.missions.active[0].id);
  bus.emit('career:ladder:recover', { careerId: 'hauler' });
  assert.equal(leaf().status, 'recovering');
  state.simTime = leaf().recoverReadyAtS;
  bus.emit('career:ladder:recover', { careerId: 'hauler' });
  branches.update(1 / 60, state);
  assert.equal(leaf().status, 'active');
  assert.equal(step().payload.missionPosted, true);
  assert.ok(step().payload.deadlineS > state.simTime);
  const contract = state.missions.active.find(m => m.id === step().payload.missionId);
  assert.equal(contract.reward_cr, 280);
  assert.equal(state.missions.active.length, 8);
  assert.equal(lines.filter(text => text === HAULER_STEP_PARAMS.broker_desk.acceptLine).length, 1);
});
