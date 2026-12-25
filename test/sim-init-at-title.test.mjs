// The title worker prepares code before the run is chosen (b59ea43148); the lane then posts init.
// This checks the lane's live forwards on that channel and the boot's completion mark.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { writeBootMark } from '../src/core/loadSession.js';
import { SimWorkerHost } from '../src/runtime/simWorkerChannel.js';
import { createLeanWorkerHarness } from '../scripts/test-kit/leanWorkerHarness.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function fakeWorkerRig(t) {
  const workers = [];
  class FakeWorker {
    constructor(url, options) {
      this.url = url;
      this.options = options;
      this.listenerReady = false;
      this.delivered = [];
      this.transfers = [];
      this.terminated = false;
      workers.push(this);
    }
    postMessage(message, transfer) {
      if (this.listenerReady) {
        this.delivered.push(message);
        this.transfers.push(Array.isArray(transfer) ? transfer : []);
      }
    }
    emit(data) {
      if (data?.kind === 'boot') this.listenerReady = true;
      this.onmessage?.({ data });
    }
    terminate() { this.terminated = true; }
  }
  const host = new SimWorkerHost();
  t.after(() => { host.dispose(); });
  return { workers, WorkerImpl: FakeWorker, host };
}

test('a settings edit after the lane sends init reaches the worker exactly once', async (t) => {
  const rig = fakeWorkerRig(t);
  rig.host.start({ WorkerImpl: rig.WorkerImpl, now: () => 0 });
  const worker = rig.workers[0];
  let lane = null;
  t.after(() => lane?.close());
  const bus = createBus();
  lane = createSimLaneRuntime({
    state: { entities: new Map(), entityList: [], settings: {}, meta: { seed: 1 },
      tick: 0, simTime: 0, accumulator: 0, timeScale: 1, ui: { screenStack: [] } },
    registry: {}, bus,
    flags: { lane: 'worker', warnings: [], sab: false },
    host: rig.host,
  });
  assert.ok(lane, 'the adopted channel builds the lane');
  worker.emit({ kind: 'boot', workerDataPresent: false });
  const inits = worker.delivered.filter((m) => m.kind === 'init');
  assert.equal(inits.length, 1, 'one init, on the prepared worker');
  const init = inits[0];
  worker.emit({ kind: 'ready', seq: init.seq, stateTick: 0, spawnInfos: [], domainUpdates: [],
    leanTransport: createLeanWorkerHarness({ init, host: null }).ready });
  await lane.readyPromise;

  // A settings edit after init, on the way to Launch: the real emitter shape
  // (settings screen) through the lane's bus forward reaches the worker once.
  const payload = { section: 'controls', key: 'touch', value: { deck: 'hud' } };
  bus.emit('settings:changed', payload);
  // The forward rides the lane's clockCommand batch as one bus command.
  const settingsForwards = worker.delivered
    .filter((m) => m.kind === 'clockCommand')
    .flatMap((m) => m.commands ?? [])
    .filter((c) => c.t === 'bus' && c.p?.emit === 'settings:changed');
  assert.equal(settingsForwards.length, 1, 'the post-init settings edit reaches the worker exactly once');
  assert.deepEqual(settingsForwards[0].p.payload, payload);
  lane.close();
});

test('the new-game boot rpc carries the sf:boot:new-game-boot completion mark', () => {
  const marks = [];
  const previous = globalThis.performance;
  globalThis.performance = { ...previous, mark: (name, detail) => marks.push(name) };
  try {
    assert.equal(writeBootMark('sf:boot:new-game-boot'), true);
  } finally {
    globalThis.performance = previous;
  }
  assert.deepEqual(marks, ['sf:boot:new-game-boot']);

  const main = read('src/main.js');
  const rpcAt = main.indexOf("laneRpc('newGameBoot'");
  const markAt = main.indexOf("writeBootMark('sf:boot:new-game-boot')");
  const awaitAt = main.indexOf('const bootResult = (await physicsPrep)?.result;', rpcAt);
  assert.ok(rpcAt > -1 && awaitAt > rpcAt, 'the newGameBoot rpc is the awaited boot');
  assert.ok(markAt > awaitAt && markAt < awaitAt + 400,
    'the mark is written when the rpc completes, around the existing call');
});
