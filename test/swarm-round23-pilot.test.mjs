// The production director elects the singer. Feed the actual ledger and
// award listeners controlled deaths without launching the flight harness.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { swarmCourseTwists } from '../src/systems/swarmCourseTwists.js';
import { choirResult, watchChoirReceipts } from './helpers/swarmRound23.mjs';

const wave = 23, seed = 73311, arenaId = 'helios_core';
const paid = { wave, line: 'Shot the conductor.', credits: 115 };

function conduct(play) {
  const state = createGameState(seed), bus = createBus();
  state.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed }), { wave, arenaId, phase: 'active' });
  state.tick = 600;
  state.simTime = 10;
  const ctx = { state, bus, helpers: {}, registry: { get: () => null } };
  const systems = [runSession, survivalRewards, swarmCourseTwists].map(system => Object.create(system));
  const add = (id, lootTableId = 'choir_zealot') => {
    const entity = { id, alive: true, type: 'ship', team: 1, occupantGeneration: 3,
      pos: { x: 10 * id, z: 0 }, vel: { x: 0, z: 0 }, radius: 10, mass: 40, hull: 50, hullMax: 50,
      data: { runCohort: 'survival', lootTableId, runWave: wave } };
    state.entities.set(id, entity);
    state.entityList.push(entity);
    return entity;
  };
  const player = add(1, null);
  player.team = 0;
  player.data = {};
  state.playerId = player.id;
  for (const system of systems) system.init(ctx);
  try {
    const plan = planWave({ wave, seed, arenaId, ruleset: 'swarm' });
    assert.ok(plan.swarm.killTarget > 0);
    assert.ok(plan.schedule.some(e => e.enemyId === 'choir_zealot' && e.atTick === 0 && e.count > 0));
    assert.ok(plan.swarm.roster.some(e => e.enemyId === 'wasp_swarmer'));
    const plain = add(4), singer = add(2), wasp = add(3, 'wasp_swarmer');
    bus.emit('run:wavePlanned', { wave, plan });
    bus.emit('run:waveStarted', { wave });
    const row = { turns: [], bonuses: [], shots: 0, kills: 0 };
    const spot = watchChoirReceipts(ctx, row);
    assert.equal(spot()?.id, singer.id, 'the first entry in the list is not the singer');
    function sink(victim, cls = 'gun') {
      state.tick += 60;
      state.simTime++;
      victim.alive = false;
      bus.emit('entity:killed', { id: victim.id, targetHostileToPlayer: true,
        killerId: cls === 'unowned' ? null : player.id,
        ...(cls === 'room' ? { presentation: { cause: 'body_collision' } } : { cause: 'player_gun' }) });
      bus.flush();
    }
    sink(wasp);
    if (play === 'late') sink(plain);
    sink(singer, play);
    if (play !== 'late') sink(plain);
    bus.emit('run:waveCleared', { wave, runWave: wave, completionKind: 'cohort', admitted: plan.swarm.killTarget, starved: false });
    bus.flush();
    return { ...row, alive: true, phase: 'cleanup' };
  } finally { for (const system of systems.reverse()) system.destroy(); }
}

test('the first zealot must be the elected singer, whether the gun or the room got the kill', () => {
  for (const cls of ['gun', 'room']) {
    const row = conduct(cls);
    assert.deepEqual(row.bonuses, [paid]);
    assert.deepEqual(row.turns, [{ tick: 120, atS: 2, turnOn: 'twist' }]);
    assert.equal(row.first.cls, cls);
    assert.equal(choirResult(row), null);
  }
});

test('a late or unowned singer breaks the song but pays nothing', () => {
  for (const play of ['late', 'unowned']) {
    const row = conduct(play);
    assert.equal(row.turns.length, 1);
    assert.deepEqual(row.bonuses, []);
    assert.ok(choirResult(row));
    assert.equal(choirResult({ ...row, bonuses: [paid] }), 'paid without the singer first');
  }
});

test('a recycled singer, wrong ledger, bad turn or unrelated award cannot confirm the trick', () => {
  const row = conduct('gun');
  for (const change of [
    { first: null }, { singer: { ...row.singer, gen: 7 } }, { first: { ...row.first, id: 4 } },
    { first: { ...row.first, cls: 'room' } }, { ledger: null }, { ledger: [{ loot: 'choir_zealot', cls: 'gun' }, ...row.ledger] },
    { turns: [] }, { turns: [...row.turns, ...row.turns] }, { turns: [{ ...row.turns[0], atS: 1 }] },
    { bonuses: [] }, { bonuses: [paid, paid] }, { bonuses: [{ ...paid, credits: 114 }] }, { bonuses: [{ ...paid, wave: 21 }] },
    { alive: false }, { phase: 'active' }, { clear: { ...row.clear, completionKind: 'duration' } },
  ]) assert.ok(choirResult({ ...row, ...change }), JSON.stringify(change));
});
