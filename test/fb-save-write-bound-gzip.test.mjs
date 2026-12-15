import assert from 'node:assert/strict';
import test from 'node:test';

import { fnv1a } from '../src/save/checksum.js';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { campaignFlight } from './helpers/campaignStore.mjs';
import { SAVE_WORKER_SOURCE } from './helpers/save-worker-bundle.mjs';
import {
  decodeSaveEnvelopeText,
  encodeSavePayload,
  encodeSavePayloadFinal,
  isGzippedSaveText,
  restorePrepareSaveJsonAsync,
  SAVE_GZIP_FORMAT,
  SAVE_WRITE_MAX_BYTES,
  validateSaveJsonAsync,
} from '../src/save/saveWorker.js';

// FB-093 — write-side bound + gzip contract:
//  * the worker encode refuses over-limit envelopes with a named reason, never a truncated write;
//  * a production-sized envelope lands on disk at ≤50% of its plain byte count when the platform
//    has CompressionStream, and falls back to valid plain JSON when it does not;
//  * compressed and legacy plain generations both validate, prepare, and restore through the
//    async worker lane while the synchronous lane keeps its bool contract via loadAsync.

function largeDataFixture() {
  const data = {
    meta: { seed: 4242, playtimeS: 10_800 },
    player: { credits: 4200, ownedShips: [{ defId: 'ship_kestrel', fittings: [] }], activeShipIndex: 0 },
    entities: { player: { id: 1, type: 'ship', data: { defId: 'ship_kestrel' } }, persistent: [], tick: 648_000 },
    world: { currentSectorId: 'sector_helios_prime', history: [] },
  };
  const buckets = [
    'economy', 'economyContracts', 'factions', 'combat', 'missions', 'careerOrigins',
    'careerLadders', 'scenario', 'automation', 'crafting', 'sectorSim', 'claims',
    'aceMemory', 'lossLedger', 'aftermathWrecks', 'fieldDepletion', 'livingPoiBehaviors',
    'signalInvestigation', 'recoveryEncounters', 'regionalEcology', 'encounterDirector', 'nav', 'settings',
  ];
  for (const key of buckets) data[key] = { history: [] };
  buckets.push('world');
  for (let index = 0; index < 760; index++) {
    data[buckets[index % buckets.length]].history.push({
      id: `receipt-${index}`,
      stationId: `station-${index % 12}`,
      commodityId: `commodity-${index % 18}`,
      detail: `${index}:`.padEnd(560, String(index % 10)),
    });
  }
  return data;
}

function descriptor() {
  return {
    fmt: 'spaceface-save',
    version: CURRENT_VERSION,
    savedAt: '2026-10-02T03:00:00.000Z',
    playtimeS: 10_800,
    slot: 'auto',
  };
}

function evalWorkerSource(overrides = {}) {
  // Bare global names inside the worker source resolve through the Function formals first —
  // passing undefined for CompressionStream/DecompressionStream simulates a platform without
  // the web compression APIs while Blob/btoa keep resolving to Node's real globals.
  const responses = [];
  const self = {
    addEventListener(name, callback) {
      if (name === 'message') self.__listener = callback;
    },
    postMessage(value) { responses.push(value); },
  };
  Function('self', 'performance', 'CompressionStream', 'DecompressionStream', SAVE_WORKER_SOURCE)(
    self,
    globalThis.performance,
    'CompressionStream' in overrides ? overrides.CompressionStream : globalThis.CompressionStream,
    'DecompressionStream' in overrides ? overrides.DecompressionStream : globalThis.DecompressionStream,
  );
  return {
    responses,
    post(request) { self.__listener({ data: request }); },
    async waitFor(predicate = (value) => value !== undefined, limit = 5000) {
      for (let turn = 0; turn < limit; turn++) {
        const found = responses.find(predicate);
        if (found) return found;
        await new Promise((resolve) => setImmediate(resolve));
      }
      return responses.find(predicate);
    },
  };
}

test('worker encode compresses a production-sized envelope below half its plain bytes', async () => {
  const data = largeDataFixture();
  const plain = encodeSavePayload({ descriptor: descriptor(), data });
  const encoded = await encodeSavePayloadFinal({ descriptor: descriptor(), data });
  assert.equal(encoded.ok, true);
  if (encoded.gz === true) {
    assert.equal(isGzippedSaveText(encoded.json), true);
    const outer = JSON.parse(encoded.json);
    assert.equal(outer.fmt, SAVE_GZIP_FORMAT);
    assert.equal(outer.version, CURRENT_VERSION);
    assert.equal(outer.checksum, plain.checksum);
    assert.ok(
      encoded.json.length <= plain.json.length * 0.5,
      `compressed ${encoded.json.length} must be ≤50% of plain ${plain.json.length}`,
    );
    const decoded = await decodeSaveEnvelopeText(encoded.json);
    assert.equal(decoded.ok, true);
    assert.equal(decoded.text, plain.json);
  } else {
    // Platform without CompressionStream — the plain JSON write remains valid and loadable.
    assert.equal(encoded.json, plain.json);
  }
});

test('over-limit envelopes are refused with the named bound reason, never a truncated write', async () => {
  const oversized = await encodeSavePayloadFinal({
    descriptor: descriptor(),
    data: { ...largeDataFixture(), blob: 'x'.repeat(SAVE_WRITE_MAX_BYTES + 64) },
  });
  assert.equal(oversized.ok, false);
  assert.equal(oversized.reason, 'save_size_limit');
  assert.equal(oversized.limit, SAVE_WRITE_MAX_BYTES);
  assert.ok(oversized.actual > SAVE_WRITE_MAX_BYTES);

  const tooManyEntities = await encodeSavePayloadFinal({
    descriptor: descriptor(),
    data: {
      ...largeDataFixture(),
      entities: {
        player: { id: 1, type: 'ship' },
        persistent: Array.from({ length: 2049 }, (_, index) => ({ id: index + 2 })),
      },
    },
  });
  assert.equal(tooManyEntities.ok, false);
  assert.equal(tooManyEntities.reason, 'import_persistent_entity_limit');
});

test('bundled worker source encodes gzipped and refuses over-limit with the same reasons', async () => {
  const worker = evalWorkerSource();
  worker.post({ id: 1, type: 'encode', payload: { descriptor: descriptor(), data: largeDataFixture() } });
  const encoded = await worker.waitFor((message) => message && message.id === 1);
  assert.equal(encoded.type, 'encoded');
  assert.equal(encoded.ok, true);
  assert.equal(isGzippedSaveText(encoded.json), true, 'bundled worker should emit the gz wrapper');
  const decoded = await decodeSaveEnvelopeText(encoded.json);
  assert.equal(decoded.ok, true);
  assert.deepEqual(JSON.parse(decoded.text).data.entities.player, { id: 1, type: 'ship', data: { defId: 'ship_kestrel' } });

  worker.post({
    id: 2,
    type: 'encode',
    payload: { descriptor: descriptor(), data: { ...largeDataFixture(), blob: 'x'.repeat(SAVE_WRITE_MAX_BYTES + 64) } },
  });
  const refused = await worker.waitFor((message) => message && message.id === 2);
  assert.equal(refused.type, 'encoded');
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'save_size_limit');
});

test('bundled worker falls back to valid plain JSON when compression APIs are missing', async () => {
  const worker = evalWorkerSource({ CompressionStream: undefined, DecompressionStream: undefined });
  worker.post({ id: 3, type: 'encode', payload: { descriptor: descriptor(), data: largeDataFixture() } });
  const encoded = await worker.waitFor((message) => message && message.id === 3);
  assert.equal(encoded.type, 'encoded');
  assert.equal(encoded.ok, true);
  assert.equal(encoded.gz, false);
  assert.equal(isGzippedSaveText(encoded.json), false);
  const validated = await validateSaveJsonAsync(encoded.json, CURRENT_VERSION);
  assert.equal(validated.ok, true);
});

test('compressed and legacy plain generations both validate and restore through the async lane', async () => {
  const data = largeDataFixture();
  const plain = encodeSavePayload({ descriptor: descriptor(), data }).json;
  const compressed = (await encodeSavePayloadFinal({ descriptor: descriptor(), data })).json;

  for (const raw of [plain, compressed]) {
    const validated = await validateSaveJsonAsync(raw, CURRENT_VERSION);
    assert.equal(validated.ok, true, `generation ${isGzippedSaveText(raw) ? 'gz' : 'plain'} must validate`);
    assert.equal(validated.version, CURRENT_VERSION);
    const prepared = await restorePrepareSaveJsonAsync(raw, CURRENT_VERSION);
    assert.equal(prepared.ok, true);
    assert.equal(prepared.env.data.entities.tick, 648_000);
  }

  const worker = evalWorkerSource();
  worker.post({ id: 4, type: 'validate', payload: { raw: compressed, currentVersion: CURRENT_VERSION } });
  const validated = await worker.waitFor((message) => message && message.id === 4);
  assert.equal(validated.result.ok, true);
  worker.post({ id: 5, type: 'restore_prepare', payload: { raw: compressed, currentVersion: CURRENT_VERSION } });
  const prepared = await worker.waitFor((message) => message && message.id === 5);
  assert.equal(prepared.type, 'restored_prepare');
  assert.equal(prepared.result.ok, true);
});

// Legacy gzip travels through Import. SFS owns both generations after that.
test('a compressed import restores through the async lane and persists a playable slot', async t => {
  const { save, state, events } = await campaignFlight(t);
  state.player.credits = 7331;
  state.meta.playtimeS = state.simTime = 10800;
  state.tick = 648000;
  const descriptor = save.serialize('quick');
  const encoded = await encodeSavePayloadFinal({ descriptor, data: descriptor.data });
  assert.ok(encoded.ok && isGzippedSaveText(encoded.json));
  state.tick = state.simTime = state.meta.playtimeS = state.player.credits = 1;
  assert.equal(await save.importString(encoded.json, 'quick'), true);
  assert.equal(state.tick, 648000);
  assert.equal(state.meta.playtimeS, 10800);
  assert.equal(state.player.credits, 7331);
  assert.equal(state.save.currentSlot, 'quick');
  assert.ok(events.some(event => event.name === 'save:loaded'));
  state.player.credits = 1;
  assert.ok(await save.load('quick'));
  assert.equal(state.player.credits, 7331);
});

test('the imported gzip generation survives a torn replacement without overwriting broken bytes', async t => {
  const { save, state, root, store, events } = await campaignFlight(t);
  const descriptor = save.serialize('quick');
  const encoded = await encodeSavePayloadFinal({ descriptor, data: descriptor.data });
  assert.ok(encoded.ok && isGzippedSaveText(encoded.json));
  assert.ok(await save.importString(encoded.json, 'quick'));
  state.player.credits = 1;
  assert.ok(await save.saveAsync('quick'));
  const [id] = await store.campaignIds();
  await writeFile(join(root, 'campaigns', id, 'quick.sfs'), 'torn');
  assert.equal(await save.load('quick'), true);
  assert.equal(state.player.credits, descriptor.data.player.credits);
  assert.equal(events.find(e => e.name === 'save:recovered').payload.promoted, false);
  assert.equal(state.save.currentSlot, 'quick');
  assert.equal(new TextDecoder().decode(await save.exportBrokenSlot('quick')), 'torn');
});
