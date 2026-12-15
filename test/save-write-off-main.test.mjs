// fh2-perf-save-write-off-main-store: the save worker's IndexedDB blob store with
// receipts, the per-key generation stamp, and the boot read path (new store first,
// legacy fallback with copy-forward). Drives the REAL save system against the
// ACTUAL bundled worker (SAVE_ENTRY_SOURCE executed in a vm over a fake
// IndexedDB) and the committed fixture ladder — the same rungs
// test/save-fixture-ladder.test.mjs loads, here round-tripped through the store.
// Run: node --test test/save-write-off-main.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { save } from '../src/save/saveSystem.js';
import { collectSimInitStorageKeys } from '../src/runtime/simWorkerChannel.js';
import { SAVE_ENTRY_SOURCE } from './helpers/save-worker-bundle.mjs';
import { createPageSaveHost } from '../src/save/pageSaveHost.js';
import { createSaveClient } from '../src/save/saveClient.js';
import { handleSaveWorkerRequestAsync } from '../src/save/saveWorker.js';
import {
  createSaveBlobStore,
  legacyGenForKey,
  parseSaveStoreGenMap,
  textToStoredBuffer,
  storedBufferToText,
} from '../src/save/saveBlobStore.js';
import { fnv1a } from '../src/save/checksum.js';

const fixture = (name) => readFileSync(new URL(`./fixtures/saves/${name}`, import.meta.url), 'utf8');
const LADDER = new Map([
  [1, 'frozen-v01.json'], [2, 'ladder-v02.json'], [3, 'ladder-v03.json'], [4, 'ladder-v04.json'],
  [5, 'ladder-v05.json'], [6, 'ladder-v06.json'], [7, 'ladder-v07.json'], [8, 'ladder-v08.json'],
  [9, 'ladder-v09.json'], [10, 'ladder-v10.json'], [11, 'machine/v11-primary.json'],
  [12, 'frozen-v12.json'], [13, 'ladder-v13.json'], [14, 'machine/v14-primary.json'],
  [15, 'continue-v15-free.json'], [16, 'continue-v16-free.json'], [17, 'continue-v17-free.json'],
  [18, 'continue-v18-free.json'], [19, 'continue-v19-free.json'], [20, 'continue-v20-free.json'],
  [21, 'continue-v21-free.json'], [22, 'continue-v22-free.json'], [23, 'continue-v23-free.json'],
  [24, 'continue-v24-free.json'], [25, 'continue-v25-free.json'], [26, 'continue-v26-free.json'],
  [27, 'continue-v27-free.json'], [28, 'ladder-v28.json'], [29, 'adventure-rig-v29.json'],
  [30, 'ladder-v30.json'],
]);

// ── Minimal IndexedDB fake: just the surface createSaveBlobStore (and its
// embedded twin) use — open/upgrade, transactions, put/get/delete/getAll.
class FakeRequest {
  constructor() { this.result = undefined; this.error = null; this.onsuccess = null; this.onerror = null; }
}

class FakeTx {
  constructor(db) {
    this.db = db; this.pending = 0;
    this.oncomplete = null; this.onerror = null; this.onabort = null; this.error = null;
  }
  track() {
    this.pending++;
    setImmediate(() => {
      if (--this.pending === 0) setImmediate(() => {
        if (this.pending === 0) this.oncomplete?.({ target: this });
      });
    });
  }
  objectStore(name) {
    const tx = this;
    const store = this.db.stores.get(name);
    const request = (apply) => {
      tx.track();
      const req = new FakeRequest();
      queueMicrotask(() => { req.result = apply(); req.onsuccess?.({ target: req }); });
      return req;
    };
    return {
      put: (value, key) => request(() => { store.set(key, value); return key; }),
      get: (key) => request(() => store.get(key)),
      delete: (key) => request(() => { store.delete(key); return undefined; }),
      getAll: () => request(() => [...store.values()]),
    };
  }
}

class FakeIDB {
  constructor() { this.dbs = new Map(); }
  open(name) {
    const req = new FakeRequest();
    let db = this.dbs.get(name);
    const isNew = !db;
    if (!db) {
      db = {
        stores: new Map(),
        objectStoreNames: null,
        createObjectStore(storeName) { this.stores.set(storeName, new Map()); },
        transaction() { return new FakeTx(this); },
      };
      db.objectStoreNames = { contains: (storeName) => db.stores.has(storeName) };
      this.dbs.set(name, db);
    }
    queueMicrotask(() => {
      req.result = db;
      if (isNew) req.onupgradeneeded?.({ target: req });
      req.onsuccess?.({ target: req });
    });
    return req;
  }
}

// The actual bundled worker, executed for real over the fake IndexedDB.
function createEmbeddedSaveWorker(indexedDB) {
  const listeners = [];
  const worker = {
    onmessage: null,
    onerror: null,
    onmessageerror: null,
    postMessage(message) {
      queueMicrotask(() => {
        for (const fn of [...listeners]) {
          try { fn({ data: message }); } catch (error) { worker.onerror?.(error); }
        }
      });
    },
    terminate() { listeners.length = 0; },
  };
  const sandbox = {
    console,
    ArrayBuffer,
    indexedDB,
    crypto: webcrypto,
    Blob: globalThis.Blob,
    CompressionStream: globalThis.CompressionStream,
    DecompressionStream: globalThis.DecompressionStream,
    Response: globalThis.Response,
    btoa: globalThis.btoa,
    atob: globalThis.atob,
    TextEncoder: globalThis.TextEncoder,
    TextDecoder: globalThis.TextDecoder,
    performance: globalThis.performance,
    setTimeout,
    clearTimeout,
    queueMicrotask,
  };
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.addEventListener = (type, fn) => { if (type === 'message') listeners.push(fn); };
  sandbox.postMessage = (message) => {
    queueMicrotask(() => { try { worker.onmessage?.({ data: message }); } catch (_) { /* routed above */ } });
  };
  vm.createContext(sandbox);
  vm.runInContext(SAVE_ENTRY_SOURCE, sandbox, { filename: 'saveWorkerEmbedded.js' });
  return worker;
}

function harness(t, entries = {}, indexedDB = new FakeIDB()) {
  const previousStorage = globalThis.localStorage;
  const host = createPageSaveHost({ createWriter: () => createEmbeddedSaveWorker(indexedDB) });
  t.after(() => host.dispose());
  const values = new Map(Object.entries(entries));
  const storage = {
    get length() { return values.size; },
    key: (i) => [...values.keys()][i] ?? null,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
    clear: () => values.clear(),
  };
  globalThis.localStorage = storage;
  t.after(() => {
    if (previousStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previousStorage;
  });

  const state = createGameState(47);
  state.mode = 'menu';
  state.meta.playtimeS = 600;
  state.world.currentSectorId = 'sector_helios_prime';
  const player = {
    id: 1, alive: true, type: 'ship', team: 0, factionId: 'faction_free',
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
    radius: 9, mass: 18, hull: 100, hullMax: 100,
    flags: { isPlayer: true }, data: { defId: 'ship_kestrel' },
  };
  state.playerId = player.id;
  state.nextEntityId = player.id + 1;
  state.entities.set(player.id, player);
  state.entityList.push(player);

  const owner = Object.create(save);
  const bus = createBus();
  const vec = (value = {}) => ({ x: value.x || 0, y: value.y || 0, z: value.z || 0,
    set(x, y, z) { this.x = x; this.y = y || 0; this.z = z; return this; },
    copy(other) { return this.set(other.x || 0, other.y || 0, other.z || 0); } });
  const helpers = {
    saveClient: createSaveClient(host.connect().port),
    getEntity: (id) => state.entities.get(id),
    player: () => state.entities.get(state.playerId),
    spawnEntity(spec) {
      const entity = { ...spec, id: state.nextEntityId++, pos: vec(spec.pos), vel: vec(spec.vel),
        prevPos: vec(spec.pos), flags: { ...(spec.flags || {}) }, data: spec.data || {} };
      state.entities.set(entity.id, entity); state.entityList.push(entity); return entity;
    },
  };
  const ctx = { state, bus, helpers, registry: { get: (name) => name === 'save' ? owner : null } };
  const tasks = [];
  owner._scheduleAutosaveWork = (task) => tasks.push(task);
  owner._restoreFrameYield = async () => {};
  owner.init(ctx);
  t.after(() => { try { owner.destroy(); } catch (_) { /* harness teardown */ } });
  return { owner, ctx, storage, values, tasks, indexedDB };
}

async function flushMirrors(owner) {
  for (let i = 0; i < 100 && owner._blobMirrorPending && owner._blobMirrorPending.size; i++) {
    await Promise.all([...owner._blobMirrorPending]);
  }
}

async function storeText(indexedDB, key) {
  const store = createSaveBlobStore({ indexedDB });
  const got = await store.get(key);
  if (!got.ok) return null;
  return { text: await storedBufferToText(got.buffer, got.gz), receipt: got.receipt };
}

test('boot copy-forward: fixture ladder and an 8 MB Adventure save load from the worker store, no loss', async (t) => {
  const seeded = {};
  for (const [version, name] of LADDER) seeded[`sf.save.rung${version}`] = fixture(name);
  // 8 MB Adventure fixture: the newest rung re-sealed around an 8 MB pad field.
  const paddedEnv = JSON.parse(seeded['sf.save.rung30']);
  paddedEnv.data.pad = 'x'.repeat(8 * 1024 * 1024);
  paddedEnv.checksum = fnv1a(JSON.stringify(paddedEnv.data));
  const paddedRaw = JSON.stringify(paddedEnv);
  seeded['sf.save.auto'] = paddedRaw;

  const { owner, values, indexedDB } = harness(t, seeded);
  await owner._primeSaveBlobStore();
  await flushMirrors(owner);

  // Receipts returned for every copied-forward key, under the legacy stamp (0).
  const direct = createSaveBlobStore({ indexedDB });
  const listed = await direct.list();
  assert.equal(listed.ok, true);
  const byKey = new Map(listed.receipts.map((r) => [r.key, r]));
  assert.equal(byKey.size, LADDER.size + 1, 'every seeded blob copied forward');
  for (const receipt of listed.receipts) {
    assert.equal(receipt.gen, 0, `${receipt.key}: receipt records the legacy stamp`);
    assert.equal(receipt.verified, true, `${receipt.key}: verify-after-write`);
    assert.ok(receipt.bytes > 0);
  }
  // Copy-forward writes no stamp bump: legacy generations are untouched.
  assert.equal(values.get('sf.storegen.v1'), undefined);

  // The module twin answers the same protocol over the same IndexedDB.
  const previousIdb = globalThis.indexedDB;
  globalThis.indexedDB = indexedDB;
  t.after(() => {
    if (previousIdb === undefined) delete globalThis.indexedDB;
    else globalThis.indexedDB = previousIdb;
  });
  const twinList = await handleSaveWorkerRequestAsync({ id: 991, type: 'store_list', payload: {} });
  assert.equal(twinList.type, 'blob_list');
  assert.equal(twinList.receipts.length, LADDER.size + 1);

  // The store copy is byte-identical to what legacy held.
  const storedAuto = await storeText(indexedDB, 'sf.save.auto');
  assert.equal(storedAuto.text, paddedRaw);

  // Every rung still loads through the real prepare chain off the new store read.
  for (const [version] of LADDER) {
    const raw = owner._rawForBlobKey(`sf.save.rung${version}`);
    assert.equal(raw, seeded[`sf.save.rung${version}`], `v${version}: store read is byte-identical`);
    const prepared = owner._prepareEnvelopeString(raw);
    assert.equal(prepared.ok, true, `v${version}: prepared (${prepared.reason || ''})`);
    assert.equal(prepared.version, version, `v${version}: ladder rung`);
  }

  // New-store-first: corrupting the legacy bytes (a writer that bypassed the
  // stamp) does not poison the read — the current-stamp store copy wins.
  values.set('sf.save.auto', '{"broken":true}');
  const healed = owner._rawForBlobKey('sf.save.auto');
  assert.equal(healed, paddedRaw);
  assert.equal(owner._prepareEnvelopeString(healed).ok, true, '8 MB fixture loads from the store copy');
});

test('promotion re-stamps through the one writer; deleting a slot deletes both stores and stays deleted', async (t) => {
  const primary = fixture('ladder-v28.json');
  const recovery = fixture('continue-v27-free.json');
  const older = fixture('continue-v26-free.json');
  const indexedDB = new FakeIDB();
  const { owner, values } = harness(t, {
    'sf.save.auto': primary,
    'sf.recovery.auto': recovery,
    'sf.recovery.index': older,
  }, indexedDB);
  await owner._primeSaveBlobStore();
  await flushMirrors(owner);
  assert.equal((await storeText(indexedDB, 'sf.save.auto')).text, primary);
  assert.equal((await storeText(indexedDB, 'sf.recovery.auto')).text, recovery);
  assert.equal((await storeText(indexedDB, 'sf.recovery.index')).text, older);

  // Recovery promotion (the self-heal write) goes through the stamp writer.
  const backup = owner._prepareEnvelopeString(recovery);
  assert.equal(backup.ok, true);
  assert.equal(owner._promoteRecoveryCopy('auto', backup, recovery, primary), true);
  assert.equal(values.get('sf.save.auto'), recovery, 'legacy primary healed');
  await flushMirrors(owner);
  const promoted = await storeText(indexedDB, 'sf.save.auto');
  assert.equal(promoted.text, recovery, 'store primary follows the promotion');
  assert.equal(promoted.receipt.gen, legacyGenForKey(parseSaveStoreGenMap(values.get('sf.storegen.v1')), 'sf.save.auto'));
  assert.equal(promoted.receipt.gen, 1, 'promotion bumped the stamp exactly once');

  // Delete removes both copies of every generation of the slot.
  const epoch = owner.slotEpoch('auto');
  owner.deleteSlot('auto');
  assert.ok(owner.slotEpoch('auto') > epoch, 'delete bumps its slot epoch');
  await flushMirrors(owner);
  assert.equal(values.get('sf.save.auto'), undefined);
  assert.equal(values.get('sf.recovery.auto'), undefined);
  assert.equal(values.get('sf.recovery.index'), undefined);
  assert.equal((await storeText(indexedDB, 'sf.save.auto')), null);
  assert.equal((await storeText(indexedDB, 'sf.recovery.auto')), null);
  assert.equal((await storeText(indexedDB, 'sf.recovery.index')), null);

  // A stale store copy that outlives a crashed delete loses the stamp arbitration
  // at the next boot: the tombstone generation is newer, so nothing resurrects.
  const store = createSaveBlobStore({ indexedDB });
  const stale = await textToStoredBuffer(primary);
  const stalePut = await store.put({ key: 'sf.save.auto', gen: 1, buffer: stale.buffer, gz: stale.gz });
  assert.equal(stalePut.ok, true);
  const reboot = harness(t, Object.fromEntries(values), indexedDB);
  await reboot.owner._primeSaveBlobStore();
  await flushMirrors(reboot.owner);
  assert.equal(reboot.owner._rawForBlobKey('sf.save.auto'), null, 'tombstoned slot does not resurrect from the store');
  await flushMirrors(reboot.owner);
  assert.equal(await storeText(indexedDB, 'sf.save.auto'), null, 'stale copy cleaned out at boot');
});

test('shared-store reconciliation writes through the stamp writer and mirrors; stale store copies are repaired', async (t) => {
  const seeded = fixture('ladder-v28.json');
  const env = JSON.parse(seeded);
  env.savedAt = '2027-01-01T00:00:00.000Z';
  const incoming = JSON.stringify(env);
  const indexedDB = new FakeIDB();
  const { owner, values } = harness(t, { 'sf.save.auto': seeded }, indexedDB);
  await owner._primeSaveBlobStore();
  await flushMirrors(owner);
  assert.equal((await storeText(indexedDB, 'sf.save.auto')).receipt.gen, 0);

  // The real reconcile: remote (newer) bytes land through the silenced apply.
  const reconciled = await owner._reconcileWithRemote({
    'sf.save.auto': incoming,
    'sf.save.index': JSON.stringify({ auto: { slot: 'auto', savedAt: env.savedAt } }),
  }, { skipPush: true });
  assert.ok(reconciled.merged['sf.save.auto'] === incoming);
  assert.equal(values.get('sf.save.auto'), incoming, 'legacy bytes are the reconciled generation');
  assert.equal(legacyGenForKey(parseSaveStoreGenMap(values.get('sf.storegen.v1')), 'sf.save.auto'), 1,
    'reconcile bumped the stamp once');
  await flushMirrors(owner);
  const stored = await storeText(indexedDB, 'sf.save.auto');
  assert.equal(stored.text, incoming, 'store copy mirrors the reconciled bytes');
  assert.equal(stored.receipt.gen, 1);
  assert.equal(owner._rawForBlobKey('sf.save.auto'), incoming);

  // A stale store copy (crashed mirror) loses to the stamped legacy bytes, and
  // the next boot repairs it by copy-forward under the current stamp.
  const store = createSaveBlobStore({ indexedDB });
  const stale = await textToStoredBuffer(seeded);
  assert.equal((await store.put({ key: 'sf.save.auto', gen: 0, buffer: stale.buffer, gz: stale.gz })).ok, true);
  owner._blobRawCache.delete('sf.save.auto');
  assert.equal(owner._rawForBlobKey('sf.save.auto'), incoming, 'stale store copy never wins the read');

  const reboot = harness(t, Object.fromEntries(values), indexedDB);
  await reboot.owner._primeSaveBlobStore();
  await flushMirrors(reboot.owner);
  const repaired = await storeText(indexedDB, 'sf.save.auto');
  assert.equal(repaired.text, incoming, 'boot copy-forward repaired the stale store copy');
  assert.equal(repaired.receipt.gen, 1);
  assert.equal(reboot.owner._rawForBlobKey('sf.save.auto'), incoming);
});


test('legacy-only save reaches Continue after boot copy-forward', async (t) => {
  const raw = fixture('continue-v27-free.json');
  const { owner } = harness(t, { 'sf.save.auto': raw });
  await owner._primeSaveBlobStore();
  assert.equal(await owner.loadAsync('latest'), true);
});

test('synchronous saves advance only the written slot epoch', (t) => {
  const { owner } = harness(t);
  const epoch = owner.slotEpoch('quick');
  assert.equal(owner.save('quick'), true);
  assert.ok(owner.slotEpoch('quick') > epoch);
  assert.equal(owner.slotEpoch('auto'), 0);
});

test('quota eviction and rollback each advance the affected slot epoch', (t) => {
  const primary = fixture(LADDER.get(30));
  const { owner, values } = harness(t, { 'sf.save.quick': primary, 'sf.recovery.quick': primary });
  const before = owner.slotEpoch('quick');
  let afterRemoval;
  const result = owner._evictForQuotaPressure({}, () => {
    afterRemoval = owner.slotEpoch('quick');
    assert.equal(values.has('sf.recovery.quick'), false);
    throw new Error('write did not fit');
  });
  assert.equal(result, false);
  assert.ok(afterRemoval > before, 'eviction removal advances the epoch');
  assert.ok(owner.slotEpoch('quick') > afterRemoval, 'quota restoration advances the epoch');
  assert.equal(values.get('sf.recovery.quick'), primary);
});

test('a full legacy store frees recovery before stamping and saves the latest progress', (t) => {
  const primary = fixture(LADDER.get(30));
  const { owner, storage, values } = harness(t, {
    'sf.save.quick': primary,
    'sf.recovery.quick': primary,
  });
  const used = () => [...values.values()].reduce((sum, value) => sum + value.length, 0);
  const quota = used();
  const setItem = storage.setItem.bind(storage);
  let rejectedGrowth = false;
  let removedRecovery = false;
  storage.setItem = (key, value) => {
    const next = used() - (values.get(key)?.length || 0) + String(value).length;
    if (next > quota) {
      rejectedGrowth = true;
      throw Object.assign(new Error('full'), { name: 'QuotaExceededError' });
    }
    setItem(key, value);
  };
  const removeItem = storage.removeItem.bind(storage);
  storage.removeItem = (key) => {
    if (key === 'sf.recovery.quick') removedRecovery = true;
    removeItem(key);
  };

  assert.equal(owner.save('quick'), true);
  assert.equal(rejectedGrowth, true, 'the legacy quota rejected growth');
  assert.equal(removedRecovery, true, 'the recovery was removed to free space');
  assert.notEqual(values.get('sf.save.quick'), primary, 'the new save landed');
  assert.equal(owner._prepareEnvelopeForWriter(values.get('sf.save.quick')).ok, true);
});


test('Continue reads the committed pointer and falls back to a legacy save on a bad hash', async (t) => {
  const raw = fixture('continue-v27-free.json');
  const legacy = fixture('continue-v26-free.json');
  const idb = new FakeIDB();
  const store = createSaveBlobStore({ indexedDB: idb });
  const body = await textToStoredBuffer(raw);
  const pointer = await store.rotateGeneration('auto', body.buffer, 0);
  assert.equal(pointer.ok, true);
  // A second completed body without a pointer flip models a crash before commit.
  const newer = await textToStoredBuffer(legacy);
  assert.equal((await store.rotateGeneration('auto', newer.buffer, pointer.generation)).ok, true);
  const { owner, storage } = harness(t, { 'sf.savepointer.v1.auto': JSON.stringify(pointer) }, idb);
  assert.equal(collectSimInitStorageKeys({ storage }).initialSharedStoreKeys['sf.savepointer.v1.auto'], JSON.stringify(pointer));
  assert.equal(await owner.load('latest', { preferAsync: true }), true);
  assert.equal(owner._rawForBlobKey('sf.save.auto'), raw);
  const bad = harness(t, { 'sf.savepointer.v1.auto': JSON.stringify({ ...pointer, sha256: '0'.repeat(64) }),
    'sf.save.auto': legacy }, idb);
  assert.equal(await bad.owner.load('latest', { preferAsync: true }), true);
  assert.equal(bad.owner._rawForBlobKey('sf.save.auto'), legacy);
  const copied = await storeText(idb, 'sf.save.auto');
  assert.equal(copied.text, legacy);
});

function workerFlight(t) {
  const h = harness(t);
  const old = globalThis.indexedDB;
  globalThis.indexedDB = h.indexedDB;
  t.after(() => {
    if (old === undefined) delete globalThis.indexedDB;
    else globalThis.indexedDB = old;
  });
  h.ctx.state.mode = 'flight';
  h.ctx.state.simTime = 600;
  return h;
}

async function autosaveFlight(h) {
  const { owner, tasks, ctx } = h;
  const completion = new Promise(resolve => {
    const stop = [];
    for (const tag of ['save:completed', 'save:error']) {
      stop.push(ctx.bus.on(tag, detail => {
        for (const fn of stop) fn();
        resolve({ ...detail, tag });
      }));
    }
  });
  assert.equal(owner.requestAutosave('undock', { force: true }), true);
  const deadline = Date.now() + 10000;
  while (owner._autosavePending || owner._autosaveInFlight || tasks.length) {
    assert.ok(Date.now() < deadline, 'autosave failed to settle');
    const task = tasks.shift();
    if (task) await task();
    else await new Promise(resolve => setTimeout(resolve, 1));
  }
  return completion;
}

test('live flight writes one small pointer, survives a failed flip and keeps committed history', async t => {
  const h = workerFlight(t);
  const { owner, storage, values, ctx, indexedDB } = h;
  const key = 'sf.savepointer.v1.auto';
  const hostWrites = [];
  const setItem = storage.setItem.bind(storage);
  let refuse = false;
  storage.setItem = (k, value) => {
    if (k === key && refuse) throw Object.assign(Error('full'), { name: 'QuotaExceededError' });
    hostWrites.push([k, value.length]);
    setItem(k, value);
  };
  ctx.state.player.credits = 123;
  ctx.state.player.largeSaveFixture = 'x'.repeat(8 * 1024 * 1024);
  assert.equal((await autosaveFlight(h)).tag, 'save:completed');
  const first = values.get(key);
  assert.ok(first, 'the actual autosave path publishes a pointer');
  assert.equal(values.has('sf.save.auto'), false);
  assert.equal(hostWrites.filter(([k]) => k === key).length, 1);
  assert.ok(hostWrites.every(([, length]) => length < 16384), 'the main store sees only metadata');
  const raw = owner._rawForBlobKey('sf.save.auto');
  delete ctx.state.player.largeSaveFixture;
  ctx.state.player.credits = 456;
  refuse = true;
  for (let attempt = 0; attempt < 3; attempt++) {
    assert.equal((await autosaveFlight(h)).tag, 'save:error');
    assert.equal(values.get(key), first);
  }
  const store = createSaveBlobStore({ indexedDB });
  assert.equal((await store.loadGeneration('auto', JSON.parse(first))).ok, true,
    'unpublished rotations cannot evict the committed body');
  refuse = false;
  assert.equal((await autosaveFlight(h)).tag, 'save:completed');
  assert.equal(owner._rawForBlobKey('sf.recovery.auto'), raw);
  const reboot = harness(t, Object.fromEntries(values), indexedDB);
  assert.equal(await reboot.owner.load('latest', { preferAsync: true }), true);
  assert.equal(reboot.ctx.state.player.credits, 456);
  assert.equal(reboot.owner._rawForBlobKey('sf.recovery.auto'), raw);
  reboot.owner.deleteSlot('auto');
  await flushMirrors(reboot.owner);
  assert.equal(reboot.values.has(key), false);
  assert.equal((await store.loadGeneration('auto', JSON.parse(first))).ok, false);
});

test('unsupported worker storage retains the readable legacy autosave path', async t => {
  const h = workerFlight(t);
  const request = h.owner._blobStoreRequest.bind(h.owner);
  h.owner._blobStoreRequest = (type, ...args) => type === 'rotate'
    ? Promise.resolve({ ok: false, reason: 'idb_unavailable' }) : request(type, ...args);
  assert.equal((await autosaveFlight(h)).tag, 'save:completed');
  assert.equal(h.values.has('sf.savepointer.v1.auto'), false);
  assert.ok(h.values.get('sf.save.auto'));
  assert.equal(await h.owner.load('auto', { preferAsync: true }), true);
});
