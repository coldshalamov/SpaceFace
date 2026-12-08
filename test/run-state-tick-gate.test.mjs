// One Swarm run gate (lean sim D2).
// liveSwarmRun / liveSwarmRunUntilEnded in runState are the shared gates the Swarm
// systems read through; the private copies in the Swarm systems are gone. The broader,
// ruleset-agnostic liveSurvivalRun / isLiveSurvivalRun gate (W5) is shared the same way.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  createRunState,
  isLiveSurvivalRun,
  liveSurvivalRun,
  liveSwarmRun,
  liveSwarmRunUntilEnded,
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

test('a corrupted envelope is refused on the very next read', () => {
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
    assert.equal(liveSwarmRun(state), null, `${key} corruption is refused on the same tick`);
    assert.equal(liveSwarmRunUntilEnded(state), null);
    run[key] = good;
    assert.equal(liveSwarmRun(state), run, `${key} restored reads live again`);
  }
  run.strayKey = 1;
  assert.equal(liveSwarmRun({ tick: 41, run }), null, 'an unknown key is refused');
  delete run.strayKey;
  assert.equal(liveSwarmRun({ tick: 41, run }), run);
});

// The broader, ruleset-agnostic Survival gate (W5): eight private copies became
// liveSurvivalRun / isLiveSurvivalRun in runState.

test('the live survival gate is ruleset-agnostic and refuses dead or foreign runs', () => {
  const run = createRunState({ kind: 'survival', ruleset: 'scored', seed: 9 });
  run.phase = 'active';
  const state = { tick: 3, run };
  assert.equal(liveSurvivalRun(state), run, 'a scored (non-Swarm) survival run is live');
  assert.equal(isLiveSurvivalRun(state), true);

  const swarm = swarmRun(11);
  assert.equal(liveSurvivalRun({ tick: 3, run: swarm }), swarm, 'a Swarm run is live too');

  run.phase = 'ended';
  assert.equal(liveSurvivalRun(state), run, 'an ended run is still live for the base gate');

  run.phase = 'inactive';
  assert.equal(liveSurvivalRun(state), null, 'an inactive run is refused');
  assert.equal(isLiveSurvivalRun(state), false);

  run.phase = 'active';
  run.kind = 'adventure';
  assert.equal(liveSurvivalRun(state), null, 'non-survival runs are refused');
  assert.equal(isLiveSurvivalRun(state), false);
  run.kind = 'survival';

  assert.equal(liveSurvivalRun(null), null);
  assert.equal(isLiveSurvivalRun(null), false);
  assert.equal(liveSurvivalRun({ tick: 1, run: null }), null);
  assert.equal(liveSurvivalRun({ tick: 1, run: [] }), null, 'array runs are refused');
  assert.equal(isLiveSurvivalRun({ tick: 1 }), false);
});

test('a corrupted survival envelope is refused on the next read', () => {
  const run = createRunState({ kind: 'survival', ruleset: 'scored', seed: 3 });
  run.phase = 'active';
  const state = { tick: 70, run };
  assert.equal(liveSurvivalRun(state), run);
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
    // The verdict is memoized per tick; the next tick re-validates the envelope.
    state.tick += 1;
    assert.equal(liveSurvivalRun(state), null, `${key} corruption is refused`);
    run[key] = good;
    state.tick += 1;
    assert.equal(liveSurvivalRun(state), run, `${key} restored reads live again`);
  }
  run.strayKey = 1;
  state.tick += 1;
  assert.equal(liveSurvivalRun(state), null, 'an unknown key is refused');
  delete run.strayKey;
  state.tick += 1;
  assert.equal(liveSurvivalRun(state), run);
});

test('only runState.js defines the live survival gate', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const gitGrep = (args) => {
    try {
      return execFileSync('git', ['grep', '-l', '--untracked', ...args], {
        cwd: root,
        encoding: 'utf8',
      });
    } catch (err) {
      if (err.status === 1) return ''; // git grep exits 1 when nothing matches
      throw err;
    }
  };

  const definitions = gitGrep(['-E', 'function[[:space:]]+(live|isLive)SurvivalRun\\b', '--', 'src'])
    .split(/\r?\n/).filter(Boolean).sort();
  assert.deepEqual(definitions, ['src/core/runState.js'],
    'the live survival gate has one definition; private copies are gone');

  const callers = [
    'src/systems/survivalAnnounce.js',
    'src/systems/survivalArena.js',
    'src/systems/survivalDraft.js',
    'src/systems/survivalResults.js',
    'src/systems/survivalRun.js',
    'src/systems/survivalWave.js',
    'src/systems/aftermathWrecks.js',
    'src/systems/combatOutcome.js',
  ];
  const readers = gitGrep(['-E', '\\b(live|isLive)SurvivalRun\\b', '--', ...callers])
    .split(/\r?\n/).filter(Boolean).sort();
  assert.deepEqual(readers, [...callers].sort(),
    'every survival system reads the shared gate');

  const legacy = gitGrep(['\\bliveSurvivalRunFor\\b', '--', 'src']).trim();
  assert.equal(legacy, '', 'the liveSurvivalRunFor copy is gone');
});

test('a corrupted survival envelope is refused on the same tick it is written', () => {
  const run = swarmRun(13);
  const state = { tick: 60, run };
  assert.equal(liveSurvivalRun(state), run);
  assert.equal(isLiveSurvivalRun(state), true);
  const breaks = [
    ['phase', 'bogus'],
    ['schemaVersion', 99],
    ['seed', 1.5],
    ['wave', 2.5],
    ['credits', NaN],
    ['modifiers', 'bad'],
  ];
  for (const [key, bad] of breaks) {
    const good = run[key];
    run[key] = bad;
    assert.equal(liveSurvivalRun(state), null, `${key} corruption is refused on the same tick`);
    assert.equal(isLiveSurvivalRun(state), false);
    run[key] = good;
    assert.equal(liveSurvivalRun(state), run, `${key} restored reads live again`);
  }
});
