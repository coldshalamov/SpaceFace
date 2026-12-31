// One Swarm run gate (lean sim D2).
// liveSwarmRun / liveSwarmRunUntilEnded in runState are the shared gates the Swarm
// systems read through; the private copies in the Swarm systems are gone.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  createRunState,
  liveSwarmRun,
  liveSwarmRunUntilEnded,
  validateRunDelta,
  validateRunState,
  validateRunStateForTick,
} from '../src/core/runState.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { isSwarmRuleset } from '../src/systems/survivalSwarm.js';
import { liveSwarmRun as reexportedGate } from '../src/systems/playerModifiers.js';

function swarmRun(seed = 7) {
  const run = createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed });
  run.phase = 'active';
  return run;
}

test('the gate ruleset literal matches the Swarm ruleset id', () => {
  const run = swarmRun();
  assert.equal(isSwarmRuleset(run.ruleset), true);
  assert.equal(liveSwarmRun({ tick: 1, run }), run,
    'runState keeps its own ruleset literal; it must stay equal to SWARM_RULESET');
});

test('the shared gate admits live Swarm runs and refuses the rest', () => {
  const run = swarmRun();
  const state = { tick: 5, run };
  assert.equal(liveSwarmRun(state), run);
  assert.equal(liveSwarmRunUntilEnded(state), run);
  assert.equal(reexportedGate, liveSwarmRun, 'playerModifiers re-exports the one gate');

  run.phase = 'ended';
  assert.equal(liveSwarmRun(state), run, 'an ended run is still live for the base gate');
  assert.equal(liveSwarmRunUntilEnded(state), null, 'the until-ended gate refuses it');

  run.phase = 'inactive';
  assert.equal(liveSwarmRun(state), null);
  assert.equal(liveSwarmRunUntilEnded(state), null);

  run.phase = 'active';
  run.ruleset = 'scored';
  assert.equal(liveSwarmRun(state), null, 'other rulesets are refused');
  assert.equal(liveSwarmRunUntilEnded(state), null);
  run.ruleset = SWARM_RULESET;
  run.kind = 'adventure';
  assert.equal(liveSwarmRun(state), null, 'non-survival runs are refused');
  assert.equal(liveSwarmRunUntilEnded(state), null);
  run.kind = 'survival';

  assert.equal(liveSwarmRun(null), null);
  assert.equal(liveSwarmRun({ tick: 1, run: null }), null);
  assert.equal(liveSwarmRun({ tick: 1, run: [] }), null);
});

test('a run broken in place is refused by the next step, and a repaired one reads live at once', () => {
  const run = swarmRun();
  const state = { tick: 40, run };
  assert.equal(liveSwarmRun(state), run);
  const breaks = [
    ['phase', 'bogus'],
    ['schemaVersion', 99],
    ['seed', 1.5],
    ['wave', 2.5],
    ['credits', NaN],
    ['modifiers', 'bad'],
    ['telemetry', []],
  ];
  for (const [key, bad] of breaks) {
    const good = run[key];
    run[key] = bad;
    assert.equal(liveSwarmRun(state), run, `${key}: this step was already checked`);
    state.tick += 1;
    assert.equal(liveSwarmRun(state), null, `${key} corruption is refused by the next step`);
    assert.equal(liveSwarmRunUntilEnded(state), null);
    run[key] = good;
    assert.equal(liveSwarmRun(state), run, `${key} restored reads live again`);
  }
  run.strayKey = 1;
  assert.equal(liveSwarmRun({ tick: 41, run }), null, 'an unknown key is refused');
  delete run.strayKey;
  assert.equal(liveSwarmRun({ tick: 41, run }), run);
});

test('live reads and commits agree on optional, reordered and inherited run fields', () => {
  const check = (run, ok) => {
    assert.equal(validateRunState(run).ok, ok);
    assert.equal(validateRunDelta(run, []).ok, ok);
    assert.equal(validateRunStateForTick(run, ++tick).ok, ok);
  };
  let tick = 41;
  const run = swarmRun();
  check(run, true);
  run.retireToken = undefined;
  check(run, false);
  delete run.retireToken;
  check(run, true);
  check(Object.fromEntries(Object.entries(run).reverse()), true);
  const inherited = Object.assign(Object.create({ telemetry: {} }), swarmRun());
  delete inherited.telemetry;
  check(inherited, false);
});

test('a fork of a run found clean this tick is clean this tick, and one that is not carries nothing', () => {
  const run = createRunState();
  run.telemetry = { deep: { rows: [{ a: 1 }] } };
  assert.equal(validateRunStateForTick(run, 7).ok, true);
  const fork = { ...run, style: { ...run.style } };
  assert.equal(validateRunDelta(fork, ['style'], run, 7).ok, true);
  // What the walk would have found stays unseen until the next tick, as it does for the run itself.
  run.telemetry.deep.rows.push(new Map());
  assert.equal(validateRunStateForTick(fork, 7).ok, true, 'shared with the walk the first run had');
  assert.equal(validateRunStateForTick(fork, 8).ok, false, 'and walked again next tick');
  assert.equal(validateRunDelta({ ...fork, style: { bad: () => 1 } }, ['style'], run, 7).ok, false);
  const late = { ...run, style: { ...run.style } };
  validateRunDelta(late, ['style'], run, 9);
  assert.equal(validateRunStateForTick(late, 9).ok, false, 'an older tick proves nothing');
});
