// Exercise the actual twist, wallet and timed payout without flying a checkpoint.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { swarmCourseTwists } from '../src/systems/swarmCourseTwists.js';
import { robberyResult, watchRobberyReceipts } from './helpers/swarmRound18.mjs';

const wave = 18, seed = 73311, arenaId = 'helios_core';

function conduct(mode) {
  const state = createGameState(seed), bus = createBus();
  state.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed }), { wave, arenaId, phase: 'active' });
  function ship(id, team, data) {
    const body = { id, occupantGeneration: 100 + id, type: 'ship', alive: true, team, data,
      pos: { x: 50, z: 0 }, vel: { x: 0, z: 0 }, radius: 10, mass: 40, hull: 50, hullMax: 50 };
    state.entities.set(id, body);
    state.entityList.push(body);
    return body;
  }
  state.playerId = ship(1, 1, {}).id;
  const ctx = { state, bus, helpers: {}, registry: { get: () => null } };
  const systems = [runSession, survivalRewards, swarmCourseTwists].map(system => Object.create(system));
  try {
    for (const system of systems) system.init(ctx);
    const plan = planWave({ wave, seed, arenaId, mode: 'swarm' });
    assert.equal(plan.completionRules.kind, 'duration');
    assert.ok(plan.schedule.some(e => e.chaffSurge));
    bus.emit('run:wavePlanned', { wave, plan });
    bus.emit('run:waveStarted', { wave });
    bus.flush();
    const row = watchRobberyReceipts(ctx, plan);
    // Only the fixture starts funded. The flight earns its purse by fighting.
    if (mode !== 'empty') bus.emit('run:awardRequested', { credits: 1000, reason: 'test_stake' });
    const touch = id => bus.emit('physics:impact', { aId: state.playerId, bId: id });
    const kill = id => {
      state.tick++;
      state.entities.get(id).alive = false;
      bus.emit('entity:killed', { id, targetHostileToPlayer: true, killerId: state.playerId, cause: 'player_gun' });
    };
    for (const id of [7, 8]) ship(id, 2, { runCohort: 'survival', lootTableId: 'reaver_pirate', runWave: wave });
    if (mode !== 'gun') {
      touch(7);
      touch(7); // repeated contact with the same Reaver cannot lift a second take
      touch(8);
    }
    bus.emit('entity:destroyed', { id: 8, entity: { occupantGeneration: -1 } });
    if (mode === 'fled') {
      const entity = state.entities.get(8);
      state.entities.delete(8);
      bus.queue('entity:destroyed', { id: 8, entity, reason: 'fled' });
      bus.flush();
      bus.emit('entity:retired', { id: 8 });
      assert.equal(row.lost[0]?.reason, 'fled');
    }
    else if (mode !== 'running') kill(8);
    kill(7);
    state.tick = plan.swarm.durationTicks;
    state.simTime = state.tick / 60;
    bus.emit('run:waveCleared', { wave, runWave: wave, completionKind: 'duration', admitted: 2,
      durationTicks: state.tick, starved: false, killed: 2 });
    bus.flush();
    return { ...row, alive: true, phase: 'cleanup' };
  } finally {
    for (const system of systems.reverse()) system.destroy();
  }
}

test('Highway Robbery tracks two posted debits, their reverse-order refunds and the timed bonus', () => {
  const row = conduct('returned');
  assert.deepEqual(row.debits.map(e => [e.credits, e.balance]), [[150, 850], [127, 723]]);
  assert.deepEqual(row.returns.map(e => [e.id, e.credits]), [[8, 127], [7, 150]]);
  assert.deepEqual(row.refunds.map(e => e.credits), [127, 150]);
  assert.equal(row.module.scrapStolen, 277);
  assert.equal(row.module.scrapReturned, 277);
  assert.equal(row.credited, 2);
  assert.equal(row.clearPay, Math.round(900 * 2 / row.scheduled));
  assert.deepEqual(row.bonuses, [{ wave, line: 'Robbed the robbers.', credits: Math.round(row.clearPay / 10) }]);
  assert.deepEqual(robberyResult(row), { move: true, paid: true, earned: true, missed: null });
});

test('an empty purse, a gun pass, or a second Reaver still carrying money produces no bonus', () => {
  for (const mode of ['empty', 'gun', 'running', 'fled']) {
    const row = conduct(mode);
    assert.equal(row.lost.length, mode === 'fled' ? 1 : 0, mode);
    assert.deepEqual(row.bonuses, [], mode);
    assert.equal(robberyResult(row).move, false, mode);
    assert.equal(robberyResult(row).earned, false, mode);
  }
});

test('the R18 readout rejects mismatched lives, missing wallet entries and a fabricated full payment', () => {
  const row = conduct('returned');
  const [first, second] = row.returns, [bonus] = row.bonuses;
  for (const change of [
    { thefts: [] }, { debits: [] }, { refunds: [] }, { returns: [] }, { lost: [first] },
    { returns: [first, { ...second, id: first.id, gen: first.gen }] },
    { returns: [{ ...first, gen: first.gen + 1 }, second] },
    { refunds: [row.refunds[1], row.refunds[0]] },
    { refunds: [{ ...row.refunds[0], posted: false }, row.refunds[1]] },
    { refunds: [{ ...row.refunds[0], balance: 0 }, row.refunds[1]] },
    { debits: [{ ...row.debits[0], balance: 0 }, row.debits[1]] },
    { module: { scrapStolen: 277, scrapReturned: 150 } }, { module: { scrapStolen: 150, scrapReturned: 150 } },
    { bonuses: [] }, { bonuses: [bonus, bonus] }, { bonuses: [{ ...bonus, wave: 17 }] },
    { bonuses: [{ ...bonus, line: 'Wrong trick.' }] }, { credited: 0 }, { clearPay: 900, bonuses: [{ ...bonus, credits: 90 }] },
    { alive: false }, { phase: 'active' }, { clear: { ...row.clear, completionKind: 'cohort' } },
    { clear: { ...row.clear, durationTicks: 1 } }, { clear: { ...row.clear, starved: true } },
    { clear: { ...row.clear, admitted: 0 } },
  ]) assert.equal(robberyResult({ ...row, ...change }).earned, false, JSON.stringify(change));
});
