// S05 (LIFE-31): remove duplicate encode / clone / buffer materialization on
// the actual worker write and read routes, keeping independent ownership where
// a transferred buffer could be detached. Trial: concurrent manual + autosave,
// corrupt input and writer restart — byte-for-byte match, independent
// snapshots, one response per request. Counts are taken at the live seams the
// save-encode-once harness uses (JSON.stringify visits of the data tree) plus
// TextEncoder/TextDecoder prototype spies and the serveSavePort transfer list.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MessageChannel } from 'node:worker_threads';
import { fnv1a } from '../src/save/checksum.js';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import { decodeSaveEnvelopeText, discardSaveAssembly, encodeSavePayload, encodeSavePayloadFinal,
  handleSaveWorkerRequestAsync, restorePrepareSaveJsonAsync } from '../src/save/saveWorker.js';
import { campaignIo, createCampaignQueue } from '../src/save/store/saveIoWorker.js';
import { stampSlotCard } from '../src/save/slotCardFields.js';
import { slotCardFromEnvelopeData } from '../src/save/slotCard.js';
import { campaignStore } from './helpers/campaignStore.mjs';
import { SAVE_ENTRY_SOURCE } from './helpers/save-worker-bundle.mjs';

const CAMPAIGN = 'sv05';
const SAVED_AT = '2026-12-18T00:00:00.000Z';
const LABEL = 'Fée / 🚀 "quoted"';
const THUMBNAIL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';
const CARD_OPTIONS = { label: LABEL, thumbnail: THUMBNAIL };

function flightData(credits, note) {
  return {
    // The padded note keeps the dataJson far above every header/prefix string,
    // so the size-filtered encoder/decoder counts below name full-size
    // materializations only.
    meta: { seed: 4242, playtimeS: 42, note, blob: 'x'.repeat(6000) },
    player: { credits, activeShipIndex: 0, ownedShips: [{ defId: 'ship_kestrel', fittings: [] }] },
    entities: { player: { type: 'ship', data: { defId: 'ship_kestrel' } } },
    world: { currentSectorId: 'sector_ceres_belt' },
  };
}

function descriptorFor(slot, savedAt = SAVED_AT) {
  return { fmt: 'spaceface-save', version: CURRENT_VERSION, savedAt, playtimeS: 42, slot,
    summary: { round: 1, build: 'ship_kestrel', credits: 1000, minutes: 0 } };
}

function writeRequest(slot, data, { savedAt = SAVED_AT, options = CARD_OPTIONS } = {}) {
  const descriptor = descriptorFor(slot, savedAt);
  return { op: 'write', campaignId: CAMPAIGN, slot, descriptor, data,
    card: slotCardFromEnvelopeData(slot, { ...descriptor, data }), options };
}

// Independent oracle: the pre-parts encoder spelled out (stamp, then one
// whole-envelope JSON.stringify with checksum = fnv1a(JSON.stringify(data))).
function canonicalJson(slot, data, options, priorCard, savedAt = SAVED_AT) {
  const stamped = stampSlotCard(descriptorFor(slot, savedAt), options, priorCard);
  return JSON.stringify({ ...stamped, checksum: fnv1a(JSON.stringify(data)), data });
}

async function tick() { await new Promise(resolve => setImmediate(resolve)); }

async function until(fn, tries = 200) {
  for (let i = 0; i < tries; i++) {
    const value = fn();
    if (value) return value;
    await tick();
  }
  return fn();
}

async function storedPayload(handle, slot) {
  const entry = await handle.read(slot);
  assert.ok(entry, slot);
  return { header: entry.header, payload: entry.payload,
    text: new TextDecoder().decode(entry.payload) };
}

// One counted campaignIo call. Spies cover only the call: TextEncoder encodes
// whose string is at least the dataJson length (the single permitted
// full-size encode is the dataJson bytes themselves — never a re-joined
// envelope string), TextDecoder decodes of stored-envelope-sized inputs, and
// JSON.stringify visits of the target data tree.
async function countedWrite(store, target, request) {
  const dataJson = JSON.stringify(target);
  const dataJsonBytes = new TextEncoder().encode(dataJson).length;
  const stringify = JSON.stringify;
  const encode = TextEncoder.prototype.encode;
  const decode = TextDecoder.prototype.decode;
  let visits = 0;
  const encodes = [];
  const decodes = [];
  try {
    JSON.stringify = (value, ...args) => {
      if (value === target || value?.data === target) visits++;
      return stringify(value, ...args);
    };
    TextEncoder.prototype.encode = function (input, ...rest) {
      encodes.push(input);
      return encode.call(this, input, ...rest);
    };
    TextDecoder.prototype.decode = function (input, ...rest) {
      decodes.push(input?.byteLength ?? input?.length ?? 0);
      return decode.call(this, input, ...rest);
    };
    const result = await campaignIo(store, request);
    return {
      result,
      visits,
      largeEncodeLengths: encodes
        .filter(value => typeof value === 'string' && value.length >= dataJson.length)
        .map(value => value.length),
      largeDecodeCount: decodes.filter(bytes => bytes > dataJsonBytes).length,
      dataJsonLength: dataJson.length,
    };
  } finally {
    JSON.stringify = stringify;
    TextEncoder.prototype.encode = encode;
    TextDecoder.prototype.decode = decode;
  }
}

test('encode is deterministic: same descriptor+data yields identical bytes', () => {
  const data = flightData(1000, 'Café 🚀 determinism');
  const descriptor = descriptorFor('quick');
  const first = encodeSavePayload({ descriptor, data });
  const second = encodeSavePayload({ descriptor, data });
  assert.equal(first.json, second.json);
  assert.equal(first.checksum, fnv1a(JSON.stringify(data)));
  assert.equal(first.json,
    JSON.stringify({ ...descriptor, checksum: first.checksum, data }));
});

test('manual write: one data serialization, bytes encoded once as dataJson, stored byte-for-byte', async t => {
  const { store } = await campaignStore(t);
  const handle = store.campaign(CAMPAIGN);
  const data = flightData(1000, 'manual 🚀 flight');
  const expected = canonicalJson('quick', data, CARD_OPTIONS, {});
  const counted = await countedWrite(store, data, writeRequest('quick', data));
  assert.equal(counted.result.ok, true, counted.result.reason);
  assert.equal(counted.result.slot, 'quick');
  assert.equal(counted.visits, 1);
  // Exactly one full-size TextEncoder encode, of the dataJson itself. Joining
  // a fresh envelope string and encoding that re-materializes every byte.
  assert.deepEqual(counted.largeEncodeLengths, [counted.dataJsonLength]);
  assert.equal(counted.largeDecodeCount, 0);
  const stored = await storedPayload(handle, 'quick');
  assert.equal(stored.header.generation, 1);
  assert.equal(stored.text, expected);
});

test('autosave rotation: no candidate decode or envelope rebuild per rejected slot', async t => {
  const { store } = await campaignStore(t);
  const handle = store.campaign(CAMPAIGN);
  const first = flightData(1000, 'Café 🚀 — first flight');
  const second = flightData(2000, 'second 🚀 flight');
  const third = flightData(3000, 'third flight');
  assert.equal((await campaignIo(store, writeRequest('auto', first))).slot, 'auto');
  assert.equal((await campaignIo(store, writeRequest('auto', second))).slot, 'auto-2');
  const expected = canonicalJson('auto-3', third, CARD_OPTIONS, {});
  const counted = await countedWrite(store, third, writeRequest('auto', third));
  assert.equal(counted.result.ok, true, counted.result.reason);
  assert.equal(counted.result.slot, 'auto-3');
  assert.equal(counted.visits, 1);
  assert.equal(counted.largeDecodeCount, 0);
  assert.deepEqual(counted.largeEncodeLengths, [counted.dataJsonLength]);
  const rotated = await storedPayload(handle, 'auto-3');
  assert.equal(rotated.header.generation, 1);
  assert.equal(rotated.text, expected);
  assert.equal((await storedPayload(handle, 'auto')).text,
    canonicalJson('auto', first, CARD_OPTIONS, {}));
  assert.equal((await storedPayload(handle, 'auto-2')).text,
    canonicalJson('auto-2', second, CARD_OPTIONS, {}));
});

test('autosave retry match: segment compare only, generation and bytes untouched', async t => {
  const { store } = await campaignStore(t);
  const handle = store.campaign(CAMPAIGN);
  const data = flightData(1000, 'Café 🚀 — first flight');
  assert.equal((await campaignIo(store, writeRequest('auto', data))).slot, 'auto');
  const before = await storedPayload(handle, 'auto');
  assert.equal(before.header.generation, 1);
  // No label/thumbnail options: the retry envelope inherits both from the
  // prior card, reproducing the stored bytes segment for segment.
  const counted = await countedWrite(store, data, writeRequest('auto', data, { options: {} }));
  assert.equal(counted.result.ok, true, counted.result.reason);
  assert.equal(counted.result.slot, 'auto');
  assert.equal(counted.result.bytes, before.payload.byteLength);
  assert.equal(counted.visits, 1);
  assert.equal(counted.largeDecodeCount, 0);
  assert.deepEqual(counted.largeEncodeLengths, [counted.dataJsonLength]);
  const after = await storedPayload(handle, 'auto');
  assert.equal(after.header.generation, 1);
  assert.equal(after.text, before.text);
  assert.equal(await handle.readBackup('auto'), null);
});

function gatedStore(real, onWrite) {
  return {
    campaignIds: () => real.campaignIds(),
    campaign(id) {
      const handle = real.campaign(id);
      return {
        list: () => handle.list(),
        read: slot => handle.read(slot),
        readBackup: slot => handle.readBackup(slot),
        raw: slot => handle.raw(slot),
        delete: slot => handle.delete(slot),
        write: async (slot, header, payload, generation) => {
          await onWrite?.(slot, header, payload, generation);
          return handle.write(slot, header, payload, generation);
        },
      };
    },
  };
}

// A delegating facade over the real store with injectable seams, used to
// drive the real campaignIo producer through list -> mutate -> list in one
// realm. Hooks run at the store boundary the worker write route uses:
// afterList sees rows already captured from disk, afterWrite runs after
// the underlying commit, beforeDelete runs before the underlying delete.
function facadeStore(real, hooks = {}) {
  let listCalls = 0;
  const store = {
    campaignIds: () => real.campaignIds(),
    campaign(id) {
      const handle = real.campaign(id);
      return {
        list: async () => {
          listCalls++;
          const rows = await handle.list();
          await hooks.afterList?.(rows);
          return rows;
        },
        read: slot => handle.read(slot),
        readBackup: slot => handle.readBackup(slot),
        raw: slot => handle.raw(slot),
        delete: async slot => {
          await hooks.beforeDelete?.(slot);
          return handle.delete(slot);
        },
        write: async (slot, header, payload, generation) => {
          const result = await handle.write(slot, header, payload, generation);
          await hooks.afterWrite?.(slot, header, payload, generation);
          return result;
        },
      };
    },
  };
  return { store, get listCalls() { return listCalls; } };
}

test('concurrent manual+autosave through the campaign queue: independent snapshots, one response each', async t => {
  const { store } = await campaignStore(t);
  const captured = [];
  let releaseFirst;
  const gate = new Promise(resolve => { releaseFirst = resolve; });
  let reachedStore;
  const firstWrite = new Promise(resolve => { reachedStore = resolve; });
  let writes = 0;
  const gated = gatedStore(store, async (slot, header, payload) => {
    writes++;
    captured.push({ slot, payload });
    if (writes === 1) { reachedStore(); await gate; }
  });
  // Each request opens its campaign the moment campaignIo starts it.
  let started = 0;
  const facade = { ...gated, campaign: id => { started++; return gated.campaign(id); } };
  const queued = createCampaignQueue();
  const manualData = flightData(1111, 'manual concurrent');
  const autoData = flightData(2222, 'autosave concurrent');
  const order = [];
  const manual = queued(facade, writeRequest('quick', manualData))
    .then(result => { order.push('manual'); return result; });
  const auto = queued(facade, writeRequest('auto', autoData))
    .then(result => { order.push('auto'); return result; });
  // The store is on a real disk, so wait for the write itself, not a count of event-loop turns.
  await Promise.race([firstWrite, manual]);
  for (let i = 0; i < 5; i++) await tick();
  assert.equal(captured.length, 1, 'the queue holds the autosave behind the manual write');
  assert.equal(started, 1, 'the autosave has not started while the manual write is in flight');
  assert.equal(captured[0].slot, 'quick');
  releaseFirst();
  const [manualResult, autoResult] = await Promise.all([manual, auto]);
  assert.deepEqual(order, ['manual', 'auto'], 'exactly one response per request, in acceptance order');
  assert.deepEqual({ ok: manualResult.ok, slot: manualResult.slot }, { ok: true, slot: 'quick' });
  assert.deepEqual({ ok: autoResult.ok, slot: autoResult.slot }, { ok: true, slot: 'auto' });
  assert.equal(captured.length, 2);
  assert.notEqual(captured[0].payload.buffer, captured[1].payload.buffer,
    'each in-flight write owns a distinct payload buffer');
  const handle = store.campaign(CAMPAIGN);
  assert.equal((await storedPayload(handle, 'quick')).text,
    canonicalJson('quick', manualData, CARD_OPTIONS, {}));
  assert.equal((await storedPayload(handle, 'auto')).text,
    canonicalJson('auto', autoData, CARD_OPTIONS, {}));
  // Mutating the sender-retained payload after commit cannot reach the store.
  captured[0].payload[0] ^= 0xff;
  assert.equal((await storedPayload(handle, 'quick')).text,
    canonicalJson('quick', manualData, CARD_OPTIONS, {}));
});

test('concurrent manual+autosave without the queue still own independent snapshots', async t => {
  const { store } = await campaignStore(t);
  const captured = [];
  const facade = gatedStore(store, async (slot, header, payload) => {
    captured.push({ slot, payload });
    await tick();
  });
  const manualData = flightData(3333, 'direct manual');
  const autoData = flightData(4444, 'direct autosave');
  let manualResponses = 0;
  let autoResponses = 0;
  const [manualResult, autoResult] = await Promise.all([
    campaignIo(facade, writeRequest('quick', manualData))
      .then(result => { manualResponses++; return result; }),
    campaignIo(facade, writeRequest('auto', autoData))
      .then(result => { autoResponses++; return result; }),
  ]);
  assert.equal(manualResponses, 1);
  assert.equal(autoResponses, 1);
  assert.deepEqual({ ok: manualResult.ok, slot: manualResult.slot }, { ok: true, slot: 'quick' });
  assert.deepEqual({ ok: autoResult.ok, slot: autoResult.slot }, { ok: true, slot: 'auto' });
  assert.equal(captured.length, 2);
  assert.notEqual(captured[0].payload.buffer, captured[1].payload.buffer);
  const handle = store.campaign(CAMPAIGN);
  assert.equal((await storedPayload(handle, 'quick')).text,
    canonicalJson('quick', manualData, CARD_OPTIONS, {}));
  assert.equal((await storedPayload(handle, 'auto')).text,
    canonicalJson('auto', autoData, CARD_OPTIONS, {}));
});

test('corrupt write is refused whole and the retry with good input succeeds', async t => {
  const { store } = await campaignStore(t);
  const bad = flightData(1000, 'swarm payload');
  bad.run = { phase: 'playing', kind: 'survival', wave: 2 };
  const refused = await campaignIo(store, writeRequest('quick', bad));
  assert.deepEqual(refused, { ok: false, reason: 'swarm_run' });
  assert.deepEqual(await store.campaign(CAMPAIGN).list(), [], 'nothing was stored');
  const good = flightData(1000, 'good retry');
  const saved = await campaignIo(store, writeRequest('quick', good));
  assert.equal(saved.ok, true, saved.reason);
  assert.equal((await storedPayload(store.campaign(CAMPAIGN), 'quick')).text,
    canonicalJson('quick', good, CARD_OPTIONS, {}));
});

test('corrupt reads fail with the identical reasons and never poison the next read', async t => {
  const { store, seed } = await campaignStore(t);
  const handle = store.campaign(CAMPAIGN);
  const data = flightData(1000, 'read me');
  const env = { ...descriptorFor('quick'), checksum: fnv1a(JSON.stringify(data)), data };
  // Stored payload that is not JSON at all.
  await handle.write('badparse', {
    kind: 'campaign', campaignId: CAMPAIGN, schema: CURRENT_VERSION, gameVersion: 'test',
    savedAt: SAVED_AT, playtime: 0, generation: 1, card: { slot: 'badparse' },
  }, new TextEncoder().encode('not json{'));
  assert.deepEqual(await campaignIo(store, { op: 'read', campaignId: CAMPAIGN, slot: 'badparse' }),
    { ok: false, reason: 'parse_failed' });
  // Same slot, good bytes: the failure was not memoized as the verdict.
  const goodEnv = { ...descriptorFor('badparse'), checksum: fnv1a(JSON.stringify(data)), data };
  await seed(CAMPAIGN, 'badparse', goodEnv, 2);
  const recovered = await campaignIo(store, { op: 'read', campaignId: CAMPAIGN, slot: 'badparse' });
  assert.equal(recovered.ok, true, recovered.reason);
  assert.deepEqual(recovered.env.data, data);
  // Checksum-mismatched envelope refuses, then the intact envelope reads.
  const stale = { ...env, data: structuredClone(data) };
  stale.data.player.credits = 9999; // checksum still covers the old data
  await seed(CAMPAIGN, 'quick', stale, 1);
  assert.deepEqual(await campaignIo(store, { op: 'read', campaignId: CAMPAIGN, slot: 'quick' }),
    { ok: false, reason: 'checksum' });
  await seed(CAMPAIGN, 'quick', env, 2);
  const intact = await campaignIo(store, { op: 'read', campaignId: CAMPAIGN, slot: 'quick' });
  assert.equal(intact.ok, true, intact.reason);
  assert.deepEqual(intact.env.data, data);
});

// Realm-local freshness through the real producer: the page receipt bumps
// only the page realm's campaign-change generation, so a list in this
// realm after a campaignIo mutation (overwrite, delete, erase — including
// attempts that fail after their bytes landed) must reflect the stored
// bytes, never the cards an earlier list in this realm returned.
test('campaignIo list->overwrite->list, delete and erase reflect stored bytes; unchanged lists stay identical', async t => {
  const { store } = await campaignStore(t);
  const facade = facadeStore(store);
  const list = () => campaignIo(facade.store, { op: 'list', campaignId: CAMPAIGN });
  const key = slot => CAMPAIGN + ':' + slot;

  assert.equal((await campaignIo(facade.store, writeRequest('quick', flightData(1000, 'first')))).ok, true);
  const first = await list();
  assert.equal(first[key('quick')].credits, 1000);
  assert.equal(first[key('quick')].generation, 1);

  // Positive control: an unchanged folder returns identical cards, and two
  // concurrent lists still share one underlying pass.
  const beforeConcurrent = facade.listCalls;
  const [sharedA, sharedB] = await Promise.all([list(), list()]);
  assert.equal(facade.listCalls - beforeConcurrent, 1, 'concurrent lists share one pass');
  assert.deepEqual(sharedA, first);
  assert.deepEqual(sharedB, first);

  // Overwrite the same slot name: the next list must not serve generation 1.
  assert.equal((await campaignIo(facade.store, writeRequest('quick', flightData(2500, 'overwrite')))).ok, true);
  const overwritten = await list();
  assert.equal(overwritten[key('quick')].credits, 2500);
  assert.equal(overwritten[key('quick')].generation, 2);

  // A late read in the same realm agrees with the overwritten bytes.
  const read = await campaignIo(facade.store, { op: 'read', campaignId: CAMPAIGN, slot: 'quick' });
  assert.equal(read.ok, true, read.reason);
  assert.equal(read.env.data.player.credits, 2500);

  // A second slot appears, then deleting the first leaves exactly it.
  assert.equal((await campaignIo(facade.store, writeRequest('manual', flightData(3000, 'second')))).ok, true);
  assert.deepEqual(Object.keys(await list()).sort(), [key('manual'), key('quick')]);
  assert.equal(await campaignIo(facade.store, { op: 'delete', campaignId: CAMPAIGN, slot: 'quick' }), true);
  const afterDelete = await list();
  assert.deepEqual(Object.keys(afterDelete), [key('manual')]);
  assert.equal(afterDelete[key('manual')].credits, 3000);

  assert.equal(await campaignIo(facade.store, { op: 'erase' }), true);
  assert.deepEqual(await list(), {});
});

test('failed promotion and partial erase leave the next list on the stored bytes', async t => {
  const { store } = await campaignStore(t);
  let failPromotion = false;
  let failSecondDelete = false;
  let deleteAttempts = 0;
  const attempted = [];
  const facade = facadeStore(store, {
    afterWrite: () => { if (failPromotion) throw new Error('promotion receipt lost'); },
    beforeDelete: slot => {
      attempted.push(slot);
      deleteAttempts++;
      if (failSecondDelete && deleteAttempts === 2) throw new Error('erase disk failed');
    },
  });
  const list = () => campaignIo(facade.store, { op: 'list', campaignId: CAMPAIGN });
  const key = slot => CAMPAIGN + ':' + slot;
  const creditsBySlot = { quick: 4000, manual: 5000 };

  assert.equal((await campaignIo(facade.store, writeRequest('quick', flightData(1000, 'first')))).ok, true);
  assert.equal((await list())[key('quick')].credits, 1000);

  // The commit lands, then the write route fails: the caller sees a
  // rejection, but the stored bytes are the new generation.
  failPromotion = true;
  await assert.rejects(
    campaignIo(facade.store, writeRequest('quick', flightData(4000, 'promoted then lost'))),
    /promotion receipt lost/);
  failPromotion = false;
  const afterFailure = await list();
  assert.equal(afterFailure[key('quick')].credits, 4000, 'failed promotion is not masked by the earlier list');
  assert.equal(afterFailure[key('quick')].generation, 2);

  assert.equal((await campaignIo(facade.store, writeRequest('manual', flightData(5000, 'second')))).ok, true);
  assert.deepEqual(Object.keys(await list()).sort(), [key('manual'), key('quick')]);

  // Erase dies on its second delete: the first slot is gone for real, the
  // slot whose delete failed remains, and the list must say exactly that.
  failSecondDelete = true;
  await assert.rejects(campaignIo(facade.store, { op: 'erase' }), /erase disk failed/);
  failSecondDelete = false;
  const survivor = attempted[1];
  const afterPartial = await list();
  assert.deepEqual(Object.keys(afterPartial), [key(survivor)],
    'partial erase must not resurrect the slot deleted before the failure');
  assert.equal(afterPartial[key(survivor)].credits, creditsBySlot[survivor]);
});

test('a list in flight when a write lands re-reads instead of settling on pre-write cards', async t => {
  const { store } = await campaignStore(t);
  let armed = false;
  let gateUsed = false;
  let enteredResolve, releaseResolve;
  const entered = new Promise(resolve => { enteredResolve = resolve; });
  const released = new Promise(resolve => { releaseResolve = resolve; });
  const facade = facadeStore(store, {
    afterList: async () => {
      if (armed && !gateUsed) { gateUsed = true; enteredResolve(); await released; }
    },
  });
  const key = slot => CAMPAIGN + ':' + slot;

  assert.equal((await campaignIo(facade.store, writeRequest('quick', flightData(1000, 'before')))).ok, true);
  armed = true;
  const pendingList = campaignIo(facade.store, { op: 'list', campaignId: CAMPAIGN });
  await entered; // the in-flight list has captured the pre-write rows
  assert.equal((await campaignIo(facade.store, writeRequest('quick', flightData(9999, 'during')))).ok, true);
  releaseResolve();
  const cards = await pendingList;
  assert.equal(cards[key('quick')].credits, 9999, 'the late list must not publish the pre-write card');
  assert.equal(cards[key('quick')].generation, 2);
});

test('gzip read route: round-trip without a Blob copy, corrupt payload fails identically', async () => {
  const data = flightData(1000, 'gzip round trip');
  const encoded = await encodeSavePayloadFinal({ descriptor: descriptorFor('quick'), data });
  assert.equal(encoded.ok, true, encoded.reason);
  assert.equal(encoded.gz, true, 'this realm offers CompressionStream');
  const OriginalBlob = globalThis.Blob;
  let blobCount = 0;
  globalThis.Blob = class extends OriginalBlob {
    constructor(...args) { super(...args); blobCount++; }
  };
  let prepared;
  try {
    prepared = await restorePrepareSaveJsonAsync(encoded.json, CURRENT_VERSION);
  } finally {
    globalThis.Blob = OriginalBlob;
  }
  assert.equal(prepared.ok, true, prepared.reason);
  assert.deepEqual(prepared.env.data, data);
  // Decoding base64 to bytes needs no second materialization of those bytes
  // as a Blob snapshot; the decompressor consumes the owned buffer directly.
  assert.equal(blobCount, 0);
  const wrap = JSON.parse(encoded.json);
  wrap.payload = 'aGVsbG8='; // valid base64, not gzip
  assert.deepEqual(await restorePrepareSaveJsonAsync(JSON.stringify(wrap), CURRENT_VERSION),
    { ok: false, reason: 'gz_decode_failed' });
  // The failure is not memoized: the intact wrapper still prepares.
  assert.equal((await restorePrepareSaveJsonAsync(encoded.json, CURRENT_VERSION)).ok, true);
});

// Transferring a buffer detaches it in the sender realm. A scratch channel
// applies that engine detach to exactly the buffers serveSavePort listed.
function detachListed(buffers) {
  if (!buffers?.length) return;
  const channel = new MessageChannel();
  for (const buffer of buffers) channel.port1.postMessage(null, [buffer]);
  channel.port1.close();
  channel.port2.close();
}

function entryApi(fakeSelf) {
  return Function('self', SAVE_ENTRY_SOURCE + '\nreturn saveWorkerTestApi;')(fakeSelf);
}

async function driveFile(api, fakeSelf, entryListener, { scope, payload, replyResult }) {
  const posts = [];
  const notices = [];
  let handler = null;
  let closed = false;
  const port = {
    set onmessage(fn) { handler = fn; },
    get onmessage() { return handler; },
    postMessage(message, transfer = []) {
      const resultView = message.result instanceof Uint8Array
        ? message.result
        : message.result?.payload;
      const snapshot = resultView ? new Uint8Array(resultView) : null;
      posts.push({ message, transfer, snapshot });
      detachListed(transfer);
    },
    close() { closed = true; },
  };
  const before = fakeSelf.posts.length;
  const closePort = api.serveSavePort(port, 7, scope, notice => notices.push(notice));
  handler({ data: { id: 1, type: 'file', payload } });
  const relay = await until(() => fakeSelf.posts.slice(before)
    .find(post => post.message.kind === 'file'));
  assert.ok(relay, 'the worker relayed the file request to the page');
  entryListener({ data: { kind: 'fileResult', serial: relay.message.serial,
    id: relay.message.id, result: replyResult() } });
  const post = await until(() => posts[0]);
  assert.ok(post, 'the worker posted exactly one response for the request');
  return { post, notices, closePort, isClosed: () => closed };
}

test('worker restart discards assembled sessions; a fresh assembly encodes cleanly', async () => {
  const id = 's05-restart';
  const descriptor = descriptorFor('quick');
  assert.equal(await handleSaveWorkerRequestAsync({ id, type: 'encode_begin', payload: { descriptor } }), null);
  assert.equal(await handleSaveWorkerRequestAsync({
    id, type: 'encode_part', payload: { key: 'meta', value: { seed: 7, note: 'before restart' } },
  }), null);
  discardSaveAssembly(id);
  const orphaned = await handleSaveWorkerRequestAsync({ id, type: 'encode_finish' });
  assert.deepEqual({ type: orphaned.type, reason: orphaned.reason },
    { type: 'error', reason: 'missing_encode_session' });
  assert.equal(await handleSaveWorkerRequestAsync({ id, type: 'encode_begin', payload: { descriptor } }), null);
  assert.equal(await handleSaveWorkerRequestAsync({
    id, type: 'encode_part', payload: { key: 'meta', value: { seed: 7, note: 'after restart' } },
  }), null);
  // A restorable envelope must carry a player entity: restorePrepareSaveJson
  // refuses a playerless payload as { ok: false, reason: 'no_player' } with
  // no env attached, so a meta-only assembly could never reach env.data.
  assert.equal(await handleSaveWorkerRequestAsync({
    id, type: 'encode_part',
    payload: { key: 'entities', value: { player: { type: 'ship', data: { defId: 'ship_kestrel' } } } },
  }), null);
  const encoded = await handleSaveWorkerRequestAsync({ id, type: 'encode_finish' });
  assert.equal(encoded.type, 'encoded');
  assert.equal(encoded.ok, true, encoded.reason);
  const expectedData = {
    meta: { seed: 7, note: 'after restart' },
    entities: { player: { type: 'ship', data: { defId: 'ship_kestrel' } } },
  };
  const expectedJson = JSON.stringify(
    { ...descriptor, checksum: fnv1a(JSON.stringify(expectedData)), data: expectedData });
  assert.equal(encoded.checksum, fnv1a(JSON.stringify(expectedData)));
  // Byte oracle through the real decode seam (identity for a plain envelope,
  // gunzip for the wrapper): the fresh assembly encodes exactly these bytes.
  assert.equal((await decodeSaveEnvelopeText(encoded.json)).text, expectedJson);
  const decoded = await restorePrepareSaveJsonAsync(encoded.json, CURRENT_VERSION);
  assert.equal(decoded.ok, true, decoded.reason);
  assert.deepEqual(decoded.env.data, expectedData);
  assert.equal(decoded.env.data.meta.note, 'after restart');
  const validateId = 's05-restart-validate';
  assert.equal(await handleSaveWorkerRequestAsync({
    id: validateId, type: 'validate_begin', payload: { currentVersion: CURRENT_VERSION },
  }), null);
  assert.equal(await handleSaveWorkerRequestAsync({
    id: validateId, type: 'validate_part', payload: { chunk: '{"fmt":1}' },
  }), null);
  discardSaveAssembly(validateId);
  const noSession = await handleSaveWorkerRequestAsync({ id: validateId, type: 'validate_finish' });
  assert.deepEqual({ type: noSession.type, reason: noSession.reason },
    { type: 'error', reason: 'missing_validate_session' });
});

test('transfer ownership: raw bytes move to the page, sender detached, receiver copy independent', async t => {
  const { store, request, seed } = await campaignStore(t);
  const data = flightData(1000, 'transfer me');
  const env = { ...descriptorFor('auto'), checksum: fnv1a(JSON.stringify(data)), data };
  await seed(CAMPAIGN, 'auto', env, 1);
  const entry = await request({ op: 'read', kind: 'campaign', campaignId: CAMPAIGN, slot: 'auto' });
  const knownSfs = new Uint8Array(entry.bytes);

  const fakeSelf = {
    posts: [],
    listener: null,
    addEventListener(name, callback) { if (name === 'message') this.listener = callback; },
    postMessage(message, transfer = []) { this.posts.push({ message, transfer }); },
  };
  const api = entryApi(fakeSelf);
  assert.equal(typeof api.serveSavePort, 'function');
  assert.ok(fakeSelf.listener, 'the bundled entry registered its message listener');

  // Campaigns raw route: the result IS the byte buffer. It must be listed
  // for transfer (ownership move), not structured-cloned a second time.
  const raw = await driveFile(api, fakeSelf, fakeSelf.listener, {
    scope: { kind: 'campaigns', campaignId: CAMPAIGN },
    payload: { op: 'raw', campaignId: CAMPAIGN, slot: 'auto' },
    replyResult: () => ({ bytes: new Uint8Array(knownSfs), recovery: false }),
  });
  assert.equal(raw.post.message.type, 'file_result');
  assert.equal(raw.post.transfer.length, 1, 'exactly one buffer is transferred');
  assert.equal(raw.post.transfer[0], raw.post.message.result.buffer);
  assert.deepEqual(raw.post.snapshot, knownSfs, 'receiver bytes are byte-for-byte the stored SFS bytes');
  assert.equal(raw.post.message.result.buffer.byteLength, 0,
    'the transferred sender buffer is detached');
  assert.equal(raw.post.message.result.byteLength, 0);
  raw.closePort();

  // A second raw request still delivers pristine bytes: no retained detached
  // buffer is reused, and the first receiver-side snapshot is unaffected.
  const again = await driveFile(api, fakeSelf, fakeSelf.listener, {
    scope: { kind: 'campaigns', campaignId: CAMPAIGN },
    payload: { op: 'raw', campaignId: CAMPAIGN, slot: 'auto' },
    replyResult: () => ({ bytes: new Uint8Array(knownSfs), recovery: false }),
  });
  assert.deepEqual(again.post.snapshot, knownSfs);
  again.closePort();

  // Single-campaign read route: the decoded payload buffer transfers (the
  // pre-existing ownership move), byte-for-byte the stored envelope JSON.
  const read = await driveFile(api, fakeSelf, fakeSelf.listener, {
    scope: { kind: 'campaign', campaignId: CAMPAIGN },
    payload: { op: 'read', slot: 'auto' },
    replyResult: () => ({ bytes: new Uint8Array(knownSfs), recovery: false }),
  });
  assert.equal(read.post.transfer.length, 1);
  assert.equal(read.post.transfer[0], read.post.message.result.payload.buffer);
  assert.equal(new TextDecoder().decode(read.post.snapshot), JSON.stringify(env));
  assert.equal(read.post.message.result.payload.buffer.byteLength, 0,
    'the transferred payload buffer is detached');
  read.closePort();
  assert.ok(store, 'seed store stays referenced for the harness teardown');
});
