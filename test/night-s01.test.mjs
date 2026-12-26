// S01 (LIFE-10): hosted IndexedDB operations must resolve only on actual
// transaction completion. A successful request followed by an abort is a
// failure with a real Error, a blocked open settles its pending callers and
// detaches so the next operation opens again, and a readonly snapshot that
// completes after its connection was superseded must not publish stale bytes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSaveFileStore } from '../src/save/store/saveFileStore.js';

const header = (generation, schema = 1) => ({
  kind: 'profile', campaignId: null, gameVersion: 'test', schema,
  savedAt: '2026-12-14T22:00:00Z', generation, playtime: 0, card: { name: 'Pilot' },
});
const flight = (campaignId, generation) => ({ ...header(generation), kind: 'campaign', campaignId });
const bytes = n => new Uint8Array([0, n, 255]);
const tick = () => new Promise(resolve => setImmediate(resolve));

// A write gzips and hashes on other threads before it opens its transaction, so
// these waits are budgeted in wall time: a count of event-loop turns runs out on
// a slow runner while the work is still under way.
async function until(fn, budgetMs = 10_000) {
  const deadline = performance.now() + budgetMs;
  while (performance.now() < deadline) {
    const value = fn();
    if (value) return value;
    await tick();
  }
  return fn();
}

async function settleWithin(promise, budgetMs = 10_000) {
  let settled = null;
  promise.then(
    value => { settled = { ok: true, value }; },
    error => { settled = { ok: false, error }; },
  );
  await until(() => settled, budgetMs);
  return settled;
}

function inKeyRange(key, range) {
  if (!range) return true;
  if (range.lower !== undefined && (range.lowerOpen ? key <= range.lower : key < range.lower)) return false;
  if (range.upper !== undefined && (range.upperOpen ? key >= range.upper : key > range.upper)) return false;
  return true;
}

function makeWorld(t, { withholdFirstOpen = false } = {}) {
  const previousRange = Object.getOwnPropertyDescriptor(globalThis, 'IDBKeyRange');
  Object.defineProperty(globalThis, 'IDBKeyRange', {
    configurable: true,
    value: {
      bound: (lower, upper, lowerOpen = false, upperOpen = false) =>
        Object.freeze({ lower, upper, lowerOpen, upperOpen }),
    },
  });
  const files = new Map();
  const dbs = [];
  const txs = [];
  const opens = [];
  const world = {
    files, dbs, txs, opens, openCount: 0, holdWrites: false, heldReadDb: 0,
    flush(tx) {
      if (tx.done) return;
      tx.done = true;
      tx.apply?.();
      tx.oncomplete?.();
    },
  };
  function makeDb() {
    const id = dbs.length + 1;
    const db = {
      id, closed: false, onversionchange: null, onclose: null,
      close() { this.closed = true; },
      createObjectStore() {},
      transaction(name, mode, options) {
        assert.equal(name, 'slots');
        assert.equal(options?.durability, 'strict');
        const tx = {
          db: id, mode, error: null, done: false, apply: null,
          oncomplete: null, onabort: null, onerror: null,
        };
        tx.objectStore = () => ({
          // The request result is captured when the request is issued, like
          // a real snapshot; a held transaction completes with old bytes.
          get(key) {
            return { result: files.has(key) ? structuredClone(files.get(key)) : undefined, error: null };
          },
          getAllKeys(range) {
            return { result: [...files.keys()].sort().filter(key => inKeyRange(key, range)), error: null };
          },
          put(value, key) {
            tx.apply = () => files.set(key, structuredClone(value));
            return { result: undefined, error: null };
          },
          delete(key) {
            tx.apply = () => files.delete(key);
            return { result: undefined, error: null };
          },
        });
        txs.push(tx);
        const held = (mode === 'readwrite' && world.holdWrites)
          || (mode === 'readonly' && id === world.heldReadDb);
        if (!held) queueMicrotask(() => world.flush(tx));
        return tx;
      },
    };
    dbs.push(db);
    return db;
  }
  globalThis.indexedDB = {
    open() {
      world.openCount++;
      const request = {
        result: null, error: null, onsuccess: null, onerror: null, onupgradeneeded: null, onblocked: null,
      };
      opens.push(request);
      if (withholdFirstOpen && world.openCount === 1) return request;
      request.result = makeDb();
      queueMicrotask(() => { request.onupgradeneeded?.(); request.onsuccess?.(); });
      return request;
    },
  };
  const previousLocks = Object.getOwnPropertyDescriptor(navigator, 'locks');
  Object.defineProperty(navigator, 'locks', {
    configurable: true, value: { request: (_name, task) => task() },
  });
  globalThis.location = new URL('https://game.example/');
  t.after(() => {
    delete globalThis.location;
    delete globalThis.indexedDB;
    if (previousRange) Object.defineProperty(globalThis, 'IDBKeyRange', previousRange);
    else delete globalThis.IDBKeyRange;
    if (previousLocks) Object.defineProperty(navigator, 'locks', previousLocks);
    else delete navigator.locks;
  });
  return world;
}

test('a successful write request followed by transaction abort rejects with an Error and publishes nothing', async t => {
  const world = makeWorld(t);
  const hosted = createSaveFileStore();
  const profile = hosted.profile();
  await profile.write('race', header(1), bytes(1));
  await hosted.campaign('north').write('auto', flight('north', 1), bytes(1));

  world.holdWrites = true;
  const write = profile.write('race', header(2), bytes(2));
  const tx = await until(() => world.txs.find(row => row.mode === 'readwrite' && !row.done));
  assert.ok(tx, 'the write transaction was issued');
  // The put request succeeded, then the transaction aborted with no error
  // object, and a late completion fires afterwards.
  tx.done = true;
  tx.error = null;
  tx.onabort?.();
  tx.oncomplete?.();
  const settled = await settleWithin(write);
  assert.equal(settled?.ok, false, 'an aborted write must not resolve');
  assert.ok(settled.error instanceof Error, 'an abort without tx.error still rejects with an Error');
  assert.match(settled.error.message, /aborted/);

  world.holdWrites = false;
  assert.deepEqual((await profile.read('race')).payload, bytes(1), 'reopened bytes stay at the committed generation');
  assert.deepEqual((await hosted.campaign('north').read('auto')).payload, bytes(1), 'the unrelated slot is intact');
  // The next ordinary write after the abort commits normally.
  await profile.write('race', header(2), bytes(2));
  assert.deepEqual((await profile.read('race')).payload, bytes(2));
});

test('a delete aborted after its request succeeded rejects and keeps the slot and unrelated slots', async t => {
  const world = makeWorld(t);
  const hosted = createSaveFileStore();
  const profile = hosted.profile();
  await profile.write('race', header(1), bytes(1));
  await hosted.campaign('north').write('auto', flight('north', 1), bytes(1));

  world.holdWrites = true;
  const remove = profile.delete('race');
  const tx = await until(() => world.txs.find(row => row.mode === 'readwrite' && !row.done));
  assert.ok(tx, 'the delete transaction was issued');
  tx.done = true;
  tx.error = null;
  tx.onabort?.();
  tx.oncomplete?.();
  const settled = await settleWithin(remove);
  assert.equal(settled?.ok, false, 'an aborted delete must not resolve');
  assert.ok(settled.error instanceof Error, 'an abort without tx.error still rejects with an Error');
  assert.match(settled.error.message, /aborted/);

  world.holdWrites = false;
  assert.deepEqual((await profile.read('race')).payload, bytes(1), 'the aborted delete never removed the slot');
  assert.deepEqual((await hosted.campaign('north').read('auto')).payload, bytes(1), 'the unrelated slot is intact');
  assert.equal(await profile.delete('race'), undefined);
  assert.equal(await profile.read('race'), null);
});

test('versionchange while opening settles pending callers with an error and the next operation opens again', async t => {
  const world = makeWorld(t, { withholdFirstOpen: true });
  const hosted = createSaveFileStore();
  const firstRead = hosted.profile().read('race');
  const secondRead = hosted.campaign('north').read('auto');
  await until(() => world.openCount === 1);
  assert.equal(world.openCount, 1, 'both operations share the one gated open');

  const request = world.opens[0];
  assert.equal(typeof request.onblocked, 'function', 'a blocked open must be handled, not left pending forever');
  // Observe both pending callers before firing the rejection. Attaching the
  // second observer only after the first settles would leave secondRead
  // handler-less across settleWithin's setImmediate turns (an unhandled
  // rejection), even though it eventually settles with the same error.
  const firstSettled = settleWithin(firstRead);
  const secondSettled = settleWithin(secondRead);
  request.onblocked();
  const first = await firstSettled;
  const second = await secondSettled;
  assert.equal(first?.ok, false, 'the first pending caller settles instead of hanging');
  assert.ok(first.error instanceof Error);
  assert.match(first.error.message, /blocked/);
  assert.equal(second?.ok, false, 'the second pending caller settles instead of hanging');
  assert.ok(second.error instanceof Error);
  assert.match(second.error.message, /blocked/);

  assert.equal(await hosted.profile().read('race'), null);
  assert.equal(world.openCount, 2, 'the rejected open was detached and the next operation opens again');
  await hosted.profile().write('race', header(1), bytes(1));
  assert.deepEqual((await hosted.profile().read('race')).payload, bytes(1));
});

test('a readonly snapshot completing after versionchange superseded its connection does not publish stale bytes', async t => {
  const world = makeWorld(t);
  const hosted = createSaveFileStore();
  const profile = hosted.profile();
  await profile.write('race', header(1), bytes(1));
  await profile.write('other', header(2), bytes(2));

  world.heldReadDb = world.dbs[0].id;
  const reading = profile.read('race');
  const tx = await until(() => world.txs.find(row => row.mode === 'readonly' && !row.done && row.db === world.dbs[0].id));
  assert.ok(tx, 'the read transaction holds a generation-1 snapshot');

  // A newer connection's bytes land, then our connection is superseded.
  world.files.get('profile/race').file = structuredClone(world.files.get('profile/other').file);
  const staleDb = world.dbs[0];
  staleDb.onversionchange();
  assert.equal(staleDb.closed, true, 'the stale connection is closed');

  world.flush(tx);
  const entry = await reading;
  assert.equal(entry.header.generation, 2, 'the late completion must not publish the superseded snapshot');
  assert.deepEqual(entry.payload, bytes(2));
  assert.deepEqual((await profile.read('other')).payload, bytes(2), 'the unrelated slot is intact');
});
