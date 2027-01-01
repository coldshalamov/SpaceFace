// Use the real plan, kill classification, round ledger and wallet. No flight boot.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { swarmCourseTwists } from '../src/systems/swarmCourseTwists.js';
import { crossing, foremanResult, watchForeman } from './helpers/swarmRound15.mjs';

const wave = 15, seed = 73311, arenaId = 'helios_core';
const plan = planWave({ wave, seed, arenaId, ruleset: SWARM_RULESET });

function fight(t, play = 'rock') {
  const state = createGameState(seed), bus = createBus();
  function ship(lootTableId, occupantGeneration) {
    const e = { id: state.nextEntityId++, occupantGeneration, alive: true, type: 'ship', team: lootTableId ? 2 : 1,
      pos: { x: 100, z: 100 }, vel: { x: 0, z: 0 }, radius: 10, mass: 40, hull: 50, hullMax: 50,
      data: lootTableId ? { runCohort: 'survival', lootTableId } : {} };
    state.entities.set(e.id, e);
    state.entityList.push(e);
    return e;
  }
  const pilot = ship(null, 1);
  state.playerId = pilot.id;
  state.tick = 0;
  state.simTime = 0;
  state.run = Object.assign(createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed }), { wave, arenaId, phase: 'active' });
  const ctx = { state, bus, pilot, helpers: {}, registry: { get: () => null } };
  runSession.init(ctx);
  survivalRewards.init(ctx);
  swarmCourseTwists.init(ctx);
  t.after(() => { swarmCourseTwists.destroy(); survivalRewards.destroy(); runSession.destroy(); });
  const row = watchForeman(ctx);
  const emit = (name, payload) => { bus.emit(name, payload); bus.flush(); };
  emit('run:wavePlanned', { wave, plan });
  emit('run:waveStarted', { wave });
  const boss = ship('mirrorjaw_foreman', 2), rock = ship(null, 3);
  boss.data.boss = { kind: 'swarm', wave: play === 'wrong wave' ? 14 : wave };
  if (play === 'unstamped') delete rock.occupantGeneration;
  rock.type = play === 'wreck' ? 'wreck' : 'asteroid';
  state.tick = 6;
  state.simTime = 0.1;
  boss.alive = false;
  boss.hull = 0;
  emit('entity:killed', { id: boss.id, targetHostileToPlayer: true, killerId: play === 'unowned' ? null : pilot.id,
    impactorId: rock.id, impactorGeneration: play === 'stale' ? 2 : rock.occupantGeneration ?? null,
    ...(play === 'gun' ? { cause: 'player_gun' } : { presentation: { cause: 'body_collision' } }) });
  emit('run:waveCleared', { wave, runWave: wave, completionKind: 'cohort', starved: false, admitted: plan.swarm.killTarget });
  return { ...row, alive: true, phase: 'cleanup' };
}

test('R15 one credited rock finish pays 75 Scrap on top of the 750 clear', t => {
  const row = fight(t);
  assert.equal(row.clearPay, 750);
  const paid = { wave, line: 'Rocked the Foreman to sleep.', credits: 75 };
  assert.deepEqual(row.bonuses, [paid]);
  assert.equal(foremanResult(row).earned, true);
  for (const bonuses of [[], [paid, paid], [{ ...paid, wave: 14 }], [{ ...paid, line: 'other' }], [{ ...paid, credits: 74 }]]) {
    const result = foremanResult({ ...row, bonuses });
    assert.equal(result.move, true);
    assert.equal(result.paid, false);
    assert.equal(result.earned, false);
  }
  for (const change of [{ alive: false }, { phase: 'active' }, { clear: { ...row.clear, starved: true } },
    { ledger: [] }, { hits: [] }, { clear: { ...row.clear, admitted: 0 } }]) {
    const result = foremanResult({ ...row, ...change });
    assert.equal(result.paid, true);
    assert.equal(result.earned, false);
  }
});

test('R15 accepts a rock without a generation when the impact is unstamped too', t => {
  assert.equal(foremanResult(fight(t, 'unstamped')).earned, true);
});

for (const play of ['gun', 'unowned', 'wrong wave', 'wreck', 'stale']) {
  test('R15 no rock bonus for ' + play, t => {
    const row = fight(t, play);
    if (play === 'stale') assert.equal(row.ledger[0].by, null);
    assert.deepEqual(row.bonuses, []);
    assert.equal(foremanResult(row).move, false);
    assert.equal(foremanResult(row).earned, false);
  });
}

test('R15 cut needs closing speed and a crossing inside both radii', () => {
  const boss = { pos: { x: 50, z: 0 }, vel: { x: 20, z: 0 }, radius: 15 };
  const rock = { pos: { x: 0, z: 0 }, vel: { x: 220, z: 0 }, radius: 10 };
  assert.equal(crossing(rock, boss), true);
  assert.equal(crossing({ ...rock, pos: { x: 0, z: 26 } }, boss), false);
  assert.equal(crossing({ ...rock, vel: { x: -220, z: 0 } }, boss), false);
  assert.equal(crossing({ ...rock, vel: { x: 100, z: 0 } }, boss), false);
});
