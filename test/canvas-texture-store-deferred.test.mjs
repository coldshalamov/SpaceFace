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
