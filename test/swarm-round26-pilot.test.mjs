// Materialize both Warden wings. Control only the deaths and clear so
// the shipped clock, reward classification and wallet decide the bonus.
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
import { umbrellaResult, watchUmbrellaReceipts, wingTarget } from './helpers/swarmRound26.mjs';

const wave = 26, seed = 73311, arenaId = 'helios_core';
const paid = { wave, line: 'Two Wardens in ten seconds.', credits: 130 };

function conduct(gap, first = 'gun', second = 'gun') {
  const sim = createSimulation({ seed, systems: [spawnBudget, runSession, survivalRewards, swarmCourseTwists] });
  const { state, bus } = sim;
  try {
    state.mode = 'flight';
    state.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed }), { wave, arenaId, phase: 'active' });
    state.playerId = sim.spawn({ type: 'ship', team: 0, isPlayer: true, pos: { x: 0, z: 0 },
      vel: { x: 0, z: 0 }, radius: 10, mass: 100, hull: 100, hullMax: 100, data: {} }).id;
    const plan = planWave({ wave, seed, arenaId, ruleset: 'swarm' });
    assert.equal(plan.completionRules.kind, 'cohort');
    bus.emit('run:wavePlanned', { wave, plan });
    bus.emit('run:waveStarted', { wave });
    noteSwarmPilotAction(state);
    const row = watchUmbrellaReceipts(sim);
    const wings = plan.packages.filter(p => p.enemyId === 'warden_escort');
    assert.equal(wings.length, 2);
    const [left, right] = wings.map(pkg => {
      const { spawnedIds } = materializeWaveBatch(sim.registry.ctx, { ...pkg, ownerId: 'survival-wave:26',
        wave, seed, arenaId, level: swarmLevel(wave), swarm: true });
      assert.equal(spawnedIds.length, 1);
      return state.entities.get(spawnedIds[0]);
    });
    function sink(victim, cls, tick) {
      state.tick = tick;
      state.simTime = tick / 60;
      victim.alive = false;
      bus.emit('entity:killed', { id: victim.id, targetHostileToPlayer: true,
        killerId: cls === 'unowned' ? null : state.playerId,
        ...(cls === 'room' ? { presentation: { cause: 'body_collision' } } : { cause: 'player_gun' }) });
      bus.flush();
    }
    sink(left, first, 60);
    sink(right, second, 60 + gap);
    bus.emit('run:waveCleared', { wave, runWave: wave, completionKind: 'cohort',
      admitted: plan.swarm.killTarget, starved: false });
    bus.flush();
    return { ...row, alive: true, phase: 'cleanup' };
  } finally { sim.dispose(); }
}

test('both Warden hulls pay at the ten-second limit, gun or physical kill', () => {
  for (const row of [conduct(600), conduct(600, 'room', 'gun'), conduct(0, 'gun', 'room')]) {
    assert.deepEqual(row.bonuses, [paid]);
    assert.equal(row.paired, true);
    assert.equal(umbrellaResult(row), null);
  }
});

test('one tick late or either Warden unowned clears without the bonus', () => {
  for (const row of [conduct(601), conduct(60, 'unowned'), conduct(60, 'gun', 'unowned')]) {
    assert.deepEqual(row.bonuses, []);
    assert.equal(row.paired, false);
    assert.ok(umbrellaResult(row));
    assert.equal(umbrellaResult({ ...row, bonuses: [paid] }), 'paid without the pair');
  }
});

test('duplicate lives, mismatched observations and incorrect receipts cannot confirm the pair', () => {
  const row = conduct(300), [a, b] = row.wardens;
  for (const change of [
    { wardens: [] }, { wardens: [a, { ...b, id: a.id, gen: a.gen }] },
    { wardens: [a, { ...b, tick: b.tick + 1 }] }, { wardens: [{ ...a, cls: 'room' }, b] },
    { ledger: null }, { bonuses: [] }, { bonuses: [paid, paid] }, { bonuses: [{ ...paid, credits: 129 }] },
    { bonuses: [{ ...paid, wave: 25 }] }, { bonuses: [{ ...paid, line: 'Split the seam.' }] },
    { alive: false }, { phase: 'active' }, { clear: { ...row.clear, completionKind: 'duration' } },
    { clear: { ...row.clear, starved: true } }, { clear: { ...row.clear, admitted: 0 } },
  ]) assert.ok(umbrellaResult({ ...row, ...change }), JSON.stringify(change));
});

test('focus stays on one Warden through a crossing, then returns to ordinary fire when both are gone', () => {
  const a = { data: { lootTableId: 'warden_escort' } }, b = { data: a.data }, other = { data: {} };
  assert.equal(wingTarget([other, a, b]), a);
  assert.equal(wingTarget([other, b, a], a), a);
  assert.equal(wingTarget([other, b], a), b);
  assert.equal(wingTarget([other], b), other);
  assert.equal(wingTarget([], other), undefined);
});
