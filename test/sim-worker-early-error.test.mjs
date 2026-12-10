// A sim worker that fails during startup (boot rehearsal or init) posts a
// plain kind:'error' message. When that arrives before the lane adopts the
// frame-zero channel, the error must reach the lane at once instead of
// vanishing into the 180-second startup ceiling in main.js.
// Through the live producers: the production startSimWorker channel behind
// a stub Worker, and a real lane built on that channel.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import {
  createBrowserChannel,
  getSimWorkerChannel,
  startSimWorker,
} from '../src/runtime/simWorkerChannel.js';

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
  t.after(() => { getSimWorkerChannel()?.terminate(); });
  return {
    workers,
    WorkerImpl: FakeWorker,
    startProduction() {
      return startSimWorker({
        WorkerImpl: FakeWorker,
        now: () => 0,
        contractPromise: Promise.resolve({ document: { scenario: 'contract-doc' }, path: 'p', sha256: 'h' }),
        censusUrl: 'fake-census-url',
        censusFetchText: async () => '{"rows":[]}',
        initFields: {
          seed: 7, settings: {}, sab: false,
          initialSharedStoreKeys: {}, initialRacingStorage: {},
        },
      });
    },
  };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test('production channel replays the first pre-adoption kind:error to the lane, deferred and once', async (t) => {
  const rig = fakeWorkerRig(t);
  const channel = rig.startProduction();
  const worker = rig.workers[0];
  worker.emit({ kind: 'boot', workerDataPresent: false });
  const first = { kind: 'error', seq: 'sim-init-title', message: 'rehearsal exploded', stack: 'Error: rehearsal exploded' };
  worker.emit(first);
  worker.emit({ kind: 'error', seq: 'sim-init-title', message: 'second failure', stack: null });

  const laneReceived = [];
  channel.onMessage((msg) => laneReceived.push(msg));
  assert.deepEqual(laneReceived, [], 'the replay is deferred past the synchronous adoption');
  await tick();
  assert.deepEqual(laneReceived, [first], 'the lane receives the first startup error on adoption');

  const lateReceived = [];
  channel.onMessage((msg) => lateReceived.push(msg));
  await tick();
  assert.deepEqual(lateReceived, [], 'the buffered error replays once, to the first registrant only');

  const live = { kind: 'error', seq: 'sim-init-title', message: 'later failure', stack: null };
  worker.emit(live);
  assert.deepEqual(laneReceived, [first, live], 'errors after adoption still deliver live');
  channel.terminate();
});

test('a pre-adoption kind:error fails a lane built on the production channel fast', { timeout: 10_000 }, async (t) => {
  const rig = fakeWorkerRig(t);
  const channel = rig.startProduction();
  const worker = rig.workers[0];
  worker.emit({ kind: 'boot', workerDataPresent: false });
  worker.emit({ kind: 'error', seq: 'sim-init-title', message: 'worker init exploded', stack: 'Error: worker init exploded' });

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
  await assert.rejects(lane.readyPromise, /worker init exploded/,
    'ready rejects fast instead of hanging to the startup ceiling');
  const deadline = Date.now() + 5000;
  while (!worker.terminated && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(worker.terminated, true, 'the failed lane terminates the dead worker');
});

test('a bare browser channel replays a kind:error received with no handler to the first registrant', async (t) => {
  const rig = fakeWorkerRig(t);
  const channel = createBrowserChannel({ WorkerImpl: rig.WorkerImpl });
  const worker = rig.workers[0];
  const first = { kind: 'error', message: 'worker directive failed before adoption', stack: null };
  worker.emit(first);

  const received = [];
  channel.onMessage((msg) => received.push(msg));
  assert.deepEqual(received, [], 'the replay is deferred past the synchronous registration');
  await tick();
  assert.deepEqual(received, [first], 'the first buffered error message replays to the first registrant');
  channel.terminate();
});
