import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Worker as NodeWorker } from 'node:worker_threads';
import { moduleWorkerEntryPoints } from '../scripts/lib/retailRuntimeWorkers.mjs';
import { loadFoundryLightBake } from '../src/render/arenaSets/foundryLightBakeClient.js';

function spec(strength) {
  return {
    minX: -40, minZ: -30, maxX: 40, maxZ: 30, texelWu: 5, directionTexelWu: 20,
    lamps: [{ layer: 0, x: 0, z: 0, strength, radius: 32 }],
    occluders: [],
  };
}

function setWorker(t, value) {
  const original = globalThis.Worker;
  globalThis.Worker = value;
  t.after(() => {
    if (original === undefined) delete globalThis.Worker;
    else globalThis.Worker = original;
  });
}

test('raw worker transfers both maps, coalesces matching loads and retains only the latest result', async t => {
  let running = 0;
  let peak = 0;
  const transferred = [];
  const workers = [];
  setWorker(t, class {
    constructor(url, options) {
      assert.match(url.href, /\/src\/render\/arenaSets\/foundryLightBakeWorker\.js$/);
      assert.equal(options.type, 'module');
      workers.push(this);
      peak = Math.max(peak, ++running);
      this.worker = new NodeWorker(`
        const { parentPort, workerData } = require('node:worker_threads');
        globalThis.self = {
          postMessage(data, buffers = []) {
            parentPort.postMessage({ data, transferred: buffers.length }, buffers);
          },
        };
        import(workerData).then(() => {
          parentPort.on('message', data => self.onmessage({ data }));
        });
      `, { eval: true, workerData: url.href });
      this.worker.on('message', event => {
        transferred.push(event.transferred);
        this.onmessage?.(event);
      });
      this.worker.on('error', event => this.onerror?.(event));
    }
    postMessage(data) { this.worker.postMessage(data); }
    terminate() {
      running--;
      void this.worker.terminate();
    }
  });

  const first = loadFoundryLightBake(spec(0.4));
  const second = loadFoundryLightBake(spec(0.8));
  assert.equal(loadFoundryLightBake(spec(0.4)), first);
  assert.equal(loadFoundryLightBake(spec(0.8)), second);
  const [a, b] = await Promise.all([first, second]);
  assert.deepEqual([a.width, a.height, a.directionWidth, a.directionHeight], [16, 12, 4, 3]);
  assert.deepEqual([a.layers.byteLength, a.direction.byteLength], [768, 48]);
  assert.notEqual(a.key, b.key);
  assert.equal(await loadFoundryLightBake(spec(0.8)), b);
  assert.equal(workers.length, 2);
  assert.notEqual(await loadFoundryLightBake(spec(0.4)), a);
  assert.equal(workers.length, 3);
  assert.equal(running, 0);
  assert.equal(peak, 1);
  assert.deepEqual(transferred, [2, 2, 2]);
});

test('absent, invalid, failing and unresponsive workers release loading and allow retry', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  setWorker(t, undefined);
  assert.equal(await loadFoundryLightBake(spec(0.3)), null);
  let current;
  let terminated = 0;
  globalThis.Worker = class {
    constructor() { current = this; }
    postMessage() {}
    terminate() { terminated++; }
  };
  const malformed = loadFoundryLightBake(spec(0.3));
  await Promise.resolve();
  current.onmessage({ data: { key: 'wrong' } });
  assert.equal(await malformed, null);
  const failed = loadFoundryLightBake(spec(0.3));
  await Promise.resolve();
  current.onerror();
  assert.equal(await failed, null);
  const stalled = loadFoundryLightBake(spec(0.3));
  await Promise.resolve();
  t.mock.timers.tick(4000);
  assert.equal(await stalled, null);
  assert.equal(terminated, 3);
});

test('the retail bundler emits a standalone module-worker entry for the same source', () => {
  const entries = moduleWorkerEntryPoints('.');
  assert.match(entries['workers/foundryLightBakeWorker'], /src[/\\]render[/\\]arenaSets[/\\]foundryLightBakeWorker\.js$/);
});
