// The Launch press must never wait forever on the sim worker: 60 s, then the failure pane.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SIM_WORKER_LAUNCH_WAIT_MS, SIM_WORKER_UNAVAILABLE_TEXT, waitForSimLaneLaunch,
} from '../src/core/simLaneLaunchWait.js';

test('a worker that never answers fails the launch at 60 s, once, and a late answer is dropped', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let resolveReady;
  const readyPromise = new Promise((resolve) => { resolveReady = resolve; });
  const calls = [];
  waitForSimLaneLaunch({
    readyPromise, onReady: () => calls.push('ready'), onFail: (why) => calls.push(`fail:${why}`),
  });
  t.mock.timers.tick(SIM_WORKER_LAUNCH_WAIT_MS - 1);
  assert.deepEqual(calls, []);
  t.mock.timers.tick(1);
  assert.deepEqual(calls, ['fail:timeout']);
  resolveReady({ ok: true });
  await Promise.resolve(); await Promise.resolve();
  assert.deepEqual(calls, ['fail:timeout'], 'a late worker cannot start a launch under the failure pane');
  assert.equal(SIM_WORKER_LAUNCH_WAIT_MS, 60_000, 'a cold worker boot on a slow laptop gets 60 s; the 180 s boot race is the real backstop');
  assert.equal(SIM_WORKER_UNAVAILABLE_TEXT, 'The opening did not finish loading. Try Launch again.');
});

test('a ready worker launches once and clears the clock; a closed or failed worker fails at once', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const calls = [];
  waitForSimLaneLaunch({ readyPromise: Promise.resolve({ ok: true }), onReady: () => calls.push('ready'), onFail: () => calls.push('fail') });
  await Promise.resolve(); await Promise.resolve();
  t.mock.timers.tick(120_000);
  assert.deepEqual(calls, ['ready'], 'a ready worker clears the clock');

  const closed = [];
  waitForSimLaneLaunch({ readyPromise: new Promise(() => {}), isClosed: () => true, onReady: () => closed.push('ready'), onFail: (w) => closed.push(w) });
  assert.deepEqual(closed, ['closed']);

  const failed = [];
  waitForSimLaneLaunch({ readyPromise: Promise.resolve({ ok: false }), onReady: () => failed.push('ready'), onFail: (w) => failed.push(w) });
  await Promise.resolve(); await Promise.resolve();
  assert.deepEqual(failed, ['failed']);
});
