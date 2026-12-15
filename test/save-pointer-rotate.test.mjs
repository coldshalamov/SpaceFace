import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { createSaveBlobStore, makePointer, parsePointer } from '../src/save/saveBlobStore.js';
import { SAVE_WORKER_SOURCE } from './helpers/save-worker-bundle.mjs';
import { handleSaveWorkerRequestAsync } from '../src/save/saveWorker.js';

// Task-scheduled requests model IDB transaction completion and rollback.
class FakeIDB {
  constructor() { this.stores = new Map(); this.fail = false; this.active = 0; }
  open() {
    const request = {};
    const db = this;
    setImmediate(() => {
      request.result = db;
      request.onupgradeneeded?.({ target: request });
      request.onsuccess?.();
    });
    return request;
  }
  get objectStoreNames() { return { contains: (name) => this.stores.has(name) }; }
  createObjectStore(name) { this.stores.set(name, new Map()); }
  transaction(names, mode) {
    const db = this;
    if (mode === 'readwrite') db.active++;
    const copies = new Map(names.map((name) => [name, new Map(db.stores.get(name))]));
    let pending = 0; let aborted = false; let finished = false;
    const tx = {
      error: null,
      abort() { if (finished || aborted) return; aborted = true; if (mode === 'readwrite') db.active--; setImmediate(() => tx.onabort?.()); },
      objectStore(name) {
        const map = copies.get(name);
        const request = (action, write = false) => {
          const r = {}; pending++;
          setImmediate(() => {
            if (aborted) return;
            if (write && db.fail) { db.fail = false; tx.error = new Error('forced_abort'); tx.abort(); return; }
            r.result = action(); r.onsuccess?.({ target: r });
            pending--;
            setImmediate(() => {
              if (!pending && !aborted && !finished) {
                finished = true; if (mode === 'readwrite') db.active--;
                if (mode === 'readwrite') for (const [key, value] of copies) db.stores.set(key, value);
                tx.oncomplete?.();
              }
            });
          });
          return r;
        };
        return {
          get: (key) => request(() => map.get(key)),
          put: (value, key) => request(() => { map.set(key, structuredClone(value)); return key; }, true),
          delete: (key) => request(() => map.delete(key), true),
        };
      },
    };
    return tx;
  }
}

function embedded(idb) {
  let listener; const pending = new Map(); let id = 0;
  const crypto = { subtle: { digest(...args) {
    assert.equal(idb.active, 0, 'crypto must run outside an IndexedDB transaction');
    return webcrypto.subtle.digest(...args);
  } } };
  const sandbox = { indexedDB: idb, crypto, ArrayBuffer, Uint8Array, TextEncoder, TextDecoder, Promise, Map,
    Object, Number, Error, console, performance, setTimeout, clearTimeout };
  sandbox.self = sandbox;
  sandbox.addEventListener = (_, fn) => { listener = fn; };
  sandbox.postMessage = (message) => { pending.get(message.id)(message); pending.delete(message.id); };
  vm.runInNewContext(SAVE_WORKER_SOURCE, sandbox);
  return (type, payload) => new Promise((resolve) => {
    const requestId = ++id; pending.set(requestId, resolve); listener({ data: { id: requestId, type, payload } });
  });
}
const data = (n) => new Uint8Array([n, 2, 3]).buffer;

for (const mode of ['module', 'embedded']) {
  test(`${mode} worker rotates, verifies, rolls back and skips identical saves`, async (t) => {
    const idb = new FakeIDB();
    const previous = globalThis.indexedDB;
    globalThis.indexedDB = idb;
    t.after(() => { globalThis.indexedDB = previous; });
    const send = mode === 'module' ? (type, payload) => handleSaveWorkerRequestAsync({ type, payload }) : embedded(idb);
    const first = await send('rotate', { slot: 'slot1', bytes: data(1), prevGeneration: 0 });
    assert.equal(first.ok, true);
    const pointer = makePointer(first);
    assert.deepEqual(parsePointer(JSON.stringify(pointer)), pointer);
    const loaded = await send('loadByPointer', pointer);
    assert.deepEqual([...new Uint8Array(loaded.buffer)], [1, 2, 3]);
    const same = await send('rotate', { slot: 'slot1', bytes: data(1), prevGeneration: 1 });
    assert.equal(same.unchanged, true);
    idb.fail = true;
    assert.equal((await send('rotate', { slot: 'slot1', bytes: data(2), prevGeneration: 1 })).ok, false);
    assert.equal((await send('loadByPointer', pointer)).ok, true);
    const second = await send('rotate', { slot: 'slot1', bytes: data(2), prevGeneration: 1 });
    assert.equal(second.generation, 2);
    assert.equal((await send('loadByPointer', pointer)).ok, true);
    const stale = await send('rotate', { slot: 'slot1', bytes: data(3), prevGeneration: 1 });
    assert.equal(stale.ok, true);
    assert.equal(stale.generation, 3);
    assert.equal((await send('loadByPointer', makePointer(second))).ok, true,
      'a stale rotate cannot strand a newer pointer before the host rejects its publication');
    assert.equal((await send('loadByPointer', makePointer(stale))).ok, true);
    const staleSame = await send('rotate', { slot: 'slot1', bytes: data(3), prevGeneration: 1 });
    assert.equal(staleSame.generation, 4, 'a stale hint rotates even identical bytes');
    const blobs = idb.stores.get('blobs');
    const primary = blobs.get('sf.generation.v1.slot1.primary');
    new Uint8Array(primary.buffer)[0] = 99;
    assert.equal((await send('loadByPointer', makePointer(staleSame))).ok, false);
  });
}

test('store generation wrappers expose pointer operations', async () => {
  const store = createSaveBlobStore({ indexedDB: new FakeIDB() });
  const result = await store.rotateGeneration('slot2', data(5));
  assert.equal((await store.loadGeneration('slot2', makePointer(result))).ok, true);
});
