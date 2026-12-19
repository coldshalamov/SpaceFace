// X22 (absorbs R507/R313): one-time legacy import through registry restore under
// interruption. Trace verdict: NO source change in any of the five owners — the
// invariants already hold at each boundary, and these tests pin them exactly:
//
//   * importOnce transaction: flights (L146-151) and bags (L199) are durable BEFORE
//     the marker-pointer write (L200-205, CAS on generation). insert() is create-only
//     (L76-91): existing same-raw returns true with no write (L77-78), a generation
//     race re-reads the winner (L85-88), every other error rethrows (L85). A failed
//     source is never added to the persisted `done` set (L165-175) and the failure
//     rethrows after the marker write (L207), so retry rescans only unfinished work.
//     Legacy localStorage rows are never written or deleted by the import.
//   * IndexedDB pointer (payload/pointer ordering of the old browser store):
//     pointerRows counts only published receipts (L25-26), strictly decreasing
//     generations (L47-50), byte-length + SHA-256 verified (L51-52). An orphaned
//     generation written before a crash flipped the pointer is not a save.
//   * legacyFlight: size gate (L8), decode (L9-10), prepare (L11-12), card date/
//     playtime gate (L15; slotCard null is unreachable behind the identical fmt/
//     version/data gates in restorePrepareSaveJson + slotCardFromEnvelopeData),
//     migration validates the parsed copy only (L16-18), content check (L19-20),
//     and the exact original text is returned (L24). Refusals quarantine the raw
//     row verbatim (importOnce L127-130) instead of dropping it.
//   * registry restore: prepareSaveSections migrates+validates the detached
//     candidate and refuses {ok:false, reason:'invalid_<key>'} on any failure or
//     throw (registry.js L133-144); live callers gate on it before restore begins
//     (saveSystem.js L1587-1588, L2295-2296, L2330-2331 via L5026). bindSectionRestore
//     holds no transaction state (L146-162), so a refused candidate leaves the last
//     valid one restorable exactly once.
//   * tabLock: acquire returns only {granted, guarded} (L89-93) — there is no
//     release handle to misuse; the browser releases the holder's own request on
//     unload. A denied tab never enters the hold callback (L57-70) and its recheck
//     leaves the owner token untouched (L72-79).
//   * storageHealth: quota refusals report once per episode (L102-109), never prompt
//     for persist permission on the quota path (L110), pin fraction at >= 1 while a
//     refusal is outstanding (L73-75), and clear only on save:completed (L113-117).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { campaignStore } from './helpers/campaignStore.mjs';
import { createSaveFileStore } from '../src/save/store/saveFileStore.js';
import { importOnce as importFromStore } from '../src/save/store/importOnce.js';
import { prepareLegacyFlight } from '../src/save/store/legacyFlight.js';
import { encodeSavePayload } from '../src/save/saveWorker.js';
import { listCampaignSlots } from '../src/save/saveSlots.js';
import { writeSwarmResume } from '../src/systems/survivalRecords.js';
import { createBus } from '../src/core/eventBus.js';
import { captureRunIds } from '../src/core/runIdentity.js';
import { registerBaseSaveSections } from '../src/save/sectionTable.js';
import { registerSaveSection, prepareSaveSections, bindSectionRestore } from '../src/save/registry.js';
import { createStorageHealth, isQuotaFailure, reportStorageQuotaFailure } from '../src/save/storageHealth.js';
import { SecondTabError, acquireSaveTabLock } from '../src/runtime/tabLock.js';

const runImport = (store, browser) => importFromStore(store, browser, prepareLegacyFlight);
const decoder = new TextDecoder();
const flush = () => new Promise((resolve) => setImmediate(resolve));

// Synthetic legacy envelopes in the exact shape test/save-import-once.test.mjs
// flight() uses (descriptor + meta/player/entities/world), all one identity
// (same seed + createdAt) so they land in one campaign collection.
function flight({ slot, savedAt, playtimeS, seed = 3119504061, ship = 'ship_wasp', sector = 'sector_ceres_belt', credits = 5404 }) {
  return encodeSavePayload({ descriptor: { fmt: 'spaceface-save', version: 32, savedAt, playtimeS, slot },
    data: { meta: { seed, createdAt: '', playtimeS }, player: { credits, ownedShips: [{ defId: ship }] },
      entities: { player: { type: 'ship', data: { defId: ship } } }, world: { currentSectorId: sector } },
  }).json;
}
const AUTO = flight({ slot: 'auto', savedAt: '2026-12-14T04:10:29.497Z', playtimeS: 153 });
const QUICK = flight({ slot: 'quick', savedAt: '2026-12-14T05:00:00.000Z', playtimeS: 200, credits: 5500 });
const OLD = flight({ slot: 'auto', savedAt: '2026-12-14T04:09:34.953Z', playtimeS: 107 });
const ORPHAN = flight({ slot: 'auto', savedAt: '2026-12-14T06:00:00.000Z', playtimeS: 999, credits: 9999 });

// Map-backed localStorage seam mirroring test/save-import-once.test.mjs storage().
function fakeStorage(rows = {}) {
  const map = new Map(Object.entries(rows));
  const storage = {
    sets: 0,
    get length() { return map.size; },
    key: (i) => [...map.keys()][i],
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => { storage.sets++; map.set(key, String(value)); },
  };
  return storage;
}

async function payloadText(store, campaignId, slot) {
  const entry = await store.campaign(campaignId).read(slot);
  return entry ? decoder.decode(entry.payload) : null;
}

async function markerOf(store) {
  const entry = await store.profile().read('legacy-import-v1');
  return entry ? { generation: entry.header.generation, body: JSON.parse(decoder.decode(entry.payload)) } : null;
}

// ---------------------------------------------------------------------------
// (a) Interrupted write between payload and pointer: flight payloads durable,
//     marker pointer still at the last valid generation, originals preserved,
//     retry flips the pointer exactly once with no payload rewrite.
//     Derivation: inserts land at importOnce L146-151, marker CAS at L200-205.
// ---------------------------------------------------------------------------

test('(a) crash between payload and pointer: last valid marker intact, retry completes exactly once', async t => {
  const { request } = await campaignStore(t);
  let failMarker = false;
  const writes = [];
  const guarded = createSaveFileStore(message => {
    if (message.op === 'write') {
      writes.push(message.kind + ':' + message.slot);
      if (failMarker && message.slot === 'legacy-import-v1') {
        throw new Error('simulated crash before marker flip');
      }
    }
    return request(message);
  });

  const lsFirst = fakeStorage({ 'sf.save.auto': AUTO });
  await runImport(guarded, { localStorage: lsFirst });
  const [campaignId] = await guarded.campaignIds();
  assert.ok(campaignId);
  assert.equal(await payloadText(guarded, campaignId, 'auto'), AUTO);
  let marker = await markerOf(guarded);
  assert.equal(marker.generation, 1);
  assert.deepEqual(marker.body.sources, ['disk', 'browser']);

  // Second origin: payload insert succeeds, the marker-pointer write crashes.
  failMarker = true;
  const lsSecond = fakeStorage({ 'sf.save.quick': QUICK });
  await assert.rejects(
    runImport(guarded, { spacefaceShell: {}, localStorage: lsSecond }),
    /simulated crash before marker flip/,
  );
  assert.equal(await payloadText(guarded, campaignId, 'quick'), QUICK, 'payload durable before pointer');
  assert.equal(await payloadText(guarded, campaignId, 'auto'), AUTO, 'last valid save intact');
  assert.equal((await guarded.campaign(campaignId).read('auto')).header.generation, 1);
  marker = await markerOf(guarded);
  assert.equal(marker.generation, 1, 'pointer not flipped by the interrupted run (L200-205 unreached)');
  assert.deepEqual(marker.body.sources, ['disk', 'browser']);
  assert.equal(lsFirst.sets, 0, 'legacy storage never written (original import preserved)');
  assert.equal(lsSecond.sets, 0);
  assert.equal(lsFirst.getItem('sf.save.auto'), AUTO);
  assert.equal(lsSecond.getItem('sf.save.quick'), QUICK);

  failMarker = false;
  writes.length = 0;
  await runImport(guarded, { spacefaceShell: {}, localStorage: lsSecond });
  marker = await markerOf(guarded);
  assert.equal(marker.generation, 2);
  assert.deepEqual(marker.body.sources, ['disk', 'browser', 'electron']);
  assert.equal(writes.filter(w => w === 'campaign:quick').length, 0,
    'retry rewrites no durable payload (create-only insert L77-78)');
  assert.equal((await guarded.campaign(campaignId).read('quick')).header.generation, 1);
  assert.equal(await payloadText(guarded, campaignId, 'auto'), AUTO);
});

// ---------------------------------------------------------------------------
// (b1) Unresolved transaction in the old IndexedDB store: a generation whose
//      payload landed but whose pointer flip never published is refused;
//      published receipts import; a hash-refused receipt still lets its older
//      published recovery qualify. Derivation: pointerRows L25-26, L47-52.
// ---------------------------------------------------------------------------

function blobRow(rows, name, generation, text) {
  const buffer = new TextEncoder().encode(text).buffer;
  const sha256 = createHash('sha256').update(new Uint8Array(buffer)).digest('hex');
  rows.set('sf.generation.v1.auto.' + name, { generation, buffer });
  return { slot: 'auto', generation, sha256, bytes: buffer.byteLength };
}

function blobRequest(result) {
  const req = { result };
  queueMicrotask(() => req.onsuccess());
  return req;
}

function fakeIndexedDB(rows) {
  return { open(name) {
    assert.equal(name, 'spaceface-save-blobs');
    const db = { close() {}, transaction: () => ({ objectStore: () => ({ get: (key) => blobRequest(rows.get(key)) }) }) };
    return blobRequest(db);
  } };
}

test('(b1) unpublished generation is refused; published receipts import; hash refusal keeps recovery', async t => {
  const { store } = await campaignStore(t);
  const rows = new Map();
  blobRow(rows, 'primary', 4, ORPHAN); // payload landed, pointer never flipped to gen 4
  const pointer = blobRow(rows, 'recovery', 3, AUTO);
  pointer.recovery = blobRow(rows, 'older', 2, OLD);
  await runImport(store, { indexedDB: fakeIndexedDB(rows),
    localStorage: fakeStorage({ 'sf.savepointer.v1.auto': JSON.stringify(pointer) }) });
  const cards = Object.values(await listCampaignSlots(store));
  assert.deepEqual(cards.map(c => c.playtimeS).sort((a, b) => b - a), [153, 107],
    'only published gen3/gen2 imported; orphan gen4 (999) refused');

  const { store: store2 } = await campaignStore(t);
  const rows2 = new Map();
  blobRow(rows2, 'primary', 4, ORPHAN);
  const pointer2 = blobRow(rows2, 'recovery', 3, AUTO);
  pointer2.sha256 = '0'.repeat(64); // gen3 receipt no longer matches its bytes
  pointer2.recovery = blobRow(rows2, 'older', 2, OLD);
  await runImport(store2, { indexedDB: fakeIndexedDB(rows2),
    localStorage: fakeStorage({ 'sf.savepointer.v1.auto': JSON.stringify(pointer2) }) });
  assert.deepEqual(Object.values(await listCampaignSlots(store2)).map(c => c.playtimeS), [107],
    'hash-refused gen3 skipped (previous advances L50), published gen2 still qualifies');
});

// ---------------------------------------------------------------------------
// (b2) Unresolved/invalid restore candidate: registry prepare refuses exactly
//      {ok:false, reason:'invalid_x22probe'} for a bad validate and for a
//      throwing migrate, never invoking restore; the last valid candidate then
//      restores exactly once. Derivation: registry.js L133-144, L146-162.
// ---------------------------------------------------------------------------

registerBaseSaveSections({ clonePlain: (v) => v }); // guarded once (sectionTable L18-20)
const probeCalls = [];
registerSaveSection({
  key: 'x22probe', version: 1, scope: 'slot', phase: null, after: 'meta',
  capture: () => null,
  validate: (v) => v == null || v.__x22 === 'ok',
  migrate: (v) => { if (v?.__x22 === 'poison') throw new Error('x22 poison migrate'); return v; },
  restore: (save, value, session) => { probeCalls.push({ save, value, session }); },
});
const registrySave = {};
const goodBag = () => ({
  entropy: { schema: 'spaceface.entropyContinuation.v1', core: { seed0: 99, draws: 2 } },
  runIds: captureRunIds({}), barkDirector: null, x22probe: { __x22: 'ok', n: 7 },
});

test('(b2) invalid section refused before any restore; valid candidate restores exactly once', () => {
  assert.deepEqual(prepareSaveSections(registrySave, goodBag()), { ok: true });

  const bad = goodBag(); bad.x22probe = { __x22: 'bad' };
  assert.deepEqual(prepareSaveSections(registrySave, bad), { ok: false, reason: 'invalid_x22probe' });

  const poison = goodBag(); poison.x22probe = { __x22: 'poison' };
  assert.deepEqual(prepareSaveSections(registrySave, poison), { ok: false, reason: 'invalid_x22probe' },
    'throwing migrate refuses the same way (registry.js L138-141)');
  assert.equal(probeCalls.length, 0, 'prepare never invokes restore (L133-144)');

  const session = { data: { x22probe: { __x22: 'ok', n: 7 } }, tag: 'x22-good-session' };
  const { restore, extensions } = bindSectionRestore(registrySave, session);
  assert.deepEqual([...extensions('start')], []);
  assert.equal(probeCalls.length, 0, 'ownerless probe is not an extension (L156)');
  restore('x22probe');
  assert.equal(probeCalls.length, 1, 'last valid candidate restores exactly once after refusals');
  assert.equal(probeCalls[0].save, registrySave);
  assert.equal(probeCalls[0].value, session.data.x22probe, 'exact candidate value delivered (L152)');
  assert.equal(probeCalls[0].session, session);
});

// ---------------------------------------------------------------------------
// (c) Retry completes exactly once: interruption mid-bags leaves campaign
//     durable and marker absent; healthy retry performs zero campaign writes
//     (create-only insert L77-78) and lands bags/marker a single time.
// ---------------------------------------------------------------------------

test('(c) interrupted import retries without duplicating campaign, bags or marker', async t => {
  const { request } = await campaignStore(t);
  let interrupt = true;
  const writes = [];
  const guarded = createSaveFileStore(message => {
    if (message.op === 'write') {
      writes.push(message.kind + ':' + message.slot);
      if (interrupt && message.kind === 'swarm' && message.slot === 'meta') throw new Error('disk full');
    }
    return request(message);
  });
  const ls = fakeStorage({
    'sf.save.auto': AUTO,
    'sf.save.crucible_meta': JSON.stringify({ fmt: 'spaceface-crucible-meta', schemaVersion: 2,
      data: { hangar: { bounty: 37 }, history: [] } }),
  });
  assert.ok(writeSwarmResume({ wave: 3, seed: 47, ship: { defId: 'ship_wasp' }, run: { wave: 2 } }, ls));
  ls.sets = 0; // setup writes done; the import itself must never write legacy storage

  await assert.rejects(runImport(guarded, { localStorage: ls }), /disk full/);
  const [campaignId] = await guarded.campaignIds();
  assert.ok(campaignId);
  assert.equal(await payloadText(guarded, campaignId, 'auto'), AUTO, 'flight durable before bags');
  assert.equal(await guarded.profile().read('legacy-import-v1'), null, 'marker unwritten (L200 unreached)');
  assert.equal(ls.getItem('sf.save.auto'), AUTO, 'original legacy row preserved for retry');
  assert.equal(ls.sets, 0);

  interrupt = false;
  writes.length = 0;
  await runImport(guarded, { localStorage: ls });
  assert.deepEqual(await guarded.campaignIds(), [campaignId]);
  const rows = await guarded.campaign(campaignId).list();
  assert.equal(rows.length, 1, 'exactly one campaign slot after retry');
  assert.equal(rows[0].slot, 'auto');
  assert.equal(rows[0].header.generation, 1, 'campaign slot never rewritten');
  assert.equal(writes.filter(w => w.startsWith('campaign:')).length, 0,
    'retry performs zero campaign writes — no duplicate registry entry');
  assert.deepEqual((await guarded.swarm().list()).map(r => r.slot).sort(), ['meta', 'resume']);
  const marker = await markerOf(guarded);
  assert.equal(marker.generation, 1, 'marker written exactly once, on the completing run');
});

// ---------------------------------------------------------------------------
// (d) Competing tab: the denied tab never enters the hold callback, its recheck
//     never disturbs the owner token, and a stale release from the former owner
//     cannot free the new owner's lock. Generation of the stub mirrors
//     test/tab-lock.test.mjs (per-request, token-checked release).
//     Derivation: tabLock.js L51-93 — acquire hands out no release capability.
// ---------------------------------------------------------------------------

function stubLocks() {
  let holder = null;
  let entered = 0;
  return {
    get holder() { return holder; },
    get entered() { return entered; },
    request(name, options, callback) {
      assert.equal(options.ifAvailable, true);
      if (holder) return Promise.resolve(undefined);
      let finish;
      const requestPromise = new Promise((resolve) => { finish = resolve; });
      const token = { name };
      holder = {
        token,
        release() {
          if (holder?.token === token) holder = null;
          finish(undefined);
        },
      };
      const passed = Promise.resolve().then(() => { entered++; return callback({ name }); });
      passed.catch(() => {});
      return requestPromise;
    },
  };
}

test('(d) second tab cannot steal or release first tab lock; each release frees only its own', async () => {
  const locks = stubLocks();
  const first = await acquireSaveTabLock({ locks });
  assert.deepEqual(first, { granted: true, guarded: true });
  assert.deepEqual(Object.keys(first).sort(), ['granted', 'guarded'],
    'acquire returns no release handle (L89-93) — release is the browser unload of the holder');
  const owner1 = locks.holder;
  assert.equal(locks.entered, 1);

  const denied = await acquireSaveTabLock({ locks }).catch((e) => e);
  assert.ok(denied instanceof SecondTabError);
  assert.equal(denied.name, 'SecondTabError');
  assert.equal(locks.holder, owner1, 'denied tab never took the lock');
  assert.equal(locks.entered, 1, 'denied tab callback never entered (attempt L57-70)');
  assert.equal(await denied.recheck(), false, 'recheck stays denied while owner holds (L72-79)');
  assert.equal(locks.holder, owner1, 'failed recheck releases nothing');
  assert.equal(locks.entered, 1);

  owner1.release(); // owner tab closes / unloads: its own lock frees
  assert.equal(locks.holder, null);
  assert.equal(await denied.recheck(), true, 'recheck acquires once free (L72-79)');
  const owner2 = locks.holder;
  assert.ok(owner2 && owner2 !== owner1, 'second tab now owns under a new token');
  assert.equal(locks.entered, 2);

  owner1.release(); // stale release from the former owner
  assert.equal(locks.holder, owner2, 'stale release cannot free the new owner lock');
  owner2.release(); // new owner releases only its own
  assert.equal(locks.holder, null);
  assert.deepEqual(await acquireSaveTabLock({ locks }), { granted: true, guarded: true });
  locks.holder.release();
});

test('(d2) a refusing Lock API proceeds unguarded instead of bricking boot', async () => {
  assert.deepEqual(await acquireSaveTabLock({ locks: { request() { throw new Error('denied'); } } }),
    { granted: true, guarded: false }, 'synchronous refusal (L62-64)');
  assert.deepEqual(await acquireSaveTabLock({ locks: { request: async () => { throw new Error('denied'); } } }),
    { granted: true, guarded: false }, 'asynchronous refusal (L65-71)');
});

// ---------------------------------------------------------------------------
// (e) Quota refusal: the write error surfaces verbatim from importOnce
//     (insert rethrows non-generation errors, L85), the incumbent valid save
//     and marker stay byte-identical, no partial entry appears, and
//     storageHealth reports the refusal once without a persist prompt.
//     Derivation: storageHealth.js L4-19, L73-75, L99-112.
// ---------------------------------------------------------------------------

test('(e) quota refusal preserves incumbent and marker, surfaces via storageHealth, retry succeeds', async t => {
  const { request } = await campaignStore(t);
  let quota = false;
  const guarded = createSaveFileStore(message => {
    if (quota && message.op === 'write' && message.kind === 'campaign') {
      const error = new Error('QuotaExceededError: disk full');
      error.name = 'QuotaExceededError';
      throw error;
    }
    return request(message);
  });

  await runImport(guarded, { localStorage: fakeStorage({ 'sf.save.auto': AUTO }) });
  const [campaignId] = await guarded.campaignIds();
  assert.ok(campaignId);
  assert.equal((await markerOf(guarded)).generation, 1);

  quota = true;
  const lsQuick = fakeStorage({ 'sf.save.quick': QUICK });
  await assert.rejects(runImport(guarded, { spacefaceShell: {}, localStorage: lsQuick }),
    /QuotaExceededError/, 'quota refusal surfaces, never silently drops (insert L85)');
  assert.equal(await payloadText(guarded, campaignId, 'auto'), AUTO, 'incumbent valid save intact');
  assert.equal((await guarded.campaign(campaignId).read('auto')).header.generation, 1);
  assert.equal(await guarded.campaign(campaignId).read('quick'), null, 'no partial entry');
  assert.deepEqual((await guarded.campaign(campaignId).list()).map(r => r.slot), ['auto']);
  const marker = await markerOf(guarded);
  assert.equal(marker.generation, 1, 'marker unchanged — retry remains possible');
  assert.deepEqual(marker.body.sources, ['disk', 'browser']);
  assert.equal(lsQuick.getItem('sf.save.quick'), QUICK, 'original legacy row preserved');
  assert.equal(lsQuick.sets, 0);

  assert.equal(isQuotaFailure(new Error('disk full')), true);
  assert.equal(isQuotaFailure(Object.assign(new Error('x'), { name: 'QuotaExceededError' })), true);
  assert.equal(isQuotaFailure(new Error('boom')), false);

  const bus = createBus();
  const toasts = [];
  bus.on('toast', (v) => toasts.push(v));
  let prompts = 0;
  const health = createStorageHealth({ nav: { storage: {
    persisted: async () => false,
    persist: async () => { prompts++; return false; },
    estimate: async () => ({ usage: 96, quota: 100 }),
  } }, bus });
  t.after(() => health.dispose());
  const quotaError = new Error('QuotaExceededError: disk full');
  quotaError.name = 'QuotaExceededError';
  assert.equal(reportStorageQuotaFailure({ bus, health, error: quotaError, source: 'campaign', slot: 'quick' }), true);
  assert.deepEqual(health.lastQuotaFailure,
    { source: 'campaign', slot: 'quick', reason: 'quota', message: 'QuotaExceededError: disk full' });
  assert.equal(toasts.length, 1);
  assert.match(toasts[0].text, /Storage is full/);
  assert.equal(reportStorageQuotaFailure({ bus, health, error: quotaError, source: 'campaign', slot: 'quick' }), true);
  assert.equal(toasts.length, 1, 'second refusal in the same episode does not re-toast (L102-109)');
  await flush(); await flush(); await flush();
  assert.equal(prompts, 0, 'quota path never prompts for persist permission (L110)');
  assert.equal(health.status?.quotaExceeded, true);
  assert.equal(health.status?.fraction, 1, 'fraction pinned at full while refusal outstanding (L73-75)');
  health.dispose();
  assert.equal(reportStorageQuotaFailure({ bus, health, error: quotaError, source: 'campaign', slot: 'quick' }), false,
    'disposed health refuses without mutating (L100)');
  assert.equal(health.lastQuotaFailure?.slot, 'quick');

  quota = false;
  await runImport(guarded, { spacefaceShell: {}, localStorage: lsQuick });
  assert.equal(await payloadText(guarded, campaignId, 'quick'), QUICK, 'healthy retry imports the refused flight');
  assert.equal(await payloadText(guarded, campaignId, 'auto'), AUTO);
  assert.equal((await markerOf(guarded)).generation, 2);
});

// ---------------------------------------------------------------------------
// (f) Import-once across restarts: the durable marker source gate (L162-163)
//     makes every later launch of the same origin a write-free no-op.
// ---------------------------------------------------------------------------

test('(f) restart is a no-op: durable marker gate performs zero writes and rescans nothing', async t => {
  const { request } = await campaignStore(t);
  let writes = 0;
  const counting = createSaveFileStore(message => {
    if (message.op === 'write') writes++;
    return request(message);
  });
  const ls = fakeStorage({ 'sf.save.auto': AUTO });
  await runImport(counting, { localStorage: ls });
  const [campaignId] = await counting.campaignIds();
  assert.ok(campaignId);
  const marker = await markerOf(counting);
  assert.equal(marker.generation, 1);
  assert.deepEqual(marker.body.sources, ['disk', 'browser']);

  writes = 0;
  await runImport(counting, { localStorage: ls });
  assert.equal(writes, 0, 'same-origin restart writes nothing (early return L162-163)');
  assert.equal((await markerOf(counting)).generation, 1);

  const lsNewer = fakeStorage({ 'sf.save.auto': AUTO, 'sf.save.quick': QUICK });
  await runImport(counting, { localStorage: lsNewer });
  assert.equal(writes, 0, 'new legacy rows in a completed origin are not rescanned');
  assert.equal(await counting.campaign(campaignId).read('quick'), null);
  assert.equal(await payloadText(counting, campaignId, 'auto'), AUTO, 'imported save unchanged across restarts');
});

// ---------------------------------------------------------------------------
// X22R repair pins (reviewer subagent-249 survivors). Each drives the live
// producer and names the mutant it kills. Sources are untouched.
// ---------------------------------------------------------------------------
import { createSaveSectionRegistry } from '../src/save/registry.js';
import { SAVE_IMPORT_MAX_BYTES } from '../src/save/saveWorker.js';

const settleHealth = async () => { await flush(); await flush(); };
const sha256Hex = (text) => createHash('sha256').update(text, 'utf8').digest('hex');
function x22Envelope({ descriptor = {}, data = {} } = {}) {
  return encodeSavePayload({
    descriptor: { fmt: 'spaceface-save', version: 32, savedAt: '2026-12-14T04:10:29.497Z', playtimeS: 153, slot: 'auto', ...descriptor },
    data: { meta: { seed: 3119504061, createdAt: '', playtimeS: 153 },
      player: { credits: 5404, ownedShips: [{ defId: 'ship_wasp' }] },
      entities: { player: { type: 'ship', data: { defId: 'ship_wasp' } } },
      world: { currentSectorId: 'sector_ceres_belt' }, ...data },
  }).json;
}
const OTHER_AUTO = flight({ slot: 'auto', savedAt: '2026-12-14T07:00:00.000Z', playtimeS: 160, credits: 6100 });
const QUICK2 = flight({ slot: 'quick', savedAt: '2026-12-14T05:30:00.000Z', playtimeS: 210, credits: 5600 });
const EARLIER_AUTO = flight({ slot: 'auto', savedAt: '2026-12-14T03:00:00.000Z', playtimeS: 55, credits: 5100 });

// legacyFlight L8 size gate. Mutant: delete L8 -> number/null fall through to
// bad_format/no_save instead of import_too_large.
test('(x22r-legacy) size gate refuses oversized and non-string input', async () => {
  assert.deepEqual(await prepareLegacyFlight(12345), { reason: 'import_too_large' });
  assert.deepEqual(await prepareLegacyFlight(null), { reason: 'import_too_large' });
  assert.deepEqual(await prepareLegacyFlight('x'.repeat(SAVE_IMPORT_MAX_BYTES + 1)), { reason: 'import_too_large' });
});

// legacyFlight L8 boundary + saveWorker L30-53 UTF-8 walk. The gate is
// saveImportByteLength(raw) > SAVE_IMPORT_MAX_BYTES (12 MiB = 12582912,
// saveWorker.js:25 aliased at :326): byte length EXACTLY at the limit
// passes to decode/prepare (here the plain non-JSON probes then refuse as
// parse_failed at L12), limit+1 refuses. saveImportByteLength has two
// early outs before the per-unit walk (L38-52): L35 length > MAX refuses
// outright; L36 3*length <= MAX returns .length without walking (sound
// for the gate only because bytes <= 3*length <= MAX there). Which path
// decides each case below:
//   * ASCII exact 'x' x MAX — length == bytes == MAX, 3*length = 3*MAX
//     > MAX: neither early out decides, the walk lands exactly on MAX.
//     Kills `>` -> `>=` at legacyFlight L8 and at the walk's early
//     return, saveWorker L50.
//   * 'é' U+00E9 2 bytes/unit — MAX/2 units == MAX bytes, length MAX/2,
//     3*length = 3MAX/2 > MAX: walk decides exact and over; the
//     over-limit probe kills a length-for-bytes walk mutant (L38-52
//     returning .length ~MAX/2 would pass the gate).
//   * '€' U+20AC 3 bytes/unit, OVER-limit only — MAX/3+1 units == MAX+3
//     bytes, length MAX/3+1, 3*length = MAX+3 > MAX: walk decides and
//     kills the length-for-bytes mutant. (The pure-€ exact string,
//     length MAX/3, has 3*length == MAX, so L36 returns .length WITHOUT
//     walking — it exercises neither the walk nor the `>=` mutants, so
//     it is not used as an exact case here.)
//   * Mixed exact, walk-forcing — 'x' x MAX/4 + 'é' x MAX/12 +
//     '€' x MAX/12 + '😀' x MAX/12:
//       bytes  = MAX/4 + 2*(MAX/12) + 3*(MAX/12) + 4*(MAX/12)
//              = MAX/4 + MAX/6 + MAX/4 + MAX/3 = MAX exactly
//       length = MAX/4 + MAX/12 + MAX/12 + 2*(MAX/12) = 7MAX/12
//       3*length = 7MAX/4 > MAX (and length <= MAX), so L35/L36 cannot
//     decide: the walk at L38-52 runs, pays 1/2/3/4 bytes per unit
//     (surrogate pair = 4, L42-46), and lands exactly on MAX. Kills
//     `>` -> `>=` at BOTH legacyFlight L8 and saveWorker L50 through
//     the walked path.
//   * '😀' U+1F600 2 UTF-16 units, 4 bytes — MAX/4 units == MAX bytes,
//     length MAX/2, 3*length = 3MAX/2 > MAX: walk decides; +1 unit over.
//     Also kills a walk that mis-counts surrogate pairs as 3+3 bytes
//     (L42-46 pays 4).
test('(x22r-legacy) size gate: exact byte limit passes, limit+1 refuses, multibyte counted as UTF-8 bytes (L8)', async () => {
  const MAX = SAVE_IMPORT_MAX_BYTES;
  assert.deepEqual(await prepareLegacyFlight('x'.repeat(MAX)), { ok: false, reason: 'parse_failed' },
    'ASCII byte length == limit passes the gate (>) and reaches prepare');

  const twoByte = 'é'; // U+00E9: 1 UTF-16 unit, 2 UTF-8 bytes
  assert.deepEqual(await prepareLegacyFlight(twoByte.repeat(MAX / 2)), { ok: false, reason: 'parse_failed' },
    '2-byte units totalling exactly MAX bytes pass');
  assert.deepEqual(await prepareLegacyFlight(twoByte.repeat(MAX / 2 + 1)), { reason: 'import_too_large' },
    '2-byte units at MAX+2 bytes refuse although .length is ~MAX/2');

  const threeByte = '€'; // U+20AC: 1 unit, 3 bytes (over-limit walk probe only; see header)
  assert.deepEqual(await prepareLegacyFlight(threeByte.repeat(MAX / 3 + 1)), { reason: 'import_too_large' },
    '3-byte units at MAX+3 bytes refuse although .length is ~MAX/3');

  // Mixed-unit exact total forcing the walk (arithmetic in header above):
  // bytes == MAX exactly while 3*length = 7MAX/4 > MAX.
  const mixedExact =
    'x'.repeat(MAX / 4) + twoByte.repeat(MAX / 12) + threeByte.repeat(MAX / 12) + '😀'.repeat(MAX / 12);
  assert.deepEqual(await prepareLegacyFlight(mixedExact), { ok: false, reason: 'parse_failed' },
    'mixed 1/2/3/4-byte units totalling exactly MAX bytes pass through the walked path');

  const fourByte = '😀'; // U+1F600: surrogate pair, 2 units, 4 bytes
  assert.deepEqual(await prepareLegacyFlight(fourByte.repeat(MAX / 4)), { ok: false, reason: 'parse_failed' },
    '4-byte surrogate pairs totalling exactly MAX bytes pass (walk pays 4 per pair, L42-46)');
  assert.deepEqual(await prepareLegacyFlight(fourByte.repeat(MAX / 4 + 1)), { reason: 'import_too_large' },
    '4-byte pairs at MAX+4 bytes refuse although .length is ~MAX/2');
});

// legacyFlight L9-10 decode refusal: L10 returns the decode result verbatim
// ({ ok: false, reason } from decodeSaveEnvelopeText). Mutant: drop the
// !decoded.ok return -> restorePrepareSaveJson(undefined) answers no_save.
test('(x22r-legacy) decode refusal surfaces verbatim (L10)', async () => {
  const raw = JSON.stringify({ fmt: 'spaceface-save-gz', gz: 1, version: 32, savedAt: null, checksum: null,
    payload: Buffer.from('not gzip at all', 'utf8').toString('base64') });
  assert.deepEqual(await prepareLegacyFlight(raw), { ok: false, reason: 'gz_decode_failed' });
});

// legacyFlight L11-12 prepare refusal: L12 returns the prepare result verbatim
// ({ ok: false, reason } from restorePrepareSaveJson). Mutant: drop the
// !prepared.ok return -> slotCardFromEnvelopeData(env.slot) throws on undefined env.
test('(x22r-legacy) prepare refusals surface verbatim (L12)', async () => {
  assert.deepEqual(await prepareLegacyFlight('not json{{'), { ok: false, reason: 'parse_failed' });
  assert.deepEqual(await prepareLegacyFlight('{}'), { ok: false, reason: 'bad_format' });
  assert.deepEqual(await prepareLegacyFlight(''), { ok: false, reason: 'no_save' });
});

// legacyFlight L15 card date/playtime gate. Mutant: drop L15 -> both envelopes
// below prepare successfully instead of bad_format.
test('(x22r-legacy) card gate refuses bad savedAt and negative playtime (L15)', async () => {
  assert.deepEqual(await prepareLegacyFlight(x22Envelope({ descriptor: { savedAt: 'not-a-date' } })), { reason: 'bad_format' });
  assert.deepEqual(await prepareLegacyFlight(x22Envelope({ descriptor: { playtimeS: -5 } })), { reason: 'bad_format' });
});

// legacyFlight L18 migration gate + exact-text return (L24). Mutants: drop L18
// -> cinderglass-invalid envelope prepares; migrate in place -> text !== raw.
test('(x22r-legacy) migration failure refuses; v26 migrates and returns exact text (L18)', async () => {
  const badJob = x22Envelope({ data: { world: { currentSectorId: 'sector_ceres_belt', cinderglassJob: { phase: 'bogus' } } } });
  assert.deepEqual(await prepareLegacyFlight(badJob), { reason: 'migration_failed' });
  const v26 = x22Envelope({ descriptor: { version: 26, savedAt: '2026-12-13T20:13:16.571Z', playtimeS: 726 },
    data: { meta: { seed: 1987801208, createdAt: '', playtimeS: 726 },
      player: { credits: 5000, ownedShips: [{ defId: 'ship_kestrel' }] },
      entities: { player: { type: 'ship', data: { defId: 'ship_kestrel' } } },
      world: { currentSectorId: 'sector_helios_prime' } } });
  const prepared = await prepareLegacyFlight(v26);
  assert.equal(prepared.reason, undefined, 'v26 envelope migrates through the chain');
  assert.equal(prepared.text, v26, 'exact original text returned, migration touches only the parsed copy');
  assert.equal(prepared.card.version, 26);
  assert.equal(prepared.card.playtimeS, 726);
});

// legacyFlight L19-20 content check. Mutant: drop L19-20 -> retired-sector
// envelope (which restorePrepareSaveJson does not refuse) prepares.
test('(x22r-legacy) content check refuses retired sector (L19-20)', async () => {
  const raw = x22Envelope({ data: { world: { currentSectorId: 'sector_retired_x22' } } });
  assert.deepEqual(await prepareLegacyFlight(raw), { reason: 'older_version' });
});

// legacyFlight L22-23 identity fallbacks + createdAt. Mutants: reorder/drop a
// fallback -> wrong identity branch; ignore meta.createdAt -> '' in the seed pair.
test('(x22r-legacy) identity fallbacks: meta.campaignId, env.campaignId, seed+createdAt, checksum pair (L22-23)', async () => {
  const meta = { seed: 3119504061, createdAt: '', playtimeS: 153 };
  const byMeta = await prepareLegacyFlight(x22Envelope({ data: { meta: { ...meta, campaignId: 'camp-meta-1' } } }));
  assert.equal(byMeta.identity, 'camp-meta-1');
  const byEnv = await prepareLegacyFlight(x22Envelope({ descriptor: { campaignId: 'camp-env-1' } }));
  assert.equal(byEnv.identity, 'camp-env-1', 'envelope campaignId when meta has none');
  const both = await prepareLegacyFlight(x22Envelope({ descriptor: { campaignId: 'camp-env-1' },
    data: { meta: { ...meta, campaignId: 'camp-meta-1' } } }));
  assert.equal(both.identity, 'camp-meta-1', 'meta.campaignId wins over envelope');
  const dated = await prepareLegacyFlight(x22Envelope({ data: { meta: { seed: 4242, createdAt: '2026-01-02T03:04:05.000Z', playtimeS: 153 } } }));
  assert.deepEqual(dated.identity, [4242, '2026-01-02T03:04:05.000Z'], 'integer seed pairs with envelope-independent createdAt');
  const rawFloat = x22Envelope({ data: { meta: { seed: 1.5, createdAt: '2026-01-02T03:04:05.000Z', playtimeS: 153 } } });
  const byChecksum = await prepareLegacyFlight(rawFloat);
  assert.deepEqual(byChecksum.identity, ['2026-12-14T04:10:29.497Z', JSON.parse(rawFloat).checksum],
    'non-integer seed falls back to [savedAt, checksum]');
  const rawSeedless = x22Envelope({ data: { meta: { createdAt: '', playtimeS: 153 } } });
  const seedless = await prepareLegacyFlight(rawSeedless);
  assert.deepEqual(seedless.identity, ['2026-12-14T04:10:29.497Z', JSON.parse(rawSeedless).checksum]);
});

// importOnce L77-78 + L148: a slot holding DIFFERENT bytes refuses the insert
// (false), so the flight falls to the next candidate instead of being dropped.
// Mutant `if (existing) return true` -> auto-2 / earlier- slot never appears.
test('(x22r-import) existing different bytes: auto falls to auto-2, quick falls to earlier- (L78/L148)', async t => {
  const { store } = await campaignStore(t);
  await runImport(store, { localStorage: fakeStorage({ 'sf.save.auto': AUTO, 'sf.save.quick': QUICK }) });
  const [campaignId] = await store.campaignIds();
  assert.ok(campaignId);
  await runImport(store, { spacefaceShell: {}, localStorage: fakeStorage({ 'sf.save.auto': OTHER_AUTO, 'sf.save.quick': QUICK2 }) });
  assert.equal(await payloadText(store, campaignId, 'auto'), AUTO, 'incumbent auto bytes untouched');
  assert.equal((await store.campaign(campaignId).read('auto')).header.generation, 1);
  assert.equal(await payloadText(store, campaignId, 'auto-2'), OTHER_AUTO, 'different auto flight lands in auto-2, not dropped');
  assert.equal(await payloadText(store, campaignId, 'quick'), QUICK, 'incumbent quick bytes untouched');
  const earlier = 'earlier-' + sha256Hex(QUICK2).slice(0, 16);
  assert.equal(await payloadText(store, campaignId, earlier), QUICK2, 'different quick flight lands in earlier-<hash16>');
  assert.equal((await store.campaign(campaignId).read(earlier)).header.card.slot, earlier);
});

// importOnce L85-88 concurrent race: the loser's write reports
// 'Save generation changed' after the winner landed; insert re-reads and
// converges on the winner's bytes. Mutants: rethrow -> import rejects;
// return false -> spurious auto-2; return true -> different winner hides loser.
test('(x22r-import) generation-changed race re-reads winner: same bytes converge, different bytes fall through (L85-88)', async t => {
  const same = await campaignStore(t);
  let racedSame = false;
  const guardedSame = createSaveFileStore(async message => {
    if (!racedSame && message.op === 'write' && message.kind === 'campaign' && message.slot === 'auto') {
      racedSame = true;
      await same.request(message); // winner lands identical bytes first
      throw new Error('Save generation changed');
    }
    return same.request(message);
  });
  await runImport(guardedSame, { localStorage: fakeStorage({ 'sf.save.auto': AUTO }) });
  const [sameId] = await guardedSame.campaignIds();
  assert.ok(sameId);
  assert.equal(await payloadText(guardedSame, sameId, 'auto'), AUTO, 'same-bytes winner accepted after re-read');
  assert.deepEqual((await guardedSame.campaign(sameId).list()).map(r => r.slot), ['auto'],
    'no spurious auto-2/earlier- copy from the raced insert');

  const diff = await campaignStore(t);
  const expectedId = 'legacy-' + sha256Hex(JSON.stringify([3119504061, ''])).slice(0, 32);
  const winner = await prepareLegacyFlight(OTHER_AUTO);
  let racedDiff = false;
  const guardedDiff = createSaveFileStore(async message => {
    if (!racedDiff && message.op === 'write' && message.kind === 'campaign' && message.slot === 'auto') {
      racedDiff = true;
      await diff.store.campaign(expectedId).write('auto',
        { kind: 'campaign', campaignId: expectedId, schema: winner.card.version, gameVersion: 'legacy',
          savedAt: winner.card.savedAt, generation: 1, playtime: winner.card.playtimeS,
          card: { ...winner.card, slot: 'auto' } },
        new TextEncoder().encode(winner.text), null);
      throw new Error('Save generation changed');
    }
    return diff.request(message);
  });
  await runImport(guardedDiff, { localStorage: fakeStorage({ 'sf.save.auto': AUTO }) });
  assert.deepEqual(await guardedDiff.campaignIds(), [expectedId]);
  assert.equal(await payloadText(guardedDiff, expectedId, 'auto'), OTHER_AUTO, 'different-bytes winner kept');
  assert.equal(await payloadText(guardedDiff, expectedId, 'auto-2'), AUTO, 'loser re-read as different and falls to auto-2');
});

// importOnce L167/L207: a failing legacy() source is NOT marked done; the
// failure rethrows after the marker write so the next launch retries disk.
// Mutant done.add('disk') on failure -> marker claims disk after run 1.
test('(x22r-import) legacy() failure is not marked done and retries (L167-168/L207)', async t => {
  const { request } = await campaignStore(t);
  let failLegacy = true;
  const guarded = createSaveFileStore(message => {
    if (failLegacy && message.op === 'legacy') throw new Error('legacy disk blocked');
    return request(message);
  });
  await assert.rejects(runImport(guarded, { localStorage: fakeStorage({ 'sf.save.auto': AUTO }) }), /legacy disk blocked/);
  let marker = await markerOf(guarded);
  assert.deepEqual(marker.body.sources, ['browser'], 'disk absent from done after its failure');
  const [campaignId] = await guarded.campaignIds();
  assert.equal(await payloadText(guarded, campaignId, 'auto'), AUTO, 'browser flight still imported on the failed run');
  failLegacy = false;
  await runImport(guarded, { localStorage: fakeStorage({ 'sf.save.auto': AUTO }) });
  marker = await markerOf(guarded);
  assert.deepEqual([...marker.body.sources].sort(), ['browser', 'disk'], 'retry rescans disk and completes the marker');
});

// importOnce L170-175: a throwing browser source (localStorage getter) is NOT
// marked done either. Mutant done.add(origin) on failure -> origin claimed.
test('(x22r-import) browser source failure is not marked done and retries (L172-175)', async t => {
  const { store } = await campaignStore(t);
  await assert.rejects(
    runImport(store, { spacefaceShell: {}, get localStorage() { throw new Error('ls blocked'); } }), /ls blocked/);
  let marker = await markerOf(store);
  assert.deepEqual(marker.body.sources, ['disk'], 'electron absent from done after its failure');
  assert.deepEqual(await store.campaignIds(), [], 'nothing imported from the blocked source');
  await runImport(store, { spacefaceShell: {}, localStorage: fakeStorage({ 'sf.save.quick': QUICK }) });
  marker = await markerOf(store);
  assert.deepEqual([...marker.body.sources].sort(), ['disk', 'electron'], 'healthy retry imports and completes');
  const [campaignId] = await store.campaignIds();
  assert.equal(await payloadText(store, campaignId, 'quick'), QUICK);
});

// importOnce L65-66/L71: one pointer row throwing inside browserRows does not
// abort the scan — the failure is captured (L66), the loop CONTINUES to the
// rows after the pointer, and the failure rethrows only at the end (L71);
// the origin stays undone for retry. The pointer key is inserted FIRST, so
// both plain rows sit after it in scan order. Mutants: immediate rethrow at
// L66 loses the post-pointer AUTO/QUICK rows; drop L71 -> no rejection;
// mark done -> marker claims browser.
test('(x22r-import) pointer failure mid-scan keeps collected rows, rethrows at end, retries (L66/L71)', async t => {
  const { store } = await campaignStore(t);
  const pointer = { slot: 'auto', generation: 1, sha256: '0'.repeat(64), bytes: 10 };
  const ls = fakeStorage({ 'sf.savepointer.v1.auto': JSON.stringify(pointer), 'sf.save.auto': AUTO, 'sf.save.quick': QUICK });
  await assert.rejects(runImport(store, { localStorage: ls, indexedDB: { open() { throw new Error('idb blocked'); } } }), /idb blocked/);
  const [campaignId] = await store.campaignIds();
  assert.equal(await payloadText(store, campaignId, 'auto'), AUTO, 'post-pointer AUTO row collected despite the failing pointer ahead of it');
  assert.equal(await payloadText(store, campaignId, 'quick'), QUICK, 'post-pointer QUICK row collected — scan continued past the failure (L66 catch, L71 deferred throw)');
  assert.deepEqual((await markerOf(store)).body.sources, ['disk'], 'browser origin not marked done');
  await runImport(store, { localStorage: ls, indexedDB: fakeIndexedDB(new Map()) });
  assert.deepEqual([...(await markerOf(store)).body.sources].sort(), ['browser', 'disk'], 'retry with a working IDB completes');
});

// importOnce L187-190 tombstones + L136-137 skip. Mutants: ignore tombstones
// -> deleted flights resurrect; drop the savePrefix+name operand -> the
// recovery flight below resurrects through its save-prefix tombstone.
test('(x22r-import) tombstones block resurrection incl. cross-prefix; older tombstone does not (L136-137/L187-190)', async t => {
  const { store } = await campaignStore(t);
  const deletedQuick = '2026-12-14T06:00:00.000Z'; // after QUICK savedAt 05:00
  const deletedAuto = '2026-12-14T06:30:00.000Z'; // after OLD savedAt 04:09
  await runImport(store, { localStorage: fakeStorage({
    'sf.save.quick': QUICK,
    'sf.save.deleted.quick': JSON.stringify({ deletedAt: deletedQuick }),
    'sf.recovery.auto': OLD,
    'sf.save.deleted.auto': JSON.stringify({ deletedAt: deletedAuto }),
  }) });
  assert.deepEqual(await store.campaignIds(), [], 'both tombstoned flights refused');
  assert.deepEqual(Object.fromEntries((await markerOf(store)).body.deleted), {
    'sf.save.quick': Date.parse(deletedQuick),
    'sf.save.auto': Date.parse(deletedAuto),
  }, 'tombstone targets and instants persisted in the marker');

  const { store: store2 } = await campaignStore(t);
  await runImport(store2, { localStorage: fakeStorage({
    'sf.save.quick': QUICK,
    'sf.save.deleted.quick': JSON.stringify({ deletedAt: '2026-12-14T04:00:00.000Z' }),
  }) });
  const [campaignId2] = await store2.campaignIds();
  assert.equal(await payloadText(store2, campaignId2, 'quick'), QUICK, 'tombstone older than the flight does not block it');
});

// importOnce tombstone disjuncts, hand-derived from the key construction:
// storageKeys savePrefix 'sf.save.', recoveryPrefix 'sf.recovery.',
// tombstoneInfix 'deleted.'. L187-188 recognize BOTH 'sf.save.deleted.*' and
// 'sf.recovery.deleted.*'; L189 strips the infix, so the recovery tombstone
// lands in `deleted` under its recovery key 'sf.recovery.auto'. At L134-137
// name is the bare slot ('auto' for both prefixes) and the block test is
// max(deleted.get(originalKey), deleted.get('sf.save.' + name)) >= savedAt.
// Mutants killed per case below: drop the L136 first operand -> case 1
// resurrects; drop the L188 recovery disjunct -> case 1 resurrects (the
// tombstone row falls through to flights at L191 instead); make the second
// operand read the recovery prefix (symmetric) -> case 2 wrongly blocks;
// drop the 'recovered' exemption (L136 first conjunct) -> case 3 blocks;
// flip >= to > -> case 4 (exact-ms equality) imports.
test('(x22r-import) recovery tombstone blocks recovery flight only; recovered exempt; equal-ms tombstone blocks (L136/L187-190)', async t => {
  // Case 1: recovery flight blocked by its recovery tombstone (first operand).
  const { store: s1 } = await campaignStore(t);
  await runImport(s1, { localStorage: fakeStorage({
    'sf.recovery.auto': OLD,
    'sf.recovery.deleted.auto': JSON.stringify({ deletedAt: '2026-12-14T06:30:00.000Z' }),
  }) });
  assert.deepEqual(await s1.campaignIds(), [], 'recovery flight blocked by sf.recovery.deleted.auto — first operand deleted.get(sf.recovery.auto) (L136)');
  assert.deepEqual(Object.fromEntries((await markerOf(s1)).body.deleted),
    { 'sf.recovery.auto': Date.parse('2026-12-14T06:30:00.000Z') },
    'recovery tombstone target is the recovery key (L189 infix strip)');

  // Case 2: the same recovery tombstone alone does NOT block a save flight.
  // For key 'sf.save.auto' both operands collapse to deleted.get('sf.save.auto')
  // — the recovery entry is never consulted — pinning the asymmetry.
  const { store: s2 } = await campaignStore(t);
  await runImport(s2, { localStorage: fakeStorage({
    'sf.save.auto': AUTO,
    'sf.recovery.deleted.auto': JSON.stringify({ deletedAt: '2026-12-14T06:30:00.000Z' }),
  }) });
  const [id2] = await s2.campaignIds();
  assert.equal(await payloadText(s2, id2, 'auto'), AUTO,
    'save flight imports beside a recovery tombstone alone (both L136 operands read sf.save.auto)');

  // Case 3: 'recovered' exemption. The disk legacy() lane yields the bare
  // 'recovered' key (saveFileHost) and L134 takes name from card.slot; even
  // with a newer sf.save.deleted.auto tombstone the flight imports.
  const { request } = await campaignStore(t);
  const guarded = createSaveFileStore(message =>
    message.op === 'legacy' ? [['recovered', AUTO]] : request(message));
  await runImport(guarded, { localStorage: fakeStorage({
    'sf.save.deleted.auto': JSON.stringify({ deletedAt: '2026-12-14T06:30:00.000Z' }),
  }) });
  const [id3] = await guarded.campaignIds();
  assert.equal(await payloadText(guarded, id3, 'auto'), AUTO,
    "'recovered' flight exempt from the tombstone block (L136 key !== 'recovered')");
  assert.ok(Object.fromEntries((await markerOf(guarded)).body.deleted)['sf.save.auto'],
    'the tombstone itself was still recorded in the marker');

  // Case 4: exact-ms equality blocks (>= at L136, not >). QUICK savedAt is
  // '2026-12-14T05:00:00.000Z'; a tombstone at that same instant blocks it.
  const { store: s4 } = await campaignStore(t);
  await runImport(s4, { localStorage: fakeStorage({
    'sf.save.quick': QUICK,
    'sf.save.deleted.quick': JSON.stringify({ deletedAt: '2026-12-14T05:00:00.000Z' }),
  }) });
  assert.deepEqual(await s4.campaignIds(), [], 'tombstone at exactly the flight savedAt ms blocks (>= L136)');
});

// importOnce L123-130: RangeError from prepare becomes bad_format, any other
// prepare verdict quarantines the raw row verbatim under its digest slot.
// Mutants: rethrow RangeError -> crash; swallow non-RangeError -> silent drop;
// change the reason mapping -> wrong quarantine card.
test('(x22r-import) quarantine: RangeError maps to bad_format, malformed keeps its reason, other throws escape (L123-130)', async t => {
  const { store } = await campaignStore(t);
  const rangeRaw = 'RAISE_RANGE_RAW';
  const malformed = 'not json{{';
  const prepare = async (raw) => {
    if (raw === rangeRaw) throw new RangeError('decoding blew past the ceiling');
    return prepareLegacyFlight(raw);
  };
  await importFromStore(store, { localStorage: fakeStorage({ 'sf.save.auto': rangeRaw, 'sf.save.quick': malformed }) }, prepare);
  const rows = await store.quarantine().list();
  assert.deepEqual(rows.map(r => r.slot).sort(), [sha256Hex(rangeRaw), sha256Hex(malformed)].sort(),
    'quarantine slots are the sha256 digests of the raw rows');
  const bySlot = new Map(rows.map(r => [r.slot, r.header.card]));
  assert.deepEqual(bySlot.get(sha256Hex(rangeRaw)), { key: 'sf.save.auto', reason: 'bad_format' });
  assert.deepEqual(bySlot.get(sha256Hex(malformed)), { key: 'sf.save.quick', reason: 'parse_failed' });
  assert.equal(decoder.decode((await store.quarantine().read(sha256Hex(rangeRaw))).payload), rangeRaw, 'raw row preserved verbatim');
  assert.equal(decoder.decode((await store.quarantine().read(sha256Hex(malformed))).payload), malformed);
  assert.deepEqual(await store.campaignIds(), [], 'refused flights never reach campaigns');

  const { store: store2 } = await campaignStore(t);
  await assert.rejects(importFromStore(store2, { localStorage: fakeStorage({ 'sf.save.auto': AUTO }) },
    async () => { throw new TypeError('prepare exploded'); }), /prepare exploded/,
    'non-RangeError prepare failures rethrow instead of quarantining (L124)');
  assert.deepEqual(await store2.quarantine().list(), []);
});

// importOnce L140-148 dedupe + newest-first sort + earlier- fallback, asserted
// as an explicit slot->bytes mapping (no playtime sorting in the test).
// Mutants: no dedupe -> fingerprint missing from marker seen; no sort -> OLD
// (inserted first) takes 'auto'; no fallback -> overflow flight dropped.
test('(x22r-import) dedupe, newest-first order and earlier- fallback land an exact slot mapping (L140-148)', async t => {
  const { store } = await campaignStore(t);
  await runImport(store, { localStorage: fakeStorage({
    'sf.recovery.auto': OLD,        // older flight, scanned first
    'sf.save.auto': AUTO,           // newer flight, same campaign
    'sf.recovery.index': AUTO,      // exact duplicate of AUTO under the older-autosave key
    'sf.save.quick': QUICK,
    'sf.recovery.quick': QUICK2,    // different bytes for the same quick slot
  }) });
  const [campaignId] = await store.campaignIds();
  assert.ok(campaignId);
  const earlierQuick = 'earlier-' + sha256Hex(QUICK).slice(0, 16);
  assert.deepEqual((await store.campaign(campaignId).list()).map(r => r.slot).sort(),
    ['auto', 'auto-2', earlierQuick, 'quick'].sort(), 'exact slot set');
  assert.equal(await payloadText(store, campaignId, 'auto'), AUTO, 'newest flight wins the auto slot despite scan order');
  assert.equal(await payloadText(store, campaignId, 'auto-2'), OLD, 'older flight takes the next auto candidate');
  assert.equal(await payloadText(store, campaignId, 'quick'), QUICK2, 'newer quick flight wins the quick slot');
  assert.equal(await payloadText(store, campaignId, earlierQuick), QUICK, 'overflow (older) quick bytes land in earlier-<hash16>');
  const seen = (await markerOf(store)).body.seen;
  assert.ok(seen.includes('auto:' + sha256Hex(AUTO)), 'duplicate AUTO fingerprint recorded once in seen (L140-142)');
  assert.ok(seen.includes('auto:' + sha256Hex(OLD)), 'OLD fingerprint recorded');
  assert.equal(seen.filter(f => f === 'auto:' + sha256Hex(AUTO)).length, 1, 'no second marker entry for the duplicate');
});

// importOnce L140-142 dedupe guard across runs. Mechanism, hand-derived:
// fingerprint = slot + ':' + sha256(text) (L138-140); run 1 persists it via
// the marker `seen` list (L177 seeds from marker.seen, L200 writes it back).
// Run 2 is a NEW origin (electron — same origin early-returns at L163), so it
// rescans and re-encounters the SAME source text: seen.has(fingerprint) hits
// (L141) and the flight is skipped before the insert loop (L146-151). The
// guard only bites when the DESTINATION incumbent has changed in between:
// with the guard dropped, insert() finds different bytes at 'auto' (L78
// returns false) and falls through to auto-2 (L147-149), recollecting the
// flight beside the changed incumbent. (Changed SOURCE bytes get a new
// fingerprint by construction — L138 hashes the text — so they legitimately
// recollect via L148; that path is pinned by the existing-different-bytes
// test above. This pin is the persisted-seen + changed-incumbent half.)
// Mutant: drop L141 -> run 2 writes AUTO into auto-2.
test('(x22r-import) persisted seen guard skips a rescanned flight whose incumbent changed (L140-142/L146-151)', async t => {
  const { store } = await campaignStore(t);
  await runImport(store, { localStorage: fakeStorage({ 'sf.save.auto': AUTO }) });
  const [campaignId] = await store.campaignIds();
  assert.ok(campaignId);
  assert.ok((await markerOf(store)).body.seen.includes('auto:' + sha256Hex(AUTO)),
    'run 1 persisted the AUTO fingerprint in marker seen (L177/L200)');
  // Incumbent changes between runs: the destination 'auto' slot now holds
  // different (newer) flight bytes, overwritten unconditionally.
  const winner = await prepareLegacyFlight(OTHER_AUTO);
  await store.campaign(campaignId).write('auto',
    { kind: 'campaign', campaignId, schema: winner.card.version, gameVersion: 'legacy',
      savedAt: winner.card.savedAt, generation: 2, playtime: winner.card.playtimeS,
      card: { ...winner.card, slot: 'auto' } },
    new TextEncoder().encode(winner.text));
  assert.equal(await payloadText(store, campaignId, 'auto'), OTHER_AUTO, 'incumbent changed before run 2');

  await runImport(store, { spacefaceShell: {}, localStorage: fakeStorage({ 'sf.save.auto': AUTO }) });
  assert.equal(await payloadText(store, campaignId, 'auto'), OTHER_AUTO,
    'guard skipped the rescanned flight: changed incumbent bytes NOT recollected over');
  assert.deepEqual((await store.campaign(campaignId).list()).map(r => r.slot), ['auto'],
    'no auto-2 copy — the L141 skip is what the guard-dropped mutant loses');
  assert.equal(await store.campaign(campaignId).read('auto-2'), null);
});

// importOnce pointerRows edges. Mutants: ignore upgrade abort -> hang/no abort;
// drop L48 -> gen0/fractional/mismatched receipts import; garbled pointer throws.
test('(x22r-import) pointerRows: upgrade aborts cleanly; gen<1, fractional, slot-mismatch and garbled receipts refuse (L29/L32/L48)', async t => {
  const { store } = await campaignStore(t);
  let aborted = false;
  const upgradingIdb = { open(name) {
    assert.equal(name, 'spaceface-save-blobs');
    const req = { result: {}, transaction: { abort() { aborted = true; } } };
    queueMicrotask(() => req.onupgradeneeded());
    return req;
  } };
  const pointer = { slot: 'auto', generation: 1, sha256: '0'.repeat(64), bytes: 10 };
  await runImport(store, { indexedDB: upgradingIdb, localStorage: fakeStorage({ 'sf.savepointer.v1.auto': JSON.stringify(pointer) }) });
  assert.equal(aborted, true, 'upgrade transaction aborted (L32)');
  assert.deepEqual(await store.campaignIds(), [], 'upgrade-aborted database yields no rows');

  const cases = [
    ['generation 0', (rows) => blobRow(rows, 'primary', 0, AUTO)],
    ['fractional generation', (rows) => blobRow(rows, 'primary', 2.5, AUTO)],
    ['receipt slot mismatch', (rows) => { const p = blobRow(rows, 'primary', 3, AUTO); p.slot = 'quick'; return p; }],
  ];
  for (const [name, setup] of cases) {
    const { store: caseStore } = await campaignStore(t);
    const rows = new Map();
    const receipt = setup(rows);
    await runImport(caseStore, { indexedDB: fakeIndexedDB(rows), localStorage: fakeStorage({ 'sf.savepointer.v1.auto': JSON.stringify(receipt) }) });
    assert.deepEqual(await caseStore.campaignIds(), [], name + ' receipt refused');
  }

  const { store: garbled } = await campaignStore(t);
  await runImport(garbled, { indexedDB: fakeIndexedDB(new Map()), localStorage: fakeStorage({ 'sf.savepointer.v1.auto': 'not-json{{' }) });
  assert.deepEqual(await garbled.campaignIds(), [], 'unparseable pointer yields no rows (L29)');
});

// importOnce pointerRows L49-52 ordering + byte length. Mutants: >= relaxed to
// > -> equal-generation recovery imports; byte check dropped -> AUTO imports
// beside OLD; order check dropped -> increasing recovery imports.
test('(x22r-import) pointerRows: equal generations rejected, byte-length verified, decreasing order enforced (L49-52)', async t => {
  const byteLen = (s) => new TextEncoder().encode(s).byteLength;

  const { store: eqStore } = await campaignStore(t);
  const eqRows = new Map();
  blobRow(eqRows, 'primary', 4, OLD); // decoy physical copy, generation never matched
  const eqRecovery = blobRow(eqRows, 'recovery', 3, OLD);
  const eqOlder = blobRow(eqRows, 'older', 2, EARLIER_AUTO);
  const eqPointer = { slot: 'auto', generation: 3, sha256: sha256Hex(AUTO), bytes: byteLen(AUTO), recovery: eqRecovery, older: eqOlder };
  await runImport(eqStore, { indexedDB: fakeIndexedDB(eqRows), localStorage: fakeStorage({ 'sf.savepointer.v1.auto': JSON.stringify(eqPointer) }) });
  const [eqId] = await eqStore.campaignIds();
  assert.deepEqual((await eqStore.campaign(eqId).list()).map(r => r.slot), ['auto'], 'equal-generation recovery refused');
  assert.equal(await payloadText(eqStore, eqId, 'auto'), EARLIER_AUTO, 'only the strictly older published receipt imports');

  const { store: byteStore } = await campaignStore(t);
  const byteRows = new Map();
  const bytePointer = blobRow(byteRows, 'primary', 3, AUTO);
  bytePointer.bytes += 1; // hash still matches; the length claim does not
  bytePointer.recovery = blobRow(byteRows, 'recovery', 2, OLD);
  await runImport(byteStore, { indexedDB: fakeIndexedDB(byteRows), localStorage: fakeStorage({ 'sf.savepointer.v1.auto': JSON.stringify(bytePointer) }) });
  const [byteId] = await byteStore.campaignIds();
  assert.deepEqual((await byteStore.campaign(byteId).list()).map(r => r.slot), ['auto'], 'byte-length mismatch refuses gen3');
  assert.equal(await payloadText(byteStore, byteId, 'auto'), OLD, 'valid gen2 recovery still imports');

  const { store: incStore } = await campaignStore(t);
  const incRows = new Map();
  const incNewer = blobRow(incRows, 'primary', 3, AUTO);
  const incPointer = blobRow(incRows, 'recovery', 2, OLD);
  incPointer.recovery = incNewer; // generation rises 2 -> 3
  await runImport(incStore, { indexedDB: fakeIndexedDB(incRows), localStorage: fakeStorage({ 'sf.savepointer.v1.auto': JSON.stringify(incPointer) }) });
  const [incId] = await incStore.campaignIds();
  assert.deepEqual((await incStore.campaign(incId).list()).map(r => r.slot), ['auto'], 'increasing recovery refused');
  assert.equal(await payloadText(incStore, incId, 'auto'), OLD);
});

// importOnce pointerRows L52 byte-length check with multibyte payload.
// bytes.byteLength (UTF-8) !== receipt.bytes refuses. The payload carries
// 2/3/4-byte sequences (in meta.createdAt, an unvalidated string carrying
// the identity pair) so decoded .length != byteLength. Pair of stores:
//   * receipt.bytes = true byteLength -> imports. A .length mutant
//     (.length !== byteLength) would refuse it and dies.
//   * receipt.bytes = decoded .length -> refuses. The .length mutant
//     would accept it and dies; so would a dropped byte check (the ASCII
//     byte test above cannot see that swap — there .length == byteLength).
test('(x22r-import) pointer byte-length is UTF-8 bytes, not decoded length, for multibyte payloads (L52)', async t => {
  const mbText = x22Envelope({ data: { meta: { seed: 3119504061, createdAt: 'héllo-€😀-ü', playtimeS: 153 } } });
  const mbBytes = new TextEncoder().encode(mbText).byteLength;
  assert.notEqual(mbBytes, mbText.length, 'fixture sanity: multibyte payload byteLength differs from .length');

  const { store: okStore } = await campaignStore(t);
  const okRows = new Map();
  const okPointer = blobRow(okRows, 'primary', 3, mbText); // receipt.bytes = byteLength, sha over bytes
  assert.equal(okPointer.bytes, mbBytes);
  await runImport(okStore, { indexedDB: fakeIndexedDB(okRows), localStorage: fakeStorage({ 'sf.savepointer.v1.auto': JSON.stringify(okPointer) }) });
  const [okId] = await okStore.campaignIds();
  assert.equal(await payloadText(okStore, okId, 'auto'), mbText,
    'receipt claiming the true byteLength imports the multibyte flight');

  const { store: lenStore } = await campaignStore(t);
  const lenRows = new Map();
  const lenPointer = blobRow(lenRows, 'primary', 3, mbText);
  lenPointer.bytes = mbText.length; // hash still matches; the length claim is the UTF-16 length
  await runImport(lenStore, { indexedDB: fakeIndexedDB(lenRows), localStorage: fakeStorage({ 'sf.savepointer.v1.auto': JSON.stringify(lenPointer) }) });
  assert.deepEqual(await lenStore.campaignIds(), [],
    'receipt claiming decoded .length refuses (L52 compares byteLength)');
});

// importOnce bags L183-186: newest savedAt wins per field (ties keep the first
// source, disk before browser); malformed bags are refused. Mutants: >= flip
// -> browser wins ties; drop L183-184 -> garbage reaches the profile slots.
test('(x22r-import) bags: newest-wins with disk-first ties; invalid bags refused (L183-186)', async t => {
  const settingsKey = 'sf.settings.profile.v1';
  const cases = [
    ['browser newer', '2026-01-01T00:00:00.000Z', '2026-06-01T00:00:00.000Z', 'browser-new'],
    ['disk newer', '2026-06-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', 'disk-new'],
    ['equal stamps keep first source', '2026-03-01T00:00:00.000Z', '2026-03-01T00:00:00.000Z', 'disk-old'],
  ];
  for (const [name, diskAt, browserAt, winner] of cases) {
    const { request } = await campaignStore(t);
    const diskRows = [[settingsKey, JSON.stringify({ theme: 'disk-old', updatedAt: diskAt })]];
    if (winner === 'disk-new') diskRows[0][1] = JSON.stringify({ theme: 'disk-new', updatedAt: diskAt });
    const guarded = createSaveFileStore(message => message.op === 'legacy' ? diskRows : request(message));
    await runImport(guarded, { localStorage: fakeStorage({ [settingsKey]: JSON.stringify({ theme: 'browser-new', updatedAt: browserAt }) }) });
    const entry = await guarded.profile().read('settings');
    assert.ok(entry, name + ': settings landed');
    assert.equal(JSON.parse(decoder.decode(entry.payload)).theme, winner, name);
  }

  const { store } = await campaignStore(t);
  await runImport(store, { localStorage: fakeStorage({
    'sf.save.auto': AUTO,
    [settingsKey]: 'not json{{',
    'sf.save.achievements': '[1,2]',
    'sf.save.crucible_meta': JSON.stringify({ fmt: 'spaceface-crucible-meta', schemaVersion: 2, data: [1, 2] }),
    'sf.save.crucible_resume': JSON.stringify({ fmt: 'spaceface-crucible-meta', schemaVersion: 2, data: null }),
  }) });
  assert.equal(await store.profile().read('settings'), null, 'unparseable settings refused (L183)');
  assert.equal(await store.profile().read('achievements'), null, 'array achievements refused (L183)');
  assert.equal(await store.profile().read('crucible'), null, 'array-data crucible refused (L184)');
  assert.equal(await store.swarm().read('meta'), null);
  assert.equal(await store.swarm().read('resume'), null, 'null-data resume writes nothing (L107)');
  const [campaignId] = await store.campaignIds();
  assert.equal(await payloadText(store, campaignId, 'auto'), AUTO, 'valid flight still imports beside refused bags');
});

// importOnce L98-104 synthetic resume extraction + split contents. Mutant:
// skip L98-100 -> embedded resume never reaches the swarm resume slot;
// skip the delete/split -> resume leaks into meta/crucible contents.
test('(x22r-import) bags: embedded resume extracts to swarm resume; explicit resume wins (L98-104)', async t => {
  const embedded = { wave: 3, seed: 47, ship: { defId: 'ship_wasp' }, run: { wave: 2 } };
  const crucibleRaw = JSON.stringify({ fmt: 'spaceface-crucible-meta', schemaVersion: 2,
    data: { hangar: { bounty: 37 }, customBagKey: 'keepme', resume: embedded } });

  const { store } = await campaignStore(t);
  await runImport(store, { localStorage: fakeStorage({ 'sf.save.crucible_meta': crucibleRaw }) });
  const meta = JSON.parse(decoder.decode((await store.swarm().read('meta')).payload));
  assert.deepEqual(meta, { hangar: { bounty: 37 } }, 'swarm meta slot holds only the split-out fields');
  const resume = JSON.parse(decoder.decode((await store.swarm().read('resume')).payload));
  assert.equal(resume.fmt, 'spaceface-crucible-meta');
  assert.deepEqual(resume.data, embedded, 'synthetic resume slot contents are the embedded record');
  const crucible = JSON.parse(decoder.decode((await store.profile().read('crucible')).payload));
  assert.deepEqual(crucible.data, { customBagKey: 'keepme' }, 'profile crucible keeps non-swarm data, no hangar/resume leak');
  assert.ok((await markerOf(store)).body.seen.includes('resume'), 'synthetic resume recorded in seen (L198)');

  const { store: store2 } = await campaignStore(t);
  const ls2 = fakeStorage({ 'sf.save.crucible_meta': crucibleRaw });
  assert.ok(writeSwarmResume({ wave: 5, seed: 99, ship: { defId: 'ship_wasp' }, run: { wave: 4 } }, ls2));
  await runImport(store2, { localStorage: ls2 });
  const explicit = JSON.parse(decoder.decode((await store2.swarm().read('resume')).payload));
  assert.equal(explicit.data.seed, 99, 'explicit resume key beats the embedded copy (L98)');
  assert.equal(explicit.data.wave, 5);
  const crucible2 = JSON.parse(decoder.decode((await store2.profile().read('crucible')).payload));
  assert.deepEqual(crucible2.data, { customBagKey: 'keepme' }, 'embedded resume still stripped from the bag');
});

// registry.js L138 migrate assignment, made distinguishable: the raw value
// fails validate, migrate returns a VALID replacement. Mutant: delete the
// assignment -> bag keeps the legacy value and prepare refuses invalid_x22fix.
registerSaveSection({
  key: 'x22fix', version: 1, scope: 'slot', phase: null, after: 'meta',
  capture: () => null,
  validate: (v) => v == null || v.__x22fix === 'ok',
  migrate: (v) => v?.__x22fix === 'legacy' ? { __x22fix: 'ok', fixed: 7 } : v,
  restore: () => {},
});
// registry.js L139-140 throwing validate path (b2 covers throwing migrate).
registerSaveSection({
  key: 'x22throwval', version: 1, scope: 'slot', phase: null, after: 'meta',
  capture: () => null,
  validate: (v) => { if (v?.explode) throw new Error('x22 validate exploded'); return true; },
  restore: () => {},
});

test('(x22r-registry) migrate assignment lands the migrated value in the bag (L138)', () => {
  const bag = { ...goodBag(), x22fix: { __x22fix: 'legacy' } };
  assert.deepEqual(prepareSaveSections(registrySave, bag), { ok: true }, 'migrated value validates');
  assert.deepEqual(bag.x22fix, { __x22fix: 'ok', fixed: 7 }, 'bag holds the migrated replacement, not the raw legacy value');
  const bad = { ...goodBag(), x22fix: { __x22fix: 'bad' } };
  assert.deepEqual(prepareSaveSections(registrySave, bad), { ok: false, reason: 'invalid_x22fix' },
    'unmigratable bad value still refuses');
});

test('(x22r-registry) throwing validate refuses as invalid_<key> (L139-141)', () => {
  const bag = { ...goodBag(), x22throwval: { explode: true } };
  assert.deepEqual(prepareSaveSections(registrySave, bag), { ok: false, reason: 'invalid_x22throwval' });
  assert.deepEqual(prepareSaveSections(registrySave, goodBag()), { ok: true }, 'absent throwing-validate section passes');
});

// registry.js L33-52 register validation. Mutants: drop any guard line ->
// the matching bad definition registers instead of throwing TypeError.
test('(x22r-registry) register validation rejects every malformed definition (L35-52)', () => {
  const reg = createSaveSectionRegistry();
  const def = (extra = {}) => ({ key: 'x22v', version: 1, scope: 'slot', capture: () => null, restore: () => {}, ...extra });
  assert.throws(() => reg.register(null), /needs a section definition/);
  assert.throws(() => reg.register(def({ key: '' })), /non-empty string/);
  assert.throws(() => reg.register(def({ key: 42 })), /non-empty string/);
  assert.throws(() => reg.register(def({ scope: 'bogus' })), /scope must be/);
  assert.throws(() => reg.register(def({ version: -1 })), /version must be/);
  assert.throws(() => reg.register(def({ version: 1.5 })), /version must be/);
  assert.throws(() => reg.register(def({ capture: undefined })), /capture function/);
  assert.throws(() => reg.register(def({ validate: 42 })), /validator/);
  assert.throws(() => reg.register(def({ restore: undefined })), /restore function/, 'slot scope requires restore');
  assert.throws(() => reg.register(def({ restoreAt: 'bogus' })), /restore phase/);
  assert.throws(() => reg.register(def({ scope: 'profile', restore: 'x' })), /restore must be a function/);
  assert.throws(() => reg.register(def({ migrate: 'x' })), /migrate must be a function/);
  assert.throws(() => reg.register(def({ afterRestore: 'x' })), /afterRestore must be a function/, 'afterRestore guard (L42)');
  assert.throws(() => reg.register(def({ phase: 42 })), /phase must be/);
  assert.throws(() => reg.register(def({ phase: ['ok', 1] })), /phase must be/);
  assert.throws(() => reg.register(def({ into: 'world' })), /into needs/, 'into requires after');
  assert.throws(() => reg.register(def({ into: 'bogus', after: 'x22v' })), /into needs/);
  assert.throws(() => reg.register(def({ after: 42 })), /after must be a key/);
  reg.register(def({ key: 'x22prof', scope: 'profile', restore: undefined }));
  assert.deepEqual(reg.table('profile').map(s => s.key), ['x22prof'], 'profile scope needs no restore');
});

// registry.js L50-62 duplicate keys + disposer, L73-92 table order/orphans.
test('(x22r-registry) duplicate-key rules, unregister disposer, table order, orphan and nested (L50-62/L73-92)', () => {
  const def = (key, extra = {}) => ({ key, version: 1, scope: 'slot', capture: () => null, restore: () => {}, ...extra });
  const dup = createSaveSectionRegistry();
  const ownerA = {}, ownerB = {};
  dup.register(def('x22dup'), { owner: ownerA });
  dup.register(def('x22dup'), { owner: ownerB }); // different owners may share a key
  assert.throws(() => dup.register(def('x22dup'), { owner: ownerA }), /already registered/);
  assert.throws(() => dup.register(def('x22dup')), /already registered/, 'ownerless collides with any owner');
  dup.register(def('x22free'));
  assert.throws(() => dup.register(def('x22free'), { owner: ownerA }), /already registered/, 'owned collides with ownerless');
  // L50 is scope-blind: the duplicate test reads key+owner only, never scope,
  // so the same key under a different scope is still a duplicate.
  const scoped = createSaveSectionRegistry();
  scoped.register(def('x22scoped'));
  assert.throws(() => scoped.register(def('x22scoped', { scope: 'profile', restore: undefined })),
    /already registered/, 'same key in profile scope collides with the slot registration (L50 scope-blind)');

  const reg = createSaveSectionRegistry();
  reg.register(def('x22a'));
  reg.register(def('x22b', { after: 'x22a' }));
  reg.register(def('x22c'));
  const disposeD = reg.register(def('x22d', { after: 'x22a' }));
  reg.register(def('x22e', { after: 'x22b' }));
  assert.deepEqual(reg.table('slot').map(s => s.key), ['x22a', 'x22b', 'x22e', 'x22d', 'x22c'],
    'anchor children nest directly behind their anchor, grandchildren first');
  disposeD();
  assert.deepEqual(reg.table('slot').map(s => s.key), ['x22a', 'x22b', 'x22e', 'x22c'], 'disposer removes the section');
  disposeD(); // second dispose is a no-op, not a throw
  reg.register(def('x22d', { after: 'x22a' }));
  assert.deepEqual(reg.table('slot').map(s => s.key), ['x22a', 'x22b', 'x22e', 'x22d', 'x22c'], 'key re-registers after dispose');

  const orphanReg = createSaveSectionRegistry();
  orphanReg.register(def('x22orphan', { after: 'nope' }));
  assert.throws(() => orphanReg.table('slot'), /"x22orphan" come after a key that is not registered \(nope\)/);

  const nestReg = createSaveSectionRegistry();
  nestReg.register(def('x22world'));
  nestReg.register(def('x22nested', { after: 'x22world', into: 'world' }));
  assert.deepEqual(nestReg.table('slot').map(s => s.key), ['x22world'], 'nested section leaves the top-level order');
  assert.deepEqual(nestReg.nested('x22world').map(s => s.key), ['x22nested']);
});

// tabLock.js L36-44 resolveLocks sources. Mutant: drop a fallback branch ->
// that source shape proceeds unguarded instead of guarded.
test('(x22r-tabLock) every resolveLocks source shape reaches the LockManager (L36-44)', async () => {
  const shapes = [
    ['direct', (locks) => locks],
    ['{locks}', (locks) => ({ locks })],
    ['{navigator.locks}', (locks) => ({ navigator: { locks } })],
    ['{env.locks}', (locks) => ({ env: { locks } })],
    ['{env.navigator.locks}', (locks) => ({ env: { navigator: { locks } } })],
    ['{env} itself', (locks) => ({ env: locks })],
  ];
  for (const [name, wrap] of shapes) {
    const locks = stubLocks();
    assert.deepEqual(await acquireSaveTabLock(wrap(locks)), { granted: true, guarded: true }, name);
    assert.equal(locks.entered, 1, name + ' hold callback entered');
    locks.holder.release();
  }
  assert.deepEqual(await acquireSaveTabLock({}), { granted: true, guarded: false }, 'no usable source proceeds unguarded');
  assert.deepEqual(await acquireSaveTabLock({ locks: { request: 42 } }), { granted: true, guarded: false },
    'non-function request is unusable (L26-28)');
});

// tabLock.js L34-44 throwing getters + precedence. Mutant: drop the try/catch
// -> acquire throws; reorder branches -> a lower-precedence stub wins over the
// held (denying) locks and the acquire wrongly grants instead of denying.
// Order under test (L36-41): source itself > source.locks > source.navigator
// .locks > env.locks > env.navigator.locks > env itself. The direct-locks >
// navigator.locks pair is below; the env-branch pairs follow it.
test('(x22r-tabLock) throwing getters degrade to unguarded; direct locks win precedence (L36-44)', async () => {
  const evilLocks = {};
  Object.defineProperty(evilLocks, 'locks', { get() { throw new Error('getter blocked'); } });
  assert.deepEqual(await acquireSaveTabLock(evilLocks), { granted: true, guarded: false });
  const evilEnv = {};
  Object.defineProperty(evilEnv, 'navigator', { get() { throw new Error('env blocked'); } });
  assert.deepEqual(await acquireSaveTabLock({ env: evilEnv }), { granted: true, guarded: false });

  const denying = stubLocks();
  const winner = await acquireSaveTabLock({ locks: denying });
  const denied = await acquireSaveTabLock({ locks: denying, navigator: { locks: stubLocks() } }).catch((e) => e);
  assert.ok(denied instanceof SecondTabError, 'direct locks branch wins over navigator.locks');

  // Env-branch pairwise orderings (denying = held locks above; a free stub at
  // the lower-precedence branch must never be reached while `winner` holds).
  const selfFirst = { locks: stubLocks(), request: (n, o, c) => denying.request(n, o, c) };
  assert.ok(await acquireSaveTabLock(selfFirst).catch((e) => e) instanceof SecondTabError,
    'source itself wins over source.locks (L36 before L37)');
  assert.ok(await acquireSaveTabLock({ navigator: { locks: denying }, env: { locks: stubLocks() } }).catch((e) => e) instanceof SecondTabError,
    'navigator.locks wins over env.locks (L38 before L39)');
  assert.ok(await acquireSaveTabLock({ env: { locks: denying, navigator: { locks: stubLocks() } } }).catch((e) => e) instanceof SecondTabError,
    'env.locks wins over env.navigator.locks (L39 before L40)');
  const freeEnv = stubLocks();
  assert.ok(await acquireSaveTabLock({ env: { navigator: { locks: denying }, request: (n, o, c) => freeEnv.request(n, o, c) } }).catch((e) => e) instanceof SecondTabError,
    'env.navigator.locks wins over env itself (L40 before L41)');
  winner && denying.holder.release();
});

// tabLock.js L10/L17-23 error shape + L72-79 recheck + L70 entered-wins.
// Mutants: drop code/message -> recovery pane cannot branch; cache recheck
// success -> second recheck lies true while self-held; settled-wins -> a
// late rejection steals a granted hold.
test('(x22r-tabLock) SecondTabError shape, post-success recheck, entered-beats-rejection (L10/L21/L70-79)', async () => {
  const plain = new SecondTabError();
  assert.equal(plain.name, 'SecondTabError');
  assert.equal(plain.code, 'SECOND_TAB');
  assert.equal(plain.message, 'SpaceFace is already open in another tab — close that one first.');
  assert.equal(plain.recheck, undefined, 'no recheck without a function (L22)');
  assert.equal(new SecondTabError('custom', async () => true).message, 'custom');

  const locks = stubLocks();
  const first = await acquireSaveTabLock({ locks });
  const denied = await acquireSaveTabLock({ locks }).catch((e) => e);
  assert.ok(denied instanceof SecondTabError);
  assert.equal(denied.code, 'SECOND_TAB');
  assert.equal(denied.message, plain.message);
  locks.holder.release();
  assert.equal(await denied.recheck(), true, 'recheck acquires once free');
  const selfHeld = locks.holder;
  assert.ok(selfHeld);
  assert.equal(await denied.recheck(), false, 'second recheck while self-held reports not-held (L72-79)');
  assert.equal(locks.holder, selfHeld, 'failed recheck never disturbs the holder');
  selfHeld.release();
  assert.equal(await denied.recheck(), true, 'recheck succeeds again after release');
  locks.holder.release();
  assert.deepEqual(first, { granted: true, guarded: true });

  const lateReject = { request(name, options, callback) { callback({ name }); return Promise.reject(new Error('late reject')); } };
  assert.deepEqual(await acquireSaveTabLock({ locks: lateReject }), { granted: true, guarded: true },
    'entered hold wins over a later rejection (L70)');
});

// storageHealth.js L6-18 isQuotaFailure branches. Mutant: drop any branch ->
// the matching shape reports false and the quota path goes unreported.
test('(x22r-health) isQuotaFailure covers codes, flags, names, strings and messages (L6-18)', () => {
  for (const input of [
    { code: 22 }, { code: 1014 }, { code: 'ENOSPC' }, { code: 'EDQUOT' },
    Object.assign(new Error('x'), { code: 22 }),
    { reason: 'quota' }, { quota: true }, { name: 'NS_ERROR_DOM_QUOTA_REACHED' },
    'quota', 'ENOSPC: no space left on device', new Error('disk full'), { message: 'No space left' },
  ]) assert.equal(isQuotaFailure(input), true, JSON.stringify(input));
  for (const input of [
    null, undefined, '', 0, 22, 'boom',
    { code: 999, message: 'boom' }, { code: 'EACCES' }, { quota: false, reason: 'other', message: 'boom' },
    {}, new Error('boom'),
  ]) assert.equal(isQuotaFailure(input), false, JSON.stringify(input));
});

function x22Health(state = {}) {
  const bus = createBus();
  const toasts = [], healthEvents = [];
  bus.on('toast', (v) => toasts.push(v));
  bus.on('storage:health', (v) => healthEvents.push(v));
  state.persisted ??= true; state.persistResult ??= true; state.estimate ??= { usage: 10, quota: 100 };
  state.persistedCalls ??= 0; state.persistCalls ??= 0; state.estimateCalls ??= 0;
  const nav = { storage: {
    persisted: async () => { state.persistedCalls++; if (state.persistedError) throw new Error('persisted blocked'); return state.persisted; },
    persist: async () => { state.persistCalls++; return state.persistResult; },
    estimate: async () => { state.estimateCalls++; if (state.estimateError) throw new Error('estimate blocked'); return state.estimate; },
  } };
  const health = createStorageHealth({ nav, bus });
  return { bus, toasts, healthEvents, health, state };
}

// storageHealth.js L95-98 clearQuotaFailure + L113-117 save:completed clearing.
// Mutants: no clear on save:completed -> stale quotaExceeded pins fraction at 1;
// no warned reset -> the next episode never toasts again.
test('(x22r-health) save:completed and clearQuotaFailure clear the episode and re-arm the toast (L95-98/L113-117)', async t => {
  const { bus, toasts, health } = x22Health();
  t.after(() => health.dispose());
  const error = Object.assign(new Error('QuotaExceededError: disk full'), { name: 'QuotaExceededError' });
  assert.equal(reportStorageQuotaFailure({ bus, health, error, source: 'campaign', slot: 'quick' }), true);
  assert.deepEqual(health.lastQuotaFailure, { source: 'campaign', slot: 'quick', reason: 'quota', message: 'QuotaExceededError: disk full' });
  await settleHealth();
  assert.equal(health.status?.quotaExceeded, true);
  assert.equal(health.status?.fraction, 1);
  assert.equal(toasts.length, 1);

  bus.emit('save:completed');
  assert.equal(health.lastQuotaFailure, null, 'save:completed clears synchronously (L115)');
  await settleHealth();
  assert.equal(health.status?.quotaExceeded, undefined, 'cleared status drops the quota pin');
  assert.equal(health.status?.fraction, 0.1, 'fraction returns to the measured value');

  assert.equal(reportStorageQuotaFailure({ bus, health, error, source: 'campaign', slot: 'quick' }), true);
  assert.equal(toasts.length, 2, 'next episode toasts again after save:completed cleared warned');
  health.clearQuotaFailure();
  assert.equal(health.lastQuotaFailure, null);
  assert.equal(reportStorageQuotaFailure({ bus, health, error, source: 'campaign', slot: 'quick' }), true);
  assert.equal(toasts.length, 3, 'clearQuotaFailure re-arms the toast too (L97)');
});

// storageHealth.js L65-67 persist-once, L78-79 emit dedup, L82-85 almost-full
// toast at >= .8. Mutants: re-ask every refresh -> persistCalls grows; emit
// unconditionally -> duplicate health events; drop the latch/threshold ->
// toast repeats or fires at .79.
test('(x22r-health) persist asked once, identical status not re-emitted, almost-full toasts once at >=0.8 (L65-67/L78-85)', async t => {
  const state = { persisted: false, persistResult: false, estimate: { usage: 79, quota: 100 } };
  const { bus, toasts, healthEvents, health } = x22Health(state);
  t.after(() => health.dispose());

  bus.emit('save:completed');
  await settleHealth();
  assert.equal(state.persistCalls, 1, 'persist requested on first refresh');
  assert.equal(health.status?.fraction, 0.79);
  assert.equal(healthEvents.length, 1);
  assert.equal(toasts.length, 0, 'no almost-full toast below 0.8');

  bus.emit('save:completed');
  await settleHealth();
  assert.equal(state.persistCalls, 1, 'persist asked once per health instance (L65-67)');
  assert.equal(healthEvents.length, 1, 'identical status is not re-emitted (L78-79)');

  state.estimate = { usage: 80, quota: 100 };
  bus.emit('save:completed');
  await settleHealth();
  assert.equal(healthEvents.length, 2, 'changed status emits again');
  assert.equal(toasts.length, 1, 'almost-full toast fires at exactly 0.8');
  assert.match(toasts[0].text, /almost full/);

  state.estimate = { usage: 90, quota: 100 };
  bus.emit('save:completed');
  await settleHealth();
  assert.equal(toasts.length, 1, 'almost-full toast latched (L82-83)');
  assert.equal(state.persistCalls, 1);
});

// storageHealth.js L63-77 probe failure / invalid estimate -> status stays
// null, nothing emits, nothing throws. Mutant: drop the finite/>0 guards ->
// NaN fraction status publishes; drop the catch -> refresh rejects.
test('(x22r-health) probe throws and invalid estimates publish nothing; recovery publishes (L70-77)', async t => {
  const state = { estimateError: true, estimate: { usage: 10, quota: 100 } };
  const { bus, healthEvents, health } = x22Health(state);
  t.after(() => health.dispose());

  bus.emit('save:completed');
  await settleHealth();
  assert.equal(health.status, null, 'throwing estimate leaves status null');
  assert.equal(healthEvents.length, 0);

  state.estimateError = false;
  for (const bad of [{ usage: NaN, quota: 100 }, { usage: 10, quota: 0 }, { usage: -1, quota: 100 }]) {
    state.estimate = bad;
    bus.emit('save:completed');
    await settleHealth();
    assert.equal(health.status, null, 'invalid estimate ' + JSON.stringify(bad) + ' publishes nothing');
    assert.equal(healthEvents.length, 0);
  }

  state.estimate = { usage: 10, quota: 100 };
  bus.emit('save:completed');
  await settleHealth();
  assert.equal(health.status?.fraction, 0.1, 'valid estimate recovers the status');
  assert.equal(healthEvents.length, 1);

  const broken = x22Health({ persistedError: true, persisted: false });
  t.after(() => broken.health.dispose());
  broken.bus.emit('save:completed');
  await settleHealth();
  assert.equal(broken.health.status, null, 'throwing persisted() leaves status null');
  assert.equal(broken.state.estimateCalls, 0, 'estimate never reached (L64 throws first)');
  assert.equal(broken.healthEvents.length, 0);
});

// storageHealth.js L87-94 refresh serialization + L124 dispose-unsubscribe.
// Mutant: fire refreshes concurrently -> second persisted() starts while the
// first is pending. For dispose: dropping unsubscribe() at L124 does NOT leak
// a refresh (scheduleRefresh's disposed guard L88 already blocks it) — the
// real leak is the bus handler itself: L113-115 calls clearQuotaFailure()
// BEFORE any disposed check, so a post-dispose save:completed would clear
// lastQuotaFailure. The pin below asserts the quota episode survives dispose.
test('(x22r-health) refreshes serialize behind the pending one; dispose unsubscribes (L87-94/L124)', async t => {
  const bus = createBus();
  const resolvers = [];
  let persistedCalls = 0, estimateCalls = 0;
  const nav = { storage: {
    persisted: () => { persistedCalls++; return new Promise((resolve) => resolvers.push(resolve)); },
    persist: async () => true,
    estimate: async () => { estimateCalls++; return { usage: 10, quota: 100 }; },
  } };
  const health = createStorageHealth({ nav, bus });
  t.after(() => health.dispose());
  const error = Object.assign(new Error('QuotaExceededError: disk full'), { name: 'QuotaExceededError' });

  assert.equal(reportStorageQuotaFailure({ bus, health, error }), true);
  assert.equal(reportStorageQuotaFailure({ bus, health, error }), true);
  await settleHealth();
  assert.equal(persistedCalls, 1, 'second refresh queued behind the pending first (L90)');
  resolvers.shift()(true);
  await settleHealth();
  assert.equal(estimateCalls, 1, 'first refresh completed');
  assert.equal(persistedCalls, 2, 'queued refresh starts only after the first settles');
  resolvers.shift()(true);
  await settleHealth();
  assert.equal(estimateCalls, 2, 'both refreshes ran, in order');

  const episodeBeforeDispose = health.lastQuotaFailure;
  assert.deepEqual(episodeBeforeDispose,
    { source: 'profile', slot: null, reason: 'quota', message: 'QuotaExceededError: disk full' },
    'quota episode outstanding at dispose time');
  health.dispose();
  bus.emit('save:completed');
  await settleHealth();
  assert.equal(persistedCalls, 2, 'disposed health ignores save:completed (unsubscribed L124)');
  assert.equal(health.lastQuotaFailure, episodeBeforeDispose,
    'post-dispose save:completed does NOT clear the episode — the handler (L113-115) is unsubscribed, so clearQuotaFailure (L95-98) never runs; the unsubscribe-dropped mutant clears it to null');
  assert.equal(reportStorageQuotaFailure({ bus, health, error }), false, 'disposed health refuses reports (L100)');
});

// storageHealth.js L29-43 reportStorageQuotaFailure delegation + bus-only
// fallback, and L49-52 createStorageHealth null cases. Mutants: drop the
// delegation -> bus fallback toasts instead; drop the WeakSet latch -> every
// call toasts; drop a null guard -> factory throws instead of returning null.
test('(x22r-health) bus-only fallback toasts once per episode; health delegation wins; factory nulls (L29-52)', async t => {
  const bus = createBus();
  const toasts = [];
  bus.on('toast', (v) => toasts.push(v));
  const error = new Error('QuotaExceededError: disk full');
  assert.equal(reportStorageQuotaFailure({ bus, error }), true);
  assert.equal(toasts.length, 1);
  assert.equal(toasts[0].text, 'Storage is full. Could not save your profile settings or preferences. Free disk space or export a backup.');
  assert.equal(reportStorageQuotaFailure({ bus, error }), true);
  assert.equal(toasts.length, 1, 'fallback warns once per episode (WeakSet L32)');
  bus.emit('save:completed');
  assert.equal(reportStorageQuotaFailure({ bus, error }), true);
  assert.equal(toasts.length, 2, 'save:completed re-arms the fallback latch (L35)');

  const emits = [];
  const bareBus = { emit: (name, payload) => emits.push([name, payload]) }; // no once(): latch can never clear
  assert.equal(reportStorageQuotaFailure({ bus: bareBus, error }), true);
  assert.equal(reportStorageQuotaFailure({ bus: bareBus, error }), true);
  assert.equal(emits.length, 1, 'bus without once still latches (L34)');

  let delegated = 0;
  assert.equal(reportStorageQuotaFailure({ bus, health: { reportQuotaFailure: () => { delegated++; return 'sentinel'; } }, error }), 'sentinel');
  assert.equal(delegated, 1, 'health reporter wins over the bus fallback (L29-31)');
  assert.equal(toasts.length, 2, 'delegated report does not also toast via the bus');
  assert.equal(reportStorageQuotaFailure({ error }), true, 'no bus and no health still returns true (L43)');
  assert.equal(reportStorageQuotaFailure(), true);

  assert.equal(createStorageHealth({ nav: { storage: { persisted: async () => true, persist: async () => true, estimate: async () => ({}) } }, bus, shell: {} }), null, 'shell host has no health (L49)');
  const deniedNav = {};
  Object.defineProperty(deniedNav, 'storage', { get() { throw new Error('denied'); } });
  assert.equal(createStorageHealth({ nav: deniedNav, bus }), null, 'throwing storage getter -> null (L51)');
  assert.equal(createStorageHealth({ nav: { storage: { persisted: async () => true } }, bus }), null, 'incomplete storage API -> null (L52)');
  assert.equal(createStorageHealth({ nav: null, bus }), null);
});

// storageHealth.js minors. Mutants: drop the !pending skip (L117) -> a second
// save:completed while a refresh is in flight queues a duplicate refresh;
// drop the typeof-persisted conjunct (L70) -> a non-boolean persisted() value
// publishes a status; read .message off a string error (L22-24) -> the
// generic message replaces the verbatim string.
test('(x22r-health) minors: !pending skip, non-boolean persisted refused, string error verbatim (L22/L70/L117)', async t => {
  // !pending skip: two synchronous save:completed emits start one refresh.
  const pendingCase = x22Health();
  t.after(() => pendingCase.health.dispose());
  pendingCase.bus.emit('save:completed');
  pendingCase.bus.emit('save:completed');
  await settleHealth();
  assert.equal(pendingCase.state.persistedCalls, 1, 'second emit while pending schedules nothing (L117)');
  assert.equal(pendingCase.state.estimateCalls, 1);

  // Non-boolean persisted(): typeof conjunct (L70) refuses the status.
  const oddState = { persisted: 'yes' };
  const odd = x22Health(oddState);
  t.after(() => odd.health.dispose());
  odd.bus.emit('save:completed');
  await settleHealth();
  assert.equal(odd.health.status, null, 'non-boolean persisted() publishes nothing (L70)');
  assert.equal(odd.healthEvents.length, 0);
  oddState.persisted = true;
  odd.bus.emit('save:completed');
  await settleHealth();
  assert.equal(odd.health.status?.persisted, true, 'boolean persisted() recovers the status');

  // String error branch of formatQuotaFailure (L22): message is the string.
  const str = x22Health();
  t.after(() => str.health.dispose());
  assert.equal(reportStorageQuotaFailure({ bus: str.bus, health: str.health, error: 'disk full right now', source: 'campaign', slot: 'quick' }), true);
  assert.deepEqual(str.health.lastQuotaFailure,
    { source: 'campaign', slot: 'quick', reason: 'quota', message: 'disk full right now' },
    'string error carried verbatim, not replaced by the generic message (L22)');
});
