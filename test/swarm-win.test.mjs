// C01-01 — a Swarm run can be won at round thirty.
//
// The Pit is a finite course. Clearing round thirty — its champion dead and the round's
// remaining enemies down — ends the run as a win; dying inside that round stays a loss.
// The record counts the win once and holds the line's fastest sim time.
import test from 'node:test';
import assert from 'node:assert/strict';

import { SURVIVAL_WAVE_INTRO_TICKS } from '../src/systems/survivalRun.js';
import { loadCrucibleMeta } from '../src/systems/survivalRecords.js';
import { resultTitle } from '../src/ui/screens/crucible.js';
import { SWARM_RULESET, isSwarmBossWave, swarmBossFor } from '../src/data/swarmMode.js';
import { swarmStartAtRound } from '../src/data/swarmLadder.js';
import { SEED, ARENA, FINAL, boot, step, named, transition, liveCohort, clearedWave } from './helpers/swarmVictoryScenario.mjs';

// The same owner stack the real route runs: runSession writes the phase, survivalRun walks it,
// survivalWave owns the round and calls it cleared, survivalResults settles the record.

/** The run has flown twenty-nine rounds; the next pick launches the last one. */
function beginAtFinalRound(h) {
  h.bus.emit('run:beginRequested', {
    kind: 'survival', ruleset: SWARM_RULESET, seed: SEED, arenaId: ARENA,
  });
  transition(h, 'loadout', 'draft');
  assert.equal(h.state.run.phase, 'draft');
  h.state.run.wave = FINAL - 1;
  h.bus.emit('run:breathEndRequested', { wave: FINAL - 1, runToken: h.state.run.retireToken });
  step(h, SURVIVAL_WAVE_INTRO_TICKS + 8);
  assert.equal(h.state.run.phase, 'active');
  assert.equal(h.state.run.wave, FINAL);
}

/** Kill every body the round fields until its owner calls it cleared. */
function clearTheRound(h, wave = FINAL) {
  for (let i = 0; i < 40000 && !clearedWave(h, wave); i++) {
    for (const e of liveCohort(h)) {
      e.alive = false;
      h.bus.emit('entity:killed', { id: e.id, tick: h.state.tick });
      h.bus.emit('entity:destroyed', { id: e.id, tick: h.state.tick });
    }
    step(h);
  }
  assert.ok(clearedWave(h, wave), `round ${wave} never called itself cleared`);
}

/** Drive a live round-30 fight to the win: cohort resolved, cleanup walked, victory landed. */
function runToVictory(h) {
  beginAtFinalRound(h);
  const plan = named(h, 'run:wavePlanned').find((e) => e.payload.wave === FINAL)?.payload?.plan;
  assert.ok(plan && !plan.error, 'round 30 plans');
  assert.equal(plan.swarm.bossId, 'forge_regent', 'the Forge Regent holds round thirty');
  assert.equal(plan.swarm.boss, true);
  assert.equal(plan.swarm.requireBoss, true, 'the champion is owed as a real kill');
  clearTheRound(h);
  for (let i = 0; i < 600 && h.state.run.phase !== 'victory'; i++) step(h);
  assert.equal(h.state.run.phase, 'victory', 'the cleared last round lands the win');
}

test('the course is thirty rounds and round thirty belongs to the Forge Regent', () => {
  assert.equal(FINAL, 30, 'the Pit ends at thirty');
  for (const wave of [5, 10, 15, 20, 25, 30]) {
    assert.equal(isSwarmBossWave(wave), true, `round ${wave} is a champion`);
  }
  for (const wave of [1, 4, 6, 9, 11, 24, 26, 29]) {
    assert.equal(isSwarmBossWave(wave), false, `round ${wave} is not`);
  }
  const order = [5, 10, 15, 20, 25, 30].map((wave) => swarmBossFor(wave).id);
  assert.deepEqual(order, [
    'iron_maw', 'corsair_wing', 'mirrorjaw_foreman', 'yardmaster', 'the_anvil', 'forge_regent',
  ], 'the design bosses hold their authored rounds');
  // The dev route check the packet asks for: ?swarmRound=30 opens on the final fight.
  const start = swarmStartAtRound('30');
  assert.equal(start.startWave, FINAL, '?swarmRound=30 opens on the last round');
  assert.equal(swarmBossFor(start.startWave).id, 'forge_regent', 'the route reaches the boss');
});

test('clearing round thirty — champion and every body it fields — wins the run', () => {
  const h = boot();
  runToVictory(h);
  const results = named(h, 'run:resultsReady');
  const result = results.at(-1).payload;
  assert.equal(result.outcome, 'victory', 'the run ends as a win');
  assert.equal(result.wave, FINAL);
  assert.equal(resultTitle(result), 'The pit is yours');
  // No endless play: after the win the machine never plans a thirty-first round.
  step(h, 120);
  assert.equal(h.state.run.phase, 'victory');
  assert.equal(named(h, 'run:wavePlanned').some((e) => e.payload.wave > FINAL), false);
});

test('dying inside round thirty is still a loss', () => {
  const h = boot();
  beginAtFinalRound(h);
  h.bus.emit('run:endRequested', { outcome: 'defeat', reason: 'dead', tick: h.state.tick });
  const result = named(h, 'run:resultsReady').at(-1).payload;
  assert.equal(result.outcome, 'defeat');
  assert.equal(h.state.run.phase, 'ended');
  assert.equal(resultTitle(result), 'Run over', 'the loss keeps today’s screen');
});

test('the record counts the win once and keeps the line’s fastest sim time', () => {
  const h = boot();
  runToVictory(h);
  const meta = loadCrucibleMeta(h.storage);
  const rows = Object.values(meta.records.byKey);
  assert.equal(rows.length, 1, 'the win writes exactly one record line');
  assert.equal(rows[0].victories, 1, 'records count the win once');
  assert.equal(rows[0].attempts, 1);
  assert.ok(Number.isFinite(rows[0].bestWinTimeS) && rows[0].bestWinTimeS > 0,
    'the win time is filed');
  assert.equal(meta.records.lifetime.victories, 1);
  // A loss on the same line bumps attempts and never the win count.
  h.bus.emit('run:transitionRequested',
    { expectedPhase: 'victory', nextPhase: 'inactive', reason: 't', tick: 0 });
  h.bus.emit('run:beginRequested', {
    kind: 'survival', ruleset: SWARM_RULESET, seed: SEED, arenaId: ARENA,
  });
  transition(h, 'loadout', 'draft');
  h.state.run.wave = FINAL - 1;
  h.bus.emit('run:breathEndRequested', { wave: FINAL - 1, runToken: h.state.run.retireToken });
  step(h, SURVIVAL_WAVE_INTRO_TICKS + 8);
  assert.equal(h.state.run.phase, 'active');
  h.bus.emit('run:endRequested', { outcome: 'defeat', reason: 'dead', tick: h.state.tick });
  const after = loadCrucibleMeta(h.storage);
  const row = Object.values(after.records.byKey)[0];
  assert.equal(row.victories, 1, 'a loss never touches the win count');
  assert.equal(row.attempts, 2);
  assert.equal(after.records.lifetime.victories, 1);
});
