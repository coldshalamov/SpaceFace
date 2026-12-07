import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describeBootFailure } from '../src/ui/runtimeFailurePresenter.js';

test('a simulation worker that never comes up is named as such, and Retry asks for the main-thread lane', () => {
  for (const message of ['sim worker init timed out', 'sim worker failed to start']) {
    const spec = describeBootFailure(new Error(message));
    assert.equal(spec.code, 'BOOT_SIM_WORKER_UNAVAILABLE');
    assert.equal(spec.headline, 'The flight simulation could not start');
    assert.doesNotMatch(`${spec.fills} ${spec.detail}`, /network|connection|scenario/i,
      'a worker failure is not blamed on the network or the scenario files');
    assert.equal(spec.retrySimLane, 'main');
    assert.equal(spec.verbLabel, 'Retry');
  }
  assert.equal(describeBootFailure(new Error('Unable to load scenario contract x: HTTP 404')).code, 'BOOT_SCENARIO_UNAVAILABLE');
  assert.equal(describeBootFailure(new Error('request timed out')).code, 'BOOT_SERVICE_UNAVAILABLE');
});

test('the boot error pane retries a failed worker on the main lane, and New Game waits for the worker once', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(main, /if \(spec\.retrySimLane\) spec\.onActivate = \(\) => reloadWithSimLane\(spec\.retrySimLane\);/);
  assert.match(main, /url\.searchParams\.set\('simLane', lane\);/);
  const hoisted = main.indexOf('let simLaneStartWaiting = false;');
  const handler = main.indexOf("bus.on('game:new'");
  assert.ok(hoisted > 0 && hoisted < handler, 'the wait flag lives outside the New Game handler, so a second press is ignored');
});

test('a dead sim worker fails to the Retry screen within a minute, and expiry routes through showBootError', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const m = main.match(/const SIM_WORKER_INIT_WINDOW_MS = ([\d_]+);/);
  assert.ok(m, 'the window constant exists');
  const ms = Number(m[1].replace(/_/g, ''));
  assert.ok(ms >= 45_000 && ms <= 60_000, `window ${ms} ms must be 45-60 s (measured cold eval 5.8 s x5 = 29 s, floor 45 s)`);
  assert.match(main, /reject\(new Error\('sim worker init timed out'\)\), SIM_WORKER_INIT_WINDOW_MS/);
  assert.match(main, /bootMark\('sim-worker-ready', 'failed'\);\s*showBootError\(error\);/);
});
