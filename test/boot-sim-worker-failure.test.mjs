import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describeBootFailure } from '../src/ui/runtimeFailurePresenter.js';

test('a simulation worker that fails is named as such, and Retry restarts instead of falling to the page thread', () => {
  for (const message of ['sim worker failed to start', 'sim worker could not be created in this browser']) {
    const spec = describeBootFailure(new Error(message));
    assert.equal(spec.code, 'BOOT_SIM_WORKER_UNAVAILABLE');
    assert.equal(spec.headline, 'The flight simulation could not start');
    assert.doesNotMatch(`${spec.fills} ${spec.detail}`, /network|connection|scenario|main thread/i,
      'a worker failure is not blamed on the network, and the page thread is never offered');
    assert.equal('retrySimLane' in spec, false, 'there is no in-process lane to retry onto');
    assert.equal(spec.verbLabel, 'Retry');
  }
  const slow = describeBootFailure(new Error('sim worker took too long to start'));
  assert.equal(slow.code, 'BOOT_SIM_WORKER_TIMEOUT');
  assert.equal(slow.headline, 'The simulation is taking too long to start');
  assert.equal(slow.verbLabel, 'Restart');
  assert.equal(slow.offerQuit, true);
  assert.equal(describeBootFailure(new Error('Unable to load scenario contract x: HTTP 404')).code, 'BOOT_SCENARIO_UNAVAILABLE');
  assert.equal(describeBootFailure(new Error('request timed out')).code, 'BOOT_SERVICE_UNAVAILABLE');
});

test('New Game waits for the worker once, and a worker failure never reaches the in-process lane', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.doesNotMatch(main, /reloadWithSimLane|retrySimLane/, 'the main-lane retry is deleted');
  assert.doesNotMatch(main, /ctx\.simLane = 'main'/, 'no silent fallback to the in-process lane');
  const handler = main.slice(main.indexOf("bus.on('game:new'"), main.indexOf("bus.on('game:retryStart'"));
  assert.match(handler, /claimNewGame\([\s\S]*waitForSimLaneLaunch\([\s\S]*bindWorkerWait\(token, cancelWait\)/,
    'a single guard owns each launch from the first worker wait');
});

test('a worker that errors or closes fails at once; only a silent hang waits for the 3 minute ceiling', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const m = main.match(/const SIM_WORKER_START_CEILING_MS = ([\d_]+);/);
  assert.ok(m, 'the ceiling constant exists');
  assert.equal(Number(m[1].replace(/_/g, '')), 180_000);
  assert.doesNotMatch(main, /SIM_WORKER_INIT_WINDOW_MS|sim worker init timed out/, 'the fixed 45 s window is gone');
  assert.match(main, /new Error\('sim worker took too long to start'\)\), SIM_WORKER_START_CEILING_MS/);
  assert.match(main, /bootMark\('sim-worker-ready', 'failed'\);\s*showBootError\(error, workerRestart\);/);
  assert.match(main, /loadingPresenter\.setWorkerWait\(\{/, 'the load card carries Retry and Quit while the worker has not answered');
});
