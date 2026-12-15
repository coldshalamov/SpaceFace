import test from 'node:test';
import { readFileSync } from 'node:fs';
import { observeSimLaneReady } from '../src/core/simLaneLaunchWait.js';
import { describeBootFailure } from '../src/ui/runtimeFailurePresenter.js';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { resolveSimLaneFlags, createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { createLeanWorkerHarness } from '../scripts/test-kit/leanWorkerHarness.mjs';
import { bindSabEnvelopeChannel } from '../src/sim/runtime/simSabEnvelope.js';
import { createSimTestHost } from '../src/testing/simTestHost.js';

test('ordinary game startup uses the worker simulation authority', () => {
  assert.equal(resolveSimLaneFlags('').lane, 'worker');
  const flags = resolveSimLaneFlags('?laneLegacy=1');
  assert.equal('legacy' in flags, false, 'legacy stop-and-wait flag is deleted');
});

test('an explicit shared-buffer request falls back outside an isolated context', t => {
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'crossOriginIsolated');
  Object.defineProperty(globalThis, 'crossOriginIsolated', { configurable: true, value: false });
  t.after(() => {
    if (prior) Object.defineProperty(globalThis, 'crossOriginIsolated', prior);
    else delete globalThis.crossOriginIsolated;
  });

  const flags = resolveSimLaneFlags('?simSab=1');
  assert.equal(flags.lane, 'worker');
  assert.equal(flags.sab, false);
  assert.match(flags.warnings.join('\n'), /transfer channel/);
});

test('an isolated realm makes the shared reply ring the one reply transport, with no opt-in flag', t => {
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'crossOriginIsolated');
  Object.defineProperty(globalThis, 'crossOriginIsolated', { configurable: true, value: true });
  t.after(() => {
    if (prior) Object.defineProperty(globalThis, 'crossOriginIsolated', prior);
    else delete globalThis.crossOriginIsolated;
  });
  const flags = resolveSimLaneFlags('');
  assert.equal(flags.sab, true, 'an isolated realm arms shared memory by default');
  assert.equal('sabEnvelope' in flags, false,
    'the reply ring is no longer an opt-in: shared memory always carries it (the simEnvelope flag is gone)');
  assert.equal(resolveSimLaneFlags('?simSab=0').sab, false, 'simSab=0 still selects the transfer fallback');

  const posts = [];
  const lane = createSimLaneRuntime({
    state: { entities: new Map(), entityList: [], settings: {}, meta: { seed: 1 },
      tick: 0, simTime: 0, accumulator: 0, timeScale: 1, ui: { screenStack: [] } },
    registry: {}, bus: createBus(), flags,
    channelFactory: () => ({ post(msg) { posts.push(msg); }, onMessage() {}, terminate() {} }),
  });
  t.after(() => lane.close());
  lane.readyPromise.catch(() => {});
  assert.ok(posts[0].sabArena.sab instanceof SharedArrayBuffer);
  assert.ok(bindSabEnvelopeChannel(posts[0].sabArena),
    'production arena carries the reply ring: replies are pulled by the frame, never task-delivered');
  // sabEnvelopeActive was the old reply-ring diagnostic; the lean transport is the one reply path now.
  assert.equal(lane.getDiagnostics().sabEnvelopeActive, undefined, 'the old reply-ring flag is gone');
});
test('old diagnostic URLs and stored preferences cannot create a page-owned simulation', () => {
  const old = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  try {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true, value: { getItem: key => key === 'sf.simLane' ? 'main' : null },
    });
    assert.equal(resolveSimLaneFlags('').lane, 'worker');
    assert.equal(resolveSimLaneFlags('?simLane=main').lane, 'worker');
    assert.equal(resolveSimLaneFlags('?simLane=invalid').lane, 'worker');
  } finally {
    if (old) Object.defineProperty(globalThis, 'localStorage', old);
    else delete globalThis.localStorage;
  }
});

function createDefaultBrowserWorkerFixture(t) {
  const priorWorker = Object.getOwnPropertyDescriptor(globalThis, 'Worker');
  const workers = [];
  class FakeWorker {
    constructor(url, options) {
      this.url = url;
      this.options = options;
      this.listenerReady = false;
      this.delivered = [];
      this.dropped = [];
      this.replies = [];
      this.terminated = false;
      workers.push(this);
    }
    postMessage(message) {
      (this.listenerReady ? this.delivered : this.dropped).push(message);
    }
    emit(data) {
      this.replies.push(data);
      if (data?.kind === 'boot') this.listenerReady = true;
      this.onmessage?.({ data });
    }
    fail(message) { this.onerror?.({ message }); }
    terminate() { this.terminated = true; }
  }
  Object.defineProperty(globalThis, 'Worker', {
    configurable: true, writable: true, value: FakeWorker,
  });
  let lane = null;
  t.after(() => {
    lane?.close();
    if (priorWorker) Object.defineProperty(globalThis, 'Worker', priorWorker);
    else delete globalThis.Worker;
  });
  lane = createSimLaneRuntime({
    state: { entities: new Map(), entityList: [], settings: {}, meta: { seed: 1 },
      tick: 0, simTime: 0, accumulator: 0, timeScale: 1, ui: { screenStack: [] } },
    registry: {}, bus: createBus(),
    flags: { lane: 'worker', warnings: [], sab: false },
  });
  assert.ok(lane, 'the default browser channel should create a worker lane');
  assert.equal(workers.length, 1);
  return { lane, worker: workers[0] };
}

test('default browser channel delivers init once, only after worker boot, with its original seq', async (t) => {
  const { lane, worker } = createDefaultBrowserWorkerFixture(t);
  const ready = lane.readyPromise;
  assert.deepEqual(worker.delivered, [], 'init waits for the worker listener handshake');
  assert.deepEqual(worker.dropped, [], 'init is never posted into the pre-listener window');

  worker.emit({ kind: 'boot' });
  worker.emit({ kind: 'boot' });
  assert.equal(worker.dropped.length, 0);
  assert.equal(worker.delivered.length, 1, 'the queued init is delivered exactly once');
  const init = worker.delivered[0];
  assert.equal(init.kind, 'init');
  assert.equal(worker.options.type, 'module');

  worker.emit({ kind: 'ready', seq: init.seq, stateTick: 0, spawnInfos: [], domainUpdates: [],
    leanTransport: createLeanWorkerHarness({ init, host: null }).ready });
  await ready;
  assert.equal(worker.delivered.filter((message) => message.kind === 'init').length, 1);
  const readyReplies = worker.replies.filter((message) => message.kind === 'ready');
  assert.equal(readyReplies.length, 1);
  assert.equal(readyReplies[0].seq, init.seq, 'ready is correlated to the queued init sequence');
});

test('closing before browser worker boot clears queued init and shutdown, then terminates', async (t) => {
  const { lane, worker } = createDefaultBrowserWorkerFixture(t);
  const readyRejected = assert.rejects(lane.readyPromise, /sim lane closed/);
  lane.close();
  await readyRejected;
  assert.deepEqual(worker.delivered, []);
  assert.deepEqual(worker.dropped, []);
  // 21ce76704a: close() waits a bounded window for the worker's 'bye' reply — the last carrier
  // of durable writes — before terminating anyway. A never-booted worker cannot answer, so
  // termination lands on the grace bound, not synchronously.
  assert.equal(worker.terminated, false, 'teardown waits the bye grace window first');
  await new Promise((resolve) => setTimeout(resolve, 450));
  assert.equal(worker.terminated, true, 'the grace bound must still terminate the dead channel');
  worker.emit({ kind: 'boot' });
  assert.deepEqual(worker.delivered, [], 'a terminated channel must not flush its pre-boot queue');
});

test('browser worker error before boot rejects the existing init readiness promise', async (t) => {
  const { lane, worker } = createDefaultBrowserWorkerFixture(t);
  const readyRejected = assert.rejects(lane.readyPromise, /sim worker error: worker module failed/);
  worker.fail('worker module failed');
  await readyRejected;
  assert.deepEqual(worker.delivered, []);
  assert.deepEqual(worker.dropped, []);
  // 21ce76704a: same bye-grace teardown — a dead worker never replies, so the bound fires.
  await new Promise((resolve) => setTimeout(resolve, 450));
  assert.equal(worker.terminated, true);
});

test('an injected simulation channel still receives init immediately without a browser boot event', async (t) => {
  const posts = [];
  let receive;
  const lane = createSimLaneRuntime({
    state: { entities: new Map(), entityList: [], settings: {}, meta: { seed: 1 },
      tick: 0, simTime: 0, accumulator: 0, timeScale: 1, ui: { screenStack: [] } },
    registry: {}, bus: createBus(),
    flags: { lane: 'worker', warnings: [], sab: false },
    channelFactory: () => ({
      post(message) { posts.push(message); },
      onMessage(handler) { receive = handler; },
      terminate() {},
    }),
  });
  t.after(() => lane.close());
  const init = posts[0];
  assert.equal(init.kind, 'init', 'injected/native adapters keep their immediate init contract');
  assert.equal('legacyStopAndWait' in init, false, 'init never carries the deleted legacy stop-and-wait flag');
  receive({ kind: 'ready', seq: init.seq, stateTick: 0, spawnInfos: [], domainUpdates: [],
    leanTransport: createLeanWorkerHarness({ init, host: null }).ready });
  await lane.readyPromise;
});

test('a silent worker fails in the lane at 180 s plus a 1000 ms ping grace, and a late ready is ignored', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  t.mock.method(performance, 'now', () => Date.now());
  const posts = [];
  let receive = null;
  let terminated = false;
  const lane = createSimLaneRuntime({
    state: { entities: new Map(), entityList: [], settings: {}, meta: { seed: 1 },
      tick: 0, simTime: 0, accumulator: 0, timeScale: 1, ui: { screenStack: [] } },
    registry: {}, bus: createBus(),
    flags: { lane: 'worker', warnings: [], sab: false },
    channel: {
      post(message) { posts.push(message); },
      onMessage(handler) { receive = handler; },
      terminate() { terminated = true; },
    },
  });
  t.after(() => lane.close());
  const init = posts.find((message) => message.kind === 'init');
  assert.ok(init, 'the injected channel receives init');
  let readyError = null;
  lane.readyPromise.catch((error) => { readyError = error; });
  const results = [];
  observeSimLaneReady({
    readyPromise: lane.readyPromise,
    isClosed: lane.runner.isClosed,
    onReady: () => results.push('ready'),
    onFail: (why) => results.push(why),
  });

  t.mock.timers.tick(179_999);
  await Promise.resolve();
  assert.deepEqual(results, [], 'a slow worker still gets its full three minutes');
  assert.equal(posts.some((message) => message.kind === 'lanePing'), false,
    'no ping before the starting budget ends');
  t.mock.timers.tick(1);
  assert.equal(posts.filter((message) => message.kind === 'lanePing').length, 1,
    'the lane pings the silent worker once at 180 s');
  await Promise.resolve();
  assert.deepEqual(results, [], 'the ping grace is still open');
  t.mock.timers.tick(999);
  await Promise.resolve();
  assert.deepEqual(results, [], 'the full 1000 ms grace is allowed');
  t.mock.timers.tick(1);
  await Promise.resolve(); await Promise.resolve();
  assert.deepEqual(results, ['failed'], 'a silent worker fails the launch after the grace');
  assert.ok(readyError instanceof Error, 'the lane ready promise rejects');
  assert.match(readyError.message, /sim worker took too long to start/);
  assert.equal(lane.getDiagnostics().closed, true, 'the silent lane closes');
  t.mock.timers.tick(500);
  assert.equal(terminated, true, 'the dead channel is terminated');

  // A late ready after the failure cannot resurrect the closed lane.
  assert.equal(typeof receive, 'function');
  receive({ kind: 'ready', seq: init.seq, stateTick: 0, spawnInfos: [], domainUpdates: [],
    leanTransport: createLeanWorkerHarness({ init, host: null }).ready });
  await Promise.resolve();
  assert.deepEqual(results, ['failed'], 'a late ready cannot start a launch under the failure pane');
  assert.equal(lane.getDiagnostics().closed, true);

  const spec = describeBootFailure(readyError);
  assert.equal(spec.headline, 'The simulation is taking too long to start');
  assert.equal(spec.verbLabel, 'Restart');
});

test('the sim test host steps the worker host by hand and injects live input (new rule: tests drive the shipping worker host, never a page-thread runner)', async (t) => {
  const host = await createSimTestHost({ seed: 47 });
  t.after(() => host.dispose());
  assert.equal(host.state, host.lane.host.state, 'state is the worker host state');
  assert.equal(host.bus, host.lane.host.bus, 'bus is the worker host bus');
  assert.equal(host.input, host.registry.get('input'), 'input is the live input system');
  const before = host.state.tick;
  host.injectInput({
    type: 'gamepadFrame', promptDevice: 'gamepad',
    frame: { captureMode: false, pads: [{
      id: 'simtesthost', index: 0, mapping: 'standard', connected: true,
      axes: [0.5, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
      timestamp: 0,
    }] },
  });
  const reply = await host.advance(3);
  assert.equal(reply.stepsExecuted, 3, 'one hand-stepped directive runs exactly three worker ticks');
  assert.equal(host.state.tick, before + 3);
});

test('the in-process lane is never a silent fallback: main.js and the title assign no main lane', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const title = readFileSync(new URL('../src/ui/titleEntry.js', import.meta.url), 'utf8');
  assert.doesNotMatch(main, /ctx\.simLane = 'main'/);
  assert.doesNotMatch(title, /simLane: 'main'/);
});
