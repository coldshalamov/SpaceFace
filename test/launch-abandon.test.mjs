import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createRunTransitionGuard } from '../src/core/runTransitionGuard.js';
import { createWorkerRestartSession, installGameStartRecovery } from '../src/core/gameStartRecovery.js';
import { waitForSimLaneLaunch, SIM_WORKER_UNAVAILABLE_CODE } from '../src/core/simLaneLaunchWait.js';

test('a failed wait releases its claim and a superseded failure cannot retry a second launch', async () => {
  const bus = createBus(), guard = createRunTransitionGuard();
  const stale = installGameStartRecovery(bus);
  installGameStartRecovery(bus, { guard, currentGeneration: () => guard.generation });
  stale();
  const waits = [], starts = [];
  bus.on('game:new', setup => {
    const token = guard.claimNewGame(setup);
    assert.ok(token);
    const ready = Promise.withResolvers();
    waits.push({ token, ready, setup });
    guard.bindWorkerWait(token, waitForSimLaneLaunch({
      readyPromise: ready.promise, onReady: () => starts.push(token), onFail: assert.fail,
    }));
  });
  bus.on('game:exitToMenu', () => guard.begin('menu'));
  const setup = { starter: 'hitch', crucibleSetup: { arenaId: 'cryo', seed: 52 } };
  bus.emit('game:new', setup);
  const failure = { transitionGeneration: waits[0].token.generation, stage: 'entering-flight' };
  bus.emit('game:startFailed', failure);
  bus.emit('game:retryStart');
  assert.equal(waits.length, 2);
  assert.deepEqual(waits[1].setup, setup);
  assert.notEqual(waits[0].token.generation, waits[1].token.generation);
  bus.emit('game:startFailed', failure);
  bus.emit('game:retryStart');
  assert.equal(waits.length, 2);
  bus.emit('game:exitToMenu');
  for (const { ready } of waits) ready.resolve({ ok: true });
  await Promise.resolve();
  assert.deepEqual(starts, []);
  assert.equal(guard.commit(waits[1].token, assert.fail), false);
});

test('dead lane retries preserve the selected setup in the tab and Back cancels a queued restart', () => {
  const bus = createBus(), tab = new Map();
  let restart, reloads = 0, launches = 0;
  const view = {
    sessionStorage: {
      getItem: key => tab.get(key), setItem: (key, value) => tab.set(key, value),
      removeItem: key => tab.delete(key),
    },
    location: { reload() { reloads++; } }, setTimeout(fn) { restart = fn; },
  };
  const workerRestart = createWorkerRestartSession(view);
  installGameStartRecovery(bus, { workerRestart });
  bus.on('game:new', () => { launches++; });
  const setup = { starter: 'wasp', crucibleSetup: { arenaId: 'cryo', seed: 51 } };
  bus.emit('game:new', setup);
  setup.crucibleSetup.seed = 99;
  waitForSimLaneLaunch({
    isClosed: () => true, onReady: assert.fail,
    onFail: () => bus.emit('game:startFailed', { code: SIM_WORKER_UNAVAILABLE_CODE }),
  });
  bus.emit('game:retryStart');
  bus.emit('game:retryStart');
  assert.equal(launches, 1, 'no re-entry on the dead lane');
  assert.deepEqual(createWorkerRestartSession(view).pending.checkpoint.newGame,
    { starter: 'wasp', crucibleSetup: { arenaId: 'cryo', seed: 51 } });
  bus.emit('game:exitToMenu');
  restart();
  assert.equal(reloads, 0);
  assert.equal(createWorkerRestartSession(view).pending, null);
});
