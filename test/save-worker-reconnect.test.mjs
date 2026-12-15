import test from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { campaignStore } from './helpers/campaignStore.mjs';
import { saveWriterHarness } from './helpers/save-worker-bundle.mjs';
import { createPageSaveHost } from '../src/save/pageSaveHost.js';
import { SimWorkerHost, createBrowserChannel } from '../src/runtime/simWorkerChannel.js';
import { createLaneSystemFacade } from '../src/runtime/laneSystemFacades.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { laneRpc, laneSetMode } from '../src/core/simLaneCommands.js';
import scenarioContract from '../src/data/scenarios/47a.scenario.json' with { type: 'json' };

class BrowserWorker extends Worker {
  constructor() {
    // Initialize Node's lazy MessageEvent before Rapier replaces Function.
    const entry = new URL('./fixtures/whole-sim-browser-worker-thread.mjs', import.meta.url);
    super(`void globalThis.MessageEvent; import(${JSON.stringify(entry.href)})`, { eval: true });
    this.on('message', data => this.onmessage?.({ data }));
    this.on('error', error => this.onerror?.({ error }));
  }
}

function next(bus, event) {
  return new Promise(resolve => {
    const off = bus.on(event, row => { off(); resolve(row); });
  });
}

test('failed replacement startups are bounded and release the quit waiter', { timeout: 5000 }, async t => {
  let attempts = 0, writer;
  const host = createPageSaveHost({
    createWriter() {
      attempts++;
      if (attempts === 2) throw new Error('worker unavailable');
      return writer = {
        postMessage(msg) {
          if (msg.kind === 'attach') this.port = msg.port;
          if (msg.kind === 'barrier') queueMicrotask(() => this.onerror());
        },
        terminate() { this.port.close(); },
      };
    },
  });
  const finished = Promise.withResolvers(), sent = [];
  const channel = createBrowserChannel({ saveHost: host, WorkerImpl: class {
    postMessage(msg) {
      sent.push(msg.kind);
      if (msg.kind === 'savePort') finished.resolve(msg.savePort);
    }
    terminate() {}
  } });
  t.after(async () => { channel.terminate(); await host.dispose(); });
  channel.receive({ kind: 'boot' });
  channel.post({ kind: 'init', seq: 1 });
  writer.onerror();
  assert.equal(await finished.promise, null);
  assert.deepEqual(sent, ['init', 'saveWriterFailed', 'savePort']);
  assert.equal(attempts, 4);
});

test('a writer crash fails one quick save, then the same flight saves, autosaves and retries a crashed quit',
  { timeout: 90000 }, async t => {
    const { request, store } = await campaignStore(t);
    const receipts = [], errors = [];
    let blocked;
    function blockNext(op) {
      blocked = { op, started: Promise.withResolvers(), release: Promise.withResolvers() };
      return blocked;
    }
    const { host, workers } = saveWriterHarness(t, {
      onReceipt: row => receipts.push(row),
      async transport(call) {
        if (call.op === blocked?.op) {
          const gate = blocked;
          blocked = null;
          gate.started.resolve();
          await gate.release.promise;
        }
        return request(call);
      },
    });
    const page = new SimWorkerHost(host);
    const channel = page.start({ WorkerImpl: BrowserWorker });
    const bus = createBus(), state = createGameState(4242);
    const helpers = { scenarioContract, drainSaveWriter: host.drain };
    const lane = createSimLaneRuntime({ host: page, state, registry: {}, bus, helpers,
      flags: { lane: 'worker', warnings: [], sab: false } });
    const save = createLaneSystemFacade({ state, bus, helpers })('save');
    const pump = setInterval(() => {
      if (!lane.runner.isClosed()) lane.runner.prepareWithoutAdvance();
    }, 10);
    bus.on('save:error', row => errors.push(row.reason));
    let gate;
    try {
      await lane.readyPromise;
      assert.equal((await laneRpc('newGameBoot', { opts: { seed: 4242 } })).ok, true);
      laneSetMode(state, bus, 'flight');
      gate = blockNext('list');
      const failed = next(bus, 'save:error');
      bus.emit('game:save', { slot: 'quick' });
      await gate.started.promise;
      workers[0].onerror(new Error('writer crashed'));
      assert.equal((await failed).reason, 'save_worker_failed');
      const started = next(bus, 'save:started');
      const quick = next(bus, 'save:completed');
      bus.emit('game:save', { slot: 'quick' });
      await started;
      assert.equal(workers.length, 1, 'the old disk call is still outstanding');
      gate.release.resolve();
      const saved = await quick;
      assert.equal(saved.slot, 'quick');
      const folder = store.campaign(saved.campaignId);
      assert.equal((await folder.read('quick')).header.savedAt, saved.savedAt);

      const auto = next(bus, 'save:completed');
      bus.emit('dock:undocked', {});
      const checkpoint = await auto;
      assert.equal(checkpoint.trigger, 'undock');
      assert.equal((await folder.read('auto')).header.savedAt, checkpoint.savedAt);

      gate = blockNext('list');
      const exit = next(bus, 'save:completed');
      const quitting = save.prepareForQuit();
      await gate.started.promise;
      workers[1].onmessageerror(new Error('quit writer failed'));
      gate.release.resolve();
      assert.equal((await quitting).ok, true);
      const final = await exit;
      assert.equal(final.trigger, 'exit_to_menu');
      assert.equal((await folder.read('auto-2')).header.savedAt, final.savedAt);

      // This time the page already has the bytes when the worker dies.
      gate = blockNext('write');
      const committed = next(bus, 'save:completed');
      const closing = save.prepareForQuit();
      await gate.started.promise;
      workers[2].onerror(new Error('receipt lost'));
      gate.release.resolve();
      assert.equal((await closing).ok, true);
      assert.equal((await folder.read('auto-3')).header.savedAt, (await committed).savedAt);
      assert.equal((await folder.read('auto')).header.generation, 1, 'one quit rotates only once');
      assert.equal(workers.length, 4);
      assert.deepEqual(errors, ['save_worker_failed']);
      assert.deepEqual(receipts.map(r => [r.serial, r.slot, r.ok || r.reason]), [
        [1, 'quick', 'save_worker_failed'], [2, 'quick', true], [2, 'auto', true],
        [2, 'auto', 'save_worker_failed'], [3, 'auto', true],
        [3, 'auto', 'save_worker_failed'], [4, 'auto', true],
      ]);
    } finally {
      gate?.release.resolve();
      clearInterval(pump);
      page.dispose();
      await channel.raw.terminate();
    }
  });
