// fh2-engine-boot-save-input-06-sim-channel-frame0: simWorkerChannel owns the
// one worker spawn. Through the live producer (a fake Worker behind the real
// browser channel, and a real lane built on that channel): prepare is the
// first message, init follows it after the worker boot handshake, spawning
// twice returns the same channel, and only ready opens the Launch gate.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createLaneSabJournalArena } from '../src/core/simLaneJournal.js';
import { SAB_LANE_PROGRESS } from '../src/sim/runtime/simSabEnvelope.js';
import { createBus } from '../src/core/eventBus.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import {
  createBrowserChannel,
  getSimWorkerChannel,
  startSimWorker,
} from '../src/runtime/simWorkerChannel.js';
import { createLeanWorkerHarness } from '../scripts/test-kit/leanWorkerHarness.mjs';
import { observeSimLaneReady } from '../src/core/simLaneLaunchWait.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function fakeWorkerRig(t) {
  const workers = [];
  class FakeWorker {
    constructor(url, options) {
      this.url = url;
      this.options = options;
      this.listenerReady = false;
      this.delivered = [];
      this.terminated = false;
      workers.push(this);
    }
    postMessage(message) {
      if (this.listenerReady) this.delivered.push(message);
    }
    emit(data) {
      if (data?.kind === 'boot') this.listenerReady = true;
      this.onmessage?.({ data });
    }
    fail(message) { this.onerror?.({ message }); }
    terminate() { this.terminated = true; }
  }
  const spawned = [];
  t.after(() => { getSimWorkerChannel()?.terminate(); });
  return {
    workers,
    spawned,
    WorkerImpl: FakeWorker,
    start(extra = {}) {
      const channel = startSimWorker({ WorkerImpl: FakeWorker, ...extra });
      spawned.push(channel);
      return channel;
    },
  };
}

test('prepare plus init plus shutdown queue before worker boot without throwing, then flush in order', (t) => {
  const rig = fakeWorkerRig(t);
  const channel = rig.start();
  const worker = rig.workers[0];
  assert.equal(worker.options.type, 'module');
  channel.post({ kind: 'init', seq: 1 });
  channel.post({ kind: 'shutdown', seq: 2 });
  assert.deepEqual(worker.delivered, [], 'nothing reaches the worker before its boot handshake');
  assert.throws(() => channel.post({ kind: 'tick', seq: 3 }), /pre-boot message queue is full/,
    'the pre-boot seam stays bounded at prepare + init + shutdown');
  worker.emit({ kind: 'boot', workerDataPresent: false });
  assert.deepEqual(worker.delivered.map((m) => m.kind), ['prepare', 'init', 'shutdown']);
  assert.deepEqual(worker.delivered[0], { kind: 'prepare' });
  channel.terminate();
  assert.equal(getSimWorkerChannel(), null, 'terminate clears the spawn singleton');
});

test('spawning twice returns the same channel and constructs one worker', (t) => {
  const rig = fakeWorkerRig(t);
  const first = rig.start();
  const second = rig.start();
  assert.equal(second, first);
  assert.equal(rig.workers.length, 1);
  first.terminate();
  const third = rig.start();
  assert.notEqual(third, first);
  assert.equal(rig.workers.length, 2, 'a terminated channel may spawn afresh');
  third.terminate();
});

test('prepare is independent of the scenario fetch and only init carries the contract', async (t) => {
  const rig = fakeWorkerRig(t);
  const { promise, resolve } = Promise.withResolvers();
  const channel = rig.start({ contractPromise: promise, censusFetchText: async () => '{}',
    initFields: { withPoseChannel: false } });
  const worker = rig.workers[0];
  worker.emit({ kind: 'boot', workerDataPresent: false });
  assert.deepEqual(worker.delivered, [{ kind: 'prepare' }]);
  const mark = 'sf:boot:worker-evaluated';
  performance.clearMarks(mark);
  worker.emit({ kind: 'prepared' });
  assert.equal(performance.getEntriesByName(mark).length, 1);
  assert.equal(channel.simInitReadyResult(), null, 'evaluating modules does not open Launch');
  performance.clearMarks(mark);
  resolve({ document: { scenario: 'contract-doc' }, path: 'src/data/scenarios/47a.scenario.json', sha256: 'abc123' });
  await new Promise(setImmediate);
  assert.deepEqual(worker.delivered.map(m => m.kind), ['prepare', 'init']);
  const init = worker.delivered[1];
  assert.deepEqual(init.scenarioContract, { scenario: 'contract-doc' });
  assert.equal(init.scenarioContractPath, 'src/data/scenarios/47a.scenario.json');
  assert.equal(init.scenarioContractHash, 'abc123');
  channel.terminate();
});

test('a worker error before any handler is buffered and replayed to the first registrant', async (t) => {
  const rig = fakeWorkerRig(t);
  const channel = createBrowserChannel({ WorkerImpl: rig.WorkerImpl });
  const worker = rig.workers[0];
  // The lane registers onError only when createSimLaneRuntime runs, long
  // after spawn: a script-load failure in between must not vanish.
  worker.onerror({ message: 'worker module failed to load' });
  worker.onerror({ message: 'second failure' });
  const first = [];
  channel.onError((error) => first.push(String(error?.message ?? error)));
  assert.deepEqual(first, [], 'the replay is deferred past the synchronous registration');
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(first, ['worker module failed to load'],
    'the first buffered error replays to the first registrant');
  const second = [];
  channel.onError((error) => second.push(String(error?.message ?? error)));
  assert.deepEqual(second, [], 'the replay happens once, to the first registrant only');
  worker.onerror({ message: 'later failure' });
  assert.deepEqual(first, ['worker module failed to load', 'later failure'],
    'errors after registration deliver directly as before');
  assert.deepEqual(second, ['later failure']);
  channel.terminate();
});

test('a buffered worker error fails a lane built on the channel fast, terminating the worker', async (t) => {
  // Through the live producer: the error lands before the lane exists, the
  // lane registers its handler mid-construction, and the deferred replay
  // must fail the lane (ready rejects, worker terminated) — never hang.
  const rig = fakeWorkerRig(t);
  const channel = rig.start();
  const worker = rig.workers[0];
  worker.fail('worker module failed to load');
  let lane = null;
  t.after(() => lane?.close());
  lane = createSimLaneRuntime({
    state: { entities: new Map(), entityList: [], settings: {}, meta: { seed: 1 },
      tick: 0, simTime: 0, accumulator: 0, timeScale: 1, ui: { screenStack: [] } },
    registry: {}, bus: createBus(),
    flags: { lane: 'worker', warnings: [], sab: false },
    channel,
  });
  assert.ok(lane, 'construction completes; the deferred replay then fails it');
  await assert.rejects(lane.readyPromise, /sim worker error/,
    'ready rejects fast instead of hanging to the startup ceiling');
  const deadline = Date.now() + 5000;
  while (!worker.terminated && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(worker.terminated, true, 'the failed lane terminates the dead worker');
});

test('a lane built on the frame-zero channel sends init after prepare and spawns no second worker', async (t) => {
  const rig = fakeWorkerRig(t);
  const channel = rig.start();
  let lane = null;
  t.after(() => lane?.close());
  lane = createSimLaneRuntime({
    state: { entities: new Map(), entityList: [], settings: {}, meta: { seed: 1 },
      tick: 0, simTime: 0, accumulator: 0, timeScale: 1, ui: { screenStack: [] } },
    registry: {}, bus: createBus(),
    flags: { lane: 'worker', warnings: [], sab: false },
    channel,
  });
  assert.ok(lane, 'the adopted channel builds the lane');
  assert.equal(rig.workers.length, 1, 'the lane adopts the spawned worker, never a second');
  const worker = rig.workers[0];
  assert.deepEqual(worker.delivered, [], 'init waits for the worker boot handshake behind prepare');
  worker.emit({ kind: 'boot', workerDataPresent: false });
  assert.deepEqual(worker.delivered.map((m) => m.kind), ['prepare', 'init']);
  const init = worker.delivered[1];
  worker.emit({ kind: 'ready', seq: init.seq, stateTick: 0, spawnInfos: [], domainUpdates: [],
    leanTransport: createLeanWorkerHarness({ init, host: null }).ready });
  await lane.readyPromise;
  lane.close();
});

test('launch gate opens on the ready reply alone; the lane owns the startup ceiling', async () => {
  // The live wiring in main.js gates Launch on the ready promise alone:
  // no spawn-time timer sits between the reply and the press, and
  // the lane itself owns the starting ceiling (main schedules no timer).
  const main = read('src/main.js');
  assert.doesNotMatch(main, /waitForSimWorkerRehearsalBudget|SIM_WORKER_PREPARE_BUDGET_MS/,
    'main no longer waits out a spawn-time budget at Launch');
  assert.match(main, /readyPromise: simLaneReadyPromise,/,
    'main hands the real launch gate the ready reply alone');

  // Ready path: the reply opens the gate at once; the observer owns no timer.
  const ready = [];
  observeSimLaneReady({
    readyPromise: Promise.resolve({ ok: true }),
    isClosed: () => false,
    onReady: () => ready.push('ready'),
    onFail: (why) => ready.push(`fail:${why}`),
  });
  for (let i = 0; i < 6; i++) await Promise.resolve();
  assert.deepEqual(ready, ['ready'], 'the Launch proceeds on the ready reply');

  // Failure path: the lane rejects its ready promise after the starting
  // ceiling; the observer fails once and never launches underneath it.
  const failed = [];
  let launched = false;
  observeSimLaneReady({
    readyPromise: Promise.reject(new Error('sim worker took too long to start')),
    isClosed: () => false,
    onReady: () => { launched = true; },
    onFail: (why) => { failed.push(why); },
  });
  for (let i = 0; i < 6; i++) await Promise.resolve();
  assert.deepEqual(failed, ['failed'], 'a rejected ready promise fails the gate once');
  assert.equal(launched, false, 'a failed wait never launches');

  // A ready reply that is not ok fails the gate rather than launching.
  const notOk = [];
  observeSimLaneReady({
    readyPromise: Promise.resolve({ ok: false }),
    isClosed: () => false,
    onReady: () => notOk.push('ready'),
    onFail: (why) => notOk.push(why),
  });
  for (let i = 0; i < 6; i++) await Promise.resolve();
  assert.deepEqual(notOk, ['failed'], 'a non-ok ready reply fails the gate');

  // A closed lane fails at once without waiting for the promise.
  const closed = [];
  observeSimLaneReady({
    readyPromise: new Promise(() => {}),
    isClosed: () => true,
    onReady: () => closed.push('ready'),
    onFail: (why) => closed.push(why),
  });
  assert.deepEqual(closed, ['closed'], 'a closed lane fails the wait at once');

  // A cancelled wait drops a late ready reply.
  const cancelled = [];
  let resolveLate;
  const cancel = observeSimLaneReady({
    readyPromise: new Promise((resolve) => { resolveLate = resolve; }),
    isClosed: () => false,
    onReady: () => cancelled.push('ready'),
    onFail: (why) => cancelled.push(why),
  });
  cancel();
  resolveLate({ ok: true });
  for (let i = 0; i < 6; i++) await Promise.resolve();
  assert.deepEqual(cancelled, [], 'a cancelled wait ignores the late ready reply');
});

test('the real worker advances shared progress only for game work', { timeout: 120_000 }, async (t) => {
  const scenarioContract = JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url)));
  const posts = [];
  const previousSelf = globalThis.self;
  const previousPostMessage = globalThis.postMessage;
  const previousOnmessage = Object.getOwnPropertyDescriptor(globalThis, 'onmessage');
  const previousError = globalThis.onmessageerror;
  globalThis.self = globalThis;
  globalThis.postMessage = message => posts.push(message);
  t.after(() => {
    if (previousError === undefined) delete globalThis.onmessageerror;
    else globalThis.onmessageerror = previousError;
    if (previousPostMessage === undefined) delete globalThis.postMessage;
    else globalThis.postMessage = previousPostMessage;
    if (previousOnmessage) Object.defineProperty(globalThis, 'onmessage', previousOnmessage);
    else delete globalThis.onmessage;
    if (previousSelf === undefined) delete globalThis.self;
    else globalThis.self = previousSelf;
  });
  await import('../src/core/wholeSimBrowserWorker.js');
  const onmessage = globalThis.self.onmessage;
  assert.equal(typeof onmessage, 'function', 'the worker installed its directive handler');
  const send = (data) => onmessage({ data });
  const waitFor = async (predicate, label) => {
    const deadline = Date.now() + 90_000;
    while (Date.now() < deadline) {
      if (predicate()) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.fail(`timed out waiting for ${label}`);
  };
  const sabArena = createLaneSabJournalArena();
  send({ kind: 'init', seq: 'prepare-test-init', sabArena, profile: 'production', clockMode: 'worker-local',
    timeScale: 0, seed: 4242, settings: {}, scenarioContract });
  await waitFor(() => posts.some((m) => m.kind === 'ready' || m.kind === 'error'), 'ready after init');
  const error = posts.find((m) => m.kind === 'error');
  assert.equal(error, undefined, error?.message);
  const before = Atomics.load(sabArena.header, SAB_LANE_PROGRESS);
  send({ kind: 'tick', seq: 'work', steps: 0, commands: [
    { t: 'rpc', seq: 1, p: { id: 'boot', op: 'newGameBoot', payload: { opts: { seed: 4242 } } } },
  ] });
  await waitFor(() => posts.some(m => m.seq === 'work'), 'boot RPC');
  assert.ok(posts.find(m => m.seq === 'work')?.rpcAcks?.[0]?.ok);
  const booted = Atomics.load(sabArena.header, SAB_LANE_PROGRESS);
  assert.ok(booted > before, 'a completed RPC advances the shared word');
  send({ kind: 'tick', seq: 'steps', steps: 3, commands: [{ t: 'mode', seq: 2, p: { mode: 'flight' } }] });
  await waitFor(() => posts.some(m => m.seq === 'steps'), 'steps');
  assert.equal(Atomics.load(sabArena.header, SAB_LANE_PROGRESS), booted + 3, 'each step advances the same sequence');
  assert.equal(posts.some(m => m.kind === 'laneProgress'), false, 'shared lanes do not post progress messages');
  send({ kind: 'shutdown', seq: 'prepare-test-bye' });
  await waitFor(() => posts.some((m) => m.seq === 'prepare-test-bye'), 'shutdown bye');
});

test('main.js spawns before boot and bootBody adopts the one channel; the lane no longer spawns or defines the channel', () => {
  const main = read('src/main.js');
  const lane = read('src/core/simLaneMain.js');
  assert.ok(main.indexOf('startSimWorker({') > -1
    && main.indexOf('startSimWorker({') < main.indexOf("if (!globalThis.__SF_TITLE_HANDOFF__) boot();"),
  'the spawn sits at main module evaluation, before boot()');
  assert.match(main, /simWorkerChannel,\s*\n\s*};/, 'ctx carries the spawned channel');
  assert.match(main, /channel: simWorkerChannel \?\? undefined/, 'bootBody hands the channel to the lane');
  assert.doesNotMatch(main, /createBrowserChannel/, 'main never spawns a second way');
  assert.match(lane, /from '\.\.\/runtime\/simWorkerChannel\.js'/, 'the lane imports the one channel owner');
  assert.doesNotMatch(lane, /function createBrowserChannel\(/, 'the browser channel moved out of the lane');
  assert.match(lane, /channel: injectedChannel/, 'the lane accepts the adopted channel');
});
