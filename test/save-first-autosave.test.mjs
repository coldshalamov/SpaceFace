// First autosave at the opening's end (Adventure only): tutorial:finished requests one
// 'opening' autosave per run through the ordinary writer (calm gate + Progress saved
// receipt unchanged). No save-shape change: 'opening' is a transient timing reason,
// never persisted. Swarm is deliberately not subscribed here: survival runs are
// campaign-suppressed (PQ-133) and Swarm pilot banking already persists through
// survivalRecords' own crucible store.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { save } from '../src/save/saveSystem.js';
import { ensurePerfRuntime } from '../src/core/perfRuntime.js';
import { handleSaveWorkerRequest } from '../src/save/saveWorker.js';

const KEYS = ['state', 'bus', 'helpers', 'registry', '_scheduleAutosaveWork', '_saveClient',
  '_hasPlayerEntity', '_autosavePending', '_autosaveInFlight', '_autosaveGeneration',
  '_saveWorkerRequestId', '_runEpoch', '_activeSaveRequests', '_activeAutosaveJob',
  '_activeAutosaveTransaction', '_lastAutosaveAt', '_lastAutosavePlaytime', '_restoring',
  '_restoreSequence', '_playerDead'];

function memoryStorage() {
  const values = new Map();
  return {
    get length() { return values.size; },
    key(index) { return [...values.keys()][index] ?? null; },
    getItem(key) { return values.get(String(key)) ?? null; },
    setItem(key, value) { values.set(String(key), String(value)); },
    removeItem(key) { values.delete(String(key)); },
  };
}

function hostile(id, x) {
  return {
    id, alive: true, type: 'ship', team: 3, factionId: 'faction_pirates',
    pos: { x, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 9, hull: 50, hullMax: 50,
    flags: {}, data: { defId: 'ship_raider', encounter: { id: 'enc' } },
  };
}

// Same production-shaped host as test/save-autosave-policy.test.mjs: real init
// subscriptions, deterministic task queue, in-process save worker.
function harness() {
  const previousStorage = globalThis.localStorage;
  const originals = Object.fromEntries(KEYS.map((key) => [key, save[key]]));
  const storage = memoryStorage();
  globalThis.localStorage = storage;
  const state = createGameState(47);
  state.mode = 'flight';
  state.tick = 72_000;
  state.simTime = 1200;
  state.meta.playtimeS = 1200;
  state.world.currentSectorId = 'sector_helios_prime';
  const player = {
    id: 1, alive: true, type: 'ship', team: 0, factionId: 'faction_free',
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 9, mass: 18, hull: 100, hullMax: 100,
    flags: { isPlayer: true }, data: { defId: 'ship_kestrel' },
  };
  state.playerId = player.id;
  state.entities.set(player.id, player);
  state.entityList.push(player);
  ensurePerfRuntime(state);

  const handlers = new Map();
  const events = [];
  const bus = {
    on(name, callback) {
      const list = handlers.get(name) || [];
      list.push(callback);
      handlers.set(name, list);
      return () => this.off(name, callback);
    },
    off(name, callback) { handlers.set(name, (handlers.get(name) || []).filter((c) => c !== callback)); },
    emit(name, payload) {
      events.push({ name, payload });
      for (const callback of [...(handlers.get(name) || [])]) callback(payload);
    },
  };
  const tasks = [];
  const workerTasks = [];
  save.init({ state, bus, helpers: {}, registry: { get() { return null; } } });
  save._scheduleAutosaveWork = (callback) => { tasks.push(callback); return tasks.length; };
  save._saveClient = { openRequest: () => ({
    onmessage: null,
    onerror: null,
    postMessage(message) {
      const cloned = structuredClone(message);
      workerTasks.push(() => {
        const response = handleSaveWorkerRequest(cloned);
        if (response) this.onmessage?.({ data: response });
      });
    },
    close() {},
  }) };
  save._autosavePending = null;
  save._autosaveInFlight = false;
  save._autosaveGeneration = 0;
  save._saveWorkerRequestId = 0;
  save._lastAutosaveAt = -Infinity;
  save._lastAutosavePlaytime = 0;
  save._restoring = false;
  save._restoreSequence = 0;
  save._playerDead = false;

  const h = {
    state, bus, events, storage, player,
    started: () => events.filter((e) => e.name === 'save:started'),
    completed: () => events.filter((e) => e.name === 'save:completed').length,
    hop() {
      if (tasks.length) { tasks.shift()(); return true; }
      if (workerTasks.length) { workerTasks.shift()(); return true; }
      return false;
    },
    async drain(limit = 800) {
      let turns = 0;
      for (let idle = 0; turns < limit && idle < 3;) {
        if (h.hop()) { turns++; idle = 0; continue; }
        idle++;
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      assert.ok(turns < limit, 'autosave task graph must settle');
    },
    restore() {
      Object.assign(save, originals);
      if (previousStorage === undefined) delete globalThis.localStorage;
      else globalThis.localStorage = previousStorage;
    },
  };
  return h;
}

async function withHarness(fn) {
  const h = harness();
  try { await fn(h); } finally { h.restore(); }
}

test('tutorial:finished lands one opening autosave, once per run', async () => withHarness(async (h) => {
  h.bus.emit('tutorial:finished', {});
  assert.equal(save._autosavePending?.reason, 'opening', 'the opening beat end requests the opening autosave');
  await h.drain();
  assert.equal(h.completed(), 1);
  assert.equal(h.started()[0].payload.reason, 'opening');
  assert.ok(h.storage.getItem('sf.save.auto'), 'the autosave slot is written');

  h.bus.emit('tutorial:finished', {});
  assert.equal(save._autosavePending, null, 'a second opening signal in the same run requests nothing');
  await h.drain();
  assert.equal(h.completed(), 1, 'still exactly one write');

  save._beginRunEpoch('test-new-run');
  h.bus.emit('tutorial:finished', {});
  assert.equal(save._autosavePending?.reason, 'opening', 'a new run may take its own first autosave');
  await h.drain();
  assert.equal(h.completed(), 2);
}));

test('Swarm signals request no campaign autosave here: pilot banking is survivalRecords\u2019 own store', async () => withHarness(async (h) => {
  // No subscription: neither the Swarm opening beat nor a wave clear writes a campaign
  // slot from the save system. (Swarm pilot points/nodes/banked persist via
  // survivalRecords writeSwarmResume/saveCrucibleMeta — a different owner, not this one.)
  h.bus.emit('save:dirty', { kind: 4, payload: { source: 'test' } });
  h.bus.emit('swarm:openingBeatEnded', { wave: 1, reason: 'acted' });
  h.bus.emit('run:waveCleared', { wave: 1 });
  assert.equal(save._autosavePending, null, 'Swarm events never request an autosave from the save system');
  await h.drain();
  assert.equal(h.completed(), 0);
  assert.equal(h.storage.getItem('sf.save.auto'), null);
}));

test('opening autosave never lands mid-fight: the calm gate holds the same job', async () => withHarness(async (h) => {
  h.state.entities.set(50, hostile(50, 300));
  h.bus.emit('tutorial:finished', {});
  const job = save._autosavePending;
  assert.ok(job && job.reason === 'opening');
  for (let i = 0; i < 4; i++) h.hop();
  assert.equal(save._autosavePending, job, 'the fight holds the same opening job');
  assert.equal(h.started().length, 0, 'nothing starts while a hostile is near');
  assert.equal(h.storage.getItem('sf.save.auto'), null);
  h.state.entities.delete(50);
  await h.drain();
  assert.equal(h.completed(), 1, 'the first calm second writes it');
  assert.ok(h.storage.getItem('sf.save.auto'));
}));

test('campaign-suppressed runs stay suppressed: the opening autosave is refused', async () => withHarness(async (h) => {
  h.state.run = { kind: 'survival', phase: 'active', wave: 1 };
  h.bus.emit('tutorial:finished', {});
  assert.equal(save._autosavePending, null, 'PQ-133: a survival run never autosaves to a campaign slot');
  await h.drain();
  assert.equal(h.completed(), 0);
  assert.equal(h.storage.getItem('sf.save.auto'), null);
}));

test('latch resets on restore: a loaded campaign gets its own first opening autosave', async () => withHarness(async (h) => {
  h.bus.emit('tutorial:finished', {});
  await h.drain();
  assert.equal(h.completed(), 1);
  assert.equal(save._openingAutosaveRequested, true, 'latch set by the first campaign');

  // _beginRestoreSequence is the seam every load runs (saveSystem load path) — the second
  // campaign must not inherit the first campaign's latch.
  save._beginRestoreSequence();
  assert.equal(save._openingAutosaveRequested, false, 'restore clears the latch');

  h.bus.emit('tutorial:finished', {});
  assert.equal(save._autosavePending?.reason, 'opening', 'the loaded campaign may take its first autosave');
  await h.drain();
  assert.equal(h.completed(), 2);
}));

test('the opening autosave bytes pass the real load gate unchanged (no shape change, no migration)', async () => withHarness(async (h) => {
  h.bus.emit('tutorial:finished', {});
  await h.drain();
  assert.equal(h.completed(), 1);
  const raw = h.storage.getItem('sf.save.auto');
  assert.ok(raw, 'opening autosave bytes are stored');
  assert.doesNotMatch(raw, /"reason"\s*:\s*"opening"/, 'no new persisted shape: the reason never enters the envelope');

  // _prepareEnvelopeString is the exact gate load() runs first (format, version at most
  // current, checksum, migrate) — the previous-shape bytes pass it untouched.
  const prepared = save._prepareEnvelopeString(raw);
  assert.equal(prepared.ok, true, `envelope must pass the load gate: ${JSON.stringify(prepared && prepared.reason)}`);
  assert.ok(Number.isInteger(prepared.version) && prepared.version > 0, 'envelope version intact');
  assert.ok(prepared.data && typeof prepared.data === 'object', 'migrated data present');
  assert.ok(prepared.data.player && typeof prepared.data.player === 'object', 'player section present');
}));
