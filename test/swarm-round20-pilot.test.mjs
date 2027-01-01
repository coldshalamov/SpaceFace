// Controlled boss deaths through the real ledger, twist and purse
// listeners — stagger finish, lethal freight, and neither — no flight.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { swarmCourseTwists } from '../src/systems/swarmCourseTwists.js';
import { watchYardmasterReceipts, yardmasterMove, yardmasterResult } from './helpers/swarmRound20.mjs';
const wave = 20, seed = 73311, arenaId = 'helios_core';
const paid = { wave, line: 'Delivered the Yardmaster.', credits: 100 };
function conduct(play) {
  const state = createGameState(seed), bus = createBus();
  state.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed }), { wave, arenaId, phase: 'active' });
  state.tick = 600; state.simTime = 10;
  const ctx = { state, bus, helpers: {}, registry: { get: () => null } };
  const systems = [runSession, survivalRewards, swarmCourseTwists].map(s => Object.create(s));
  const add = (id, lootTableId, extra = {}) => {
    const e = { id, alive: true, type: 'ship', team: 1, occupantGeneration: 3, pos: { x: 10 * id, z: 0 },
      vel: { x: 0, z: 0 }, radius: 40, mass: 680, hull: 900, hullMax: 900,
      data: { runCohort: 'survival', lootTableId, runWave: wave, ...extra } };
    state.entities.set(id, e); state.entityList.push(e); return e;
  };
  const player = add(1, null); player.team = 0; player.data = {}; state.playerId = player.id;
  for (const s of systems) s.init(ctx);
  try {
    const plan = planWave({ wave, seed, arenaId, ruleset: 'swarm' });
    assert.ok(plan.swarm.killTarget > 0);
    const boss = add(2, 'yardmaster', { boss: { kind: 'swarm', wave }, swarmBossTrick: 'yardmaster', swarmWeakSpotUntil: 0 });
    bus.emit('run:wavePlanned', { wave, plan }); bus.emit('run:waveStarted', { wave });
    const row = { turns: [], bonuses: [], shots: 0, kills: 0, staggers: [] };
    watchYardmasterReceipts(ctx, row);
    if (play === 'stagger' || play === 'late') {
      boss.data.swarmWeakSpotUntil = 13;
      bus.emit('swarmBoss:stagger', { wave, bossId: 'yardmaster', cause: 'container', untilSim: 13, speedWu: 140, byId: 99, durationTicks: 180 });
      bus.flush();
      if (play === 'late') state.simTime = 12; // the sink below lands exactly at the window end
    }
    if (play === 'freight') boss.data.freightCrushedBy = 'west';
    state.tick += 60; state.simTime++; boss.alive = false;
    bus.emit('entity:killed', { id: boss.id, targetHostileToPlayer: true, killerId: player.id,
      ...(play === 'freight' ? { provenance: { kind: 'collision', id: 'west' } } : { cause: 'player_gun' }) });
    bus.flush();
    bus.emit('run:waveCleared', { wave, runWave: wave, completionKind: 'cohort', admitted: plan.swarm.killTarget, starved: false });
    bus.flush();
    return { ...row, alive: true, phase: 'cleanup' };
  } finally { for (const s of systems.reverse()) s.destroy(); }
}
test('a stagger-window finish and a lethal freight hit each pay one tenth of the clear purse', () => {
  for (const play of ['stagger', 'freight']) {
    const row = conduct(play);
    assert.equal(yardmasterMove(row), play); assert.equal(row.clearPay, 1000);
    assert.deepEqual(row.bonuses, [paid]); assert.equal(yardmasterResult(row), null);
  }
});
test('the same kill with no stagger and no freight pays nothing and is a genuine miss', () => {
  for (const play of ['gun', 'late']) {
    const row = conduct(play);
    assert.equal(yardmasterMove(row), null); assert.deepEqual(row.bonuses, []);
    assert.ok(yardmasterResult(row));
    assert.equal(yardmasterResult({ ...row, bonuses: [paid] }), 'paid without a delivered Yardmaster');
  }
});
test('no observed path, a wrong purse or a bad clear cannot confirm the trick', () => {
  const row = conduct('stagger'), [bonus] = row.bonuses;
  assert.equal(yardmasterResult({ ...row, clearPay: 500 }), null);
  for (const change of [
    { bonuses: [] }, { bonuses: [paid, paid] }, { bonuses: [{ ...bonus, credits: 99 }] },
    { bonuses: [{ ...bonus, wave: 19 }] }, { bonuses: [{ ...bonus, line: 'Shot the conductor.' }] },
    { clearPay: 0 }, { clearPay: null }, { facts: null }, { facts: { ...row.facts, module: {} } },
    { staggers: [] }, { bossKill: { ...row.bossKill, atSim: 13 } }, { bossKill: null },
    { alive: false }, { phase: 'active' }, { clear: { ...row.clear, completionKind: 'duration' } },
    { clear: { ...row.clear, starved: true } }, { clear: { ...row.clear, admitted: 0 } },
  ]) assert.ok(yardmasterResult({ ...row, ...change }), JSON.stringify(change));
});
