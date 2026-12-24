// W2-CANVAS-ENCODE — no image is compressed on the main thread while the player is loading or flying.
// A build must only queue its texture (zero toBlob calls at persist time); one drain step encodes one
// queued texture per call, and only after hydrateCanvasTextures has opened the store. The main.js
// caller drains under canvasDrainAllowed — pure here, so this file pins the gate without importing
// main.js. The fake IndexedDB below matches exactly the surface canvasTextureStore touches
// (indexedDB.open → transaction('textures') → put/getAll/clear/delete with onsuccess/oncomplete).
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CANVAS_TEXTURE_STORE_VERSION,
  canvasDrainAllowed,
  canvasTextureStorePending,
  drainCanvasTextureStoreOne,
  hydrateCanvasTextures,
  persistCanvasTexture,
} from '../src/render/canvasTextureStore.js';
import { createTitleDwellRunner } from '../src/core/titleDwellRunner.js';
import { createCanvasDrainLane } from '../src/render/titleDwellLanes.js';

const flush = () => new Promise((resolve) => setImmediate(resolve));

// A texture whose canvas counts its toBlob calls. The blob is a real Blob so idbPut can read .size.
let textureCounter = 0;
function fakeTexture() {
  const calls = { toBlob: 0 };
  const texture = {
    id: ++textureCounter,
    colorSpace: 'srgb',
    anisotropy: 4,
    repeat: { x: 1, y: 1 },
    image: {
      width: 64,
      height: 64,
      toBlob(done) { calls.toBlob += 1; done(new Blob([new Uint8Array(4)])); },
    },
  };
  return { texture, calls };
}

// In-memory IndexedDB matching the module's exact call surface. Handlers fire on a later
// microtask, the way the real factory does (the module assigns them after open() returns).
function fakeIndexedDb() {
  const rows = new Map();
  const stats = { puts: 0 };
  const db = {
    objectStoreNames: { contains: () => true },
    transaction(_name, _mode) {
      const tx = { oncomplete: null, onerror: null, onabort: null };
      tx.objectStore = () => ({
        put(record, key) { rows.set(key, record); stats.puts += 1; queueMicrotask(() => tx.oncomplete?.()); },
        delete(key) { rows.delete(key); queueMicrotask(() => tx.oncomplete?.()); },
        clear() { rows.clear(); queueMicrotask(() => tx.oncomplete?.()); },
        getAll() {
          const req = { onsuccess: null, onerror: null, result: null };
          queueMicrotask(() => { req.result = [...rows.values()]; req.onsuccess?.(); });
          return req;
        },
      });
      return tx;
    },
  };
  const factory = {
    open(_name, _version) {
      const req = { onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null, result: null };
      queueMicrotask(() => { req.onupgradeneeded?.(); req.result = db; req.onsuccess?.(); });
      return req;
    },
  };
  return { factory, rows, stats };
}

test('persistCanvasTexture queues only: zero toBlob calls, and the drain does nothing before the store is open', () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  const { factory, rows } = fakeIndexedDb();
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: factory });
  try {
    const { texture, calls } = fakeTexture();
    persistCanvasTexture('deferred/one', texture);
    assert.equal(canvasTextureStorePending(), 1, 'the build queued exactly one texture');
    assert.equal(calls.toBlob, 0, 'no encode happened at persist time');
    assert.equal(drainCanvasTextureStoreOne(), false, 'the drain does nothing before hydrate opens the store');
    assert.equal(calls.toBlob, 0, 'still no encode with no store');
    assert.equal(canvasTextureStorePending(), 1, 'the queue keeps its entry until the drain can encode it');
    assert.equal(rows.size, 0);
  } finally {
    if (saved) Object.defineProperty(globalThis, 'indexedDB', saved);
    else delete globalThis.indexedDB;
  }
});

test('with the store open, the drain encodes exactly one per call and none while one is in flight', async () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  const { factory, rows, stats } = fakeIndexedDb();
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: factory });
  try {
    const a = fakeTexture();
    const b = fakeTexture();
    persistCanvasTexture('deferred/a', a.texture);
    persistCanvasTexture('deferred/b', b.texture);
    assert.equal(canvasTextureStorePending(), 3, 'the store-less test left one queued texture ahead of these two');

    const hydrated = await hydrateCanvasTextures();
    assert.equal(hydrated.size, 0, 'an empty store hydrates to an empty set');

    // The queue is oldest-first: the store-less test's texture encodes first, one per call.
    assert.equal(drainCanvasTextureStoreOne(), true);
    await flush();
    assert.equal(canvasTextureStorePending(), 2);

    // Hold the first encode in flight: the fake toBlob resolves on a later task.
    a.texture.image.toBlob = (done) => { a.calls.toBlob += 1; queueMicrotask(() => done(new Blob([new Uint8Array(4)]))); };
    assert.equal(drainCanvasTextureStoreOne(), true, 'the drain started one encode');
    assert.equal(a.calls.toBlob, 1);
    assert.equal(drainCanvasTextureStoreOne(), false, 'nothing encodes while one encode is in flight');
    assert.equal(b.calls.toBlob, 0);
    assert.equal(canvasTextureStorePending(), 1, 'the in-flight entry already left the queue');

    await flush();
    assert.equal(stats.puts, 2, 'the finished encode was stored, beside the first texture');
    assert.equal(rows.get('deferred/a')?.v, CANVAS_TEXTURE_STORE_VERSION, 'the stored record keeps the store version');

    assert.equal(drainCanvasTextureStoreOne(), true, 'the next call encodes the next texture');
    await flush();
    assert.equal(b.calls.toBlob, 1);
    assert.equal(rows.has('deferred/b'), true);
    assert.equal(canvasTextureStorePending(), 0);
    assert.equal(drainCanvasTextureStoreOne(), false, 'an empty queue encodes nothing');
  } finally {
    if (saved) Object.defineProperty(globalThis, 'indexedDB', saved);
    else delete globalThis.indexedDB;
  }
});

test('the 257th enqueue drops the oldest entry, and a duplicate key replaces with the latest winning', async () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  const { factory, rows } = fakeIndexedDb();
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: factory });
  try {
    await hydrateCanvasTextures();
    const textures = [];
    for (let i = 0; i < 257; i += 1) {
      const made = fakeTexture();
      textures.push(made);
      persistCanvasTexture(`deferred/cap/${i}`, made.texture);
    }
    assert.equal(canvasTextureStorePending(), 256, 'the queue caps at 256');
    assert.equal(drainCanvasTextureStoreOne(), true);
    await flush();
    assert.equal(rows.has('deferred/cap/0'), false, 'the oldest entry was dropped, not encoded');
    assert.equal(rows.has('deferred/cap/1'), true, 'the queue encoded the second-oldest');
    assert.equal(textures[0].calls.toBlob, 0, 'the dropped entry was never encoded');

    // Empty the queue so the duplicate test starts from a known place. Each call awaits its
    // in-flight guard: one encode per drain, resolved before the next.
    while (canvasTextureStorePending() > 0) {
      assert.equal(drainCanvasTextureStoreOne(), true);
      await flush();
    }

    const old = fakeTexture();
    const latest = fakeTexture();
    persistCanvasTexture('deferred/dup', old.texture);
    persistCanvasTexture('deferred/dup', latest.texture);
    assert.equal(canvasTextureStorePending(), 1, 'the duplicate key left one entry');
    assert.equal(drainCanvasTextureStoreOne(), true);
    await flush();
    assert.equal(old.calls.toBlob, 0, 'the superseded build was never encoded');
    assert.equal(latest.calls.toBlob, 1, 'the latest build won');
    assert.equal(rows.has('deferred/dup'), true);
  } finally {
    if (saved) Object.defineProperty(globalThis, 'indexedDB', saved);
    else delete globalThis.indexedDB;
  }
});

test('a texture whose image was cleared is skipped, not encoded', async () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  const { factory, rows } = fakeIndexedDb();
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: factory });
  try {
    await hydrateCanvasTextures();
    const { texture, calls } = fakeTexture();
    persistCanvasTexture('deferred/gone', texture);
    texture.image = null; // the factory cache dropped the canvas
    assert.equal(drainCanvasTextureStoreOne(), false, 'a dead entry is skipped and nothing encodes');
    assert.equal(calls.toBlob, 0);
    assert.equal(canvasTextureStorePending(), 0, 'the dead entry left the queue');
    assert.equal(rows.size, 0);

    // A dead entry ahead of a live one does not spend the drain's one encode.
    const live = fakeTexture();
    persistCanvasTexture('deferred/gone2', texture); // image still null
    persistCanvasTexture('deferred/live', live.texture);
    assert.equal(drainCanvasTextureStoreOne(), true, 'the drain reaches past the dead entry to the live one');
    await flush();
    assert.equal(live.calls.toBlob, 1);
    assert.equal(rows.has('deferred/live'), true);
    assert.equal(rows.has('deferred/gone2'), false);
  } finally {
    if (saved) Object.defineProperty(globalThis, 'indexedDB', saved);
    else delete globalThis.indexedDB;
  }
});

test('canvasDrainAllowed: never loading or flight; yes on station/docked, pause, and the interactive title', () => {
  assert.equal(canvasDrainAllowed('menu', false), true, 'the title menu after the title is interactive');
  assert.equal(canvasDrainAllowed('menu', false, false, false), false, 'the title menu before it is interactive');
  assert.equal(canvasDrainAllowed('paused', false), true, 'pause');
  assert.equal(canvasDrainAllowed('flight', false, true), true, 'a station/docked screen: ui.docked with mode still flight');
  assert.equal(canvasDrainAllowed('loading', false), false, 'loading mode');
  assert.equal(canvasDrainAllowed('menu', true), false, 'a loading screen up');
  assert.equal(canvasDrainAllowed('paused', true), false, 'a loading screen up beats pause');
  assert.equal(canvasDrainAllowed('flight', false, false), false, 'flight');
  assert.equal(canvasDrainAllowed('flight', false, false, true), false, 'flight, title long interactive');
  assert.equal(canvasDrainAllowed(undefined, false), false, 'an unknown mode encodes nothing');
});

// ST07 — the canvas lane's pending callback is the runnable count, not the raw queue: while
// storage is still opening or an encode is in flight the drain cannot start, so the title
// runner must sleep and be woken by the store's queuedListener when work becomes runnable.
// Each scenario imports a fresh store module (query-busted) so idbDb/encodeQueue/listener start
// clean instead of inheriting the tests above, and drives the real createCanvasDrainLane on the
// real title runner with the rig pattern from title-dwell-lanes.test.mjs.

function heldTexture() {
  const calls = { toBlob: 0 };
  let heldDone = null;
  const texture = {
    id: ++textureCounter,
    colorSpace: 'srgb',
    anisotropy: 4,
    repeat: { x: 1, y: 1 },
    image: {
      width: 64,
      height: 64,
      toBlob(done) { calls.toBlob += 1; heldDone = done; },
    },
  };
  return {
    texture,
    calls,
    release(blob) { const done = heldDone; heldDone = null; done(blob); },
  };
}

// IndexedDB whose open() is held until releaseOpen() fires onsuccess, matching the surface
// canvasTextureStore touches once open (same shape as fakeIndexedDb above).
function heldIndexedDb() {
  const rows = new Map();
  const stats = { puts: 0 };
  const db = {
    objectStoreNames: { contains: () => true },
    transaction(_name, _mode) {
      const tx = { oncomplete: null, onerror: null, onabort: null };
      tx.objectStore = () => ({
        put(record, key) { rows.set(key, record); stats.puts += 1; queueMicrotask(() => tx.oncomplete?.()); },
        delete(key) { rows.delete(key); queueMicrotask(() => tx.oncomplete?.()); },
        clear() { rows.clear(); queueMicrotask(() => tx.oncomplete?.()); },
        getAll() {
          const req = { onsuccess: null, onerror: null, result: null };
          queueMicrotask(() => { req.result = [...rows.values()]; req.onsuccess?.(); });
          return req;
        },
      });
      return tx;
    },
  };
  let openRequest = null;
  const factory = {
    open(_name, _version) {
      openRequest = { onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null, result: null };
      return openRequest;
    },
  };
  return {
    factory,
    rows,
    stats,
    releaseOpen() {
      openRequest.onupgradeneeded?.();
      openRequest.result = db;
      openRequest.onsuccess?.();
    },
  };
}

function canvasLaneRig(store) {
  let clock = 0;
  const frames = [];
  let wakes = 0;
  const runner = createTitleDwellRunner({ now: () => clock, requestFrame: (fn) => frames.push(fn), isHidden: () => false });
  runner.registerLane(createCanvasDrainLane({
    pending: store.canvasTextureStoreRunnablePending,
    drainOne: store.drainStep,
    allowed: () => store.canvasDrainAllowed('menu', false, false, true),
  }));
  store.setCanvasTextureQueuedListener(() => { wakes += 1; runner.wake(); });
  const frame = async (ms = 16) => {
    clock += ms;
    const fn = frames.shift();
    if (fn) fn();
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    return !!fn;
  };
  return { runner, frames, frame, wakes: () => wakes };
}

test('ST07: the canvas lane sleeps while storage opens or an encode is in flight, and wakes once per runnable handoff', async () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  const store = await import(`../src/render/canvasTextureStore.js?st07-drain-lane-blocked`);
  const held = heldIndexedDb();
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: held.factory });
  try {
    const rig = canvasLaneRig(store);
    const a = heldTexture();
    const b = heldTexture();
    const c = heldTexture();

    store.persistCanvasTexture('st07/a', a.texture);
    assert.equal(store.canvasTextureStorePending(), 1, 'the raw queue holds the build');
    assert.equal(store.canvasTextureStoreRunnablePending(), 0, 'nothing is runnable while storage is still opening');
    assert.equal(rig.wakes(), 0, 'an enqueue that cannot run yet does not wake the runner');

    const hydrated = store.hydrateCanvasTextures();
    await rig.frame(); // the register-lane wake tick: hasWork is false, so nothing reschedules
    assert.equal(a.calls.toBlob, 0);
    assert.equal(rig.frames.length, 0, 'the runner idles while storage is pending: no continuous scheduling');
    await rig.frame();
    await rig.frame();
    assert.equal(rig.frames.length, 0);
    assert.equal(rig.runner.report().ticks, 1, 'only the initial wake ticked');

    held.releaseOpen();
    await hydrated;
    assert.equal(store.canvasTextureStoreRunnablePending(), 1);
    assert.equal(rig.wakes(), 1, 'successful opening wakes work that was already queued');
    assert.equal(rig.frames.length, 1, 'the wake scheduled the runner');
    await rig.frame(); // the drain starts A and its toBlob is held
    assert.equal(a.calls.toBlob, 1, 'the drain started exactly one encode');
    assert.equal(store.canvasTextureStoreRunnablePending(), 0, 'runnable drops to zero while an encode is in flight');
    assert.equal(rig.frames.length, 0, 'the runner sleeps while the encode is pending');

    store.persistCanvasTexture('st07/b', b.texture);
    store.persistCanvasTexture('st07/c', c.texture);
    assert.equal(store.canvasTextureStorePending(), 2, 'the raw queue keeps both waiting builds');
    assert.equal(store.canvasTextureStoreRunnablePending(), 0, 'still nothing runnable mid-encode');
    assert.equal(rig.wakes(), 1, 'enqueues behind an in-flight encode do not wake');
    assert.equal(b.calls.toBlob, 0);
    assert.equal(c.calls.toBlob, 0);

    a.release(new Blob([new Uint8Array(4)]));
    await flush();
    assert.equal(held.rows.has('st07/a'), true, 'the finished encode was stored');
    assert.equal(rig.wakes(), 2, 'completion wakes the next runnable entry');
    await rig.frame();
    assert.equal(b.calls.toBlob, 1, 'the next encode starts only after the first finished');
    assert.equal(c.calls.toBlob, 0, 'one encode at a time');
    assert.equal(rig.frames.length, 0, 'idle again while B is held');

    b.release(null); // a null blob stores nothing, but the next entry can run
    await flush();
    assert.equal(held.rows.has('st07/b'), false);
    assert.equal(rig.wakes(), 3, 'a null blob still wakes the next entry');
    await rig.frame();
    assert.equal(c.calls.toBlob, 1);
    assert.equal(rig.frames.length, 0, 'idle while C is held');

    c.release(new Blob([new Uint8Array(4)]));
    await flush();
    assert.equal(held.rows.has('st07/c'), true);
    assert.equal(rig.wakes(), 3, 'no wake when the queue empties');
    assert.equal(store.canvasTextureStorePending(), 0);
    assert.equal(store.canvasTextureStoreRunnablePending(), 0);
    await rig.frame();
    assert.equal(rig.frames.length, 0, 'an empty queue schedules nothing');
    assert.equal(a.calls.toBlob + b.calls.toBlob + c.calls.toBlob, 3, 'each texture encoded exactly once');
  } finally {
    store.setCanvasTextureQueuedListener(null);
    if (saved) Object.defineProperty(globalThis, 'indexedDB', saved);
    else delete globalThis.indexedDB;
  }
});

test('ST07: unavailable IndexedDB leaves the canvas lane idle and never wakes it', async () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  const store = await import(`../src/render/canvasTextureStore.js?st07-drain-lane-unavailable`);
  delete globalThis.indexedDB;
  try {
    const rig = canvasLaneRig(store);
    const a = fakeTexture();
    store.persistCanvasTexture('st07/unavailable', a.texture);
    assert.equal(store.canvasTextureStorePending(), 1, 'the raw queue diagnostic still counts the build');
    assert.equal(store.canvasTextureStoreRunnablePending(), 0, 'nothing is runnable without storage');
    assert.equal(rig.wakes(), 0, 'a blocked enqueue does not wake the runner');

    const hydrated = await store.hydrateCanvasTextures();
    assert.equal(hydrated.size, 0, 'unavailable storage hydrates empty');
    assert.equal(rig.wakes(), 0, 'failed opening does not wake the lane');
    assert.equal(store.drainCanvasTextureStoreOne(), false, 'the drain still cannot start');

    await rig.frame(); // the register-lane wake tick
    await rig.frame();
    assert.equal(rig.frames.length, 0, 'the runner idles with storage unavailable');
    assert.equal(a.calls.toBlob, 0);
    assert.equal(store.canvasTextureStoreRunnablePending(), 0);
  } finally {
    store.setCanvasTextureQueuedListener(null);
    if (saved) Object.defineProperty(globalThis, 'indexedDB', saved);
    else delete globalThis.indexedDB;
  }
});

test('ST07: opening an empty store does not wake, and a runnable enqueue wakes the drain exactly once per texture', async () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  const store = await import(`../src/render/canvasTextureStore.js?st07-drain-lane-ready`);
  const { factory, rows } = fakeIndexedDb();
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: factory });
  try {
    const rig = canvasLaneRig(store);
    const hydrated = await store.hydrateCanvasTextures();
    assert.equal(hydrated.size, 0);
    assert.equal(rig.wakes(), 0, 'no wake with an empty queue at open');
    assert.equal(store.canvasTextureStoreRunnablePending(), 0);

    const a = fakeTexture();
    store.persistCanvasTexture('st07/ready-a', a.texture);
    assert.equal(rig.wakes(), 1, 'an enqueue that makes work runnable wakes the runner');
    assert.equal(store.canvasTextureStoreRunnablePending(), 1);
    await rig.frame();
    await flush();
    assert.equal(a.calls.toBlob, 1, 'the woken drain encoded it exactly once');
    assert.equal(rows.has('st07/ready-a'), true);
    assert.equal(store.canvasTextureStoreRunnablePending(), 0);
    assert.equal(rig.frames.length, 0, 'idle after the drain');
    assert.equal(rig.wakes(), 1, 'completion into an empty queue does not wake again');

    const b = fakeTexture();
    store.persistCanvasTexture('st07/ready-b', b.texture);
    assert.equal(rig.wakes(), 2, 'the next runnable enqueue wakes again');
    await rig.frame();
    await flush();
    assert.equal(b.calls.toBlob, 1);
    assert.equal(rows.has('st07/ready-b'), true);
    assert.equal(rig.frames.length, 0);
  } finally {
    store.setCanvasTextureQueuedListener(null);
    if (saved) Object.defineProperty(globalThis, 'indexedDB', saved);
    else delete globalThis.indexedDB;
  }
});

// ST08 — persistence writes are transactional: one write in flight through its
// transaction outcome, the byte ledger and persisted diagnostics publish only on
// commit, replacement of a key is charged its size delta (never a second copy),
// and victims are the oldest rows against that projection. The budget under test
// is the store's real 96 MiB (IDB_MAX_BYTES in canvasTextureStore.js), crossed
// with synthetic blob sizes so no large allocation happens. The fake below models
// a real transaction: puts/deletes are staged and applied atomically when the
// test releases the held completion, an aborted transaction applies nothing, and
// put of an existing key replaces its row.
const MIB = 1024 * 1024;

class SizedBlob extends Blob {
  constructor(size) {
    super([new Uint8Array(0)]);
    this.sizedBytes = size;
  }
  get size() { return this.sizedBytes; }
}

function sizedTexture(size) {
  const calls = { toBlob: 0 };
  const texture = {
    id: ++textureCounter,
    colorSpace: 'srgb',
    anisotropy: 4,
    repeat: { x: 1, y: 1 },
    image: {
      width: 64,
      height: 64,
      toBlob(done) { calls.toBlob += 1; done(new SizedBlob(size)); },
    },
  };
  return { texture, calls };
}

async function flushTwice() { await flush(); await flush(); }

async function persistAndDrain(store, key, size) {
  const made = sizedTexture(size);
  store.persistCanvasTexture(key, made.texture);
  assert.equal(store.drainCanvasTextureStoreOne(), true, `the drain started ${key}`);
  await flushTwice();
  assert.equal(made.calls.toBlob, 1, `${key} encoded exactly once`);
  return made;
}

function retainedBytes(rows) {
  return [...rows.values()].reduce((sum, record) => sum + record.blob.size, 0);
}

function transactionalIndexedDb() {
  const rows = new Map();
  const stats = { puts: 0, deletes: 0, commits: 0, aborts: 0, abortCalls: 0 };
  let txsHeld = false;
  const heldTxFinishes = [];
  let abortNextTx = false;
  let throwOnPutKey = null;
  let getAllHeld = false;
  const heldGetAll = [];
  const db = {
    objectStoreNames: { contains: () => true },
    transaction(_name, _mode) {
      const tx = { oncomplete: null, onerror: null, onabort: null, _ops: [], _settled: false };
      const finish = () => {
        if (tx._settled) return;
        tx._settled = true;
        if (abortNextTx) {
          abortNextTx = false;
          stats.aborts += 1;
          tx.onabort?.();
          return;
        }
        for (const op of tx._ops) op();
        stats.commits += 1;
        tx.oncomplete?.();
      };
      tx.objectStore = () => ({
        put(record, key) {
          stats.puts += 1;
          if (throwOnPutKey === key) throw new Error('synthetic synchronous put failure');
          tx._ops.push(() => rows.set(key, record));
        },
        delete(key) { stats.deletes += 1; tx._ops.push(() => rows.delete(key)); },
        clear() { tx._ops.push(() => rows.clear()); },
        get(key) {
          const req = {};
          queueMicrotask(() => { req.result = rows.get(key); req.onsuccess(); });
          return req;
        },
        openCursor() {
          const req = {};
          const values = rows.values();
          const deliver = () => {
            const { value, done } = values.next();
            req.result = done ? null : { value, continue: () => queueMicrotask(deliver) };
            req.onsuccess();
          };
          if (getAllHeld) heldGetAll.push(deliver);
          else queueMicrotask(deliver);
          return req;
        },
      });
      tx.abort = () => {
        stats.abortCalls += 1;
        if (tx._settled) return;
        tx._settled = true;
        stats.aborts += 1;
        queueMicrotask(() => tx.onabort?.());
      };
      queueMicrotask(() => { if (txsHeld) heldTxFinishes.push(finish); else finish(); });
      return tx;
    },
  };
  const factory = {
    open(_name, _version) {
      const req = { onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null, result: null };
      queueMicrotask(() => { req.onupgradeneeded?.(); req.result = db; req.onsuccess?.(); });
      return req;
    },
  };
  return {
    factory,
    rows,
    stats,
    holdTransactions(value) { txsHeld = value; },
    releaseTransactions() {
      txsHeld = false;
      for (const finish of heldTxFinishes.splice(0)) finish();
    },
    abortNextTransaction() { abortNextTx = true; },
    failPutForKey(key) { throwOnPutKey = key; },
    clearFailPut() { throwOnPutKey = null; },
    holdGetAll(value) { getAllHeld = value; },
    releaseGetAll() {
      getAllHeld = false;
      for (const deliver of heldGetAll.splice(0)) deliver();
    },
  };
}

test('ST08: replacement is charged its delta, an aborted write publishes nothing, and crossing the budget evicts only the oldest', async () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  const store = await import(`../src/render/canvasTextureStore.js?st08-tx-ledger`);
  const fake = transactionalIndexedDb();
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: fake.factory });
  try {
    const hydrated = await store.hydrateCanvasTextures();
    assert.equal(hydrated.size, 0);
    assert.equal(store.storeStats.persisted, 0);

    // Seed two keys, 40 MiB each: 80 MiB retained, still under the 96 MiB budget.
    await persistAndDrain(store, 'st08/a', 40 * MIB);
    await persistAndDrain(store, 'st08/b', 40 * MIB);
    assert.equal(retainedBytes(fake.rows), 80 * MIB);
    assert.equal(store.storeStats.persisted, 2);
    assert.equal(store.storeStats.persistedBytes, 80 * MIB);

    // Replace B three times at the same size. Each replacement replaces the row,
    // so the retained total stays 80 MiB and no neighbour is evicted; a ledger
    // that adds every replacement would cross the budget and evict A at once.
    for (let i = 0; i < 3; i += 1) await persistAndDrain(store, 'st08/b', 40 * MIB);
    assert.equal(fake.rows.has('st08/a'), true, 'A survived every replacement of B');
    assert.equal(fake.rows.has('st08/b'), true);
    assert.equal(fake.rows.size, 2, 'replacement kept exactly the two rows');
    assert.equal(retainedBytes(fake.rows), 80 * MIB, 'the retained blobs still total 80 MiB');
    assert.equal(store.storeStats.persisted, 5, 'each committed replacement counts once');
    assert.equal(store.storeStats.persistedBytes, 200 * MIB);

    // Abort the next write while its transaction is held: nothing is staged into
    // the rows, the ledger and diagnostics do not move, the in-flight gate stays
    // held until the abort settles, and the queued entry behind it then runs.
    fake.holdTransactions(true);
    const c = sizedTexture(10 * MIB);
    const d = sizedTexture(10 * MIB);
    store.persistCanvasTexture('st08/c', c.texture);
    store.persistCanvasTexture('st08/d', d.texture);
    assert.equal(store.drainCanvasTextureStoreOne(), true, 'the drain started C');
    await flushTwice();
    assert.equal(c.calls.toBlob, 1, 'C finished encoding');
    assert.equal(fake.rows.has('st08/c'), false, 'a held transaction has applied nothing');
    assert.equal(store.storeStats.persisted, 5, 'no diagnostics publish before commit');
    assert.equal(store.storeStats.persistedBytes, 200 * MIB);
    assert.equal(store.canvasTextureStoreRunnablePending(), 0, 'nothing is runnable while the write transaction is in flight');
    assert.equal(store.drainCanvasTextureStoreOne(), false, 'the next encode cannot start until the write settles');
    assert.equal(d.calls.toBlob, 0);

    fake.abortNextTransaction();
    fake.releaseTransactions();
    await flushTwice();
    assert.equal(fake.stats.aborts, 1, 'the held transaction aborted');
    assert.equal(fake.rows.has('st08/c'), false, 'the aborted put never landed');
    assert.equal(fake.rows.has('st08/a'), true);
    assert.equal(fake.rows.has('st08/b'), true);
    assert.equal(retainedBytes(fake.rows), 80 * MIB, 'the abort left the ledger untouched');
    assert.equal(store.storeStats.persisted, 5, 'an aborted write is not counted as persisted');
    assert.equal(store.storeStats.persistedBytes, 200 * MIB);
    assert.equal(store.canvasTextureStoreRunnablePending(), 1, 'the queued entry is runnable again after the abort');

    assert.equal(store.drainCanvasTextureStoreOne(), true, 'the queued entry runs after the abort');
    await flushTwice();
    assert.equal(d.calls.toBlob, 1);
    assert.equal(fake.rows.has('st08/d'), true);
    assert.equal(store.storeStats.persisted, 6);
    assert.equal(store.storeStats.persistedBytes, 210 * MIB);
    assert.equal(retainedBytes(fake.rows), 90 * MIB);

    // Cross the real budget: E (40 MiB) projects 130 MiB, so exactly the oldest
    // key, A, is deleted in the same committed transaction; B, D and E remain.
    await persistAndDrain(store, 'st08/e', 40 * MIB);
    assert.equal(fake.rows.has('st08/a'), false, 'only the oldest key was evicted');
    assert.equal(fake.rows.has('st08/b'), true);
    assert.equal(fake.rows.has('st08/d'), true);
    assert.equal(fake.rows.has('st08/e'), true);
    assert.equal(retainedBytes(fake.rows), 90 * MIB, 'committed total matches the retained blobs');
    assert.equal(store.storeStats.persisted, 7);
    assert.equal(store.storeStats.persistedBytes, 250 * MIB);

    // Exactly at the budget (90 + 6 = 96 MiB) nothing is evicted — the ledger
    // after E really was 90 MiB, not inflated and not undercounted.
    await persistAndDrain(store, 'st08/f', 6 * MIB);
    assert.equal(fake.rows.has('st08/b'), true, 'no eviction at exactly the budget');
    assert.equal(retainedBytes(fake.rows), 96 * MIB);
    assert.equal(store.storeStats.persisted, 8);

    // One more crossing evicts exactly the next-oldest retained key, B.
    await persistAndDrain(store, 'st08/g', 10 * MIB);
    assert.equal(fake.rows.has('st08/b'), false, 'the next-oldest key was evicted');
    assert.equal(fake.rows.has('st08/d'), true);
    assert.equal(fake.rows.has('st08/e'), true);
    assert.equal(fake.rows.has('st08/f'), true);
    assert.equal(fake.rows.has('st08/g'), true);
    assert.equal(retainedBytes(fake.rows), 66 * MIB);
    assert.equal(store.storeStats.persisted, 9);
    assert.equal(store.storeStats.persistedBytes, 266 * MIB);
  } finally {
    store.setCanvasTextureQueuedListener(null);
    if (saved) Object.defineProperty(globalThis, 'indexedDB', saved);
    else delete globalThis.indexedDB;
  }
});

test('ST08: a synchronous put failure aborts its transaction, publishes nothing, and does not strand the queue', async () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  const store = await import(`../src/render/canvasTextureStore.js?st08-sync-fail`);
  const fake = transactionalIndexedDb();
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: fake.factory });
  try {
    await store.hydrateCanvasTextures();
    await persistAndDrain(store, 'st08/kept', 1 * MIB);
    assert.equal(store.storeStats.persisted, 1);
    assert.equal(store.storeStats.persistedBytes, 1 * MIB);

    fake.failPutForKey('st08/syncbad');
    const bad = sizedTexture(1 * MIB);
    store.persistCanvasTexture('st08/syncbad', bad.texture);
    assert.equal(store.drainCanvasTextureStoreOne(), true);
    await flushTwice();
    assert.equal(bad.calls.toBlob, 1);
    assert.equal(fake.stats.abortCalls, 1, 'the staged transaction was aborted on the synchronous failure');
    assert.equal(fake.rows.has('st08/syncbad'), false, 'nothing landed');
    assert.equal(fake.rows.has('st08/kept'), true, 'the existing row is untouched');
    assert.equal(store.storeStats.persisted, 1, 'the failed write published no diagnostics');
    assert.equal(store.storeStats.persistedBytes, 1 * MIB);
    assert.equal(store.canvasTextureStoreRunnablePending(), 0, 'the gate was released and the queue is empty');

    fake.clearFailPut();
    await persistAndDrain(store, 'st08/after', 1 * MIB);
    assert.equal(fake.rows.has('st08/after'), true, 'a later queued entry still runs and commits');
    assert.equal(store.storeStats.persisted, 2);
    assert.equal(store.storeStats.persistedBytes, 2 * MIB);
  } finally {
    store.setCanvasTextureQueuedListener(null);
    if (saved) Object.defineProperty(globalThis, 'indexedDB', saved);
    else delete globalThis.indexedDB;
  }
});

test('ST08: hydration seeds the ledger once from the snapshot (decode failures included), exposes only after it settles, and re-hydration does not double-count', async () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  const savedBitmap = Object.getOwnPropertyDescriptor(globalThis, 'createImageBitmap');
  const store = await import(`../src/render/canvasTextureStore.js?st08-hydration-ledger`);
  const fake = transactionalIndexedDb();
  const badBlob = new SizedBlob(40 * MIB);
  const meta = { srgb: true, anisotropy: 4, repeat: [1, 1] };
  fake.rows.set('st08/hyd-a', { v: store.CANVAS_TEXTURE_STORE_VERSION, key: 'st08/hyd-a', t: 1000, blob: new SizedBlob(40 * MIB), meta });
  fake.rows.set('st08/hyd-bad', { v: store.CANVAS_TEXTURE_STORE_VERSION, key: 'st08/hyd-bad', t: 2000, blob: badBlob, meta });
  fake.rows.set('st08/hyd-b', { v: store.CANVAS_TEXTURE_STORE_VERSION, key: 'st08/hyd-b', t: 3000, blob: new SizedBlob(10 * MIB), meta });
  globalThis.createImageBitmap = async (blob) => {
    if (blob === badBlob) throw new Error('synthetic decode failure');
    return { width: 8, height: 8 };
  };
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: fake.factory });
  try {
    // While the snapshot read is held, work queued beforehand cannot run: the
    // database is not exposed to drains until the snapshot has settled.
    fake.holdGetAll(true);
    const queued = sizedTexture(4 * MIB);
    store.persistCanvasTexture('st08/hyd-queued', queued.texture);
    const hydrating = store.hydrateCanvasTextures();
    await flushTwice();
    assert.equal(store.canvasTextureStoreRunnablePending(), 0, 'not runnable while the snapshot read is held');
    assert.equal(store.drainCanvasTextureStoreOne(), false, 'the drain cannot start before the snapshot settles');
    assert.equal(queued.calls.toBlob, 0);

    fake.releaseGetAll();
    const hydrated = await hydrating;
    await flushTwice();
    assert.equal(hydrated.has('st08/hyd-a'), true);
    assert.equal(hydrated.has('st08/hyd-b'), true);
    assert.equal(hydrated.has('st08/hyd-bad'), false, 'the undecodable blob yields no texture');
    assert.equal(hydrated.size, 2);
    assert.equal(store.storeStats.hydrated, 2);
    assert.equal(store.canvasTextureStoreRunnablePending(), 1, 'the queued work is runnable once the store is exposed');

    // 90 MiB was seeded (40 + 40 undecodable + 10). The queued 4 MiB write brings
    // it to 94 MiB with no eviction, and hydration seeding counted no persisted write.
    assert.equal(store.drainCanvasTextureStoreOne(), true);
    await flushTwice();
    assert.equal(queued.calls.toBlob, 1);
    assert.equal(fake.rows.has('st08/hyd-a'), true);
    assert.equal(fake.rows.has('st08/hyd-bad'), true);
    assert.equal(fake.rows.has('st08/hyd-queued'), true);
    assert.equal(retainedBytes(fake.rows), 94 * MIB);
    assert.equal(store.storeStats.persisted, 1);
    assert.equal(store.storeStats.persistedBytes, 4 * MIB);

    // A 40 MiB write projects 134 MiB: exactly the oldest row, A, is evicted. That
    // only happens if the undecodable 40 MiB blob was counted in the seeded ledger.
    await persistAndDrain(store, 'st08/hyd-big', 40 * MIB);
    assert.equal(fake.rows.has('st08/hyd-a'), false, 'the oldest seeded row was evicted');
    assert.equal(fake.rows.has('st08/hyd-bad'), true, 'the undecodable row is retained and counted');
    assert.equal(fake.rows.has('st08/hyd-b'), true);
    assert.equal(retainedBytes(fake.rows), 94 * MIB);
    assert.equal(store.storeStats.persisted, 2);

    // Re-hydrating the same store re-seeds from the snapshot by assignment: the
    // retained total is still 94 MiB, not doubled. A 4 MiB write then projects
    // 98 MiB and evicts exactly the now-oldest row, the undecodable blob.
    const hydratedAgain = await store.hydrateCanvasTextures();
    assert.equal(hydratedAgain.size, 3, 'every decodable retained row hydrates again');
    await persistAndDrain(store, 'st08/hyd-after', 4 * MIB);
    assert.equal(fake.rows.has('st08/hyd-bad'), false, 'exactly the oldest row was evicted after re-hydration');
    assert.equal(fake.rows.has('st08/hyd-b'), true);
    assert.equal(fake.rows.has('st08/hyd-queued'), true);
    assert.equal(fake.rows.has('st08/hyd-big'), true);
    assert.equal(fake.rows.has('st08/hyd-after'), true);
    assert.equal(retainedBytes(fake.rows), 58 * MIB);
    assert.equal(store.storeStats.persisted, 3);
    assert.equal(store.storeStats.persistedBytes, 48 * MIB);
  } finally {
    store.setCanvasTextureQueuedListener(null);
    if (savedBitmap) Object.defineProperty(globalThis, 'createImageBitmap', savedBitmap);
    else delete globalThis.createImageBitmap;
    if (saved) Object.defineProperty(globalThis, 'indexedDB', saved);
    else delete globalThis.indexedDB;
  }
});

// ST09 — hydration handoff: known losers skip the bitmap decode (persisted rows and
// their seeded byte accounting untouched), and a hydrated texture that loses the
// install race is disposed with its own ImageBitmap closed exactly once, while the
// fresh/retained winner and its image are never touched. Each scenario drives the
// real hydrateCanvasTextures + installHydratedTextures (the helper visualFactory
// calls with its _tex/_storedTex maps) against a fake createImageBitmap that
// records every decode and every bitmap close.

test('prefetch prioritizes shared maps and stays inside its decoded pixel budget', async t => {
  const db = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  const bitmap = Object.getOwnPropertyDescriptor(globalThis, 'createImageBitmap');
  t.after(() => st09RestoreGlobals(db, bitmap));
  const store = await import('../src/render/canvasTextureStore.js?prefetch-limit');
  const fake = transactionalIndexedDb();
  const decoded = [];
  for (const [i, key] of ['noise:shared', 'palette:old', 'palette:recent', 'oversized'].entries()) {
    const entry = st09Row(store, key, i, new Blob([key]));
    entry.meta.rgba = key === 'oversized' ? 4096 : 256;
    fake.rows.set(key, entry);
  }
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: fake.factory });
  globalThis.createImageBitmap = async blob => {
    decoded.push(await blob.text());
    return st09Bitmap();
  };
  const loaded = await store.hydrateCanvasTextures(null, 512);
  assert.deepEqual(decoded.sort(), ['noise:shared', 'palette:recent']);
  assert.equal(loaded.size, 2);
});

function st09Bitmap() {
  return { width: 8, height: 8, closeCalls: 0, close() { this.closeCalls += 1; } };
}

function st09FreshTexture() {
  const calls = { dispose: 0, close: 0 };
  const texture = {
    image: { close() { calls.close += 1; } },
    dispose() { calls.dispose += 1; },
  };
  return { texture, calls };
}

function st09Row(store, key, t, blob, meta = { srgb: true, anisotropy: 4, repeat: [1, 1] }) {
  return { v: store.CANVAS_TEXTURE_STORE_VERSION, key, t, blob, meta };
}

function st09TrackDispose(texture) {
  const state = { count: 0 };
  if (texture && typeof texture.addEventListener === 'function') {
    texture.addEventListener('dispose', () => { state.count += 1; });
  }
  return state;
}

function st09RestoreGlobals(saved, savedBitmap) {
  if (savedBitmap) Object.defineProperty(globalThis, 'createImageBitmap', savedBitmap);
  else delete globalThis.createImageBitmap;
  if (saved) Object.defineProperty(globalThis, 'indexedDB', saved);
  else delete globalThis.indexedDB;
}

test('ST09: a key already built this boot spends no bitmap decode, keeps its seeded bytes, and the fresh texture wins unmodified', async () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  const savedBitmap = Object.getOwnPropertyDescriptor(globalThis, 'createImageBitmap');
  const store = await import(`../src/render/canvasTextureStore.js?st09-skip`);
  const fake = transactionalIndexedDb();
  const blobA = new SizedBlob(40 * MIB);
  const blobB = new SizedBlob(10 * MIB);
  fake.rows.set('st09/a', st09Row(store, 'st09/a', 1000, blobA));
  fake.rows.set('st09/b', st09Row(store, 'st09/b', 2000, blobB));
  const decodeBlobs = [];
  const bitmapByBlob = new Map();
  globalThis.createImageBitmap = async (blob) => {
    decodeBlobs.push(blob);
    const bitmap = st09Bitmap();
    bitmapByBlob.set(blob, bitmap);
    return bitmap;
  };
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: fake.factory });
  try {
    // The factory's live predicate shape, over maps standing in for _tex/_storedTex.
    const fresh = new Map();
    const retained = new Map();
    const freshA = st09FreshTexture();
    fresh.set('st09/a', freshA.texture);

    const stored = await store.hydrateCanvasTextures((key) => !fresh.has(key) && !retained.has(key));
    assert.equal(decodeBlobs.includes(blobA), false, 'the pre-existing key never decoded');
    assert.equal(decodeBlobs.filter((blob) => blob === blobB).length, 1, 'the absent key decoded exactly once');
    assert.equal(stored.has('st09/a'), false, 'a skipped decode adds no entry to the returned map');
    assert.equal(stored.has('st09/b'), true);

    const winnerDispose = st09TrackDispose(stored.get('st09/b'));
    store.installHydratedTextures(stored, fresh, retained);
    assert.equal(fresh.get('st09/a'), freshA.texture, 'the original fresh texture is still the owner');
    assert.equal(freshA.calls.dispose, 0, 'the fresh texture was never disposed');
    assert.equal(freshA.calls.close, 0, 'the fresh texture image was never closed');
    assert.equal(retained.get('st09/b'), stored.get('st09/b'), 'the absent key installed as winner');
    assert.equal(bitmapByBlob.get(blobB).closeCalls, 0, 'the winner bitmap stays open');
    assert.equal(winnerDispose.count, 0, 'the winner texture was never disposed');
    assert.equal(fake.rows.has('st09/a'), true, 'skipping the decode did not delete the persisted row');

    // Accounting survived the skip: seeded A(40)+B(10) still counts, so a 50 MiB
    // write projects 100 MiB and evicts exactly the oldest row, A. If the skipped
    // row had been unaccounted the projection would be 60 MiB and nothing evicts.
    await persistAndDrain(store, 'st09/big', 50 * MIB);
    assert.equal(fake.rows.has('st09/a'), false, 'eviction proves the skipped row stayed in the seeded ledger');
    assert.equal(fake.rows.has('st09/b'), true);
    assert.equal(fake.rows.has('st09/big'), true);
    assert.equal(retainedBytes(fake.rows), 60 * MIB);
  } finally {
    store.setCanvasTextureQueuedListener(null);
    st09RestoreGlobals(saved, savedBitmap);
  }
});

test('ST09: a fresh build landing during a delayed decode wins install; the losing pair is disposed and closed exactly once', async () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  const savedBitmap = Object.getOwnPropertyDescriptor(globalThis, 'createImageBitmap');
  const store = await import(`../src/render/canvasTextureStore.js?st09-race`);
  const fake = transactionalIndexedDb();
  fake.rows.set('st09/k', st09Row(store, 'st09/k', 1000, new SizedBlob(4 * MIB)));
  const bitmap = st09Bitmap();
  let decodeCalls = 0;
  let resolveDecode = null;
  globalThis.createImageBitmap = () => {
    decodeCalls += 1;
    return new Promise((resolve) => { resolveDecode = () => resolve(bitmap); });
  };
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: fake.factory });
  try {
    const fresh = new Map();
    const retained = new Map();
    const hydrating = store.hydrateCanvasTextures((key) => !fresh.has(key) && !retained.has(key));
    for (let i = 0; i < 50 && decodeCalls === 0; i += 1) await flush();
    assert.equal(decodeCalls, 1, 'the decode started while the key was still absent');

    // The fresh build wins during the async decode, before install ever runs.
    const freshK = st09FreshTexture();
    fresh.set('st09/k', freshK.texture);
    resolveDecode();
    const stored = await hydrating;
    const hydrated = stored.get('st09/k');
    assert.ok(hydrated, 'the raced decode produced a hydrated texture for install to judge');

    const loserDispose = st09TrackDispose(hydrated);
    store.installHydratedTextures(stored, fresh, retained);
    assert.equal(retained.has('st09/k'), false, 'the losing hydrated texture was not retained');
    assert.equal(fresh.get('st09/k'), freshK.texture, 'the fresh texture is retained and open');
    assert.equal(freshK.calls.dispose, 0, 'the fresh winner was never disposed');
    assert.equal(freshK.calls.close, 0, 'the fresh winner image was never closed');
    assert.equal(loserDispose.count, 1, 'the losing hydrated texture was disposed exactly once');
    assert.equal(bitmap.closeCalls, 1, 'the losing ImageBitmap was closed exactly once');

    // A retried install of the same map cannot double-release the loser.
    store.installHydratedTextures(stored, fresh, retained);
    assert.equal(loserDispose.count, 1, 'retried install did not dispose the loser again');
    assert.equal(bitmap.closeCalls, 1, 'retried install did not close the loser bitmap again');
    assert.equal(fresh.get('st09/k'), freshK.texture, 'the fresh texture survives the retry untouched');
    assert.equal(freshK.calls.dispose, 0);
    assert.equal(freshK.calls.close, 0);
  } finally {
    store.setCanvasTextureQueuedListener(null);
    st09RestoreGlobals(saved, savedBitmap);
  }
});

test('ST09: an absent key installs as winner untouched with settings preserved, and a malformed row closes its own bitmap once', async () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  const savedBitmap = Object.getOwnPropertyDescriptor(globalThis, 'createImageBitmap');
  const store = await import(`../src/render/canvasTextureStore.js?st09-winner-malformed`);
  const fake = transactionalIndexedDb();
  const blobGood = new SizedBlob(10 * MIB);
  const blobBad = new SizedBlob(10 * MIB);
  fake.rows.set('st09/good', st09Row(store, 'st09/good', 1000, blobGood, { srgb: true, anisotropy: 4, repeat: [2, 3] }));
  // Malformed metadata: no repeat array, so wrapping the decoded bitmap throws.
  fake.rows.set('st09/bad', st09Row(store, 'st09/bad', 2000, blobBad, { srgb: false, anisotropy: 4 }));
  const bitmapByBlob = new Map();
  globalThis.createImageBitmap = async (blob) => {
    const bitmap = st09Bitmap();
    bitmapByBlob.set(blob, bitmap);
    return bitmap;
  };
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: fake.factory });
  try {
    // No predicate: the default-true path existing callers use.
    const stored = await store.hydrateCanvasTextures();
    assert.equal(stored.has('st09/good'), true, 'the good row hydrated');
    assert.equal(stored.has('st09/bad'), false, 'the malformed row yielded no texture');
    assert.equal(bitmapByBlob.get(blobBad).closeCalls, 1, 'the malformed wrap closed its own newly decoded bitmap exactly once');

    const goodTex = stored.get('st09/good');
    const winnerDispose = st09TrackDispose(goodTex);
    const fresh = new Map();
    const retained = new Map();
    store.installHydratedTextures(stored, fresh, retained);
    assert.equal(retained.get('st09/good'), goodTex, 'the absent key installed the hydrated winner');
    assert.equal(winnerDispose.count, 0, 'the winner was never disposed');
    assert.equal(bitmapByBlob.get(blobGood).closeCalls, 0, 'the winner bitmap was never closed');
    assert.equal(goodTex.flipY, false, 'orientation preserved: flip baked into the bitmap');
    assert.equal(goodTex.colorSpace, 'srgb', 'color space preserved from stored meta');
    assert.equal(goodTex.anisotropy, 8, 'anisotropy preserved at the store maximum');
    assert.equal(goodTex.wrapS, 1000, 'RepeatWrapping preserved on S');
    assert.equal(goodTex.wrapT, 1000, 'RepeatWrapping preserved on T');
    assert.equal(goodTex.repeat.x, 2, 'repeat preserved from stored meta (x)');
    assert.equal(goodTex.repeat.y, 3, 'repeat preserved from stored meta (y)');

    // Re-installing the winner map leaves the retained winner open and unmodified.
    store.installHydratedTextures(stored, fresh, retained);
    assert.equal(retained.get('st09/good'), goodTex, 'the winner is still the retained texture after retry');
    assert.equal(winnerDispose.count, 0, 'retry never disposed the winner');
    assert.equal(bitmapByBlob.get(blobGood).closeCalls, 0, 'retry never closed the winner bitmap');
    assert.equal(bitmapByBlob.get(blobBad).closeCalls, 1, 'retry never re-closed the malformed bitmap');
  } finally {
    store.setCanvasTextureQueuedListener(null);
    st09RestoreGlobals(saved, savedBitmap);
  }
});
