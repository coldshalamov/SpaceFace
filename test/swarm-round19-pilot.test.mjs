// Feed the real ledger, twist and purse listeners a controlled freight
// death and cleared round; production decides the fact and the award.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { swarmCourseTwists } from '../src/systems/swarmCourseTwists.js';
import { acrossRail, lawResult, watchLawReceipts } from './helpers/swarmRound19.mjs';

const wave = 19, seed = 73311, arenaId = 'helios_core';
const paid = { wave, line: 'Booked the law under freight.', credits: 95 };
const freightId = 'freight-w19-s1';

test('the Law hold point still needs a shove on either side of the track', () => {
  for (const side of [-1, 1]) {
    const hull = offset => ({ radius: 12, pos: { z: 800 + side * offset } });
    assert.equal(acrossRail(hull(70), 800), false);
    assert.equal(acrossRail(hull(33), 800), false);
    assert.equal(acrossRail(hull(32), 800), true);
  }
});

function conduct(play) {
  const state = createGameState(seed), bus = createBus();
  state.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed }), { wave, arenaId, phase: 'active' });
  state.tick = 600; state.simTime = 10;
  const ctx = { state, bus, helpers: {}, registry: { get: () => null } };
  const systems = [runSession, survivalRewards, swarmCourseTwists].map(s => Object.create(s));
  const add = (id, lootTableId) => {
    const e = { id, alive: true, type: 'ship', team: 1, occupantGeneration: 3, pos: { x: 10 * id, z: 0 },
      vel: { x: 0, z: 0 }, radius: 10, mass: 40, hull: 50, hullMax: 50, data: { runCohort: 'survival', lootTableId, runWave: wave } };
    state.entities.set(id, e); state.entityList.push(e); return e;
  };
  const player = add(1, null); player.team = 0; player.data = {}; state.playerId = player.id;
  for (const s of systems) s.init(ctx);
  try {
    const plan = planWave({ wave, seed, arenaId, ruleset: 'swarm' });
    assert.ok(plan.swarm.killTarget > 0 && plan.schedule.some(e => e.enemyId === 'patrol_lawman')
      && plan.schedule.some(e => e.enemyId === 'customs_cutter'));
    const lawman = add(2, 'patrol_lawman'), cutter = add(3, 'customs_cutter'), wasp = add(4, 'wasp_swarmer');
    if (play === 'freight' || play === 'graze') lawman.data.freightHitString = freightId;
    bus.emit('run:wavePlanned', { wave, plan }); bus.emit('run:waveStarted', { wave });
    const row = { shots: 0, kills: 0, fact: false, ledgerFreight: false, bonuses: [], warnings: 0 };
    watchLawReceipts(ctx, row);
    const sink = (victim, how = 'gun') => {
      state.tick += 60; state.simTime++; victim.alive = false;
      bus.emit('entity:killed', how === 'freight'
        ? { id: victim.id, targetHostileToPlayer: true, killerId: player.id, cause: 'collision', provenance: { kind: 'collision', id: freightId } }
        : { id: victim.id, targetHostileToPlayer: true, killerId: how === 'unowned' ? null : player.id, cause: 'player_gun' });
      bus.flush();
    };
    sink(wasp); sink(lawman, play); sink(cutter);
    bus.emit('run:waveCleared', { wave, runWave: wave, completionKind: 'cohort', admitted: plan.swarm.killTarget, starved: false });
    bus.flush();
    return { ...row, alive: true, phase: 'cleanup' };
  } finally { for (const s of systems.reverse()) s.destroy(); }
}

test('a pilot-owned lethal freight kill books the law and pays a tenth of the clear purse', () => {
  const row = conduct('freight');
  assert.equal(row.fact, true);
  assert.equal(row.ledgerFreight, true);
  assert.ok(row.freightKill);
  assert.equal(row.clearPay, 950);
  assert.deepEqual(row.bonuses, [paid]);
  assert.equal(lawResult(row), null);
});

test('the same law hull shot by gun, or lost unowned, pays nothing', () => {
  for (const play of ['gun', 'unowned', 'graze']) {
    const row = conduct(play);
    assert.equal(row.fact, false);
    assert.deepEqual(row.bonuses, []);
    assert.equal(lawResult(row), 'lawman was not booked under freight');
    assert.equal(lawResult({ ...row, bonuses: [paid] }), 'paid without law under freight');
  }
});

test('a stale sighting, broken clear or wrong purse cannot confirm the trick', () => {
  const row = conduct('freight');
  for (const change of [
    { freightKill: null }, { fact: false }, { ledgerFreight: false }, { clearPay: 0 },
    { bonuses: [] }, { bonuses: [paid, paid] }, { bonuses: [{ ...paid, credits: 94 }] },
    { bonuses: [{ ...paid, wave: 18 }] }, { bonuses: [{ ...paid, line: 'Other.' }] },
    { alive: false }, { phase: 'active' }, { clear: { ...row.clear, completionKind: 'duration' } },
    { clear: { ...row.clear, starved: true } }, { clear: null },
  ]) assert.ok(lawResult({ ...row, ...change }), JSON.stringify(change));
});
