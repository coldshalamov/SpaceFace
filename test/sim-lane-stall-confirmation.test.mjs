import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { laneRpc } from '../src/core/simLaneCommands.js';

async function fixture(t) {
  let clock = 0;
  const performanceDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'performance');
  Object.defineProperty(globalThis, 'performance', { configurable: true, value: { now: () => clock } });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const posts = [];
  let onMessage;
  const bus = createBus();
  const resumeSignals = [];
  bus.on('sim:resume', payload => resumeSignals.push(payload));
  const state = { entities: new Map(), entityList: [], settings: {}, meta: { seed: 1 },
    tick: 0, simTime: 0, accumulator: 0, timeScale: 1, ui: { screenStack: [] } };
  const lane = createSimLaneRuntime({
    state, bus,
    registry: {},
    flags: { lane: 'worker', warnings: [], sab: false },
    channelFactory: () => ({
      post: (msg) => posts.push(msg),
      onMessage: (handler) => { onMessage = handler; },
      terminate() {},
    }),
  });
  t.after(() => {
    lane.close();
    if (performanceDescriptor) Object.defineProperty(globalThis, 'performance', performanceDescriptor);
    else delete globalThis.performance;
  });
  onMessage({ kind: 'ready', seq: posts[0].seq, leanTransport: { enabled: true, ringMode: 'spill', renderTable: false } });
  await lane.readyPromise;
  lane.runner.stepOnce();
  const firstFlight = posts.at(-1);
  return {
    lane, state, posts, firstFlight, receive: onMessage,
    resumeSignals,
    advanceWall: (ms) => { clock += ms; },
    dispatch: (ms = 100) => { clock += ms; t.mock.timers.tick(ms); },
  };
}

test('a genuinely wedged worker still closes after five seconds of responsive browser dispatch', async (t) => {
  const f = await fixture(t);
  for (let i = 0; i < 49; i++) f.dispatch();
  assert.equal(f.lane.runner.isClosed(), false);
  f.dispatch();
  t.mock.timers.tick(0);
  assert.equal(f.lane.runner.isClosed(), true);
  assert.throws(() => f.lane.runner.stepOnce(), /clock command stalled >5000ms/);
});

test('a blocked interval postpones but cannot forgive a worker that remains wedged after dispatch resumes', async (t) => {
  const f = await fixture(t);
  f.advanceWall(15000);
  t.mock.timers.tick(100);
  for (let i = 0; i < 48; i++) f.dispatch();
  assert.equal(f.lane.runner.isClosed(), false);
  f.dispatch();
  t.mock.timers.tick(0);
  assert.equal(f.lane.runner.isClosed(), true);
});

test('closing the lane cancels the pending watchdog callback', async (t) => {
  const f = await fixture(t);
  f.lane.close();
  f.advanceWall(15000);
  t.mock.timers.tick(15000);
  assert.equal(f.lane.getDiagnostics().error, null);
});

test('ordinary lane teardown observes cancelled RPCs without hiding real RPC failures', async (t) => {
  const f = await fixture(t);
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  try {
    const observed = laneRpc('teardownObserved', {});
    // This models a UI-side fire-and-forget command that is still queued when
    // the presentation runtime closes.  The returned promise is intentionally
    // left without a caller rejection handler.
    laneRpc('teardownIgnored', {});
    f.lane.close();
    await assert.rejects(observed, (error) => (
      error instanceof Error && error.message === 'sim lane closed'
    ));
    for (let i = 0; i < 2; i++) await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(unhandled, [],
      'normal teardown cancellation does not surface as a page-level rejection');
  } finally {
    process.removeListener('unhandledRejection', onUnhandled);
  }
});
