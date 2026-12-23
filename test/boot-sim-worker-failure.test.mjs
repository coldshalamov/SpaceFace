import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describeBootFailure } from '../src/ui/runtimeFailurePresenter.js';
import { createBus } from '../src/core/eventBus.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';

test('a simulation worker that fails is named as such, and Retry restarts instead of falling to the page thread', () => {
  for (const message of ['sim worker failed to start', 'sim worker could not be created in this browser']) {
    const spec = describeBootFailure(new Error(message));
    assert.equal(spec.code, 'BOOT_SIM_WORKER_UNAVAILABLE');
    assert.equal(spec.headline, 'The flight simulation could not start');
    assert.doesNotMatch(`${spec.fills} ${spec.detail}`, /network|connection|scenario|main thread/i,
      'a worker failure is not blamed on the network, and the page thread is never offered');
    assert.equal('retrySimLane' in spec, false, 'there is no in-process lane to retry onto');
    assert.equal(spec.verbLabel, 'Try again');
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
  const handler = main.slice(main.indexOf("bus.on('game:new'"), main.indexOf("bus.on('game:exitToMenu'", main.indexOf("bus.on('game:new'")));
  assert.match(handler,
    /claimNewGame\([\s\S]*observeSimLaneReady\(\{[\s\S]*readyPromise: simulation\.readyPromise,[\s\S]*bindWorkerWait\(token, cancelWait\)/,
    'a single guard owns each launch from the first worker wait, on the lane ready promise');
  assert.doesNotMatch(handler, /timeoutMs/, 'the launch observer owns no timer of its own');
});

test('a worker error fails the lane at once and reaches the worker failure pane, never the page thread', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let fail = null;
  const lane = createSimLaneRuntime({
    state: { entities: new Map(), entityList: [], settings: {}, meta: { seed: 1 },
      tick: 0, simTime: 0, accumulator: 0, timeScale: 1, ui: { screenStack: [] } },
    registry: {}, bus: createBus(),
    flags: { lane: 'worker', warnings: [], sab: false },
    channelFactory: () => ({
      post() {},
      onMessage() {},
      onError(handler) { fail = handler; },
      terminate() {},
    }),
  });
  assert.ok(lane, 'the worker lane constructs');
  t.after(() => lane.close());
  let outcome = null;
  lane.readyPromise.then(
    () => { outcome = 'ready'; },
    (error) => { outcome = error; },
  );
  assert.equal(typeof fail, 'function', 'the lane subscribes to channel errors');
  fail({ message: 'worker module failed' });
  await Promise.resolve(); await Promise.resolve();
  assert.ok(outcome instanceof Error, 'a worker error rejects readiness at once, without firing any timer');
  assert.match(outcome.message, /sim worker error: worker module failed/);
  const spec = describeBootFailure(outcome);
  assert.equal(spec.code, 'BOOT_SIM_WORKER_UNAVAILABLE');
  assert.equal(spec.headline, 'The flight simulation could not start');
  assert.equal(spec.verbLabel, 'Try again');
  assert.equal('retrySimLane' in spec, false, 'there is no in-process lane to retry onto');
  assert.equal(lane.getDiagnostics().closed, true, 'the failed lane closes');
});
