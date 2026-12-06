// CX-145 "Saves": one test per autosave rule. Every automatic autosave, forced ones included, waits
// for a calm second (no hostile within 1,000 WU, not mid-dock, not in a raid); the interval is 5
// real minutes of flight; the triggers are dock, undock, job end, payment >= 5,000 cr, jump arrival,
// story beats and respawn. Exit-to-menu / tab-close saves are a separate path and are not gated.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { save } from '../src/save/saveSystem.js';
import { ensurePerfRuntime } from '../src/core/perfRuntime.js';
import { handleSaveWorkerRequest } from '../src/save/saveWorker.js';

const SOURCE = fs.readFileSync(new URL('../src/save/saveSystem.js', import.meta.url), 'utf8');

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

function hostile(id, x, z = 0, extra = {}) {
  return {
    id, alive: true, type: 'ship', team: 3, factionId: 'faction_pirates',
    pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0, radius: 9, hull: 50, hullMax: 50,
    flags: {}, data: { defId: 'ship_raider', encounter: { id: 'enc' } }, ...extra,
  };
}

const KEYS = ['state', 'bus', 'helpers', 'registry', '_scheduleAutosaveWork', '_createSaveWorker',
  '_hasPlayerEntity', '_autosavePending', '_autosaveInFlight', '_autosaveGeneration',
  '_saveWorkerRequestId', '_runEpoch', '_activeSaveWorkers', '_activeAutosaveJob',
  '_activeAutosaveTransaction', '_lastAutosaveAt', '_lastAutosavePlaytime', '_restoring',
  '_restoreSequence', '_playerDead'];

// A production-shaped autosave host with a deterministic task queue (no real timers) and an
// in-process save worker. `delays` records every delayMs the gate asked the scheduler for.
function harness({ realPlayer = true } = {}) {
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
  const delays = [];
  save.init({ state, bus, helpers: {}, registry: { get() { return null; } } });
  if (!realPlayer) save._hasPlayerEntity = () => false;
  save._scheduleAutosaveWork = (callback, retry = false, delayMs = undefined) => {
    delays.push(delayMs);
    tasks.push(callback);
    return tasks.length;
  };
  save._createSaveWorker = () => ({
    onmessage: null,
    onerror: null,
    postMessage(message) {
      const cloned = structuredClone(message);
      workerTasks.push(() => {
        const response = handleSaveWorkerRequest(cloned);
        if (response) this.onmessage?.({ data: response });
      });
    },
    terminate() {},
  });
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
    state, bus, events, storage, tasks, workerTasks, delays, player,
    started: () => events.filter((e) => e.name === 'save:started').length,
    completed: () => events.filter((e) => e.name === 'save:completed').length,
    // Run exactly one queued hop (a calm retry, a capture slice or a worker reply).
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

async function withHarness(fn, options) {
  const h = harness(options);
  try { await fn(h); } finally { h.restore(); }
}

test('calm interval default is 5 minutes and Off stays Off', () => {
  assert.match(SOURCE, /const DEFAULT_AUTOSAVE_INTERVAL_S = 300;/,
    'CX-145: the autosave interval fallback is 300 s (5 real minutes)');
  assert.match(SOURCE,
    /autosaveIntervalS > 3600\) \{\s*s\.gameplay\.autosaveIntervalS = DEFAULT_AUTOSAVE_INTERVAL_S;/,
    'an invalid interval falls back to the 5-minute default; 0 (Off) is a valid value and is kept');
});

test('interval autosave fires only after 300 s of playtime with a 300 s setting', async () => withHarness(async (h) => {
  h.state.settings.gameplay.autosaveIntervalS = 300;
  h.state.meta.playtimeS = 299;
  save._lastAutosavePlaytime = 0;
  save.update(1 / 60, h.state);
  assert.equal(save._autosavePending, null, '299 s of playtime must not request an interval autosave');
  h.state.meta.playtimeS = 300;
  save.update(1 / 60, h.state);
  assert.equal(save._autosavePending?.reason, 'interval', '300 s of playtime requests one interval autosave');
}));

test('a hostile inside 1,000 WU blocks the write; at 1,001 WU it does not', async () => withHarness(async (h) => {
  h.state.entities.set(50, hostile(50, 1000));
  assert.equal(save._autosaveCalm().ok, false, 'a hostile exactly 1,000 WU away blocks (the rule is within 1,000)');
  assert.equal(save._autosaveCalm().why, 'hostile');
  h.state.entities.get(50).pos.x = 1001;
  assert.equal(save._autosaveCalm().ok, true, 'a hostile 1,001 WU away does not block');
  h.state.entities.get(50).pos.x = 600; h.state.entities.get(50).pos.z = 800;
  assert.equal(save._autosaveCalm().ok, false, 'distance is planar: (600,800) is exactly 1,000 WU');
  h.state.entities.get(50).alive = false;
  assert.equal(save._autosaveCalm().ok, true, 'a dead hostile does not block');
  h.state.entities.get(50).alive = true;
  h.state.entities.get(50).team = 2;
  assert.equal(save._autosaveCalm().ok, true, 'a non-hostile ship in range does not block');
}));

test('a hostile blocks a forced undock write; it lands after the hostile leaves, as the same job', async () => withHarness(async (h) => {
  h.state.entities.set(50, hostile(50, 400));
  assert.equal(save.requestAutosave('undock', { force: true }), true);
  const job = save._autosavePending;
  assert.ok(job && job.force === true);
  for (let i = 0; i < 4; i++) {
    h.hop();
    assert.equal(save._autosavePending, job, `retry ${i + 1} keeps the SAME job object (identity, not a new job)`);
  }
  assert.equal(h.started(), 0, 'a forced undock must not start a write while a hostile is within 1,000 WU');
  assert.equal(h.storage.getItem('sf.save.auto'), null);
  h.state.entities.delete(50);
  await h.drain();
  assert.equal(h.started(), 1, 'the first calm second writes the waiting job');
  assert.equal(h.completed(), 1);
  assert.ok(h.storage.getItem('sf.save.auto'), 'the autosave slot is written');
}));

test('no hard cap: a hostile held for 120 sim seconds never lets the save through', async () => withHarness(async (h) => {
  h.state.entities.set(50, hostile(50, 300));
  assert.equal(save.requestAutosave('interval'), true);
  for (let second = 0; second < 120; second++) {
    h.state.simTime += 1;
    h.hop();
  }
  assert.equal(h.started(), 0, 'the old 60 s cap is gone: a long fight never forces a mid-fight write');
  assert.ok(save._autosavePending, 'the job is still waiting for a calm second');
}));

test('the hostile scan runs once per attempt and every retry waits 1000 ms', async () => withHarness(async (h) => {
  let posReads = 0;
  const e = hostile(50, 300);
  const livePos = { x: 300, z: 0 };
  Object.defineProperty(e, 'pos', { get() { posReads++; return livePos; } });
  h.state.entities.set(50, e);
  save.requestAutosave('interval');
  const first = h.delays.length; // the initial hop is the normal 0 ms schedule
  const perAttempt = [];
  for (let i = 0; i < 6; i++) {
    const before = posReads;
    h.hop();
    perAttempt.push(posReads - before);
  }
  assert.ok(perAttempt.every((n) => n === perAttempt[0] && n > 0),
    `one entity pass per retry, no more: ${perAttempt.join(',')} pos reads per attempt`);
  assert.equal(perAttempt[0], 3, 'an attempt reads the hostile once (guard + x + z), allocating nothing');
  const retryDelays = h.delays.slice(first);
  assert.equal(retryDelays.length, 6);
  assert.ok(retryDelays.every((d) => d === 1000), `every calm retry waits 1000 ms: ${retryDelays}`);
  assert.match(SOURCE, /_scheduleAutosaveWork\(\(\) => this\._flushAutosave\(job\), true, AUTOSAVE_CALM_RETRY_MS\)/,
    'the gate retries through the scheduler with the calm delay, never per frame');
  assert.doesNotMatch(SOURCE.slice(SOURCE.indexOf('  update(dt, state) {'), SOURCE.indexOf('  update(dt, state) {') + 700),
    /_autosaveCalm|isHostileToPlayer/, 'update() runs no hostile scan per frame');
}));

test('never mid-dock: corridor and capture block, berthed allows', async () => withHarness(async (h) => {
  for (const [phase, ok] of [['corridor', false], ['capture', false], ['berthed', true], ['approach', true]]) {
    h.state.dockingCorridor = { phase };
    assert.equal(save._autosaveCalm().ok, ok, `dockingCorridor.phase ${phase} -> calm ${ok}`);
  }
  h.state.dockingCorridor = { phase: 'capture' };
  save.requestAutosave('dock', { force: true });
  h.hop();
  assert.equal(h.started(), 0, 'a dock save never starts during capture');
  h.state.dockingCorridor = { phase: 'berthed' };
  await h.drain();
  assert.equal(h.started(), 1, 'berthed is calm: the waiting dock save writes');
}));

test('never in a raid: an active onboarding raid blocks, cleared allows', async () => withHarness(async (h) => {
  h.state.onboarding = { raid: { active: true }, finished: false };
  assert.deepEqual(save._autosaveCalm(), { ok: false, why: 'raid' });
  h.state.onboarding.raid.active = false;
  assert.equal(save._autosaveCalm().ok, true);
}));

function triggerCount(h, name, payload) {
  save._autosavePending = null;
  save._autosaveInFlight = false;
  save._lastAutosaveAt = -Infinity;
  const before = h.tasks.length;
  h.bus.emit(name, payload);
  const requested = save._autosavePending ? 1 : 0;
  save._autosavePending = null;
  h.tasks.length = before;
  return requested;
}

test('triggers: dock, undock, job end, jump arrival, story beat and respawn save; sector enter, accept, small trades and HUD drags do not', async () => withHarness(async (h) => {
  for (const name of ['dock:docked', 'dock:undocked', 'mission:completed', 'mission:failed',
    'mission:expired', 'jump:arrive', 'story:beatAdvanced', 'player:respawn']) {
    assert.equal(triggerCount(h, name, {}), 1, `${name} requests exactly one autosave`);
  }
  assert.equal(triggerCount(h, 'sector:enter', {}), 0, 'sector:enter alone no longer saves');
  assert.equal(triggerCount(h, 'mission:accepted', {}), 0, 'accepting a job no longer saves');
  assert.equal(triggerCount(h, 'economy:tradeCompleted', { total: 1200 }), 0, 'a small trade does not save');
  assert.equal(triggerCount(h, 'hud:layoutChanged', { key: 'x' }), 0, 'a HUD drag no longer saves by itself');
}));

test('payment: 4,999 cr does not save, 5,000 cr does (trade total, ship price, module price)', async () => withHarness(async (h) => {
  assert.equal(triggerCount(h, 'economy:tradeCompleted', { total: 4999 }), 0);
  assert.equal(triggerCount(h, 'economy:tradeCompleted', { total: 5000 }), 1);
  assert.equal(triggerCount(h, 'ship:purchased', { price: 4999 }), 0);
  assert.equal(triggerCount(h, 'ship:purchased', { price: 5000 }), 1);
  assert.equal(triggerCount(h, 'module:purchased', { price: 4999 }), 0);
  assert.equal(triggerCount(h, 'module:purchased', { price: 5000 }), 1);
}));

test('ring of 3: three autosaves leave the primary, the recovery copy and the older generation', async () => withHarness(async (h) => {
  const written = [];
  for (let run = 0; run < 3; run++) {
    h.state.meta.playtimeS += 10; // make each generation's bytes distinct
    save._lastAutosaveAt = -Infinity;
    assert.equal(save.requestAutosave(`ring_${run}`, { force: true }), true);
    await h.drain();
    written.push(h.storage.getItem('sf.save.auto'));
  }
  assert.equal(h.completed(), 3);
  assert.equal(h.storage.getItem('sf.save.auto'), written[2]);
  assert.equal(h.storage.getItem('sf.recovery.auto'), written[1]);
  assert.equal(h.storage.getItem('sf.recovery.index'), written[0]);
}));

test('dead or restoring still refuses an autosave', async () => withHarness(async (h) => {
  save._playerDead = true;
  assert.equal(save.requestAutosave('dock', { force: true }), false, 'a dead player never autosaves');
  save._playerDead = false;
  save._restoring = true;
  assert.equal(save.requestAutosave('dock', { force: true }), false, 'a restore in progress never autosaves');
  save._restoring = false;
  assert.equal(save.requestAutosave('dock', { force: true }), true, 'control: alive and idle accepts');
}));

test('a job pending in a fight is the one written later; a new run mid-fight drops it', async () => withHarness(async (h) => {
  h.state.entities.set(50, hostile(50, 200));
  save.requestAutosave('interval');
  const job = save._autosavePending;
  h.hop();
  assert.equal(save._autosavePending, job, 'the waiting job keeps its identity');
  h.state.entities.delete(50);
  h.hop();
  assert.equal(h.started(), 1, 'the SAME job starts at the first calm second');
  assert.equal(save._activeAutosaveJob, job);
  await h.drain();

  h.state.entities.set(51, hostile(51, 200));
  save._lastAutosaveAt = -Infinity;
  save.requestAutosave('interval');
  const dropped = save._autosavePending;
  assert.ok(dropped);
  const startedBefore = h.started();
  save._beginRunEpoch('test');
  h.state.entities.delete(51);
  while (h.hop()) { /* the stale retry must be a no-op */ }
  assert.equal(h.started(), startedBefore, 'a run change mid-fight drops the waiting job: nothing is written');
  assert.equal(save._autosavePending, null);
}));

test('partial host: a forced job with no player entity runs and never throws in the calm gate', async () => withHarness(async (h) => {
  assert.deepEqual(save._autosaveCalm(), { ok: true, why: null });
  const entities = h.state.entities;
  h.state.entities = undefined;
  assert.deepEqual(save._autosaveCalm(), { ok: true, why: null }, 'no entity table reads as calm');
  h.state.entities = { get() { return h.player; } };
  assert.deepEqual(save._autosaveCalm(), { ok: true, why: null }, 'an entity table without values() reads as calm');
  h.state.entities = entities;
}, { realPlayer: false }));

test('exit-to-menu and tab-close saves are not routed through the calm gate', () => {
  const start = SOURCE.indexOf('  requestExitAutosave(options = {}) {');
  const body = SOURCE.slice(start, SOURCE.indexOf('\n  },', start));
  assert.doesNotMatch(body, /_autosaveCalm|requestAutosave\(/,
    'a quit during a fight must still write: the exit path never waits for calm');
});

test('the old combat-recency rule is gone', () => {
  assert.doesNotMatch(SOURCE, /AUTOSAVE_DEFER_|DEFERRABLE_AUTOSAVE_REASONS|_lastPlayerCombatSimTime/);
});
