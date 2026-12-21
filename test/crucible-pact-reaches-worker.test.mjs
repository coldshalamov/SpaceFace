import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { economy } from '../src/systems/economy.js';
import { runSession } from '../src/systems/runSession.js';
import { ships } from '../src/systems/ships.js';
import { clearQueuedChallenge, peekQueuedChallenge } from '../src/systems/survivalMutators.js';
import {
  dailySeedForDateKey, normalizeSwarmResume, resetCrucibleMetaForTests,
} from '../src/systems/survivalRecords.js';
import { BLOCK_RULESET, survivalRun } from '../src/systems/survivalRun.js';
import {
  buildSwarmAgainRequest, clearCrucibleSetup, crucibleSetupFor, requestCrucibleRun, swarmResumeSetup,
} from '../src/ui/crucibleLaunch.js';
import { applySandboxSetup } from '../src/ui/sandbox/sandboxSetup.js';
import { applyRunShareCode, doorRunShareCode } from '../src/ui/screens/shareCode.js';

afterEach(() => {
  clearCrucibleSetup();
  clearQueuedChallenge();
  resetCrucibleMetaForTests();
});

function door(extras, seed = 90210) {
  const setup = crucibleSetupFor({ starterId: 'kinetic_baseline', seed });
  assert.ok(setup.ok);
  return { ...setup.value, ...extras };
}

function launch(setup, ruleset = SWARM_RULESET) {
  const page = createBus();
  let config;
  page.on('game:new', (options) => { config = options.crucibleSetup; });
  assert.equal(requestCrucibleRun(page, setup, ruleset), true);
  assert.ok(config?.survivalSetup);
  assert.equal(peekQueuedChallenge(), null, 'the page must not prime the simulated worker');

  // Only the serialized game:new options reach the simulation. Observe the queue
  // before runSession handles the request, since run:started consumes it immediately.
  const cfg = JSON.parse(JSON.stringify(config));
  const state = createGameState(cfg.seed);
  const bus = createBus();
  let queuedAtBegin;
  bus.on('run:beginRequested', () => { queuedAtBegin = peekQueuedChallenge(); });
  const systems = { economy, ships, runSession, survivalRun };
  const ctx = { state, bus, helpers: {}, registry: { get: (id) => systems[id] } };
  economy.init(ctx);
  ships.init(ctx);
  economy.newGame();
  ships.newGame();
  runSession.init(ctx);
  survivalRun.init(ctx);
  const result = applySandboxSetup(ctx, cfg);
  assert.equal(result.ok, true, result.reason);
  assert.equal(state.run.kind, 'survival');
  assert.notEqual(state.run.phase, 'inactive');
  return { run: state.run, cfg, queuedAtBegin };
}

test('Pact and trial choices cross game:new and replace the opening lesson', () => {
  const { run, cfg } = launch(door({
    challengeMutators: ['no_reroll', 'one_hull', 'one_weapon'],
    challengeRuleset: SWARM_RULESET,
    openingLesson: true,
  }));
  assert.deepEqual(run.arenaMutators, ['no_reroll', 'one_hull', 'one_weapon']);
  assert.notEqual(cfg.openingLesson, true);
});

test('Again replays the Pact through a new launch without locking the original seed', () => {
  const first = launch(door({ challengeMutators: ['no_reroll'], challengeRuleset: SWARM_RULESET }));
  const retry = buildSwarmAgainRequest();
  const { run } = launch(retry.setup, retry.ruleset);
  assert.notEqual(run.seed, first.run.seed);
  assert.deepEqual(run.arenaMutators, ['no_reroll']);
});

test('a daily explicitly selects Swarm even from the block door', () => {
  const dailyDateKey = '2026-12-14';
  const setup = door({ dailyDateKey, challengeMutators: [], challengeRuleset: SWARM_RULESET },
    dailySeedForDateKey(dailyDateKey));
  const { run } = launch(setup, BLOCK_RULESET);
  assert.equal(run.ruleset, SWARM_RULESET);
  assert.equal(run.telemetry.dailyDateKey, dailyDateKey);
});

test('a shared block with a date keeps its own ruleset and mutators', () => {
  const { run } = launch(door({
    dailyDateKey: '2026-12-14', challengeRuleset: BLOCK_RULESET, challengeMutators: ['one_weapon'],
  }), BLOCK_RULESET);
  assert.equal(run.ruleset, BLOCK_RULESET);
  assert.deepEqual(run.arenaMutators, ['one_weapon']);
});

test('a shared Pact naming the deleted Boss Circuit plays as Swarm with its Pact kept', () => {
  const { code } = doorRunShareCode({
    starterId: 'kinetic_baseline', seed: 90210, arenaId: 'helios_core',
    ruleset: 'boss_circuit', mutators: ['one_hull'],
  });
  const share = applyRunShareCode(code);
  // FND-PLAY-BETWEEN-RUNS deleted the boss_circuit ruleset; the code folds onto Swarm.
  assert.notEqual(share.ruleset, 'boss_circuit');
  const { run } = launch(door({
    challengeMutators: share.mutators, challengeRuleset: share.ruleset,
  }, share.seed), share.ruleset);
  assert.equal(run.ruleset, SWARM_RULESET);
  assert.deepEqual(run.arenaMutators, ['one_hull']);
});

test('Resume starts with the saved rules and no queued challenge', () => {
  const { seed, arenaId, hullId, loadout } = door();
  const resume = normalizeSwarmResume({
    seed, arenaId, wave: 3, ruleset: SWARM_RULESET, ship: { defId: hullId, loadout },
    run: { wave: 2, arenaMutators: ['one_hull'] },
  });
  const { run, queuedAtBegin } = launch({
    ...swarmResumeSetup(resume), challengeMutators: ['no_reroll'], challengeRuleset: SWARM_RULESET,
  });
  assert.equal(queuedAtBegin, null);
  assert.deepEqual(run.arenaMutators, ['one_hull']);
});
