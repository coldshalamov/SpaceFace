// fh2-engine-boot-save-input-06-sim-channel-frame0: simWorkerChannel owns the
// one worker spawn. Through the live producer (a fake Worker behind the real
// browser channel, and a real lane built on that channel): prepare is the
// first message, init follows it after the worker boot handshake, spawning
// twice returns the same channel, and the spawn-time rehearsal budget gates
// Launch only while it still has time left.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import {
  SIM_WORKER_PREPARE_BUDGET_MS,
  getSimWorkerChannel,
  simWorkerRehearsalRemainingMs,
  startSimWorker,
  waitForSimWorkerRehearsalBudget,
} from '../src/runtime/simWorkerChannel.js';
import { createLeanWorkerHarness } from '../scripts/test-kit/leanWorkerHarness.mjs';
import { waitForSimLaneLaunch } from '../src/core/simLaneLaunchWait.js';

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
    terminate() { this.terminated = true; }
  }
  const spawned = [];
  t.after(() => { getSimWorkerChannel()?.terminate(); });
  return {
    workers,
    spawned,
    WorkerImpl: FakeWorker,
    start(now = () => 0) {
      const channel = startSimWorker({ WorkerImpl: FakeWorker, now });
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
  channel.terminate();
  assert.equal(getSimWorkerChannel(), null, 'terminate clears the spawn singleton');
});

test('spawning twice returns the same channel and constructs one worker', (t) => {
  const rig = fakeWorkerRig(t);
  const first = rig.start();
  const second = rig.start(() => 9999);
  assert.equal(second, first);
  assert.equal(rig.workers.length, 1);
  assert.equal(first.spawnedAtMs, 0, 'the spawn clock is the first spawn, not the repeat call');
  first.terminate();
  const third = rig.start(() => 5000);
  assert.notEqual(third, first);
  assert.equal(rig.workers.length, 2, 'a terminated channel may spawn afresh');
  assert.equal(third.spawnedAtMs, 5000);
  third.terminate();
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

test('the spawn-time rehearsal budget: a Launch at t=0 waits it out, a Launch after it waits nothing', async () => {
  assert.equal(SIM_WORKER_PREPARE_BUDGET_MS, 6000, 'the existing rehearsal budget, unchanged');
  assert.equal(simWorkerRehearsalRemainingMs({ spawnedAtMs: 0, nowMs: 0 }), 6000);
  assert.equal(simWorkerRehearsalRemainingMs({ spawnedAtMs: 0, nowMs: 2000 }), 4000);
  assert.equal(simWorkerRehearsalRemainingMs({ spawnedAtMs: 0, nowMs: 6000 }), 0);
  assert.equal(simWorkerRehearsalRemainingMs({ spawnedAtMs: 0, nowMs: 20_000 }), 0);
  assert.equal(simWorkerRehearsalRemainingMs({ spawnedAtMs: undefined, nowMs: 0 }), 0,
    'no spawn clock (injected test lane) owes no wait');

  // Launch at t=0 through the real launch gate, on a fake clock.
  const timers = [];
  let proceeded = false;
  waitForSimLaneLaunch({
    readyPromise: Promise.all([
      Promise.resolve({ ok: true }),
      waitForSimWorkerRehearsalBudget({
        spawnedAtMs: 0, nowMs: 0,
        setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
      }),
    ]).then(([ready]) => ready),
    isClosed: () => false,
    timeoutMs: 60_000,
    setTimer: (fn) => { timers.push({ fn, launchGate: true }); return 999; },
    clearTimer: () => {},
    onReady: () => { proceeded = true; },
    onFail: (why) => { proceeded = `failed:${why}`; },
  });
  for (let i = 0; i < 6; i++) await Promise.resolve();
  assert.equal(proceeded, false, 'a t=0 Launch still waits for the remaining rehearsal budget');
  assert.deepEqual(timers.filter((x) => !x.launchGate).map((x) => x.ms), [6000]);
  timers.find((x) => !x.launchGate).fn();
  for (let i = 0; i < 6; i++) await Promise.resolve();
  assert.equal(proceeded, true, 'the Launch proceeds once the budget has elapsed');

  // Launch after the budget: resolves with no timer at all.
  let scheduled = 0;
  let proceededLate = false;
  waitForSimLaneLaunch({
    readyPromise: Promise.all([
      Promise.resolve({ ok: true }),
      waitForSimWorkerRehearsalBudget({
        spawnedAtMs: 0, nowMs: 20_000,
        setTimer: () => { scheduled++; return 1; },
      }),
    ]).then(([ready]) => ready),
    isClosed: () => false,
    timeoutMs: 60_000,
    setTimer: () => 2,
    clearTimer: () => {},
    onReady: () => { proceededLate = true; },
    onFail: (why) => { proceededLate = `failed:${why}`; },
  });
  for (let i = 0; i < 6; i++) await Promise.resolve();
  assert.equal(scheduled, 0, 'no budget timer is scheduled after the budget');
  assert.equal(proceededLate, true, 'a Launch after the budget proceeds at once');
});

test('main.js spawns before boot and bootBody adopts the one channel; the lane no longer spawns or defines the channel', () => {
  const main = read('src/main.js');
  const lane = read('src/core/simLaneMain.js');
  assert.ok(main.indexOf('startSimWorker()') > -1
    && main.indexOf('startSimWorker()') < main.indexOf("if (!globalThis.__SF_TITLE_HANDOFF__) boot();"),
  'the spawn sits at main module evaluation, before boot()');
  assert.match(main, /simWorkerChannel,\s*\n\s*};/, 'ctx carries the spawned channel');
  assert.match(main, /channel: simWorkerChannel \?\? undefined/, 'bootBody hands the channel to the lane');
  assert.doesNotMatch(main, /createBrowserChannel/, 'main never spawns a second way');
  assert.match(lane, /from '\.\.\/runtime\/simWorkerChannel\.js'/, 'the lane imports the one channel owner');
  assert.doesNotMatch(lane, /function createBrowserChannel\(/, 'the browser channel moved out of the lane');
  assert.match(lane, /channel: injectedChannel/, 'the lane accepts the adopted channel');
});
