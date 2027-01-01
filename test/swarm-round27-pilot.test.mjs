// Seat the Bruiser on its box through the real twist, then feed the
// ledger and purse controlled deaths without launching the flight harness.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { swarmCourseTwists } from '../src/systems/swarmCourseTwists.js';
import { tailgateResult, watchTailgateReceipts } from './helpers/swarmRound27.mjs';

const wave = 27, seed = 73311, arenaId = 'helios_core';
const paid = { wave, line: 'Caught him in his seat.', credits: 135 };

function conduct(play) {
  const state = createGameState(seed), bus = createBus();
  state.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed }), { wave, arenaId, phase: 'active' });
  state.tick = 1200;
  state.simTime = 20;
  const ctx = { state, bus, helpers: {}, registry: { get: () => null } };
  const systems = [runSession, survivalRewards, swarmCourseTwists].map(system => Object.create(system));
  const add = (id, lootTableId, extra = {}) => {
    const entity = { id, alive: true, type: 'ship', team: 1, occupantGeneration: 3,
      pos: { x: 100 * id, z: 800 }, vel: { x: 140, z: 0 }, radius: 20, mass: 80, hull: 100, hullMax: 100,
      data: { runCohort: 'survival', lootTableId, runWave: wave, ...extra } };
    state.entities.set(id, entity);
    state.entityList.push(entity);
    return entity;
  };
  const player = add(1, null);
  player.team = 0; player.data = {};
  state.playerId = player.id;
  const box = add(2, null); box.data = { freightString: 'east' };
  const rider = add(3, 'bruiser_brawler'), wasp = add(4, 'wasp_swarmer');
  for (const system of systems) system.init(ctx);
  try {
    const plan = planWave({ wave, seed, arenaId, ruleset: 'swarm' });
    const riding = plan.schedule.filter(e => e.rideFreight === true);
    assert.equal(riding.length, 1, 'exactly one schedule entry rides the freight');
    assert.equal(riding[0].enemyId, 'bruiser_brawler');
    assert.equal(riding[0].count, 1);
    assert.ok(plan.swarm.killTarget > 0);
    bus.emit('run:wavePlanned', { wave, plan });
    bus.emit('run:waveStarted', { wave });
    const row = { shots: 0, kills: 0, fact: false, bonuses: [] };
    watchTailgateReceipts(ctx, row);
    bus.emit('swarm:freightRiders', { wave, stringId: 'east',
      lane: { x0: -2660, z0: 800, x1: 2660, z1: 800, dir: 1 }, riders: [{ id: rider.id, memberId: box.id }] });
    bus.flush();
    assert.equal(rider.data.swarmFreightRider.memberId, box.id, 'the real twist seated the rider');
    function sink(victim, cls = 'gun') {
      state.tick += 60; state.simTime++;
      victim.alive = false;
      bus.emit('entity:killed', { id: victim.id, targetHostileToPlayer: true,
        killerId: cls === 'unowned' ? null : player.id,
        ...(cls === 'room' ? { presentation: { cause: 'body_collision' } } : { cause: 'player_gun' }) });
      bus.flush();
    }
    sink(wasp);
    if (play === 'boxLife') box.occupantGeneration++;
    if (play === 'riderLife') rider.occupantGeneration++;
    if (play === 'stepped') rider.data.swarmFreightRider = null;
    sink(rider, play === 'stepped' ? 'gun' : play);
    bus.emit('run:waveCleared', { wave, runWave: wave, completionKind: 'cohort', admitted: plan.swarm.killTarget, starved: false });
    bus.flush();
    return { ...row, alive: true, phase: 'cleanup' };
  } finally { for (const system of systems.reverse()) system.destroy(); }
}

test('a rider killed in his seat pays a tenth of the clear purse, by gun or room', () => {
  for (const cls of ['gun', 'room']) {
    const row = conduct(cls);
    assert.equal(row.fact, true);
    assert.equal(row.seatedKill.cls, cls);
    assert.equal(row.clearPay, 1350);
    assert.deepEqual(row.bonuses, [paid]);
    assert.equal(tailgateResult(row), null);
  }
});

test('stepping off or an unowned death earns no seated fact and no award', () => {
  for (const play of ['stepped', 'unowned', 'boxLife', 'riderLife']) {
    const row = conduct(play);
    assert.equal(row.fact, false);
    assert.equal(row.seatedKill, undefined);
    assert.deepEqual(row.bonuses, []);
    assert.equal(tailgateResult(row), 'rider was not killed in his seat');
    assert.equal(tailgateResult({ ...row, bonuses: [paid] }), 'paid without a seated kill');
  }
});

test('a recycled rider, lost box, bad clear or wrong award cannot confirm the trick', () => {
  const row = conduct('gun'), down = row.seatedKill;
  for (const change of [
    { seat: null }, { seatedKill: null }, { fact: false }, { clearPay: 0 },
    { seatedKill: { ...down, id: 9 } }, { seatedKill: { ...down, gen: 7 } },
    { seatedKill: { ...down, memberId: 9 } }, { seatedKill: { ...down, cls: 'unowned' } },
    { bonuses: [] }, { bonuses: [paid, paid] }, { bonuses: [{ ...paid, credits: 134 }] },
    { bonuses: [{ ...paid, wave: 26 }] }, { bonuses: [{ ...paid, line: 'Shot the conductor.' }] },
    { alive: false }, { phase: 'active' }, { clear: { ...row.clear, completionKind: 'duration' } },
    { clear: { ...row.clear, starved: true } }, { clear: { ...row.clear, admitted: 0 } },
    { clear: { ...row.clear, wave: 26 } },
  ]) assert.ok(tailgateResult({ ...row, ...change }), JSON.stringify(change));
});
