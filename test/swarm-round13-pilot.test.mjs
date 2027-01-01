// Controlled death times pass through the real ledger, lights and awards.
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
import { ghostResult, watchGhostReceipts, watchLights } from './helpers/swarmRound13.mjs';

const wave = 13, seed = 73311, arenaId = 'helios_core';
const paid = { wave, line: 'Caught the first Ghost early.', credits: 65 };

function haunt(play) {
  const state = createGameState(seed), bus = createBus();
  state.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed }), { wave, arenaId, phase: 'active' });
  state.tick = 600; state.simTime = 10;
  const ctx = { state, bus, helpers: {}, registry: { get: () => null } };
  const systems = [runSession, survivalRewards, swarmCourseTwists].map(system => Object.create(system));
  const add = (id, lootTableId = 'quiet_ghost') => {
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
    assert.ok(plan.swarm.killTarget > 0);
    assert.ok(plan.schedule.some(e => e.enemyId === 'quiet_ghost' && e.count > 0));
    const ghost = add(2), wasp = add(3, 'wasp_swarmer'), other = add(4);
    bus.emit('run:wavePlanned', { wave, plan });
    const lights = watchLights(bus);
    if (play === 'joined') {
      bus.emit('run:waveStarted', { wave });
      const mark = { wave, simTime: state.simTime };
      ctx.sim = { registry: { get: name => name === 'survivalRun' ? { lastControl: () => mark } : null } };
      state.tick++;
      state.simTime += 1 / 60;
    }
    const { row } = watchGhostReceipts(ctx, lights);
    if (play !== 'joined') bus.emit('run:waveStarted', { wave });
    function sink(victim, cls, ticks) {
      state.tick = 600 + ticks;
      state.simTime = 10 + ticks / 60;
      victim.alive = false;
      bus.emit('entity:killed', { id: victim.id, targetHostileToPlayer: true,
        killerId: cls === 'unowned' ? null : player.id,
        ...(cls === 'room' ? { presentation: { cause: 'body_collision' } } : { cause: 'player_gun' }) });
    }
    sink(wasp, 'gun', 120);
    if (play === 'light') {
      const rows = [{ kind: 'quiet_ghost', credited: true, cause: 'direct',
        level: 1, threat: { baseScore: 20, credits: 10 }, x: 0, z: 0 }];
      const batch = { wave, rewardWallet: 'run', rows, removedCount: 1 };
      const close = openLightKillReceipt({ state }, batch);
      try { bus.emit('light:killed', batch); } finally { close(); }
    } else if (play !== 'none') {
      sink(ghost, play, play === 'late' ? 901 : play === 'bell' ? 900 : 300);
      sink(other, 'gun', play === 'unowned' ? 360 : 920);
    }
    bus.emit('run:waveCleared', { wave, runWave: wave, completionKind: 'cohort', admitted: plan.swarm.killTarget, starved: false });
    bus.flush();
    return { ...row, alive: true, phase: 'cleanup' };
  } finally { for (const system of systems.reverse()) system.destroy(); }
}

test('Lights Out pays a first Ghost at the fifteen-second boundary, by gun or room, including light rows', () => {
  for (const play of ['gun', 'room', 'bell', 'light']) {
    const row = haunt(play);
    assert.deepEqual(row.bonuses, [paid], play);
    assert.deepEqual(row.lights[0], { level: 0.25, fadeS: 2, reason: 'swarm_lights_out' });
    assert.equal(row.lights.at(-1).reason, 'swarm_lights_restore');
    assert.equal(row.opening[0].cls, play === 'room' ? 'room' : 'gun');
    assert.equal(row.opening[0].t, play === 'bell' ? 15 : play === 'light' ? 2 : 5);
    assert.deepEqual(ghostResult(row), { move: true, paid: true, missed: null, earned: true });
  }
});

test('joining after the dim request preserves the wave clock and only reports the light change seen', () => {
  const row = haunt('joined');
  assert.equal(row.opening[0].t, 5);
  assert.deepEqual(row.lights.map(e => e.reason), ['swarm_lights_out', 'swarm_lights_restore']);
  assert.equal(ghostResult(row).earned, true);
});

test('one tick late, nobody’s kill before the pilot’s, and an empty Ghost list never earn the trick', () => {
  for (const play of ['late', 'unowned', 'none']) {
    const row = haunt(play);
    assert.deepEqual(row.bonuses, [], play);
    assert.equal(ghostResult(row).move, false, play);
    assert.equal(ghostResult({ ...row, bonuses: [paid] }).missed, 'paid without an early first Ghost');
  }
});

test('Lights Out needs matching witnessed time, credit, clear and award', () => {
  const row = haunt('gun'), [first] = row.opening;
  for (const change of [
    { opening: [] }, { opening: [{ ...first, cls: 'room' }] }, { opening: [{ ...first, t: first.t + 1 / 60 }] },
    { ledger: null }, { ledger: [{ ...first, t: 16 }] }, { ledger: [{ ...first, t: -1 }] },
    { bonuses: [] }, { bonuses: [paid, paid] }, { bonuses: [{ ...paid, credits: 64 }] }, { bonuses: [{ ...paid, wave: 12 }] },
    { bonuses: [{ ...paid, line: 'Not the first Ghost.' }] }, { alive: false }, { phase: 'active' },
    { clear: { ...row.clear, completionKind: 'duration' } }, { clear: { ...row.clear, starved: true } },
  ]) assert.equal(ghostResult({ ...row, ...change }).earned, false, JSON.stringify(change));
});
