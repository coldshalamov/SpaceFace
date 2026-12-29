import { createPageSaveHost } from '../src/save/pageSaveHost.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { fnv1a } from '../src/save/checksum.js';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import { createGameState } from '../src/core/gameState.js';
import { save as saveSystem } from '../src/save/saveSystem.js';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSaveClient } from '../src/save/saveClient.js';
import { createSaveFileHost } from '../scripts/lib/saveFileHost.cjs';
import { createSaveFileStore } from '../src/save/store/saveFileStore.js';
import { saveWriterHarness, SAVE_WORKER_SOURCE } from './helpers/save-worker-bundle.mjs';
import { ensurePerfRuntime } from '../src/core/perfRuntime.js';
import {
  decodeSaveEnvelopeText,
  encodeSavePayload,
  handleSaveWorkerRequest,
  validateSaveJson,
} from '../src/save/saveWorker.js';

const PERF_PROBE_SOURCE = fs.readFileSync(
  new URL('../scripts/probe-performance-profile.mjs', import.meta.url),
  'utf8',
);

function largeDataFixture() {
  const data = {
    meta: { seed: 47, playtimeS: 1200 },
    player: { credits: 4200, ownedShips: [{ defId: 'ship_kestrel', fittings: [] }], activeShipIndex: 0 },
    entities: { player: { id: 1, type: 'ship', data: { defId: 'ship_kestrel' } }, persistent: [], tick: 72000 },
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

function productionStateFixture() {
  const state = createGameState(47);
  state.mode = 'flight';
  state.tick = 72_000;
  state.simTime = 1200;
  state.meta.playtimeS = 1200;
  state.world.currentSectorId = 'sector_helios_prime';
  const player = {
    id: 1, alive: true, type: 'ship', team: 0, factionId: 'faction_free',
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
    radius: 9, mass: 18, hull: 100, hullMax: 100,
    flags: { isPlayer: true }, data: { defId: 'ship_kestrel' },
  };
  state.playerId = player.id;
  state.entities.set(player.id, player);
  state.entityList.push(player);

  const buckets = [
    'claims', 'aceMemory', 'lossLedger', 'aftermathWrecks', 'fieldDepletion',
    'livingPoiBehaviors', 'signalInvestigation', 'recoveryEncounters', 'regionalEcology',
  ];
  for (const key of buckets) state[key] = { history: [] };
  state.careers.origins = { history: [] };
  state.careers.ladders = { history: [] };
  state.scenario.history = [];
  state.automation.history = [];
  const destinations = [
    ...buckets.map((key) => state[key].history),
    state.careers.origins.history,
    state.careers.ladders.history,
    state.scenario.history,
    state.automation.history,
  ];
  for (let index = 0; index < 760; index++) {
    destinations[index % destinations.length].push({
      id: `receipt-${index}`,
      stationId: `station-${index % 12}`,
      commodityId: `commodity-${index % 18}`,
      detail: `${index}:`.padEnd(560, String(index % 10)),
    });
  }
  return state;
}

test('worker encoder preserves exact checksum and envelope JSON for the production-sized fixture', () => {
  const data = largeDataFixture();
  const descriptor = {
    fmt: 'spaceface-save', version: CURRENT_VERSION,
    savedAt: '2026-07-12T12:00:00.000Z', playtimeS: 1200, slot: 'auto',
  };
  const result = encodeSavePayload({ descriptor, data });
  assert.ok(result.json.length >= 470_000 && result.json.length <= 500_000,
    `fixture should stay near the observed 473KB envelope, got ${result.json.length}`);
  assert.equal(result.checksum, fnv1a(JSON.stringify(data)));
  const parsed = JSON.parse(result.json);
  assert.deepEqual(parsed, { ...descriptor, checksum: result.checksum, data });
  assert.deepEqual(validateSaveJson(result.json, CURRENT_VERSION), {
    ok: true,
    version: CURRENT_VERSION,
    savedAt: descriptor.savedAt,
    checksum: result.checksum,
  });
});

test('worker validation fails closed on interrupted or checksum-drifted bytes', () => {
  const data = largeDataFixture();
  const descriptor = {
    fmt: 'spaceface-save', version: CURRENT_VERSION,
    savedAt: '2026-07-12T12:00:00.000Z', playtimeS: 1200, slot: 'auto',
  };
  const result = encodeSavePayload({ descriptor, data });
  assert.equal(validateSaveJson(result.json.slice(0, -17), CURRENT_VERSION).ok, false);
  const drifted = result.json.replace('"credits":4200', '"credits":4201');
  assert.deepEqual(validateSaveJson(drifted, CURRENT_VERSION), { ok: false, reason: 'checksum' });
});

test('worker validation accepts a save through bounded string chunks', () => {
  const data = largeDataFixture();
  const descriptor = {
    fmt: 'spaceface-save', version: CURRENT_VERSION,
    savedAt: '2026-07-12T12:00:00.000Z', playtimeS: 1200, slot: 'auto',
  };
  const { json } = encodeSavePayload({ descriptor, data });
  const id = 91;
  assert.equal(handleSaveWorkerRequest({
    id, type: 'validate_begin', payload: { currentVersion: CURRENT_VERSION },
  }), null);
  for (let offset = 0; offset < json.length; offset += 16_384) {
    assert.equal(handleSaveWorkerRequest({
      id, type: 'validate_part', payload: { chunk: json.slice(offset, offset + 16_384) },
    }), null);
  }
  const response = handleSaveWorkerRequest({ id, type: 'validate_finish' });
  assert.equal(response.type, 'validated');
  assert.equal(response.result.ok, true);
  assert.equal(response.result.checksum, fnv1a(JSON.stringify(data)));
});

test('bundled browser entry executes the same encoder as the imported module', { timeout: 15000 }, async () => {
  let listener = null;
  let resolveReply;
  const reply = new Promise(resolve => { resolveReply = resolve; });
  const self = {
    addEventListener(name, callback) { if (name === 'message') listener = callback; },
    postMessage: resolveReply,
  };
  Function('self', 'performance', SAVE_WORKER_SOURCE)(self, globalThis.performance);
  const data = largeDataFixture();
  listener({ data: {
    id: 7,
    type: 'encode',
    payload: {
      descriptor: { fmt: 'spaceface-save', version: CURRENT_VERSION, savedAt: 'x', playtimeS: 1, slot: 'auto' },
      data,
    },
  } });
  // FB-093 — the bundled encoder bounds + compresses asynchronously now; await its postMessage.
  const response = await reply;
  assert.equal(response.type, 'encoded');
  assert.equal(response.checksum, fnv1a(JSON.stringify(data)));
  const decoded = await decodeSaveEnvelopeText(response.json);
  assert.equal(decoded.ok, true);
  const parsed = JSON.parse(decoded.text).data;
  assert.equal(Object.values(parsed).reduce((sum, value) => (
    sum + (value && Array.isArray(value.history) ? value.history.length : 0)
  ), 0), 760);
});

test('the page resolves the save entry once and reports construction failure', async () => {
  const OriginalWorker = globalThis.Worker;
  const workers = [];
  try {
    globalThis.Worker = class {
      constructor(url, options) { this.url = url; this.options = options; workers.push(this); }
      postMessage(msg) {
        if (msg.kind === 'attach') msg.port.close();
        if (msg.kind === 'barrier') this.onmessage({ data: msg });
      }
      terminate() { this.terminated = true; }
    };
    const host = createPageSaveHost();
    const first = host.connect();
    const second = host.connect();
    assert.equal(workers.length, 1);
    const [worker] = workers;
    assert.ok(worker.url.endsWith('/src/save/saveWorkerEntry.js'));
    assert.deepEqual(worker.options, { type: 'module', name: 'spaceface-save' });
    first.close();
    second.close();
    assert.ok(!worker.terminated);
    await host.dispose();
    assert.ok(worker.terminated);
    globalThis.Worker = class { constructor() { throw new Error('worker construction failed'); } };
    assert.throws(() => host.connect(), /worker construction failed/);
  } finally {
    if (OriginalWorker === undefined) delete globalThis.Worker;
    else globalThis.Worker = OriginalWorker;
  }
});

function assertCanonicalSaveData(save, raw, message = 'worker save must match canonical serialization exactly') {
  const restored = JSON.parse(raw);
  const liveTick = save.state.tick;
  save.state.tick = restored.data.entities.tick;
  let canonical;
  try { canonical = save.serializeData(); }
  finally { save.state.tick = liveTick; }
  // Both canonical paths intentionally stamp their own call time. Normalize only that volatile
  // metadata field; every durable gameplay field and key order remains an exact comparison.
  canonical.meta.lastSavedAt = restored.data.meta.lastSavedAt;
  assert.deepEqual(restored.data, canonical, message);
}

// Run a real save port, browser worker entry and disposable file host. The test
// pumps only the simulation scheduler. Disk writes finish on their own clock.
function autosaveHarness(t, { cloneFloorMs = 0, advanceTick = false, beforeWrite } = {}) {
  const save = Object.create(saveSystem);
  const root = fs.mkdtempSync(join(tmpdir(), 'sf-bounded-'));
  const disk = createSaveFileHost(root);
  const store = createSaveFileStore(disk.request);
  const posts = [];
  const tasks = [];
  const events = [];
  const state = productionStateFixture();
  ensurePerfRuntime(state);
  const { host } = saveWriterHarness(t, {
    async transport(call) {
      if (call.op === 'write') await beforeWrite?.(call, store);
      return disk.request(call);
    },
  });
  const link = host.connect({ kind: 'campaigns' });
  const { port } = link;
  const post = port.postMessage.bind(port);
  port.postMessage = (message, transfer) => {
    if (message.type !== 'file') return post(message, transfer);
    posts.push(message.payload);
    // postMessage already pays for the structured clone. Pad only the remainder.
    const until = performance.now() + cloneFloorMs;
    post(message, transfer);
    while (performance.now() < until) { /* slow clone fixture */ }
  };
  const saveClient = createSaveClient(port);
  t.after(async () => {
    await host.dispose();
    fs.rmSync(root, { recursive: true, force: true });
  });
  let scheduledTurns = 0;

  const handlers = new Map();
  const bus = {
    on(name, callback) {
      const list = handlers.get(name) || [];
      list.push(callback);
      handlers.set(name, list);
      return () => handlers.set(name, list.filter(entry => entry !== callback));
    },
    emit(name, payload) {
      events.push({ name, payload });
      for (const callback of [...(handlers.get(name) || [])]) callback(payload);
    },
  };
  save.init({ state, bus, helpers: { saveClient }, registry: new Map() });
  save._scheduleAutosaveWork = callback => {
    tasks.push(() => {
      scheduledTurns++;
      if (advanceTick) state.tick++;
      return callback();
    });
  };
  function capture() {
    let pending;
    for (let turns = 0; tasks.length; turns++) {
      assert.ok(turns < 500, 'autosave task graph must settle');
      pending = tasks.shift()();
    }
    return pending;
  }
  const campaign = () => store.campaign(save._campaignId);
  async function raw(slot = 'auto', backup = false) {
    const file = backup ? await campaign().readBackup(slot) : await campaign().read(slot);
    assert.ok(file, 'expected durable ' + slot);
    return new TextDecoder().decode(file.payload);
  }
  return {
    state, save, store, host, bus, tasks, events, posts, campaign, raw, capture,
    get scheduledTurns() { return scheduledTurns; },
    async drain() {
      await capture();
      assert.equal(save._autosaveInFlight, false, 'waiting for durable worker reply');
    },
  };
}

test('production capture plan is fixed-tick, worker-encoded, phased, and truthfully reports raw 8/12ms limits', async t => {
  const h = autosaveHarness(t);
  const { save } = h;
  assert.equal(save.requestAutosave('bounded', { force: true }), true);
  await h.drain();

  const complete = h.events.find((event) => event.name === 'save:completed');
  assert.ok(complete, `worker path must publish one completed receipt; receipts=${JSON.stringify(h.events.filter((event) => event.name.startsWith('save:')))}`);
  assert.equal(h.events.some((event) => event.name === 'save:error'), false);
  assert.equal(typeof complete.payload.maxBlockingPhase, 'string');
  assert.equal(complete.payload.totalBlockingMs, complete.payload.totalCpuMs,
    'legacy totalCpuMs must remain an exact alias for synchronous wall/block observations');
  assert.equal(complete.payload.observedTargetMet,
    complete.payload.maxBlockingSliceMs <= 8,
    'the 8ms scheduling target must report raw wall-clock misses instead of hiding contention');
  // The load route no longer pre-runs a capture; the first real autosave is the only capture and
  // pays JIT once, so this first cold capture is a measurement: the flag must be truthful. The
  // unchanged 12ms hard limit is enforced on the warm serial autosaves below.
  assert.equal(complete.payload.observedHardLimitMet, complete.payload.maxBlockingSliceMs <= 12,
    'the 12ms hard-limit flag must report the raw slice truthfully');
  assert.ok(Number.isFinite(complete.payload.captureStartedAtMs)
    && Number.isFinite(complete.payload.captureEndedAtMs)
    && complete.payload.captureEndedAtMs >= complete.payload.captureStartedAtMs,
  'receipt must expose the exact browser-clock capture interval for long-task attribution');
  assert.equal(complete.payload.workerSetupMs, 0, 'the page creates the writer once');
  assert.ok(complete.payload.workerDispatchMs > 0, 'structured-clone dispatch must be timed');
  assert.ok(complete.payload.workerRoundtripMs >= complete.payload.workerDispatchMs,
    'worker roundtrip wall latency must be reported separately from synchronous dispatch CPU');
  assert.equal(complete.payload.serializerTimings.length >= 29, true,
    'every production serializer must carry an individual timing sample');
  assert.deepEqual(
    new Set(complete.payload.serializerTimings.map(({ key }) => key)),
    new Set(save._saveCapturePlan().map(([key]) => key)),
  );
  if (complete.payload.maxSerializerMs > 12) {
    assert.equal(typeof complete.payload.slowSerializer, 'string',
      'a raw serializer wall observation over 12ms must remain attributed in telemetry');
  }
  if (process.env.SF_AUTOSAVE_DIAGNOSTICS === '1') {
    const phases = {};
    for (const sample of complete.payload.blockingSamples) {
      const phase = phases[sample.phase] || { count: 0, totalMs: 0, maxMs: 0 };
      phase.count++;
      phase.totalMs += sample.ms;
      phase.maxMs = Math.max(phase.maxMs, sample.ms);
      phases[sample.phase] = phase;
    }
    console.log('[autosave-distribution]', JSON.stringify({
      bytes: complete.payload.bytes,
      totalCpuMs: complete.payload.totalCpuMs,
      workerCpuMs: complete.payload.stringifyMs,
      maxBlockingSliceMs: complete.payload.maxBlockingSliceMs,
      maxBlockingPhase: complete.payload.maxBlockingPhase,
      maxSerializerMs: complete.payload.maxSerializerMs,
      phases,
    }));
  }
  const raw = await h.raw();
  const restored = JSON.parse(raw);
  assertCanonicalSaveData(save, raw, 'incremental worker path must preserve exact canonical save data');
  assert.ok(raw.length >= 430_000 && raw.length <= 520_000,
    `production serializer fixture should remain near the observed 473KB envelope, got ${raw.length}`);
  assert.equal(restored.checksum, fnv1a(JSON.stringify(restored.data)));
  assert.equal(restored.data.entities.tick, 72000);
  // Every planned section is written, except the light packs, which have none here to write.
  assert.deepEqual(Object.keys(restored.data), save._saveCapturePlan().map(([key]) => key).filter((key) => key !== 'lightPacks'));
  const durableHistories = [
    restored.data.claims, restored.data.aceMemory, restored.data.lossLedger,
    restored.data.aftermathWrecks, restored.data.fieldDepletion,
    restored.data.livingPoiBehaviors, restored.data.signalInvestigation,
    restored.data.recoveryEncounters, restored.data.regionalEcology,
    restored.data.careerOrigins, restored.data.careerLadders,
    restored.data.scenario, restored.data.automation,
  ];
  assert.equal(durableHistories.reduce((sum, item) => sum + (item.history?.length || 0), 0), 760);
  assert.equal(h.state.tick, 72000);
  const saves = h.state.perfRuntime.getReport().saves;
  assert.equal(h.posts.length, 1, 'all sections travel to the writer together');
  assert.equal(h.posts[0].op, 'write');
  assert.deepEqual(h.posts[0].data, restored.data);
  assert.equal((await h.campaign().list()).length, 1);
  assert.equal(saves.autosaveCount, 1);
  assert.equal(saves.backup.samples, 1);
  assert.equal(saves.readback.samples, 1);
  assert.equal(saves.verify.samples, 1);
  assert.equal(saves.workerSetup.samples, 1);
  assert.equal(saves.workerDispatch.samples, 1);
  assert.equal(saves.workerRoundtrip.samples, 1);
  assert.equal(saves.maxSerializer.samples, 1);
  assert.equal(saves.totalBlocking.samples, 1);
  assert.equal(saves.targetMissCount, complete.payload.observedTargetMet ? 0 : 1,
    'target misses are telemetry; the unchanged 12ms hard gate remains the acceptance boundary');
  assert.equal(saves.hardLimitMissCount, complete.payload.observedHardLimitMet ? 0 : 1);
});

test('three serial production autosaves preserve exact data, report the 8ms target, and meet the raw 12ms hard limit', async t => {
  const h = autosaveHarness(t);
  const { save } = h;
  const receipts = [];
  const storedGenerations = [];
  for (let run = 0; run < 3; run++) {
    const eventStart = h.events.length;
    assert.equal(save.requestAutosave(`serial_${run}`, { force: true }), true);
    await h.drain();
    const completed = h.events.slice(eventStart).find((event) => event.name === 'save:completed');
    assert.ok(completed, `serial autosave ${run + 1} must complete`);
    receipts.push(completed.payload);
    assert.equal(completed.payload.observedTargetMet,
      completed.payload.maxBlockingSliceMs <= 8,
      `serial autosave ${run + 1} must truthfully report the raw 8ms target`);
    assert.equal(completed.payload.observedHardLimitMet, true,
      `serial autosave ${run + 1} must meet the raw 12ms hard limit`);
    storedGenerations.push(await h.raw(completed.payload.fileSlot));
    assertCanonicalSaveData(save, storedGenerations.at(-1),
      `serial autosave ${run + 1} must match canonical serialization exactly`);
  }
  assert.equal(receipts.length, 3);
  assert.deepEqual(await Promise.all(['auto', 'auto-2', 'auto-3'].map(slot => h.raw(slot))), storedGenerations);
});

test('periodic saves rotate three files, and compare generations before replacing the oldest', async t => {
  let conflict = false;
  const h = autosaveHarness(t, { async beforeWrite(call, store) {
    if (!conflict) return;
    const handle = store.campaign(call.campaignId);
    const current = await handle.read(call.slot);
    assert.equal(call.expectedGeneration, current.header.generation);
    await handle.write(call.slot, { ...current.header, generation: 99 }, current.payload, call.expectedGeneration);
  } });
  const { save, state } = h;
  state.settings.gameplay.autosaveIntervalS = 120;
  async function interval() {
    state.meta.playtimeS += 120;
    save._lastAutosaveAt = -Infinity;
    save.update(1 / 60, state);
    await h.drain();
  }
  await interval();
  const first = await h.raw();
  await interval();
  await interval();
  await interval();
  assert.equal(h.events.filter(event => event.name === 'save:completed').length, 4);
  assert.equal(await h.raw('auto', true), first);
  assert.notEqual(await h.raw(), first);
  conflict = true;
  await interval();
  assert.equal(h.events.filter(event => event.name === 'save:error').length, 1);
  assert.equal((await h.campaign().read('auto-2')).header.generation, 99);
});

test('six simultaneous autosave requests coalesce into one exact production save', async t => {
  const h = autosaveHarness(t);
  const { save } = h;
  const accepted = Array.from({ length: 6 }, (_, index) => (
    save.requestAutosave(`simultaneous_${index}`, { force: true })
  ));
  assert.deepEqual(accepted, [true, false, false, false, false, false]);
  await h.drain();
  const completed = h.events.filter((event) => event.name === 'save:completed');
  assert.equal(completed.length, 1);
  assert.equal(h.events.some((event) => event.name === 'save:error'), false);
  assert.equal(h.posts.length, 1);
  assertCanonicalSaveData(save, await h.raw());
});

test('interrupted worker reports failure and keeps the previous generation playable without local fallback', async t => {
  const h = autosaveHarness(t);
  const { save } = h;
  assert.ok(save.requestAutosave('first', { force: true }));
  await h.drain();
  const previous = await h.raw();
  save._saveClient.close('save_worker_failed');
  assert.ok(save.requestAutosave('worker_interrupt', { force: true }));
  await h.drain();
  assert.equal(save._capturePins.size, 0, 'the worker refusal released the pinned snapshot');
  assert.equal(h.events.filter(event => event.name === 'save:error').length, 1);
  assert.equal(h.posts.length, 1);
  assert.equal(await h.raw(), previous);
  assert.equal(validateSaveJson(previous, CURRENT_VERSION).ok, true);
});

test('restore supersedes capture before dispatch, with one terminal receipt and no write', async t => {
  const h = autosaveHarness(t);
  const { save } = h;
  assert.ok(save.requestAutosave('first', { force: true }));
  await h.drain();
  const previous = await h.raw();
  assert.ok(save.requestAutosave('superseded', { force: true }));
  h.tasks.shift()();
  assert.equal(h.posts.length, 1);
  const job = save._activeAutosaveJob;
  assert.ok(save._capturePins.has(job));
  save._beginRestoreSequence();
  assert.equal(save._capturePins.size, 0);
  assert.equal(job.capture, null, 'the scheduled dispatch must no longer own the old pages');
  await h.drain();
  assert.deepEqual(h.events.filter(event => event.name === 'save:error').map(event => event.payload.failure), ['superseded']);
  assert.equal(await h.raw(), previous);
  assert.equal(h.posts.length, 1);
});

test('new game cancels the old receipt, and a previously accepted write drains only to its original campaign', async t => {
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  const h = autosaveHarness(t, { beforeWrite(call) { started.resolve(call); return release.promise; } });
  const { save } = h;
  assert.ok(save.requestAutosave('old_run', { force: true }));
  const pending = h.capture();
  try {
    assert.equal(save._activeSaveRequests.size, 1);
    const { campaignId } = await started.promise;
    assert.equal(campaignId, save._campaignId);
    h.bus.emit('game:new');
    assert.equal(save._capturePins.size, 0, 'old campaign pages are released before the disk write settles');
    assert.equal(save._activeSaveRequests.size, 0);
    const epoch = save._runEpoch;
    h.bus.emit('game:newGame');
    assert.equal(save._runEpoch, epoch, 'post-reset alias must not invalidate new work');
    assert.notEqual(save._campaignId, campaignId);
    release.resolve();
    await pending;
    await h.host.drain();
    assert.equal((await h.store.campaign(campaignId).list()).length, 1);
    assert.deepEqual(await h.campaign().list(), []);
    assert.deepEqual(h.events.filter(event => event.name === 'save:error').map(event => event.payload.failure), ['superseded']);
    assert.equal(h.events.some(event => event.name === 'save:completed'), false);
    assert.equal(save._autosaveInFlight, false);
    h.bus.emit('game:started');
    h.bus.emit('game:newGame');
    assert.equal(save._runEpoch, epoch + 1);
  } finally { release.resolve(); }
});

test('production snapshot remains at one tick during 120 ticks of concurrent flight without rerunning serializers', async t => {
  const h = autosaveHarness(t, { advanceTick: true });
  const { save, state } = h;
  const calls = new Map();
  const plan = save._saveCapturePlan.bind(save);
  save._saveCapturePlan = () => plan().map(([key, read]) => [key, () => {
    calls.set(key, (calls.get(key) || 0) + 1);
    return read();
  }]);
  assert.ok(save.requestAutosave('live_tick_churn', { force: true }));
  const pending = h.capture();
  for (let turn = 0; turn < 120; turn++) {
    state.tick++;
    assert.equal(save.requestAutosave('flight', { force: true }), false);
  }
  await pending;
  const raw = await h.raw();
  assert.ok(JSON.parse(raw).data.entities.tick <= state.tick - 120);
  assert.equal(h.posts.length, 1);
  assert.equal(calls.size, plan().length);
  for (const [key, count] of calls) assert.equal(count, 1, key + ' captured once');
  assert.equal(save._activeAutosaveJob, null);
  assertCanonicalSaveData(save, raw);
});

test('raw blocking observations are never rounded below the 8/12ms receipt thresholds', () => {
  const targetOverage = 8.000_001;
  const hardOverage = 12.000_001;
  const timing = saveSystem._saveTiming({
    slot: 'auto', reason: 'threshold_truth', autosave: true, started: performance.now(),
    blockingSamples: [
      { phase: 'target_boundary', ms: targetOverage },
      { phase: 'hard_boundary', ms: hardOverage },
    ],
  });
  assert.deepEqual(timing.blockingSamples, [
    { phase: 'target_boundary', ms: targetOverage },
    { phase: 'hard_boundary', ms: hardOverage },
  ]);
  assert.equal(timing.maxBlockingSliceMs, hardOverage);
  assert.equal(timing.observedTargetMet, false);
  assert.equal(timing.observedHardLimitMet, false,
    'every raw observation above 12ms must fail the hard flag, even below display rounding precision');
});

test('an indivisible 14ms serializer trips the unchanged hard-budget telemetry without losing the save', async t => {
  const h = autosaveHarness(t);
  const { save } = h;
  const originalPlan = save._saveCapturePlan;
  save._saveCapturePlan = () => {
    const plan = originalPlan.call(save);
    plan[0] = ['heavy-real-serializer', () => {
      const until = performance.now() + 14;
      while (performance.now() < until) { /* intentional test load */ }
      return { captured: true };
    }];
    return plan;
  };
  assert.equal(save.requestAutosave('heavy_serializer', { force: true }), true);
  await h.drain();
  const completed = h.events.find((event) => event.name === 'save:completed');
  assert.ok(completed, 'timing contention must never turn a valid snapshot into data loss');
  assert.equal(completed.payload.observedHardLimitMet, false);
  assert.ok(completed.payload.maxSerializerMs >= 12);
  assert.equal(completed.payload.slowSerializer, 'heavy-real-serializer');
  assert.equal(validateSaveJson(await h.raw(), CURRENT_VERSION).ok, true);
  const saves = h.state.perfRuntime.getReport().saves;
  assert.equal(saves.targetMissCount, 1);
  assert.equal(saves.hardLimitMissCount, 1);
});

test('crowded-flight probe enforces the save system 12ms serializer and capture-task contract', () => {
  assert.match(
    PERF_PROBE_SOURCE,
    /const AUTOSAVE_DURATION_BUDGET_MS\s*=\s*Number\([^;]+\|\|\s*12\s*\)/,
    'the live perf probe must default to the save system hard 12ms observation threshold',
  );
  assert.match(
    PERF_PROBE_SOURCE,
    /budget\('autosave\.maxSerializer\.max',[\s\S]{0,240}AUTOSAVE_DURATION_BUDGET_MS/,
    'crowded flight must fail when an individual production serializer exceeds 12ms',
  );
  assert.match(
    PERF_PROBE_SOURCE,
    /budget\('autosave\.maxBlockingSlice\.max',[\s\S]{0,240}AUTOSAVE_DURATION_BUDGET_MS/,
    'crowded flight must fail when any autosave browser task exceeds 12ms',
  );
  assert.match(
    PERF_PROBE_SOURCE,
    /budget\('autosave\.requestCall\.max',[\s\S]{0,240}AUTOSAVE_DURATION_BUDGET_MS/,
    'crowded flight must fail when requestAutosave blocks past 12ms',
  );
  assert.match(
    PERF_PROBE_SOURCE,
    /budget\('autosave\.captureLongTasks\.max',[\s\S]{0,240}'<=',\s*0/,
    'crowded flight must reject a main-thread long task overlapping autosave capture',
  );
  assert.match(
    PERF_PROBE_SOURCE,
    /budget\('autosave\.errors\.max',[\s\S]{0,240}'<=',\s*0/,
    'crowded flight must reject every save:error receipt',
  );
  assert.match(
    PERF_PROBE_SOURCE,
    /new PerformanceObserver\([\s\S]{0,500}entryTypes:\s*\['longtask'\]/,
    'the browser sample must observe real main-thread long tasks instead of inferring them from wall time',
  );
  assert.match(
    PERF_PROBE_SOURCE,
    /maxSerializerMs:\s*seriesStats\(maxSerializers\)/,
    'autosave summary must retain the completed receipt serializer maximum',
  );
  assert.match(
    PERF_PROBE_SOURCE,
    /captureLongTaskCount:\s*autosaveCaptureLongTasks\.length/,
    'autosave summary must expose capture-overlapping long-task count',
  );
});

test('production scheduler prefers prompt hops and never arms a 250ms idle deadline per work item', () => {
  const source = fs.readFileSync(new URL('../src/save/saveSystem.js', import.meta.url), 'utf8')
    + fs.readFileSync(new URL('../src/save/writer.js', import.meta.url), 'utf8');
  assert.match(
    source,
    /writeScheduleAutosaveWork\s*\(\s*save\s*,\s*callback\s*,\s*retry\s*=\s*false\s*,\s*delayMs\s*=\s*undefined\s*\)\s*\{[\s\S]*?return setTimeout\(callback,\s*Number\.isFinite\(delayMs\) \? delayMs : \(retry \? 120 : 0\)\);/,
    'production autosave hops must use prompt setTimeout(0) scheduling (retry keeps 120ms backoff; the calm-gate retry passes its own 1000ms delay)',
  );
  assert.doesNotMatch(
    source,
    /requestIdleCallback\s*\(\s*callback\s*,\s*\{\s*timeout:\s*250\s*\}\s*\)/,
    'per-hop requestIdleCallback({timeout:250}) starves encode under crowded-flight pressure and is forbidden',
  );
  assert.match(
    source,
    /AUTOSAVE_TARGET_SLICE_MS\s*=\s*8/,
    'target slice budget must remain 8ms',
  );
  assert.match(
    source,
    /AUTOSAVE_HARD_SLICE_MS\s*=\s*12/,
    'hard slice budget must remain 12ms and must never be relaxed',
  );
});
test('the worker receives one bounded snapshot, with no repeated per-key clone posts', async t => {
  const h = autosaveHarness(t, { cloneFloorMs: 6.2 });
  const { save } = h;
  assert.ok(save.requestAutosave('bounded_clone_headroom', { force: true }));
  await h.drain();
  const completed = h.events.find(event => event.name === 'save:completed');
  assert.ok(completed);
  const keyCount = completed.payload.serializerTimings.length;
  assert.ok(keyCount >= 29);
  assert.ok(h.scheduledTurns <= Math.ceil(keyCount / 2) + 4);
  assert.equal(h.posts.length, 1);
  assert.ok(completed.payload.workerDispatchMs >= 6.2);
  assert.equal(completed.payload.observedHardLimitMet, true,
    JSON.stringify(completed.payload.blockingSamples));
  const raw = await h.raw();
  assertCanonicalSaveData(save, raw);
  assert.deepEqual(h.posts[0].data, JSON.parse(raw).data);
});

test('crowded-flight probe keeps listeners and records settle wait for in-flight autosave', () => {
  assert.match(
    PERF_PROBE_SOURCE,
    /AUTOSAVE_SETTLE_TIMEOUT_MS\s*=\s*5000/,
    'probe must arm a hard settle timeout after the sample window',
  );
  assert.match(
    PERF_PROBE_SOURCE,
    /settled:\s*null/,
    'autosaveProbe must expose a settled field',
  );
  assert.match(
    PERF_PROBE_SOURCE,
    /settleWaitMs:\s*null/,
    'autosaveProbe must expose settleWaitMs',
  );
  assert.match(
    PERF_PROBE_SOURCE,
    /settled:\s*probe \? probe\.settled : null/,
    'autosaveSummary must surface settled from the probe',
  );
  assert.match(
    PERF_PROBE_SOURCE,
    /settleWaitMs:\s*round\(probe && probe\.settleWaitMs\)/,
    'autosaveSummary must surface settleWaitMs from the probe',
  );
  // Sample end must not immediately unsubscribe when a requested autosave is still in flight.
  assert.match(
    PERF_PROBE_SOURCE,
    /autosaveStillInFlight[\s\S]{0,1200}hardSettleTimerId\s*=\s*setTimeout/,
    'endSample must wait on an in-flight autosave with a hard settle timer before tearing down',
  );
  assert.match(
    PERF_PROBE_SOURCE,
    /if \(sampleEnded\) tryResolveAfterAutosave\(\)/,
    'terminal save bus listeners must remain active after the sample window to capture completion',
  );
  assert.doesNotMatch(
    PERF_PROBE_SOURCE,
    /const finish = \(\) => \{\s*if \(settled\) return;\s*settled = true;[\s\S]{0,200}unsubSaveCompleted/,
    'legacy finish-that-unsubscribes-immediately-at-window-end must not remain',
  );
});

test('a raw wall observation above 12ms fails the hard budget flag (adversarial)', () => {
  const timing = saveSystem._saveTiming({
    slot: 'auto', reason: 'hard_fail_contract', autosave: true, started: performance.now(),
    blockingSamples: [{ phase: 'snapshot_dispatch', ms: 12.5 }],
  });
  assert.equal(timing.maxBlockingSliceMs, 12.5);
  assert.equal(timing.observedHardLimitMet, false,
    'any raw slice >12ms must fail observedHardLimitMet; batching must not relax this gate');
  assert.equal(timing.observedTargetMet, false);
});

test('save serializer ownership is explicit and unmarked systems retain defensive isolation', () => {
  const owned = { nested: { value: 1 } };
  const borrowed = { nested: { value: 2 } };
  const harness = Object.create(saveSystem);
  harness.registry = {
    get(name) {
      if (name === 'owned') return { saveSnapshotOwned: true, serialize: () => owned };
      if (name === 'borrowed') return { serialize: () => borrowed };
      return null;
    },
  };

  assert.equal(harness._callSerialize('owned'), owned,
    'explicitly-owned snapshots should bypass the redundant outer clone');
  const copied = harness._callSerialize('borrowed');
  assert.notEqual(copied, borrowed, 'unmarked serializers must keep the defensive copy boundary');
  copied.nested.value = 99;
  assert.equal(borrowed.nested.value, 2);
});

test('no boot-time physics warm-up exists: the physics reader is one pure call, cold or warm (R27)', () => {
  const harness = Object.create(saveSystem);
  const calls = [];
  assert.equal(typeof saveSystem.warmPhysicsCapture, 'undefined', 'a cold export that needs warming is a hitch; the body-record read has none');
  harness.state = { mode: 'flight' };
  harness.registry = { get: (name) => (name === 'physics' ? { serialize: (...args) => { calls.push(args.length); return { schema: 5 }; } } : null) };
  assert.deepEqual(harness._serializeNativePhysics(), { schema: 5 });
  assert.deepEqual(harness._serializeNativePhysics(), { schema: 5 });
  assert.deepEqual(calls, [0, 0], 'serialize takes no canonicalize option and runs once per read');
});
