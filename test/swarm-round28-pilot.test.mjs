// Feed the real ledger and purse three controlled deaths; no flight launch.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { SWARM_DROP_DEFS } from '../src/data/swarmDrops.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { swarmCourseTwists } from '../src/systems/swarmCourseTwists.js';
import { blackFridayResult, watchBlackFridayReceipts } from './helpers/swarmRound28.mjs';

const wave = 28, seed = 73311, arenaId = 'helios_core';
const paid = { wave, line: 'Three kinds of scrap.', credits: 140 };
const trio = [['warden_escort', 'room'], ['wasp_swarmer', 'room'], ['corsair_raider', 'room']];

function conduct(plays) {
  const state = createGameState(seed), bus = createBus();
  state.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed }), { wave, arenaId, phase: 'active' });
  state.tick = 0; state.simTime = 0;
  const ctx = { state, bus, helpers: {}, registry: { get: () => null } };
  const systems = [runSession, survivalRewards, swarmCourseTwists].map(system => Object.create(system));
  const add = (id, lootTableId) => {
    const entity = { id, alive: true, type: 'ship', team: 1, occupantGeneration: 3,
      pos: { x: 100 * id, z: 800 }, vel: { x: 140, z: 0 }, radius: 20, mass: 80, hull: 100, hullMax: 100,
      data: { runCohort: 'survival', lootTableId, runWave: wave } };
    state.entities.set(id, entity);
    state.entityList.push(entity);
    return entity;
  };
  const player = add(1, null);
  player.team = 0; player.data = {};
  state.playerId = player.id;
  const victims = plays.map(([kind], i) => add(i + 2, kind));
  for (const system of systems) system.init(ctx);
  try {
    const plan = planWave({ wave, seed, arenaId, ruleset: 'swarm' });
    assert.equal(plan.completionRules.kind, 'cohort');
    bus.emit('run:wavePlanned', { wave, plan });
    const row = { shots: 0, kills: 0, bonuses: [], downed: [], drops: [], turns: [], catches: 0, releases: 0 };
    watchBlackFridayReceipts(ctx, row);
    bus.on('swarm:dropRequested', e => { if (e.wave === wave && e.reason === 'swarm:black_friday') row.drops.push(e.dropId); });
    bus.emit('run:waveStarted', { wave });
    bus.flush();
    function sink(victim, cls) {
      state.tick += 60; state.simTime++;
      victim.alive = false;
      bus.emit('entity:killed', { id: victim.id, targetHostileToPlayer: true,
        killerId: cls === 'unowned' ? null : player.id,
        ...(cls === 'room' ? { presentation: { cause: 'body_collision' } } : { cause: 'player_gun' }) });
      bus.flush();
    }
    plays.forEach(([, cls], i) => sink(victims[i], cls));
    bus.emit('run:waveCleared', { wave, runWave: wave, completionKind: 'cohort', admitted: plan.swarm.killTarget, starved: false });
    bus.flush();
    return { ...row, alive: true, phase: 'cleanup' };
  } finally { for (const system of systems.reverse()) system.destroy(); }
}

test('three different hulls by room pay a tenth of the 1400 clear purse', () => {
  const row = conduct(trio);
  assert.equal(row.drops.length, SWARM_DROP_DEFS.length);
  assert.equal(new Set(row.drops).size, SWARM_DROP_DEFS.length);
  assert.equal(row.clearPay, 1400);
  assert.deepEqual(row.bonuses, [paid]);
  assert.deepEqual([...new Set(row.downed.filter(k => k.cls === 'room').map(k => k.loot))].sort(),
    ['corsair_raider', 'warden_escort', 'wasp_swarmer']);
  assert.equal(blackFridayResult(row), null);
});

test('a repeat kind, a gun kill or an unowned death earns nothing', () => {
  for (const plays of [
    [['warden_escort', 'room'], ['wasp_swarmer', 'room'], ['wasp_swarmer', 'room']],
    [['warden_escort', 'room'], ['wasp_swarmer', 'room'], ['corsair_raider', 'gun']],
    [['warden_escort', 'room'], ['wasp_swarmer', 'room'], ['corsair_raider', 'unowned']],
  ]) {
    const row = conduct(plays);
    assert.deepEqual(row.bonuses, []);
    assert.equal(blackFridayResult(row), 'fewer than three kinds by room');
    assert.equal(blackFridayResult({ ...row, bonuses: [paid] }), 'paid without three room kinds');
  }
});

test('a mismatched ledger, bad clear or wrong award cannot confirm the trick', () => {
  const row = conduct(trio);
  for (const change of [
    { ledger: null }, { downed: [] }, { downed: [...row.downed].reverse() },
    { bonuses: [] }, { bonuses: [paid, paid] }, { bonuses: [{ ...paid, credits: 139 }] },
    { bonuses: [{ ...paid, wave: 27 }] }, { bonuses: [{ ...paid, line: 'Two Wardens in ten seconds.' }] },
    { clearPay: 0 }, { alive: false }, { phase: 'active' },
    { clear: { ...row.clear, completionKind: 'duration' } }, { clear: { ...row.clear, starved: true } },
    { clear: { ...row.clear, admitted: 0 } }, { clear: { ...row.clear, wave: 27 } },
  ]) assert.ok(blackFridayResult({ ...row, ...change }), JSON.stringify(change));
});
