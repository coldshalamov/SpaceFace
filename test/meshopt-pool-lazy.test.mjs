// The fallback meshopt decoder's workers are resident JavaScript engines; a session that never takes
// that path (render packages decode in the pre-pass workers) must not hold them.
import assert from 'node:assert/strict';
import test from 'node:test';

import { startMeshoptWorkerPool } from '../src/render/renderPackageLoader.js';

test('the fallback meshopt pool is spawned by the first decode, once', async () => {
  const calls = [];
  const decoder = {
    useWorkers(width) { calls.push(['useWorkers', width]); },
    decodeGltfBufferAsync() { calls.push(['decode']); return Promise.resolve(new Uint8Array(4)); },
  };
  const priorWorker = globalThis.Worker;
  globalThis.Worker = class FakeWorker {};
  try {
    startMeshoptWorkerPool(decoder, {
      admissionTimers: { setTimer: () => 0, clearTimer: () => {} },
    });
    startMeshoptWorkerPool(decoder);
    assert.deepEqual(calls, [], 'starting the decoder spawns nothing');
    await decoder.decodeGltfBufferAsync(1, 4, new Uint8Array(4), 'ATTRIBUTES');
    const width = Math.max(1, Math.min(4, (globalThis.navigator?.hardwareConcurrency ?? 4) - 1));
    assert.deepEqual(calls, [['useWorkers', width], ['decode']], 'workers exist before the decode picks one');
    await decoder.decodeGltfBufferAsync(1, 4, new Uint8Array(4), 'ATTRIBUTES');
    assert.equal(calls.filter(([name]) => name === 'useWorkers').length, 1);
  } finally {
    if (priorWorker === undefined) delete globalThis.Worker;
    else globalThis.Worker = priorWorker;
  }
});
