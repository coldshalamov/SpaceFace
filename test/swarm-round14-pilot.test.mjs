// A real Anchor from the opening package, with controlled lethal hits.
// Let the actual ledger, timed clear and run wallet decide what is paid.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { swarmLevel } from '../src/data/swarmMode.js';
import { runSession } from '../src/systems/runSession.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { swarmCourseTwists } from '../src/systems/swarmCourseTwists.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { materializeWaveBatch } from '../src/systems/waveMaterialization.js';
import { anchorThrow, pinnedResult, watchPinnedReceipts } from './helpers/swarmRound14.mjs';

const wave = 14, seed = 73311, arenaId = 'helios_core';

function conduct(cls = 'room', tick = 1800) {
  const sim = createSimulation({ seed, systems: [spawnBudget, runSession, survivalRewards, swarmCourseTwists] });
  const { state, bus } = sim;
  try {
    state.mode = 'flight';
    state.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed }), { wave, arenaId, phase: 'active' });
    state.playerId = sim.spawn({ type: 'ship', team: 0, isPlayer: true, pos: { x: 0, z: 0 },
      vel: { x: 0, z: 0 }, radius: 10, mass: 100, hull: 100, hullMax: 100, data: {} }).id;
    const plan = planWave({ wave, seed, arenaId, ruleset: 'swarm' });
    assert.equal(plan.completionRules.kind, 'duration');
    assert.equal(plan.swarm.durationTicks, 3600);
    const clock = dt => { state.tick = 600 + dt; state.simTime = state.tick / 60; };
    clock(0);
    bus.emit('run:wavePlanned', { wave, plan });
    bus.emit('run:waveStarted', { wave });
    noteSwarmPilotAction(state);
    const { row } = watchPinnedReceipts(sim);
    const pkg = plan.packages.find(p => p.enemyId === 'field_anchor_controller' && p.count === 1);
    assert.ok(pkg);
    const { spawnedIds } = materializeWaveBatch(sim.registry.ctx, { ...pkg, ownerId: 'survival-wave:14',
      wave, seed, arenaId, level: swarmLevel(wave), swarm: true });
    assert.equal(spawnedIds.length, 1);
    const victim = state.entities.get(spawnedIds[0]);
    clock(tick);
    victim.alive = false;
    bus.emit('entity:killed', { id: victim.id, targetHostileToPlayer: true,
      killerId: cls === 'unowned' ? null : state.playerId,
      ...(cls === 'gun' ? { cause: 'player_gun' } : { presentation: { cause: 'body_collision' } }) });
    clock(3600);
    const admitted = plan.schedule.reduce((n, e) => n + e.count, 0);
    bus.emit('run:waveCleared', { wave, runWave: wave, completionKind: 'duration', durationTicks: plan.swarm.durationTicks,
      admitted, starved: false, killed: 1, left: admitted - 1 });
    bus.flush();
    return { ...row, alive: true, phase: 'cleanup' };
  } finally { sim.dispose(); }
}

test('a physical Anchor kill at 30 seconds pays a tenth of the actual timed purse', () => {
  const row = conduct();
  assert.equal(row.clearPay, Math.round(700 / row.clear.admitted));
  assert.deepEqual(row.downed.map(k => [k.cls, k.t]), [['room', 30]]);
  const paid = { wave, line: 'Dropped an Anchor early.', credits: Math.round(row.clearPay / 10) };
  assert.deepEqual(row.bonuses, [paid]);
  assert.deepEqual(pinnedResult(row), { move: true, paid: true, missed: null, earned: true });
  for (const change of [
    { clearPay: row.clearPay + 10 }, { bonuses: [] }, { bonuses: [paid, paid] },
    { bonuses: [{ ...paid, credits: paid.credits + 1 }] }, { bonuses: [{ ...paid, wave: 13 }] },
    { downed: [] }, { ledger: null }, { ledger: [{ ...row.ledger[0], t: 29 }] },
    { clear: { ...row.clear, completionKind: 'cohort' } }, { clear: { ...row.clear, durationTicks: 1 } },
    { clear: { ...row.clear, starved: true } }, { clear: { ...row.clear, admitted: 0 } },
    { alive: false }, { phase: 'active' },
  ]) assert.ok(pinnedResult({ ...row, ...change }).missed, JSON.stringify(change));
});

test('a gun, unowned contact or a physical kill one tick late cannot earn the bonus', () => {
  for (const row of [conduct('gun'), conduct('unowned'), conduct('room', 1801)]) {
    assert.deepEqual(row.bonuses, []);
    assert.equal(pinnedResult(row).move, false);
    assert.equal(pinnedResult(row).earned, false);
  }
});

test('aim across drift and reject an immovable body or a box that grabs the Anchor too', () => {
  const state = { playerId: 1 };
  const target = { pos: { x: 120, z: 0 }, vel: { x: 0, z: 0 }, radius: 32 };
  const body = { id: 2, type: 'asteroid', pos: { x: 0, z: 0 }, vel: { x: 0, z: 15 }, radius: 12, mass: 16 };
  const cast = anchorThrow(state, target, body);
  assert.ok(cast.aim.z < cast.from.z && cast.aim.x > cast.from.x);
  const pair = { ...state, entityList: [body, { ...body, id: 3, pos: { x: 26, z: 0 } }] };
  assert.deepEqual(anchorThrow(pair, target, body).aim, target.pos);
  assert.equal(anchorThrow(state, target, { ...body, physicsBody: { dynamic: false } }), undefined);
  assert.equal(anchorThrow(state, target, { ...body, pos: { x: 80, z: 0 } }), undefined);
});
