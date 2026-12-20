import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { installGameStartRecovery } from '../src/core/gameStartRecovery.js';
import { SIM_WORKER_UNAVAILABLE_CODE } from '../src/core/simLaneLaunchWait.js';

import { createLoadSession } from '../src/core/loadSession.js';

test('worker replacement attaches the original token after cloning and forgets it before restart (T4)', () => {
  const bus = createBus();
  const launches = [], checkpoints = [];
  let attempts = 0;
  installGameStartRecovery(bus, {
    retryStartingWorker: () => ++attempts === 1,
    workerRestart: { restart(checkpoint) { checkpoints.push(checkpoint); return true; } },
  });
  bus.on('game:load', payload => launches.push(payload));
  const requirement = createLoadSession().beginRequirement({ generation: 1, arrival: 'a', contextEpoch: 0 });
  bus.emit('game:load', { slot: 'quick' });
  const retry = () => {
    bus.emit('game:startFailed', { code: SIM_WORKER_UNAVAILABLE_CODE });
    requirement.fail('restore', new Error('worker unavailable'));
    requirement.retry();
    const replayToken = requirement.snapshot().replayToken;
    bus.emit('game:retryStart', { replayToken });
    return replayToken;
  };
  const token = retry();
  assert.ok(token);
  assert.equal(launches[1].replayToken, token);
  retry();
  assert.deepEqual(checkpoints, [{ load: { slot: 'quick' } }]);
});

test('Retry repeats the failed public intent once with its original options', () => {
  const bus = createBus();
  const dispose = installGameStartRecovery(bus);
  const launches = [];
  bus.on('game:new', (payload) => launches.push(payload));
  const options = { seed: 42, starter: 'miner', newGamePlus: { slot: 'auto' } };
  bus.emit('game:new', options);
  options.newGamePlus.slot = 'wrong';
  bus.emit('game:retryStart');
  assert.equal(launches.length, 1, 'cannot duplicate a still-running launch');
  bus.emit('game:startFailed', { error: 'texture upload failed' });
  bus.emit('game:retryStart');
  bus.emit('game:retryStart');
  assert.equal(launches.length, 2);
  assert.equal(launches[1].newGamePlus.slot, 'auto');
  assert.equal(launches[1].seed, 42);
  dispose();
});

test('Continue Retry reloads the same slot; explicit Back cancels the retry', () => {
  const bus = createBus();
  const dispose = installGameStartRecovery(bus);
  const loads = [];
  bus.on('game:load', (payload) => loads.push(payload));
  bus.emit('game:load', { slot: 'manual-2' });
  bus.emit('game:startFailed');
  bus.emit('game:retryStart');
  assert.deepEqual(loads, [{ slot: 'manual-2' }, { slot: 'manual-2' }]);
  bus.emit('game:startFailed');
  bus.emit('game:exitToMenu');
  bus.emit('game:retryStart');
  assert.equal(loads.length, 2);
  dispose();
});

test('Retry whose worker replacement throws, with no fallback, fails once non-retryably with the actual error', () => {
  const bus = createBus();
  const boom = new Error('replacement exploded');
  let attempts = 0;
  const dispose = installGameStartRecovery(bus, {
    retryStartingWorker() { attempts++; throw boom; },
  });
  const launches = [], failures = [];
  bus.on('game:new', (payload) => launches.push(payload));
  bus.on('game:startFailed', (payload) => failures.push(payload));
  const options = { seed: 42, starter: 'miner', newGamePlus: { slot: 'auto' } };
  bus.emit('game:new', options);
  options.newGamePlus.slot = 'wrong';
  bus.emit('game:startFailed', { code: SIM_WORKER_UNAVAILABLE_CODE, error: 'lane died' });
  failures.length = 0;
  bus.emit('game:retryStart');
  assert.equal(attempts, 1);
  assert.equal(launches.length, 1, 'no second game:new is sent to the dead sink');
  assert.equal(failures.length, 1, 'exactly one terminal failure is returned');
  assert.equal(failures[0].code, SIM_WORKER_UNAVAILABLE_CODE);
  assert.equal(failures[0].retryable, false);
  assert.equal(failures[0].error, boom, 'the failure carries the actual thrown error');
  assert.equal(failures[0].text,
    'SpaceFace could not restart this flight. Go back to the menu and launch again.');
  bus.emit('game:retryStart');
  assert.equal(attempts, 1, 'a non-retryable failure cannot attempt the replacement again');
  assert.equal(launches.length, 1);
  assert.equal(failures.length, 1, 'no duplicate failure is emitted');
  dispose();
});

test('Retry whose worker replacement throws falls back to workerRestart once with the original options', () => {
  const bus = createBus();
  const boom = new Error('replacement exploded');
  let attempts = 0;
  const checkpoints = [];
  const dispose = installGameStartRecovery(bus, {
    retryStartingWorker() { attempts++; throw boom; },
    workerRestart: {
      restart(checkpoint) { checkpoints.push(checkpoint); return true; },
    },
  });
  const launches = [], failures = [];
  bus.on('game:new', (payload) => launches.push(payload));
  bus.on('game:startFailed', (payload) => failures.push(payload));
  const options = { seed: 7, starter: 'wasp', crucibleSetup: { arenaId: 'cryo', seed: 51 } };
  bus.emit('game:new', options);
  options.starter = 'wrong';
  options.crucibleSetup.seed = 99;
  bus.emit('game:startFailed', { code: SIM_WORKER_UNAVAILABLE_CODE, error: 'lane died' });
  failures.length = 0;
  bus.emit('game:retryStart');
  assert.equal(attempts, 1);
  assert.equal(launches.length, 1, 'the throwing replacement is not replayed onto the dead sink');
  assert.deepEqual(checkpoints, [{
    newGame: { seed: 7, starter: 'wasp', crucibleSetup: { arenaId: 'cryo', seed: 51 } },
  }], 'the fallback receives the defensively cloned original options');
  assert.deepEqual(failures, [], 'an accepted fallback reports no terminal failure yet');
  bus.emit('game:retryStart');
  assert.equal(attempts, 1);
  assert.equal(checkpoints.length, 1, 'the fallback is not invoked a second time');
  assert.equal(launches.length, 1);
  dispose();
});

test('Retry whose replacement throws and whose fallback refuses fails once with the actual error', () => {
  const bus = createBus();
  const boom = new Error('replacement exploded');
  let attempts = 0;
  const checkpoints = [];
  const dispose = installGameStartRecovery(bus, {
    retryStartingWorker() { attempts++; throw boom; },
    workerRestart: {
      restart(checkpoint) { checkpoints.push(checkpoint); return false; },
    },
  });
  const launches = [], failures = [];
  bus.on('game:load', (payload) => launches.push(payload));
  bus.on('game:startFailed', (payload) => failures.push(payload));
  bus.emit('game:load', { slot: 'manual-2' });
  bus.emit('game:startFailed', { code: SIM_WORKER_UNAVAILABLE_CODE, error: 'lane died' });
  failures.length = 0;
  bus.emit('game:retryStart');
  assert.equal(attempts, 1);
  assert.deepEqual(checkpoints, [{ load: { slot: 'manual-2' } }]);
  assert.equal(launches.length, 1, 'no second game:load is sent to the dead sink');
  assert.equal(failures.length, 1);
  assert.equal(failures[0].code, SIM_WORKER_UNAVAILABLE_CODE);
  assert.equal(failures[0].retryable, false);
  assert.equal(failures[0].error, boom);
  assert.equal(failures[0].text,
    'SpaceFace could not restart this flight. Go back to the menu and launch again.');
  bus.emit('game:retryStart');
  assert.equal(checkpoints.length, 1);
  assert.equal(failures.length, 1, 'the refusal is reported exactly once');
  dispose();
});

test('a successful worker replacement still replays the original selected options', () => {
  const bus = createBus();
  let attempts = 0;
  const dispose = installGameStartRecovery(bus, {
    retryStartingWorker() { attempts++; return true; },
  });
  const launches = [], failures = [];
  bus.on('game:new', (payload) => launches.push(payload));
  bus.on('game:startFailed', (payload) => failures.push(payload));
  const options = { seed: 11, starter: 'hitch', crucibleSetup: { arenaId: 'helios_core', seed: 52 } };
  bus.emit('game:new', options);
  options.crucibleSetup.seed = 99;
  bus.emit('game:startFailed', { code: SIM_WORKER_UNAVAILABLE_CODE, error: 'lane died' });
  failures.length = 0;
  bus.emit('game:retryStart');
  assert.equal(attempts, 1);
  assert.equal(launches.length, 2);
  assert.deepEqual(launches[1],
    { seed: 11, starter: 'hitch', crucibleSetup: { arenaId: 'helios_core', seed: 52 } });
  assert.deepEqual(failures, [], 'a working replacement emits no failure');
  dispose();
});
