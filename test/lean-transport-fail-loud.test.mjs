// Lean transport fails loud, never silent. The worker-local lane publishes only through the lean
// table, so (1) a worker whose lean transport is not on must fail the lane at `ready`, not step
// and publish nothing, and (2) a worker error always reaches main as a plain message (main reads
// no reply ring, so a record posted there would vanish and leave a frozen world with no overlay).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';

const SCENARIO = JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8'));
const WORKER = new URL('../src/core/wholeSimBrowserWorker.js', import.meta.url);
delete process.env.SF_RENDER_PATH;

function laneFixture(t) {
  const posts = [], bus = createBus();
  let receive;
  const state = { mode: 'flight', entities: new Map(), entityList: [], settings: { controls: { mouse: {} } },
    meta: { seed: 4242 }, input: {}, ui: { screenStack: [] }, tick: 0, simTime: 0, accumulator: 0, timeScale: 1 };
  const failures = [];
  bus.on?.('sim:laneFailed', (payload) => failures.push(payload));
  const lane = createSimLaneRuntime({ state, bus, registry: {},
    flags: { lane: 'worker', warnings: [], sab: false }, clockMode: 'worker-local',
    channelFactory: () => ({ post: (message) => posts.push(structuredClone(message)),
      onMessage: (handler) => { receive = handler; }, terminate() {} }),
  });
  t.after(() => lane.close());
  lane.readyPromise?.catch?.(() => {});
  return { lane, posts, failures, receive: (message) => receive(message) };
}

test('a ready without a lean block fails the lane loudly', (t) => {
  const f = laneFixture(t);
  f.receive({ kind: 'ready', seq: f.posts[0].seq });
  assert.equal(f.lane.runner.isClosed(), true, 'the lane is closed, not silently idle');
  assert.match(f.lane.getDiagnostics().error ?? '', /lean transport unavailable/);
});

test('a ready whose lean transport is off names the worker-side cause', (t) => {
  const f = laneFixture(t);
  f.receive({ kind: 'ready', seq: f.posts[0].seq,
    leanTransport: { enabled: false, ringMode: null, renderTable: false, initError: 'ring too small', tableError: null } });
  assert.equal(f.lane.runner.isClosed(), true);
  assert.match(f.lane.getDiagnostics().error ?? '', /lean transport unavailable.*ring too small/);
});

test('a ready with lean on keeps the lane open', (t) => {
  const f = laneFixture(t);
  f.receive({ kind: 'ready', seq: f.posts[0].seq, leanTransport: { enabled: true, ringMode: 'spill', renderTable: false } });
  assert.equal(f.lane.runner.isClosed(), false);
  assert.equal(f.lane.getDiagnostics().error, null);
});

test('a worker error message closes the lane with its text', (t) => {
  const f = laneFixture(t);
  f.receive({ kind: 'ready', seq: f.posts[0].seq, leanTransport: { enabled: true, ringMode: 'spill', renderTable: false } });
  f.receive({ kind: 'error', message: 'tick blew up', stack: null });
  assert.equal(f.lane.runner.isClosed(), true);
  assert.match(f.lane.getDiagnostics().error ?? '', /tick blew up/);
});

async function startWorker(tag) {
  const previousSelf = globalThis.self;
  const posts = [];
  globalThis.self = { postMessage(message) { posts.push(message); } };
  await import(`${WORKER.href}?${tag}-${Date.now()}`);
  const onmessage = globalThis.self.onmessage;
  return {
    posts,
    send: (data) => onmessage({ data }),
    restore() { if (previousSelf === undefined) delete globalThis.self; else globalThis.self = previousSelf; },
  };
}

async function waitFor(predicate, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() >= deadline) throw new Error('timed out waiting for the worker');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

// Init is all-or-nothing: a ring the producer cannot attach rejects init with an error carrying
// the init seq (and its native receipt), never a `ready` with lean off. Main then fails the lane
// from that same error, so the player sees the failure instead of a frozen world.
test('a worker whose ring cannot start rejects init with an error and main fails the lane', { timeout: 120000 }, async (t) => {
  const f = laneFixture(t);
  const { seq, attemptId, incarnation } = f.posts[0];
  const worker = await startWorker('ring-fail');
  t.after(() => worker.restore());
  // A four-byte buffer is not a valid event ring: the producer constructor throws.
  worker.send({ kind: 'init', seq, attemptId, incarnation, profile: 'production', clockMode: 'worker-local', timeScale: 0,
    seed: 4242, settings: {}, scenarioContract: SCENARIO, eventRing: new ArrayBuffer(4) });
  // Wait for whichever answer comes first, so a regression to `ready` fails here instead of hanging.
  await waitFor(() => worker.posts.some((message) => message.kind === 'ready' || message.kind === 'error'));
  assert.equal(worker.posts.some((message) => message.kind === 'ready'), false, 'a failed init never posts ready');
  const error = worker.posts.find((message) => message.kind === 'error');
  assert.equal(error.seq, seq, 'the error answers the init directive');
  assert.match(error.message, /lean transport init failed: sim event ring/);
  assert.deepEqual(error.nativeReceipt, { attemptId, incarnation });

  // Feed the worker's own error to main as the reply to its init: the lane closes and ready rejects.
  let rejected = null;
  f.lane.readyPromise.catch((reason) => { rejected = reason; });
  f.receive({ ...error, nativeReceipt: { ...error.nativeReceipt, incarnation: 'retired' } });
  assert.equal(f.lane.runner.isClosed(), false, 'an old worker cannot retire the current lane');
  f.receive(error);
  await Promise.resolve();
  assert.equal(f.lane.runner.isClosed(), true, 'the lane is closed, not silently idle');
  assert.match(f.lane.getDiagnostics().error ?? '', /lean transport init failed/);
  assert.ok(rejected, 'readyPromise rejects so boot does not wait forever');

  worker.send({ kind: 'shutdown', seq: 'bye' });
  await waitFor(() => worker.posts.some((message) => message.seq === 'bye'));
});
