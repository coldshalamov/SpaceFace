// The real ledger and award listeners decide whether the death order pays.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openLightKillReceipt } from '../src/combat/rewardEligibility.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { swarmCourseTwists } from '../src/systems/swarmCourseTwists.js';
import { umbrellaResult, watchUmbrellaReceipts } from './helpers/swarmRound11.mjs';

const wave = 11, seed = 73311, arenaId = 'helios_core';
const paid = { wave, line: 'Closed the umbrella early.', credits: 55 };

function conduct(play) {
  const state = createGameState(seed), bus = createBus();
  state.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed }), { wave, arenaId, phase: 'active' });
  state.tick = 600; state.simTime = 10;
  const ctx = { state, bus, helpers: {}, registry: { get: () => null } };
  const systems = [runSession, survivalRewards, swarmCourseTwists].map(system => Object.create(system));
  const add = (id, lootTableId) => {
    const entity = { id, alive: true, type: 'ship', team: 1, occupantGeneration: 3,
      pos: { x: 10 * id, z: 0 }, vel: { x: 0, z: 0 }, radius: 10, mass: 40, hull: 50, hullMax: 50,
      data: { runCohort: 'survival', lootTableId, runWave: wave } };
    state.entities.set(id, entity);
    state.entityList.push(entity);
    return entity;
  };
  const player = add(1, null);
  Object.assign(player, { team: 0, data: {} });
  state.playerId = player.id;
  try {
    for (const system of systems) system.init(ctx);
    const plan = planWave({ wave, seed, arenaId, ruleset: 'swarm' });
    assert.ok(plan.swarm.killTarget > 0 && plan.schedule.some(e => e.enemyId === 'warden_escort' && e.count > 0));
    bus.emit('run:wavePlanned', { wave, plan });
    bus.emit('run:waveStarted', { wave });
    const { row } = watchUmbrellaReceipts(ctx);
    let nextId = 2;
    function sink(kind, cls = 'gun') {
      const victim = add(nextId++, kind);
      state.tick += 60;
      state.simTime++;
      victim.alive = false;
      bus.emit('entity:killed', { id: victim.id, targetHostileToPlayer: true,
        killerId: cls === 'unowned' ? null : player.id,
        ...(cls === 'room' ? { presentation: { cause: 'body_collision' } } : { cause: 'player_gun' }) });
    }
    if (play === 'light') {
      const rows = ['wasp_swarmer', 'lancer_sniper', 'warden_escort'].map(kind => ({
        kind, credited: true, cause: 'direct', threat: { baseScore: 20, credits: 10 }, level: 1, x: 0, z: 0,
      }));
      const batch = { wave, rewardWallet: 'run', rows, removedCount: rows.length };
      const close = openLightKillReceipt({ state }, batch);
      try { bus.emit('light:killed', batch); } finally { close(); }
    } else {
      sink('wasp_swarmer', 'unowned');
      sink(play === 'second' ? 'warden_escort' : 'lancer_sniper', play === 'second' ? 'unowned' : 'gun');
      if (play === 'fourth') sink('wasp_swarmer');
      sink('warden_escort', play === 'second' ? 'gun' : play);
      sink('wasp_swarmer');
    }
    bus.emit('run:waveCleared', { wave, runWave: wave, completionKind: 'cohort', admitted: plan.swarm.killTarget, starved: false });
    bus.flush();
    return { ...row, alive: true, phase: 'cleanup' };
  } finally { for (const system of systems.reverse()) system.destroy(); }
}

test('the third casualty can be a credited Warden, even after an unowned Warden or in a light batch', () => {
  for (const play of ['gun', 'room', 'second', 'light']) {
    const row = conduct(play);
    assert.deepEqual(row.bonuses, [paid], play);
    assert.equal(row.opening[2].loot, 'warden_escort');
    assert.equal(row.opening[2].cls, play === 'room' ? 'room' : 'gun');
    assert.deepEqual(umbrellaResult(row), { move: true, paid: true, missed: null, earned: true }, play);
  }
});

test('an unowned casualty spends a slot, a fourth or unowned Warden cannot earn the trick', () => {
  for (const play of ['fourth', 'unowned']) {
    const row = conduct(play);
    assert.deepEqual(row.bonuses, [], play);
    assert.equal(umbrellaResult(row).move, false);
    assert.equal(umbrellaResult({ ...row, bonuses: [paid] }).missed, 'paid without an early credited Warden');
  }
});

test('the observed order, the kill ledger and one correct Warden payment must agree', () => {
  const row = conduct('gun');
  const [a, b, c] = row.opening;
  for (const change of [
    { opening: [a, c, b] }, { opening: [a, b, { ...c, cls: 'room' }] }, { opening: [a, b] },
    { ledger: null }, { ledger: [row.ledger[0], row.ledger[2], row.ledger[1]] },
    { bonuses: [] }, { bonuses: [paid, paid] }, { bonuses: [{ ...paid, credits: 54 }] }, { bonuses: [{ ...paid, wave: 10 }] },
    { alive: false }, { phase: 'active' }, { clear: { ...row.clear, completionKind: 'duration' } },
    { clear: { ...row.clear, starved: true } },
  ]) assert.equal(umbrellaResult({ ...row, ...change }).earned, false, JSON.stringify(change));
  const lost = umbrellaResult({ ...row, alive: false, ledger: null, bonuses: [] });
  assert.ok(lost.move && !lost.paid && !lost.earned);
});
