import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SIM_WORKER_UNAVAILABLE_TEXT, observeSimLaneReady,
} from '../src/core/simLaneLaunchWait.js';

test('a launch press observes only the lane verdict and cannot time out on its own', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { promise, resolve } = Promise.withResolvers();
  const calls = [];
  observeSimLaneReady({ readyPromise: promise, onReady: () => calls.push('ready'), onFail: assert.fail });
  t.mock.timers.tick(180_000);
  assert.deepEqual(calls, []);
  resolve({ ok: true });
  await Promise.resolve();
  assert.deepEqual(calls, ['ready']);
  assert.match(SIM_WORKER_UNAVAILABLE_TEXT, /Try again/);
});

test('a launch cannot race a closed or failed worker', async () => {

  const closed = [];
  observeSimLaneReady({ readyPromise: new Promise(() => {}), isClosed: () => true, onReady: () => closed.push('ready'), onFail: (w) => closed.push(w) });
  assert.deepEqual(closed, ['closed']);

  const failed = [];
  observeSimLaneReady({ readyPromise: Promise.resolve({ ok: false }), onReady: () => failed.push('ready'), onFail: (w) => failed.push(w) });
  await Promise.resolve(); await Promise.resolve();
  assert.deepEqual(failed, ['failed']);
});
