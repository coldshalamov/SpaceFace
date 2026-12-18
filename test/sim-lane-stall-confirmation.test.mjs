import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { createBrowserChannel } from '../src/runtime/simWorkerChannel.js';
import { installGameStartRecovery } from '../src/core/gameStartRecovery.js';
import { laneRpc } from '../src/core/simLaneCommands.js';
import { createLaneProgressPublisher } from '../src/runtime/laneSimulationService.js';
import { clearWorldHoldPlate, worldHoldPlateVisible } from '../src/render/focusPausePlate.js';

async function fixture(t, step = true) {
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
  if (step) lane.runner.stepOnce();
  const firstFlight = posts.at(-1);
  return {
    lane, state, bus, posts, firstFlight, receive: onMessage,
    resumeSignals,
    advanceWall: (ms) => { clock += ms; },
    dispatch: (ms = 100) => { clock += ms; t.mock.timers.tick(ms); },
  };
}

test('a stuck Launch cannot renew its native deadline by repeating a stage or answering a ping', async t => {
  const f = await fixture(t, false);
  const rejected = assert.rejects(laneRpc('newGameBoot', { opts: { seed: 47 } }), /RPC newGameBoot.*20000ms/);
  const rpcId = f.posts.at(-1).commands.find(c => c.t === 'rpc').p.id;
  let declaration;
  const worker = createLaneProgressPublisher(() => performance.now(), msg => {
    declaration = msg;
    f.receive(msg);
  });
  f.dispatch(5000);
  worker.complete({ rpcId, stage: 1, name: 'sg02-init', budgetMs: 20_000 });
  f.dispatch(19_999);
  f.receive(declaration);
  assert.equal(f.posts.some(p => p.kind === 'lanePing'), false);
  f.dispatch(1);
  const ping = f.posts.at(-1);
  assert.equal(ping.kind, 'lanePing');
  f.receive(worker.pong(ping.id));
  await rejected;
});

test('the next roster slice cuts short a sleeping native timer and stale declarations stay retired', async t => {
  const f = await fixture(t, false);
  const rejected = assert.rejects(laneRpc('physicsPrep', {}), /RPC physicsPrep.*10000ms/);
  const rpcId = f.posts.at(-1).commands.find(c => c.t === 'rpc').p.id;
  const worker = createLaneProgressPublisher(() => performance.now(), f.receive);
  worker.complete({ rpcId, stage: 1, name: 'sg02-init', budgetMs: 60_000 });
  f.dispatch(15_000);
  worker.complete({ rpcId, stage: 2, name: 'sg02-ready' });
  worker.complete({ rpcId: 'previous', stage: 1, name: 'sg02-init', budgetMs: 60_000 });
  f.dispatch(9999);
  assert.equal(f.posts.some(p => p.kind === 'lanePing'), false);
  f.dispatch(1);
  const ping = f.posts.at(-1);
  assert.equal(ping.kind, 'lanePing');
  f.receive(worker.pong(ping.id));
  await rejected;
});

test('a budget-free slice from another producer does not cut an open declared wait back to 10 s', async t => {
  const f = await fixture(t, false);
  const rejected = assert.rejects(laneRpc('physicsPrep', {}), /RPC physicsPrep.*45000ms/);
  const rpcId = f.posts.at(-1).commands.find(c => c.t === 'rpc').p.id;
  const worker = createLaneProgressPublisher(() => performance.now(), f.receive);
  worker.complete({ rpcId, stage: 1, name: 'sg02-init', budgetMs: 60_000 });
  f.dispatch(15_000);
  // Another producer (an ack/save slice with no budget of its own) speaks
  // while the 60 s wait is still open. The publisher re-declares the largest
  // remaining budget (45 s here) instead of clearing the wait, so main does
  // not drop back to the ordinary 10 s silence window.
  worker.complete({ rpcId: 'another-producer', stage: 1, name: 'save-slice' });
  f.dispatch(10_000);
  assert.equal(f.posts.some(p => p.kind === 'lanePing'), false,
    'the open 60 s wait survived past the ordinary 10 s window');
  f.dispatch(34_999);
  assert.equal(f.posts.some(p => p.kind === 'lanePing'), false);
  f.dispatch(1);
  const ping = f.posts.at(-1);
  assert.equal(ping.kind, 'lanePing');
  f.receive(worker.pong(ping.id));
  await rejected;
});

test('a missed step gets one ping and a silent worker fails once after grace', async t => {
  const f = await fixture(t);
  const failures = [];
  f.bus.on('sim:laneFailed', event => failures.push(event));
  f.dispatch(9999);
  assert.equal(f.posts.at(-1), f.firstFlight);
  f.dispatch(1);
  assert.equal(f.posts.at(-1).kind, 'lanePing');
  f.dispatch(999);
  assert.equal(f.lane.runner.isClosed(), false);
  f.dispatch(1);
  assert.equal(f.lane.getDiagnostics().supervisor.phase, 'failed');
  assert.throws(() => f.lane.runner.stepOnce(), /flight made no progress/);
  f.dispatch(20000);
  assert.equal(failures.length, 1);
});

test('a delayed dispatch takes a fresh progress sample and ignores stale confirmations', async t => {
  const f = await fixture(t);
  f.advanceWall(15000);
  f.dispatch(10000);
  const ping = f.posts.at(-1);
  assert.equal(ping.kind, 'lanePing');
  f.receive({ kind: 'lanePong', id: ping.id, progress: 9 });
  f.dispatch(1000);
  assert.equal(f.lane.runner.isClosed(), false);
  f.dispatch(9000);
  const next = f.posts.at(-1);
  assert.notEqual(next.id, ping.id);
  f.receive({ kind: 'lanePong', id: ping.id, progress: 9 });
  assert.equal(f.lane.runner.isClosed(), false);
  f.receive({ kind: 'lanePong', id: next.id, progress: 9 });
  assert.equal(f.lane.runner.isClosed(), true);
});

for (const [event, payload] of [['game:load', { slot: 'quick', source: 'continue' }],
  ['game:new', { starter: 'wasp', seed: 47 }]]) {
  test(`terminated browser channel fails immediately and Retry retains ${event}`, async t => {
    const bus = createBus(), failures = [], restarts = [];
    const channel = createBrowserChannel({ WorkerImpl: class { terminate() {} }, url: 'fixture' });
    installGameStartRecovery(bus, { workerRestart: { restart(checkpoint) { restarts.push(checkpoint); return true; } } });
    bus.on('game:startFailed', e => failures.push(e));
    const lane = createSimLaneRuntime({ state: { entities: new Map(), entityList: [], settings: {},
      meta: { seed: 1 }, tick: 0, simTime: 0, accumulator: 0, timeScale: 1, ui: { screenStack: [] } },
      bus, registry: {}, channel, flags: { lane: 'worker', warnings: [], sab: false } });
    t.after(() => lane.close());
    bus.emit(event, structuredClone(payload));
    const rejected = assert.rejects(lane.readyPromise, /terminated/);
    channel.terminate();
    assert.equal(lane.runner.isClosed(), true);
    assert.equal(failures.length, 1);
    bus.emit('game:retryStart');
    bus.emit('game:retryStart');
    assert.deepEqual(restarts, [event === 'game:new' ? { newGame: payload } : { load: payload }]);
    await rejected;
  });
}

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

test('a stale picture is a running world whose worker stopped advancing, never a legitimate hold', async (t) => {
  const f = await fixture(t, false);
  const restoreDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => ({ style: {}, remove() {} }), body: { appendChild() {} } },
  });
  t.after(() => {
    clearWorldHoldPlate();
    if (restoreDocument) Object.defineProperty(globalThis, 'document', restoreDocument);
    else delete globalThis.document;
  });

  f.state.mode = 'flight';
  f.lane.runner.setClockActive(true);
  f.lane.runner.heartbeat();
  f.lane.runner.prepareWithoutAdvance();
  assert.equal(worldHoldPlateVisible(), false, 'a fresh world opens no hold plate');
  assert.equal(f.lane.getDiagnostics().supervisor.phase, 'running');

  f.advanceWall(200);
  f.lane.runner.prepareWithoutAdvance();
  assert.equal(worldHoldPlateVisible(), false, '200 ms in world time is still fresh');
  f.advanceWall(1);
  f.lane.runner.prepareWithoutAdvance();
  assert.equal(worldHoldPlateVisible(), true, 'an old run picture raises the stale-picture plate');
  const diagnostics = f.lane.getDiagnostics();
  assert.equal(diagnostics.worldRun.state, 'running', 'a stale picture does not turn the world into a legitimate hold');
  assert.equal(diagnostics.worldRun.pictureStale, true);
  assert.equal(diagnostics.supervisor.phase, 'running', 'the supervisor still expects the worker to advance');

  f.dispatch(1000);
  f.dispatch(9000);
  assert.equal(f.posts.at(-1).kind, 'lanePing', 'the silent worker is pinged despite the stale picture');
  assert.equal(f.lane.runner.isClosed(), false);
  f.dispatch(1000);
  assert.equal(f.lane.runner.isClosed(), true, 'the silent worker fails instead of hiding behind the plate');
  assert.match(f.lane.getDiagnostics().error, /flight made no progress/);
});
