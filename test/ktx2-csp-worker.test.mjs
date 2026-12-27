import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { createKtx2TranscoderWorkerSource } from '../scripts/build-ktx2-transcoder-worker.mjs';
import { RGBAFormat, UnsignedByteType } from 'three';
import { createDefaultContainer, write } from '../vendor/addons/libs/ktx-parse.module.js';
import { createDecodeTaskBudget, resolveDecodeTaskBudgetLimit } from '../src/render/decodeTasks.js';
import { WorkerPool } from '../vendor/addons/utils/WorkerPool.js';
import {
  ASSET_RUNTIME_DECODER_CONTRACT,
  configureCspSafeKtx2Loader,
  createSharedKtx2LoaderOwner,
} from '../src/render/assetLoader.js';

const WORKER_FILE = new URL('../vendor/addons/libs/basis/basis_transcoder.worker.js', import.meta.url);

test('the boot pre-warm creates every declared pool worker once, before the first decode', async () => {
  const pool = new WorkerPool(3);
  pool.setWorkerLimit(3);
  const created = [];
  pool.setWorkerCreator(() => {
    const worker = new EventTarget();
    worker.postMessage = () => {};
    worker.terminate = () => {};
    created.push(worker);
    return worker;
  });
  let inits = 0;
  const loader = {
    workerConfig: Object.freeze({ dxtSupported: true }),
    workerPool: pool,
    async init() { inits += 1; },
  };
  const owner = createSharedKtx2LoaderOwner({ createLoader: async () => loader });
  assert.equal(await owner.prewarm(), 3, 'every pool slot is filled by the boot pre-warm');
  assert.equal(created.length, 3);
  assert.equal(await owner.prewarm(), 3, 'a repeated boot await reuses the filled pool');
  assert.equal(created.length, 3, 'no second worker set is created');
  assert.equal(inits, 1, 'the transcoder is fetched/initialised once');
  const acquired = await owner.acquire(null);
  assert.equal(acquired, loader);
  owner.release(acquired);
});

test('the boot pre-warm asks what the chip can hold before it gives the probe context up', async (t) => {
  let lost = false;
  const present = new Set(['EXT_texture_compression_bptc', 'WEBGL_compressed_texture_s3tc']);
  const gl = { getExtension(name) {
    if (name === 'WEBGL_lose_context') return { loseContext() { lost = true; } };
    return !lost && present.has(name) ? {} : null;
  } };
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true,
    value: { createElement: () => ({ getContext: () => gl }) } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else delete globalThis.document;
  });
  const { KTX2Loader } = await import('../vendor/addons/loaders/KTX2Loader.js');
  const loader = new KTX2Loader();
  loader.init = async () => {};
  loader.workerPool = { prewarmWorkers: () => 1 };
  await createSharedKtx2LoaderOwner({ createLoader: async () => loader }).prewarm();
  assert.equal(lost, true, 'the probe context is not kept');
  assert.equal(loader.workerConfig.bptcSupported, true, 'BC7 reaches the workers');
  assert.equal(loader.workerConfig.dxtSupported, true);
  assert.equal(loader.workerConfig.etc2Supported, false);
});

test('a failed speculative factory leaves a clean retry for the real decode', async () => {
  const loader = { workerConfig: {}, init() {}, workerPool: { prewarmWorkers: () => 2 } };
  let attempts = 0;
  const owner = createSharedKtx2LoaderOwner({ createLoader: async () => {
    if (++attempts === 1) throw new Error('temporary loader failure');
    return loader;
  } });
  await assert.rejects(owner.prewarm(), /temporary loader failure/);
  assert.equal(owner.peek(), null);
  const [real, workers] = await Promise.all([owner.acquire(null), owner.prewarm()]);
  assert.equal(real, loader);
  assert.equal(workers, 2);
  assert.equal(attempts, 2, 'the overlapping warm and live request share a single retry');
  owner.release(real);
});

test('park trimming retires only idle Basis workers and recreates their slots on demand', async () => {
  const pool = new WorkerPool(2);
  pool.setWorkerLimit(2);
  const created = [];
  pool.setWorkerCreator(() => {
    const worker = new EventTarget();
    worker.jobs = [];
    worker.postMessage = job => worker.jobs.push(job);
    worker.terminate = () => { worker.retired = true; };
    created.push(worker);
    return worker;
  });
  const reply = (worker, data) => worker.dispatchEvent(new MessageEvent('message', { data }));
  const first = pool.postMessage(1);
  const second = pool.postMessage(2);
  const third = pool.postMessage(3);
  assert.deepEqual(pool.trimIdleWorkers(), { instantiated: 2, retired: 0 });
  reply(created[0], 'first pixels');
  assert.equal((await first).data, 'first pixels');
  assert.deepEqual(created[0].jobs, [1, 3]);
  reply(created[1], 'second pixels');
  assert.equal((await second).data, 'second pixels');
  assert.deepEqual(pool.trimIdleWorkers(), { instantiated: 2, retired: 1 });
  assert.equal(created[1].retired, true);
  assert.equal(created[0].retired, undefined);
  assert.equal(pool.workersResolve[1], undefined);
  const fourth = pool.postMessage(4);
  assert.deepEqual(created[2].jobs, [4]);
  reply(created[0], 'third pixels');
  reply(created[2], 'fourth pixels');
  assert.deepEqual([(await third).data, (await fourth).data], ['third pixels', 'fourth pixels']);
  pool.dispose();
});

test('committed Basis worker is the deterministic Three.js worker body', async () => {
  const [actual, expected] = await Promise.all([
    readFile(WORKER_FILE, 'utf8'),
    createKtx2TranscoderWorkerSource(),
  ]);
  assert.equal(actual, expected);
  assert.match(actual, /addEventListener\( 'message'/);
});

test('acquiring the default decoder leaves shared Basis initialization to texture demand', async (t) => {
  const wasmResponse = Promise.withResolvers();
  const fetch = t.mock.method(globalThis, 'fetch', () => wasmResponse.promise);
  const owner = createSharedKtx2LoaderOwner();
  const renderer = { extensions: { has: (name) => name === 'WEBGL_compressed_texture_s3tc' } };
  const loader = await owner.acquire(renderer);
  try {
    assert.equal(loader.workerConfig.dxtSupported, true);
    assert.equal(fetch.mock.callCount(), 0);
    assert.equal(loader.transcoderPending, null);

    const pixels = new Uint8Array([42, 65, 99, 255]);
    const container = createDefaultContainer();
    container.pixelWidth = container.pixelHeight = container.levelCount = 1;
    container.levels = [{ levelData: pixels, uncompressedByteLength: pixels.byteLength }];
    const readTexture = () => new Promise((resolve, reject) => loader.parse(write(container).buffer, resolve, reject));
    const postMessage = t.mock.method(loader.workerPool, 'postMessage', async () => ({
      data: {
        type: 'transcode',
        data: {
          faces: [{ mipmaps: [{ data: pixels, width: 1, height: 1 }] }],
          width: 1, height: 1, format: RGBAFormat, type: UnsignedByteType, dfdFlags: 0,
        },
      },
    }));

    const firstTexture = readTexture();
    const pending = loader.transcoderPending;
    const secondTexture = readTexture();
    assert.ok(pending);
    assert.strictEqual(loader.transcoderPending, pending);
    await Promise.resolve();
    assert.equal(fetch.mock.callCount(), 1);
    assert.equal(fetch.mock.calls[0].arguments[0], `${ASSET_RUNTIME_DECODER_CONTRACT.ktx2TranscoderPath}basis_transcoder.wasm`);
    assert.equal(postMessage.mock.callCount(), 0);

    wasmResponse.resolve({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
    for (const texture of await Promise.all([firstTexture, secondTexture])) {
      assert.deepEqual(texture.mipmaps[0].data, pixels);
    }
    assert.equal(postMessage.mock.callCount(), 2);
  } finally {
    owner.release(loader);
  }

  const restored = await owner.acquire({ extensions: { has: () => false } });
  try {
    assert.notStrictEqual(restored, loader);
    assert.equal(restored.workerConfig.dxtSupported, false);
    assert.equal(restored.transcoderPending, null);
    assert.equal(fetch.mock.callCount(), 1);
  } finally {
    owner.release(restored);
  }
});

test('CSP-safe KTX2 loader uses an external worker and drains worker failures', async () => {
  const workerMessages = [];
  let workerCreator = null;
  let poolDisposed = 0;
  const wasm = Uint8Array.from([2, 4, 6, 8]).buffer;
  const fetches = [];

  class FakeMessageEvent {
    constructor(type, init) { this.type = type; this.data = init.data; }
  }
  class FakeWorker {
    constructor(url) {
      this.url = url;
      this.listeners = new Map();
      this.posts = [];
      this.terminated = false;
    }
    addEventListener(type, listener) {
      const listeners = this.listeners.get(type) || [];
      listeners.push(listener);
      this.listeners.set(type, listeners);
    }
    dispatchEvent(event) {
      for (const listener of this.listeners.get(event.type) || []) listener(event);
      return true;
    }
    postMessage(message, transfer) { this.posts.push({ message, transfer }); }
    terminate() { this.terminated = true; }
  }

  const loader = {
    transcoderPath: ASSET_RUNTIME_DECODER_CONTRACT.ktx2TranscoderPath,
    workerConfig: Object.freeze({ dxtSupported: true }),
    workerPool: {
      setWorkerCreator(create) { workerCreator = create; },
      dispose() { poolDisposed += 1; },
    },
  };
  configureCspSafeKtx2Loader(loader, {
    fetchImpl: async (url) => {
      fetches.push(url);
      return { ok: true, arrayBuffer: async () => wasm };
    },
    WorkerImpl: FakeWorker,
    MessageEventImpl: FakeMessageEvent,
  });

  assert.equal(loader.transcoderPending, null, 'transcoder fetch stays lazy until first texture');
  const firstInit = loader.init();
  assert.strictEqual(loader.init(), firstInit, 'concurrent texture loads share one transcoder init');
  await firstInit;
  assert.deepEqual(fetches, [`${ASSET_RUNTIME_DECODER_CONTRACT.ktx2TranscoderPath}basis_transcoder.wasm`]);

  const worker = workerCreator();
  assert.equal(worker.url, ASSET_RUNTIME_DECODER_CONTRACT.ktx2WorkerPath);
  assert.equal(worker.posts.length, 1);
  assert.equal(worker.posts[0].message.type, 'init');
  assert.deepEqual(worker.posts[0].message.config, loader.workerConfig);
  assert.notStrictEqual(worker.posts[0].message.transcoderBinary, wasm, 'each worker owns a transferable copy');

  worker.addEventListener('message', (event) => workerMessages.push(event.data));
  let prevented = false;
  worker.dispatchEvent({
    type: 'error',
    message: 'worker CSP failure',
    preventDefault() { prevented = true; },
  });
  assert.equal(prevented, true);
  assert.equal(worker.terminated, true);
  assert.deepEqual(workerMessages.at(-1), {
    type: 'error',
    error: 'worker CSP failure',
    data: {},
  });

  worker.postMessage({ type: 'transcode' });
  await new Promise((resolve) => queueMicrotask(resolve));
  assert.equal(workerMessages.length, 2, 'queued work rejects after a worker startup failure');

  loader.dispose();
  loader.dispose();
  assert.equal(poolDisposed, 1);
});


test('CSP-safe KTX2 pool trims idle transcoder workers after a burst', async (t) => {
  // A low-core CI runner correctly caps the pool at two, leaving no excess slot to trim.
  t.mock.getter(navigator, 'hardwareConcurrency', () => 8);
  let nextTimer = 1;
  const timers = new Map();
  const setTimer = (fn, ms) => { const id = nextTimer++; timers.set(id, { fn, ms }); return id; };
  const clearTimer = (id) => timers.delete(id);
  const fireIdleTimers = () => {
    for (const [id, timer] of [...timers]) {
      if (timer.ms !== 5) continue;
      timers.delete(id);
      timer.fn();
    }
  };
  const created = [];
  class IdleWorker extends EventTarget {
    constructor() {
      super();
      this.posts = [];
      this.terminated = false;
      created.push(this);
    }
    postMessage(message) { this.posts.push(message); }
    terminate() { this.terminated = true; }
  }
  const pool = new WorkerPool(3);
  const loader = {
    transcoderPath: ASSET_RUNTIME_DECODER_CONTRACT.ktx2TranscoderPath,
    workerConfig: Object.freeze({ dxtSupported: true }),
    workerPool: pool,
  };
  configureCspSafeKtx2Loader(loader, {
    fetchImpl: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }),
    WorkerImpl: IdleWorker,
    // The shared budget may already have sampled the actual host in a prior test.
    decodeBudget: createDecodeTaskBudget(resolveDecodeTaskBudgetLimit(navigator.hardwareConcurrency)),
    idleTrimMs: 5,
    setTimer,
    clearTimer,
  });
  await loader.init();
  const reply = (worker, id) => worker.dispatchEvent(new MessageEvent('message', { data: { type: 'transcode', id, data: {} } }));
  const burst = [1, 2, 3].map((id) => pool.postMessage({ type: 'transcode', id }));
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(created.length, 3);
  created.forEach((worker, i) => reply(worker, i + 1));
  await Promise.all(burst);
  fireIdleTimers();
  assert.deepEqual(created.map((worker) => worker.terminated), [false, false, true],
    'a quiet pool keeps two Basis workers and retires the rest');
  const next = pool.postMessage({ type: 'transcode', id: 4 });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(created.length, 3, 'the next texture finds a warm worker');
  reply(created[0], 4);
  await next;
  loader.dispose();
});
