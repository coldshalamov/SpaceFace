import test from 'node:test';
import assert from 'node:assert/strict';

import { save } from '../src/save/saveSystem.js';
import {
  SHARED_STORE_BOOT_FETCH_MS,
  SHARED_STORE_TIMEOUT_MS,
  fetchSharedPlayerStore,
  resetSharedPlayerStoreMemoForTests,
} from '../src/save/sharedPlayerStore.js';

function makeStorage() {
  const values = new Map();
  return {
    get length() { return values.size; },
    key(index) { return [...values.keys()][index] ?? null; },
    getItem(key) { return values.get(String(key)) ?? null; },
    setItem(key, value) { values.set(String(key), String(value)); },
    removeItem(key) { values.delete(String(key)); },
    clear() { values.clear(); },
  };
}

const tick = (ms = 5) => new Promise(resolve => setTimeout(resolve, ms));
async function eventually(fn, message) {
  for (let i = 0; i < 80; i++) {
    if (fn()) return;
    await tick(1);
  }
  assert.fail(message);
}

function timeoutError() {
  const err = new Error('store mirror timed out');
  err.name = 'TimeoutError';
  return err;
}

function installHarness(t, fetchImpl) {
  const storage = makeStorage();
  const previous = {
    location: globalThis.location,
    localStorage: globalThis.localStorage,
    fetch: globalThis.fetch,
    timeout: AbortSignal.timeout,
    bus: save.bus,
    state: save.state,
    ready: save._sharedStoreReady,
    healthy: save._sharedStoreMirrorHealthy,
    retry: save._sharedStoreLateRetry,
    retryPromise: save._sharedStoreLateRetryPromise,
  };
  const deadlines = [];
  const controllers = [];
  const events = [];
  globalThis.location = { protocol: 'http:', origin: 'http://store.test' };
  globalThis.localStorage = storage;
  globalThis.fetch = fetchImpl;
  AbortSignal.timeout = ms => {
    deadlines.push(ms);
    const controller = new AbortController();
    controllers.push({ ms, controller });
    return controller.signal;
  };
  save.bus = { emit(name, payload) { events.push({ name, payload }); } };
  save.state = { save: {} };
  save._sharedStoreReady = false;
  save._sharedStoreMirrorHealthy = true;
  save._sharedStoreLateRetry = false;
  save._sharedStoreLateRetryPromise = null;
  resetSharedPlayerStoreMemoForTests();
  t.after(() => {
    globalThis.location = previous.location;
    globalThis.localStorage = previous.localStorage;
    globalThis.fetch = previous.fetch;
    AbortSignal.timeout = previous.timeout;
    save.bus = previous.bus;
    save.state = previous.state;
    save._sharedStoreReady = previous.ready;
    save._sharedStoreMirrorHealthy = previous.healthy;
    save._sharedStoreLateRetry = previous.retry;
    save._sharedStoreLateRetryPromise = previous.retryPromise;
    resetSharedPlayerStoreMemoForTests();
  });
  return { storage, deadlines, controllers, events };
}

test('boot timeout unblocks the title, one late retry applies a newer remote save and preserves an intervening local save', async t => {
  let gets = 0;
  let finishRetry;
  const h = installHarness(t, (url, options = {}) => {
    if ((options.method || 'GET') === 'PUT') return Promise.resolve({ ok: true, status: 200 });
    gets += 1;
    if (gets === 1) {
      return new Promise((_, reject) => {
        options.signal.addEventListener('abort', () => reject(timeoutError()), { once: true });
      });
    }
    return new Promise(resolve => { finishRetry = () => resolve({ ok: true, status: 200, json: async () => ({ keys: { 'sf.save.quick': '{"fmt":"remote","savedAt":"2099-01-01T00:00:00Z"}' } }) }); });
  });
  const done = save._syncSharedPlayerStore();
  await eventually(() => h.controllers.length === 1, 'boot fetch did not start');
  assert.equal(h.deadlines[0], SHARED_STORE_BOOT_FETCH_MS);
  h.controllers[0].controller.abort();
  await eventually(() => save.isSharedStoreSyncPending() === false, 'ready still waits on the timed-out mirror');
  assert.equal(save.isSharedStoreMirrorHealthy(), false);
  assert.equal(h.events.filter(e => e.name === 'save:store-synced')[0].payload.error, 'mirror_slow');
  await eventually(() => gets === 2, 'late retry did not start');
  assert.equal(h.deadlines[1], SHARED_STORE_TIMEOUT_MS);
  h.storage.setItem('sf.save.local', '{"fmt":"local","savedAt":"2099-01-02T00:00:00Z"}');
  finishRetry();
  await done;
  await save._sharedStoreLateRetryPromise;
  assert.equal(h.storage.getItem('sf.save.quick'), '{"fmt":"remote","savedAt":"2099-01-01T00:00:00Z"}');
  assert.equal(h.storage.getItem('sf.save.local'), '{"fmt":"local","savedAt":"2099-01-02T00:00:00Z"}');
  assert.ok(h.events.filter(e => e.name === 'save:store-synced').length >= 2, 'late apply re-renders Continue');
});

test('ready and the first receipt precede a hung PUT, followed by exactly one mirror failure', async t => {
  let putStarted;
  const h = installHarness(t, (url, options = {}) => {
    if ((options.method || 'GET') === 'PUT') {
      putStarted = true;
      return new Promise((_, reject) => {
        options.signal.addEventListener('abort', () => reject(timeoutError()), { once: true });
      });
    }
    return Promise.resolve({ ok: true, status: 200, json: async () => ({ keys: {} }) });
  });
  h.storage.setItem('sf.save.quick', '{"fmt":"local"}');
  const done = save._syncSharedPlayerStore();
  await eventually(() => putStarted === true, 'PUT did not start');
  assert.equal(save.isSharedStoreSyncPending(), false);
  const early = h.events.filter(e => e.name === 'save:store-synced');
  assert.equal(early.length, 1);
  assert.equal(early[0].payload.ok, true);
  h.controllers.at(-1).controller.abort();
  await done;
  const synced = h.events.filter(e => e.name === 'save:store-synced');
  assert.equal(synced.length, 2);
  assert.equal(synced[1].payload.ok, false);
  assert.equal(synced[1].payload.error, 'mirror_unreachable');
});

test('absent and error boot fetches do not retry, and a second timeout does not start a third fetch', async t => {
  for (const status of [404, 500]) {
    resetSharedPlayerStoreMemoForTests();
    let gets = 0;
    const h = installHarness(t, () => {
      gets += 1;
      return Promise.resolve({ ok: status === 200, status, json: async () => ({ keys: {} }) });
    });
    await save._syncSharedPlayerStore();
    assert.equal(gets, 1, `status ${status} retried`);
    h.storage.clear();
  }

  resetSharedPlayerStoreMemoForTests();
  let gets = 0;
  const hung = installHarness(t, (url, options = {}) => {
    if ((options.method || 'GET') === 'PUT') return Promise.resolve({ ok: true, status: 200 });
    gets += 1;
    return new Promise((_, reject) => {
      options.signal.addEventListener('abort', () => reject(timeoutError()), { once: true });
    });
  });
  const done = save._syncSharedPlayerStore();
  await eventually(() => hung.controllers.length === 1, 'boot fetch did not start');
  hung.controllers[0].controller.abort();
  await eventually(() => gets === 2, 'long retry did not start');
  hung.controllers[1].controller.abort();
  await done;
  await save._sharedStoreLateRetryPromise;
  await tick();
  assert.equal(gets, 2, 'a second timeout must not start another retry');
});

test('the late retry is skipped when the store is unavailable at fire time', async t => {
  let gets = 0;
  const h = installHarness(t, (url, options = {}) => {
    gets += 1;
    return new Promise((_, reject) => {
      options.signal.addEventListener('abort', () => reject(timeoutError()), { once: true });
    });
  });
  const done = save._syncSharedPlayerStore();
  await eventually(() => h.controllers.length === 1, 'boot fetch did not start');
  globalThis.location = { protocol: 'file:' };
  h.controllers[0].controller.abort();
  await done;
  await tick();
  assert.equal(gets, 1);
});

test('fetchSharedPlayerStore returns typed ok, absent, timeout and error results', async t => {
  const h = installHarness(t, () => Promise.resolve({ ok: true, status: 200, json: async () => ({ keys: { 'sf.save.quick': 'x' } }) }));
  assert.deepEqual(await fetchSharedPlayerStore(), { keys: { 'sf.save.quick': 'x' }, status: 'ok' });

  const location = globalThis.location;
  globalThis.location = { protocol: 'file:' };
  assert.deepEqual(await fetchSharedPlayerStore(), { keys: null, status: 'absent' });
  globalThis.location = location;

  globalThis.fetch = (url, options = {}) => new Promise((_, reject) => {
    options.signal.addEventListener('abort', () => reject(timeoutError()), { once: true });
  });
  const pending = fetchSharedPlayerStore({ timeoutMs: 25 });
  h.controllers.at(-1).controller.abort();
  assert.deepEqual(await pending, { keys: null, status: 'timeout' });

  globalThis.fetch = () => Promise.resolve({ ok: false, status: 500, json: async () => ({}) });
  assert.deepEqual(await fetchSharedPlayerStore(), { keys: null, status: 'error' });
});
