// L18 (LOAD-35) — pending/runnable decode accounting in canvasTextureStore.js is maintained
// incrementally and wakes the current owner exactly once per runnable episode.
//
// Census of the pre-fix store (canvasTextureStore.js before L18):
// - Counters: canvasTextureStorePending() was encodeQueue.length (O(1)) and
//   canvasTextureStoreRunnablePending() was `idbDb && !encodeInFlight ? length : 0` (O(1)).
//   No full scan recomputed either count per event; the only per-persist scan was the
//   duplicate-key findIndex over the queue (bounded by the 256 cap), and idbVictimsFor only
//   scans/sorts on an over-budget put.
// - Wake path was LEVEL-triggered: notifyCanvasTextureQueuedIfRunnable woke the listener on
//   every persist/finalize/hydrate while runnable was positive, so N enqueues into an
//   already-runnable queue woke the title runner N times (each scheduling a redundant frame).
// - Idle rescan loop inside the store: none (no timer). The owner lane (titleDwellLanes
//   canvas-drain) polls pending() per runner tick, so blocked-only work already slept via
//   the runnable count (ST07). The waste L18 removes is the level-wake frame churn.
// - Stale finalize: an encode captured its db handle, and its completion put + published
//   ledger/stats unconditionally — even if the cache had cancelled the image mid-encode or
//   hydrate had since replaced/torn down the exposed context (a stale settle also overwrote
//   idbBytes with its pre-replacement projection over the new context's reseeded ledger).
//
// Fixed shape pinned here: counters stay the O(1) queue-length/flag derivations; a cached
// runnable-positive flag wakes the current listener only on the rising edge (re-armed by
// draining to idle, and handed once to a listener registered while already runnable); a
// store generation bumped on context replace/teardown plus an image-identity recheck make
// stale finalizes inert (no put, no ledger/stats publish) while still freeing the
// in-flight slot for the current context.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createTitleDwellRunner } from '../src/core/titleDwellRunner.js';
import { createCanvasDrainLane } from '../src/render/titleDwellLanes.js';

const flush = () => new Promise((resolve) => setImmediate(resolve));
const flushTwice = async () => { await flush(); await flush(); };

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

// In-memory IndexedDB matching exactly the surface canvasTextureStore touches, with staged
// transactions (applied atomically on finish) and optional holds on open/getAll/transactions.
function fakeIndexedDb({ holdOpen = false, holdGetAll = false } = {}) {
  const rows = new Map();
  const stats = { puts: 0, commits: 0, aborts: 0 };
  let txsHeld = false;
  const heldTxFinishes = [];
  let getAllHeld = holdGetAll;
  const heldGetAll = [];
  let openRequest = null;

  const db = {
    objectStoreNames: { contains: () => true },
    transaction(_name, _mode) {
      const tx = { oncomplete: null, onerror: null, onabort: null, _ops: [], _settled: false };
      const finish = () => {
        if (tx._settled) return;
        tx._settled = true;
        for (const op of tx._ops) op();
        stats.commits += 1;
        tx.oncomplete?.();
      };
      tx.objectStore = () => ({
        put(record, key) { stats.puts += 1; tx._ops.push(() => rows.set(key, record)); },
        delete(key) { tx._ops.push(() => rows.delete(key)); },
        clear() { tx._ops.push(() => rows.clear()); },
        getAll() {
          const req = { onsuccess: null, onerror: null, result: null };
          const deliver = () => { req.result = [...rows.values()]; req.onsuccess?.(); };
          if (getAllHeld) heldGetAll.push(deliver);
          else queueMicrotask(deliver);
          return req;
        },
      });
      tx.abort = () => {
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
      openRequest = req;
      if (!holdOpen) {
        queueMicrotask(() => { req.onupgradeneeded?.(); req.result = db; req.onsuccess?.(); });
      }
      return req;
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
    releaseGetAll() {
      getAllHeld = false;
      for (const deliver of heldGetAll.splice(0)) deliver();
    },
    holdTransactions(value) { txsHeld = value; },
    releaseTransactions() {
      txsHeld = false;
      for (const finish of heldTxFinishes.splice(0)) finish();
    },
  };
}

function installFactory(factory) {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: factory });
  return () => {
    if (saved) Object.defineProperty(globalThis, 'indexedDB', saved);
    else delete globalThis.indexedDB;
  };
}

async function freshStore(tag) {
  return import(`../src/render/canvasTextureStore.js?night-l18-${tag}`);
}

// (i) Blocked-only idle: vanilla queue behind a never-opening store. Over many idle ticks
// the owner lane must not rescan/drain anything, the store must not wake, and the raw
// pending count stays exact. Before L18 the counts/wakes here were already 0/exact (the
// runnable gate is what lets the runner sleep); this pins that the edge wake never turns
// blocked work into polling.
test('L18(i): blocked-only queue idles with zero wakes, zero lane drains, exact pending', async () => {
  const store = await freshStore('blocked-idle');
  const fake = fakeIndexedDb({ holdOpen: true });
  const restore = installFactory(fake.factory);
  let clock = 0;
  const frames = [];
  let wakes = 0;
  let drainCalls = 0;
  try {
    const runner = createTitleDwellRunner({ now: () => clock, requestFrame: (fn) => frames.push(fn), isHidden: () => false });
    runner.registerLane(createCanvasDrainLane({
      pending: store.canvasTextureStoreRunnablePending,
      drainOne: () => { drainCalls += 1; return store.drainStep(); },
      allowed: () => store.canvasDrainAllowed('menu', false, false, true),
    }));
    store.setCanvasTextureQueuedListener(() => { wakes += 1; runner.wake(); });

    const a = fakeTexture();
    const b = fakeTexture();
    store.persistCanvasTexture('l18/blocked-a', a.texture);
    store.persistCanvasTexture('l18/blocked-b', b.texture);
    assert.equal(store.canvasTextureStorePending(), 2, 'raw pending holds both blocked builds');
    assert.equal(store.canvasTextureStoreRunnablePending(), 0, 'nothing runnable while storage is opening');
    assert.equal(wakes, 0, 'blocked enqueues never wake the owner');

    const frame = async (ms = 16) => {
      clock += ms;
      const fn = frames.shift();
      if (fn) fn();
      await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
      return !!fn;
    };
    await frame(); // the register-lane wake tick: no work, so nothing reschedules
    assert.equal(runner.report().ticks, 1, 'only the initial wake ticked');
    for (let i = 0; i < 10; i += 1) await frame();
    assert.equal(frames.length, 0, 'blocked-only work schedules no idle frames');
    assert.equal(runner.report().ticks, 1, 'idle ticks do not happen at all');
    assert.equal(drainCalls, 0, 'the lane never rescans a drain against blocked entries');
    assert.equal(wakes, 0);

    // Direct idle probes of the counters/drain are likewise inert and exact.
    for (let i = 0; i < 25; i += 1) {
      assert.equal(store.canvasTextureStoreRunnablePending(), 0);
      assert.equal(store.drainStep(), false, 'a blocked drain starts no encode');
      assert.equal(store.canvasTextureStorePending(), 2);
    }
    assert.equal(a.calls.toBlob + b.calls.toBlob, 0, 'no blocked entry was ever encoded');
    assert.equal(wakes, 0, 'idle probing never wakes');
  } finally {
    store.setCanvasTextureQueuedListener(null);
    restore();
  }
});

// (ii) First runnable transition wakes the current owner once. Before L18 every runnable
// enqueue woke (level-triggered): three enqueues woke three times. Now the episode's first
// rising edge wakes once, and a listener registered after the edge (the current owner
// changed) is handed that wake once instead of being stranded.
test('L18(ii): first runnable transition wakes once per episode, including a late-registered owner', async () => {
  // Part A: level wakes collapse to the single rising edge.
  const storeA = await freshStore('first-runnable');
  const fakeA = fakeIndexedDb();
  const restoreA = installFactory(fakeA.factory);
  let wakesA = 0;
  try {
    storeA.setCanvasTextureQueuedListener(() => { wakesA += 1; });
    await storeA.hydrateCanvasTextures();
    assert.equal(wakesA, 0, 'opening an empty store does not wake');

    storeA.persistCanvasTexture('l18/edge-a', fakeTexture().texture);
    assert.equal(wakesA, 1, 'the first runnable enqueue wakes the owner once');
    assert.equal(storeA.canvasTextureStoreRunnablePending(), 1);
    storeA.persistCanvasTexture('l18/edge-b', fakeTexture().texture);
    storeA.persistCanvasTexture('l18/edge-c', fakeTexture().texture);
    assert.equal(wakesA, 1, 'further enqueues in the same runnable episode do not re-wake');
    assert.equal(storeA.canvasTextureStoreRunnablePending(), 3);
    assert.equal(storeA.canvasTextureStorePending(), 3);
  } finally {
    storeA.setCanvasTextureQueuedListener(null);
    restoreA();
  }

  // Part B: the edge fired under no listener; registering the current owner while work is
  // already runnable hands it the wake exactly once, then the episode continues silently.
  const storeB = await freshStore('late-owner');
  const fakeB = fakeIndexedDb();
  const restoreB = installFactory(fakeB.factory);
  let wakesB = 0;
  try {
    await storeB.hydrateCanvasTextures();
    storeB.persistCanvasTexture('l18/late-a', fakeTexture().texture);
    assert.equal(storeB.canvasTextureStoreRunnablePending(), 1);
    storeB.setCanvasTextureQueuedListener(() => { wakesB += 1; });
    assert.equal(wakesB, 1, 'a listener registered while runnable is woken once for the missed edge');
    storeB.persistCanvasTexture('l18/late-b', fakeTexture().texture);
    assert.equal(wakesB, 1, 'still the same episode: no second wake');
    assert.equal(storeB.canvasTextureStoreRunnablePending(), 2);
  } finally {
    storeB.setCanvasTextureQueuedListener(null);
    restoreB();
  }
});

// (iii) Snapshot still pending at handoff: work queued while the hydrate snapshot read is
// held stays pending (never runnable), and the moment the snapshot settles and the store
// is exposed the accounting is exact and the owner wakes once for the queued episode.
test('L18(iii): snapshot pending at handoff keeps exact accounting and wakes once on expose', async () => {
  const store = await freshStore('snapshot-handoff');
  const fake = fakeIndexedDb({ holdGetAll: true });
  const restore = installFactory(fake.factory);
  let wakes = 0;
  try {
    store.setCanvasTextureQueuedListener(() => { wakes += 1; });
    const a = fakeTexture();
    const b = fakeTexture();
    store.persistCanvasTexture('l18/handoff-a', a.texture);
    store.persistCanvasTexture('l18/handoff-b', b.texture);
    assert.equal(store.canvasTextureStorePending(), 2);

    const hydrating = store.hydrateCanvasTextures();
    await flushTwice(); // open fired; the getAll snapshot is held
    assert.equal(store.canvasTextureStoreRunnablePending(), 0, 'not runnable while the snapshot read is pending');
    assert.equal(store.drainCanvasTextureStoreOne(), false, 'the drain cannot start before the snapshot settles');
    assert.equal(store.canvasTextureStorePending(), 2, 'pending is exact at handoff');
    assert.equal(wakes, 0, 'no wake while the snapshot is pending');
    assert.equal(a.calls.toBlob + b.calls.toBlob, 0);

    fake.releaseGetAll();
    const hydrated = await hydrating;
    assert.equal(hydrated.size, 0, 'the empty snapshot hydrates empty');
    assert.equal(wakes, 1, 'exposing the store wakes the queued episode once');
    assert.equal(store.canvasTextureStoreRunnablePending(), 2);
    assert.equal(store.canvasTextureStorePending(), 2);

    assert.equal(store.drainCanvasTextureStoreOne(), true);
    await flushTwice();
    assert.equal(fake.rows.has('l18/handoff-a'), true);
    assert.equal(wakes, 2, 'finishing A wakes the next runnable entry (ST07 parity)');
    assert.equal(store.canvasTextureStoreRunnablePending(), 1);

    assert.equal(store.drainCanvasTextureStoreOne(), true);
    await flushTwice();
    assert.equal(fake.rows.has('l18/handoff-b'), true);
    assert.equal(wakes, 2, 'finishing into an empty queue does not wake');
    assert.equal(store.canvasTextureStorePending(), 0);
    assert.equal(store.canvasTextureStoreRunnablePending(), 0);
    assert.equal(store.storeStats.persisted, 2);
  } finally {
    store.setCanvasTextureQueuedListener(null);
    restore();
  }
});

// (iv) Stale finalize after cancel is inert. Cancels in this store are: the cache dropping
// or replacing a texture's image after its encode started, and a duplicate-key build
// superseding a still-queued entry. Neither may put, publish stats, strand the in-flight
// slot, or wake spuriously.
test('L18(iv): stale finalize after cancel publishes nothing and strands nothing', async () => {
  // Part A: image cancelled mid-encode.
  const storeA = await freshStore('cancel-mid-encode');
  const fakeA = fakeIndexedDb();
  const restoreA = installFactory(fakeA.factory);
  let wakesA = 0;
  try {
    storeA.setCanvasTextureQueuedListener(() => { wakesA += 1; });
    await storeA.hydrateCanvasTextures();

    const a = heldTexture();
    storeA.persistCanvasTexture('l18/cancel-a', a.texture);
    assert.equal(wakesA, 1);
    assert.equal(storeA.drainCanvasTextureStoreOne(), true, 'the drain started A');
    assert.equal(a.calls.toBlob, 1);
    assert.equal(storeA.canvasTextureStoreRunnablePending(), 0, 'in flight: nothing runnable');
    assert.equal(storeA.canvasTextureStorePending(), 0, 'the in-flight entry already left the queue');

    a.texture.image = null; // the cache cancels the entry after its encode started
    a.release(new Blob([new Uint8Array(4)]));
    await flushTwice();
    assert.equal(fakeA.rows.has('l18/cancel-a'), false, 'the stale finalize put nothing');
    assert.equal(storeA.storeStats.persisted, 0, 'the stale finalize published no stats');
    assert.equal(storeA.storeStats.persistedBytes, 0);
    assert.equal(wakesA, 1, 'the inert finalize woke nobody (queue empty behind it)');
    assert.equal(storeA.canvasTextureStorePending(), 0);
    assert.equal(storeA.canvasTextureStoreRunnablePending(), 0);

    const b = fakeTexture();
    storeA.persistCanvasTexture('l18/cancel-b', b.texture);
    assert.equal(wakesA, 2, 'the next runnable enqueue wakes again: the slot was freed');
    assert.equal(storeA.drainCanvasTextureStoreOne(), true);
    await flushTwice();
    assert.equal(fakeA.rows.has('l18/cancel-b'), true);
    assert.equal(storeA.storeStats.persisted, 1);
  } finally {
    storeA.setCanvasTextureQueuedListener(null);
    restoreA();
  }

  // Part B: duplicate-key supersede cancels the queued entry; accounting stays at one.
  const storeB = await freshStore('cancel-supersede');
  const fakeB = fakeIndexedDb();
  const restoreB = installFactory(fakeB.factory);
  try {
    await storeB.hydrateCanvasTextures();
    const old = fakeTexture();
    const latest = fakeTexture();
    storeB.persistCanvasTexture('l18/dup', old.texture);
    storeB.persistCanvasTexture('l18/dup', latest.texture);
    assert.equal(storeB.canvasTextureStorePending(), 1, 'the superseded entry left the accounting');
    assert.equal(storeB.drainCanvasTextureStoreOne(), true);
    await flushTwice();
    assert.equal(old.calls.toBlob, 0, 'the cancelled build was never encoded');
    assert.equal(latest.calls.toBlob, 1, 'the latest build won');
    assert.equal(fakeB.rows.has('l18/dup'), true);
    assert.equal(storeB.storeStats.persisted, 1, 'exactly one publish for the surviving entry');
    assert.equal(storeB.canvasTextureStorePending(), 0);
  } finally {
    storeB.setCanvasTextureQueuedListener(null);
    restoreB();
  }
});

// (v) Context replacement keeps counters exact. An encode (or a staged put) that started
// under the old exposed context finalizes as stale after hydrate exposes a new one: it
// puts/publishes nothing into the current accounting, the old in-flight slot still frees
// for the new context, and the current owner is woken once for work queued on the new
// context. Before L18 the stale finalize put into the old db handle and published
// persisted stats/ledger over the replacement.
test('L18(v): context replacement makes stale encodes and stale put-settles inert, counters exact', async () => {
  // Part A: stale encode — blob lands after replacement.
  const storeA = await freshStore('replace-encode');
  const fakeA1 = fakeIndexedDb();
  const fakeA2 = fakeIndexedDb();
  let restoreA = installFactory(fakeA1.factory);
  let wakesA = 0;
  try {
    storeA.setCanvasTextureQueuedListener(() => { wakesA += 1; });
    await storeA.hydrateCanvasTextures();

    const a = heldTexture();
    storeA.persistCanvasTexture('l18/replace-a', a.texture);
    assert.equal(wakesA, 1);
    assert.equal(storeA.drainCanvasTextureStoreOne(), true);
    assert.equal(a.calls.toBlob, 1);

    // Replace the exposed context while A's encode is held.
    restoreA();
    restoreA = installFactory(fakeA2.factory);
    await storeA.hydrateCanvasTextures();
    assert.equal(wakesA, 1, 'exposing the new context wakes nobody while the stale encode holds the slot');
    assert.equal(storeA.canvasTextureStoreRunnablePending(), 0);
    assert.equal(storeA.canvasTextureStorePending(), 0);

    const b = fakeTexture();
    storeA.persistCanvasTexture('l18/replace-b', b.texture);
    assert.equal(storeA.canvasTextureStorePending(), 1, 'pending counts work queued on the new context');
    assert.equal(storeA.canvasTextureStoreRunnablePending(), 0, 'still blocked by the stale in-flight slot');
    assert.equal(wakesA, 1, 'enqueue behind the stale slot does not wake yet');

    a.release(new Blob([new Uint8Array(4)]));
    await flushTwice();
    assert.equal(fakeA1.rows.has('l18/replace-a'), false, 'the stale encode never put into the old context');
    assert.equal(fakeA2.rows.has('l18/replace-a'), false, 'and nothing leaked into the new context');
    assert.equal(storeA.storeStats.persisted, 0, 'the stale finalize published no stats');
    assert.equal(wakesA, 2, 'freeing the slot wakes the current owner once for the new context');
    assert.equal(storeA.canvasTextureStoreRunnablePending(), 1);
    assert.equal(storeA.canvasTextureStorePending(), 1);

    assert.equal(storeA.drainCanvasTextureStoreOne(), true);
    await flushTwice();
    assert.equal(fakeA2.rows.has('l18/replace-b'), true, 'the new-context entry stores in the new context');
    assert.equal(fakeA1.rows.has('l18/replace-b'), false);
    assert.equal(storeA.storeStats.persisted, 1);
    assert.equal(storeA.storeStats.persistedBytes, 4);
    assert.equal(storeA.canvasTextureStorePending(), 0);
    assert.equal(storeA.canvasTextureStoreRunnablePending(), 0);
    assert.equal(wakesA, 2, 'draining to idle adds no wake');
  } finally {
    storeA.setCanvasTextureQueuedListener(null);
    restoreA();
  }

  // Part B: stale put-settle — transaction held across replacement. The staged rows land
  // in the dead fake db when its transaction finishes (an IDB handle artifact), but the
  // accounting publish must not: persisted stats stay at the new context's values.
  const storeB = await freshStore('replace-put');
  const fakeB1 = fakeIndexedDb();
  const fakeB2 = fakeIndexedDb();
  let restoreB = installFactory(fakeB1.factory);
  let wakesB = 0;
  try {
    storeB.setCanvasTextureQueuedListener(() => { wakesB += 1; });
    await storeB.hydrateCanvasTextures();
    fakeB1.holdTransactions(true);

    const a = fakeTexture();
    storeB.persistCanvasTexture('l18/stale-put-a', a.texture);
    assert.equal(wakesB, 1);
    assert.equal(storeB.drainCanvasTextureStoreOne(), true);
    await flushTwice();
    assert.equal(a.calls.toBlob, 1, 'A finished encoding; its put transaction is held');
    assert.equal(fakeB1.rows.has('l18/stale-put-a'), false, 'a held transaction has applied nothing');
    assert.equal(storeB.storeStats.persisted, 0);
    assert.equal(storeB.canvasTextureStoreRunnablePending(), 0, 'the in-flight gate covers the held write');

    restoreB();
    restoreB = installFactory(fakeB2.factory);
    await storeB.hydrateCanvasTextures(); // replacement exposes a new context (ledger reseeded: empty)

    fakeB1.releaseTransactions();
    await flushTwice();
    assert.equal(storeB.storeStats.persisted, 0, 'the stale settle published no persisted count over the new context');
    assert.equal(storeB.storeStats.persistedBytes, 0, 'and no stale byte projection overwrote the reseed');
    assert.equal(fakeB2.rows.size, 0, 'nothing landed in the new context');
    assert.equal(storeB.canvasTextureStorePending(), 0);
    assert.equal(storeB.canvasTextureStoreRunnablePending(), 0);
    assert.equal(wakesB, 1, 'the stale settle freed the slot into an empty queue: no wake');

    const b = fakeTexture();
    storeB.persistCanvasTexture('l18/stale-put-b', b.texture);
    assert.equal(wakesB, 2, 'the current context wakes its owner again after the stale settle');
    assert.equal(storeB.drainCanvasTextureStoreOne(), true);
    await flushTwice();
    assert.equal(fakeB2.rows.has('l18/stale-put-b'), true);
    assert.equal(storeB.storeStats.persisted, 1);
    assert.equal(storeB.storeStats.persistedBytes, 4, 'only the current-context write is accounted');
  } finally {
    storeB.setCanvasTextureQueuedListener(null);
    restoreB();
  }

  // Part C: same held put as B, but released DURING the replacement's held decode — after
  // the ledger reseed assigned the new snapshot's bytes, before hydrate exposes/returns.
  // Ownership transfers at the reseed assignment, so the generation bump lands there:
  // the old generation's settle publishing its pre-replacement projection here (before
  // any expose bump could fire) is exactly the round-1 hole this part pins shut.
  const storeC = await freshStore('replace-put-during-decode');
  const fakeC1 = fakeIndexedDb();
  const fakeC2 = fakeIndexedDb();
  // Seed the replacement store with one usable row (3 bytes) so its hydrate reseeds the
  // ledger from a non-zero snapshot and then holds on the bitmap decode.
  fakeC2.rows.set('l18/stale-put-c-seed', {
    v: 1,
    key: 'l18/stale-put-c-seed',
    t: 7,
    blob: new Blob([new Uint8Array(3)]),
    meta: { srgb: false, anisotropy: 8, repeat: [1, 1] },
  });
  const savedBitmapC = Object.getOwnPropertyDescriptor(globalThis, 'createImageBitmap');
  let decodeHeld = null;
  globalThis.createImageBitmap = () => new Promise((resolve) => {
    decodeHeld = () => resolve({ width: 8, height: 8, close() { /* test bitmap */ } });
  });
  let restoreC = installFactory(fakeC1.factory);
  let wakesC = 0;
  try {
    storeC.setCanvasTextureQueuedListener(() => { wakesC += 1; });
    await storeC.hydrateCanvasTextures();
    fakeC1.holdTransactions(true);

    const a = fakeTexture();
    storeC.persistCanvasTexture('l18/stale-put-c-a', a.texture);
    assert.equal(wakesC, 1);
    assert.equal(storeC.drainCanvasTextureStoreOne(), true);
    await flushTwice();
    assert.equal(a.calls.toBlob, 1, 'A finished encoding; its put transaction is held');
    assert.equal(fakeC1.rows.has('l18/stale-put-c-a'), false, 'a held transaction has applied nothing');
    assert.equal(storeC.storeStats.persisted, 0);
    assert.equal(storeC.canvasTextureStoreRunnablePending(), 0, 'the in-flight gate covers the held write');

    restoreC();
    restoreC = installFactory(fakeC2.factory);
    const hydratingC = storeC.hydrateCanvasTextures();
    await flushTwice();
    assert.equal(typeof decodeHeld, 'function', 'the replacement decode is held, after the ledger reseed (and its generation bump)');
    assert.equal(storeC.storeStats.persisted, 0);

    // Release the held transaction DURING the held decode, before hydrate returns.
    fakeC1.releaseTransactions();
    await flushTwice();
    assert.equal(storeC.storeStats.persisted, 0, 'the stale settle published no persisted count over the reseeded ledger');
    assert.equal(storeC.storeStats.persistedBytes, 0, 'and no pre-replacement projection overwrote the reseed');
    assert.equal(storeC.canvasTextureStorePending(), 0);
    assert.equal(storeC.canvasTextureStoreRunnablePending(), 0);
    assert.equal(wakesC, 1, 'the stale settle freed the slot into an empty queue: no wake');

    decodeHeld();
    const hydratedC = await hydratingC;
    assert.equal(hydratedC.size, 1, 'the seeded row hydrates once its decode is released');
    assert.equal(storeC.storeStats.persisted, 0, 'exposing the new context still publishes nothing for the stale put');
    assert.equal(storeC.storeStats.persistedBytes, 0);
    assert.equal(storeC.canvasTextureStorePending(), 0);
    assert.equal(storeC.canvasTextureStoreRunnablePending(), 0);
    assert.equal(wakesC, 1);

    const b = fakeTexture();
    storeC.persistCanvasTexture('l18/stale-put-c-b', b.texture);
    assert.equal(wakesC, 2, 'the current context wakes its owner again after the stale settle');
    assert.equal(storeC.drainCanvasTextureStoreOne(), true);
    await flushTwice();
    assert.equal(fakeC2.rows.has('l18/stale-put-c-b'), true);
    assert.equal(fakeC2.rows.has('l18/stale-put-c-seed'), true, 'the seeded row survives: no stale eviction projection landed');
    assert.equal(storeC.storeStats.persisted, 1);
    assert.equal(storeC.storeStats.persistedBytes, 4, 'only the current-context write is accounted');
  } finally {
    storeC.setCanvasTextureQueuedListener(null);
    restoreC();
    if (savedBitmapC) Object.defineProperty(globalThis, 'createImageBitmap', savedBitmapC);
    else delete globalThis.createImageBitmap;
  }
});

// (vi) Drain-to-idle re-arms the edge: after an episode fully drains, the next runnable
// entry wakes the owner once again — and enqueues inside that new episode do not.
test('L18(vi): drain-to-idle re-arms the wake edge for the next episode', async () => {
  const store = await freshStore('drain-rearm');
  const fake = fakeIndexedDb();
  const restore = installFactory(fake.factory);
  let wakes = 0;
  try {
    store.setCanvasTextureQueuedListener(() => { wakes += 1; });
    await store.hydrateCanvasTextures();
    assert.equal(wakes, 0);

    const drainOneAndFlush = async () => {
      assert.equal(store.drainCanvasTextureStoreOne(), true);
      await flushTwice();
    };

    const a = fakeTexture();
    store.persistCanvasTexture('l18/rearm-a', a.texture);
    assert.equal(wakes, 1, 'episode 1: first runnable wakes once');
    await drainOneAndFlush();
    assert.equal(fake.rows.has('l18/rearm-a'), true);
    assert.equal(store.canvasTextureStorePending(), 0);
    assert.equal(store.canvasTextureStoreRunnablePending(), 0);
    assert.equal(wakes, 1, 'draining to idle does not wake');

    const b = fakeTexture();
    const c = fakeTexture();
    store.persistCanvasTexture('l18/rearm-b', b.texture);
    assert.equal(wakes, 2, 'episode 2: the re-armed edge wakes once again');
    store.persistCanvasTexture('l18/rearm-c', c.texture);
    assert.equal(wakes, 2, 'episode 2 continues without re-waking');
    assert.equal(store.canvasTextureStoreRunnablePending(), 2);

    await drainOneAndFlush(); // B finishes; C becomes runnable behind it
    assert.equal(wakes, 3, 'B finishing wakes the owner for C (runnable fell and rose)');
    assert.equal(store.canvasTextureStoreRunnablePending(), 1);
    await drainOneAndFlush(); // C finishes into idle
    assert.equal(wakes, 3, 'C finishing into idle does not wake');
    assert.equal(store.canvasTextureStorePending(), 0);
    assert.equal(store.drainCanvasTextureStoreOne(), false, 'idle drain starts nothing');
    assert.equal(wakes, 3);

    const d = fakeTexture();
    store.persistCanvasTexture('l18/rearm-d', d.texture);
    assert.equal(wakes, 4, 'episode 3: edge re-armed again after idle');
    await drainOneAndFlush();
    assert.equal(fake.rows.has('l18/rearm-d'), true);
    assert.equal(store.storeStats.persisted, 4, 'four episodes, four publishes, no double-count');
    assert.equal(wakes, 4);
  } finally {
    store.setCanvasTextureQueuedListener(null);
    restore();
  }
});
