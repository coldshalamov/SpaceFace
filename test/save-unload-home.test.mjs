// Unload-home (fh2 …37): closing the window or quitting mid-Adventure never costs more than
// ~30 s of calm progress. Two live producers, both through the real save system:
//  1. Worker/lane producer: save.update() pushes a calm-flight snapshot through the ordinary
//     autosave writer every 30 s of playtime (the paced capture, recovery rotation, read-back
//     verify and slot index are the landed writer — no new persisted shape, no new slot).
//     Mid-fight (the calm gate) blocks the push until the first calm second.
//  2. Unload producer: on the main lane the save system's own pagehide listener writes a fresh
//     exit save synchronously; on the main thread main.js holds the newest autosave bytes and
//     its pagehide/beforeunload flush puts them back when the stored autosave is missing or
//     older (fails closed against a newer stored save).
// Electron close already lands a fresh exit save through the landed prepare-quit bridge
// (preload onPrepareQuit -> save owner prepareForQuit); the source pins below hold that wiring.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { save } from '../src/save/saveSystem.js';
import { createBus } from '../src/core/eventBus.js';
import { ensurePerfRuntime } from '../src/core/perfRuntime.js';
import { handleSaveWorkerRequest } from '../src/save/saveWorker.js';
import { runSession } from '../src/systems/runSession.js';
import { PRODUCTION_INIT_ORDER } from '../src/runtime/authoritativeSystemManifest.js';

const SAVE_SOURCE = fs.readFileSync(new URL('../src/save/saveSystem.js', import.meta.url), 'utf8');
const MAIN_SOURCE = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const PRELOAD_SOURCE = fs.readFileSync(new URL('../electron/preload.cjs', import.meta.url), 'utf8');
const ELECTRON_SOURCE = fs.readFileSync(new URL('../electron/main.cjs', import.meta.url), 'utf8');

function memoryStorage() {
  const values = new Map();
  const writes = [];
  return {
    values,
    writes,
    get length() { return values.size; },
    key(index) { return [...values.keys()][index] ?? null; },
    getItem(key) { return values.get(String(key)) ?? null; },
    setItem(key, value) { writes.push(String(key)); values.set(String(key), String(value)); },
    removeItem(key) { values.delete(String(key)); },
  };
}

function hostile(id, x, z = 0) {
  return {
    id, alive: true, type: 'ship', team: 3, factionId: 'faction_pirates',
    pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0, radius: 9, hull: 50, hullMax: 50,
    flags: {}, data: { defId: 'ship_raider', encounter: { id: 'enc' } },
  };
}

const KEYS = ['state', 'bus', 'helpers', 'registry', '_scheduleAutosaveWork', '_saveClient',
  '_hasPlayerEntity', '_autosavePending', '_autosaveInFlight', '_autosaveGeneration',
  '_saveWorkerRequestId', '_runEpoch', '_activeSaveRequests', '_activeAutosaveJob',
  '_activeAutosaveTransaction', '_lastAutosaveAt', '_lastAutosavePlaytime',
  '_lastUnloadHomePlaytimeS', '_lastUnloadHomeAttemptPlaytimeS', '_restoring', '_restoreSequence', '_playerDead'];

// Production-shaped autosave host (mirrors test/save-autosave-policy.test.mjs): deterministic
// task queue instead of timers, in-process save worker. The producer under test is the real
// save.update() -> requestAutosave -> paced capture -> _writeSlot chain.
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
  save._lastAutosavePlaytime = 1150;
  save._lastUnloadHomePlaytimeS = null;
  save._lastUnloadHomeAttemptPlaytimeS = null;
  save._restoring = false;
  save._restoreSequence = 0;
  save._playerDead = false;

  const h = {
    state, bus, events, storage, player,
    completed: () => events.filter((e) => e.name === 'save:completed').map((e) => e.payload),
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

test('unload-home: calm flight pushes a verified autosave snapshot 30 s of playtime after the last write', async () => withHarness(async (h) => {
  // Anchor: the first update only anchors the cadence at the current playtime.
  save.update(1 / 60, h.state);
  assert.equal(save._autosavePending, null, 'anchoring must not queue a push');

  h.state.meta.playtimeS = 1229;
  save.update(1 / 60, h.state);
  assert.equal(save._autosavePending, null, '29 s after the anchor is too soon for a push');
  assert.equal(h.storage.getItem('sf.save.auto'), null, 'nothing written before the push is due');

  h.state.meta.playtimeS = 1230;
  save.update(1 / 60, h.state);
  assert.equal(save._autosavePending?.reason, 'unload-home', 'the due push queues as unload-home');
  await h.drain();

  const raw = h.storage.getItem('sf.save.auto');
  assert.ok(raw, 'the push lands in the autosave slot through the ordinary writer');
  const prepared = save._prepareEnvelopeString(raw);
  assert.equal(prepared.ok, true, 'the pushed bytes pass the writer/reader envelope gate (checksum, bounds)');
  const envelope = JSON.parse(raw);
  assert.equal(envelope.fmt, 'spaceface-save');
  assert.equal(envelope.slot, 'auto');
  assert.ok(envelope.checksum, 'the envelope carries its checksum');
  const completed = h.completed().filter((p) => p && p.reason === 'unload-home');
  assert.equal(completed.length, 1, 'exactly one unload-home completion');
  const index = JSON.parse(h.storage.getItem('sf.save.index'));
  assert.ok(index.auto, 'the slot index lists the pushed autosave, so Continue sees it');
}));

test('unload-home: the push is throttled to one per 30 s of playtime and respects an interval Off', async () => withHarness(async (h) => {
  save.update(1 / 60, h.state); // anchor at 1200
  h.state.meta.playtimeS = 1230;
  save.update(1 / 60, h.state);
  await h.drain();
  assert.equal(h.completed().filter((p) => p?.reason === 'unload-home').length, 1);

  save.update(1 / 60, h.state);
  assert.equal(save._autosavePending, null, 'no second push at the same playtime');
  h.state.meta.playtimeS = 1259;
  save.update(1 / 60, h.state);
  assert.equal(save._autosavePending, null, 'no push 29 s after the landed push');
  h.state.meta.playtimeS = 1260;
  save.update(1 / 60, h.state);
  assert.equal(save._autosavePending?.reason, 'unload-home', 'the next push is due 30 s later');
  await h.drain();
  assert.equal(h.completed().filter((p) => p?.reason === 'unload-home').length, 2);

  // The player turned periodic autosave Off: no periodic pushes (the unload-time exit save
  // on the main lane is a separate, setting-independent path).
  h.state.settings.gameplay.autosaveIntervalS = 0;
  h.state.meta.playtimeS = 1400;
  save.update(1 / 60, h.state);
  assert.equal(save._autosavePending, null, 'interval Off disables the periodic unload-home push');
}));

test('unload-home: a hostile in calm range keeps the push from queueing mid-fight', async () => withHarness(async (h) => {
  save.update(1 / 60, h.state); // anchor at 1200, calm
  const foe = hostile(50, 400);
  h.state.entities.set(50, foe);
  h.state.meta.playtimeS = 1230;
  save.update(1 / 60, h.state);
  assert.equal(save._autosavePending, null, 'mid-fight the push never queues');
  await h.drain();
  assert.equal(h.storage.getItem('sf.save.auto'), null, 'mid-fight nothing is written');

  foe.alive = false;
  h.state.meta.playtimeS = 1231; // the calm scan retries at most once per second of playtime
  save.update(1 / 60, h.state);
  assert.equal(save._autosavePending?.reason, 'unload-home', 'the first calm second after the fight queues the push');
  await h.drain();
  assert.ok(h.storage.getItem('sf.save.auto'), 'the delayed push lands once calm');
}));

test('unload-home: a load that rewinds playtime re-anchors the cadence instead of inheriting the old attempt stamp', async () => withHarness(async (h) => {
  save.update(1 / 60, h.state); // anchor at 1200
  save._lastAutosavePlaytime = 4950; // a milestone write 50 s ago: interval not due, home push due
  h.state.meta.playtimeS = 5000;
  save.update(1 / 60, h.state);
  assert.equal(save._autosavePending?.reason, 'unload-home', 'calm push accepted at 5000 (anchor and attempt stamp move there)');
  await h.drain();

  const foe = hostile(50, 400);
  h.state.entities.set(50, foe);
  h.state.meta.playtimeS = 5100;
  save.update(1 / 60, h.state);
  assert.equal(save._autosavePending, null, 'the due attempt at 5100 is blocked by the calm gate');

  // Load an older save: restore stamps _lastAutosavePlaytime with the loaded playtime (1200)
  // and the loaded run is calm. The re-anchor branch must drop the 5100 attempt stamp, or the
  // once-per-second attempt guard rejects every push until playtime climbs back past 5100.
  foe.alive = false;
  h.state.meta.playtimeS = 1200;
  save._lastAutosavePlaytime = 1200;
  save.update(1 / 60, h.state);
  assert.equal(save._autosavePending, null, 'the rewound timeline re-anchors without queueing');
  h.state.meta.playtimeS = 1229;
  save.update(1 / 60, h.state);
  assert.equal(save._autosavePending, null, 'too soon on the loaded timeline');
  h.state.meta.playtimeS = 1230;
  save.update(1 / 60, h.state);
  assert.equal(save._autosavePending?.reason, 'unload-home', 'push queues at rewind+30, not at the old attempt stamp');
  await h.drain();
  assert.ok(h.storage.getItem('sf.save.auto'), 'the rewound-timeline push lands');
}));

test('unload-home: deleting the autosave emits save:deleted and the holder cannot resurrect it on close', async () => withHarness(async (h) => {
  const { createUnloadHomeHolder } = extractHolder();
  const holder = createUnloadHomeHolder(h.storage, 'sf.save.auto');
  // The exact main.js wiring, pinned by source below: auto deletion clears the holder.
  h.bus.on('save:deleted', (payload) => {
    if (payload && payload.slot === 'auto') holder.clear();
  });

  save.update(1 / 60, h.state);
  h.state.meta.playtimeS = 1230;
  save.update(1 / 60, h.state);
  await h.drain();
  const raw = h.storage.getItem('sf.save.auto');
  assert.ok(raw, 'a pushed autosave exists to delete');
  holder.capture(raw);

  save.deleteSlot('quick');
  assert.equal(holder.has, true, 'deleting another slot does not retire the autosave holder');

  save.deleteSlot('auto');
  const deleted = h.events.filter((e) => e.name === 'save:deleted').map((e) => e.payload);
  assert.deepEqual(deleted, [{ slot: 'quick' }, { slot: 'auto' }],
    'deleteSlot emits save:deleted per deleted slot through the live bus');
  assert.equal(h.storage.getItem('sf.save.auto'), null, 'the autosave slot is deleted');
  assert.equal(holder.has, false, 'the holder was cleared by the deletion');
  assert.equal(holder.flush(), false, 'closing now flushes nothing');
  assert.equal(h.storage.getItem('sf.save.auto'), null, 'the deleted save is not resurrected locally');
}));

test('unload-home: a previous-shape save still passes the same envelope reader as the pushed bytes', async () => withHarness(async (h) => {
  const previousShape = fs.readFileSync(new URL('./fixtures/saves/continue-v17-free.json', import.meta.url), 'utf8');
  assert.equal(save._prepareEnvelopeString(previousShape).ok, true,
    'the v17 fixture prepares through the live envelope gate — no new persisted shape was introduced');

  save.update(1 / 60, h.state);
  h.state.meta.playtimeS = 1230;
  save.update(1 / 60, h.state);
  await h.drain();
  const raw = h.storage.getItem('sf.save.auto');
  assert.equal(save._prepareEnvelopeString(raw).ok, true, 'pushed bytes pass the same reader');
  assert.match(SAVE_SOURCE, /const UNLOAD_HOME_PUSH_PLAYTIME_S = 30;/);
  assert.match(SAVE_SOURCE, /requestAutosave\('unload-home', \{ force: true \}\)/,
    'the push rides the ordinary autosave writer (same slot, rotation, verify and index)');
}));

// ---------------------------------------------------------------------------------------
// Unload producer on the main lane: the real save system's pagehide listener writes a fresh
// exit save synchronously (PRO-06 seam), the same edge the worker lane cannot install itself.
// ---------------------------------------------------------------------------------------

function fakeWindow() {
  const listeners = new Map();
  return {
    listeners,
    addEventListener(name, fn) {
      const list = listeners.get(name) || [];
      list.push(fn);
      listeners.set(name, list);
    },
    removeEventListener(name, fn) {
      listeners.set(name, (listeners.get(name) || []).filter((f) => f !== fn));
    },
    dispatch(name) {
      for (const fn of [...(listeners.get(name) || [])]) fn({ type: name });
    },
  };
}

test('unload-home: a real pagehide on the main lane writes the exit save synchronously', () => {
  const storage = memoryStorage();
  const previousStorage = globalThis.localStorage;
  const previousWindow = globalThis.window;
  globalThis.localStorage = storage;
  const win = fakeWindow();
  globalThis.window = win;
  const state = createGameState(4242);
  state.mode = 'paused';
  state.simTime = 900;
  state.meta.playtimeS = 900;
  state.world.currentSectorId = 'sector_helios_prime';
  state.player.credits = 4242;
  const player = {
    id: 1, alive: true, type: 'ship', team: 0, factionId: 'faction_free',
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 9, mass: 18, hull: 100, hullMax: 100,
    flags: { isPlayer: true }, data: { defId: 'ship_kestrel' },
  };
  state.playerId = player.id;
  state.nextEntityId = player.id + 1;
  state.entities.set(player.id, player);
  state.entityList.push(player);
  for (const key of ['claims', 'aceMemory', 'lossLedger', 'aftermathWrecks', 'fieldDepletion',
    'livingPoiBehaviors', 'signalInvestigation', 'recoveryEncounters', 'regionalEcology']) {
    state[key] = { history: [] };
  }
  ensurePerfRuntime(state);
  const bus = createBus();
  const prev = { state: save.state, bus: save.bus, helpers: save.helpers, registry: save.registry };
  const session = Object.create(runSession);
  const owners = new Map([['runSession', session], ['save', save]]);
  const registry = { get(name) { return owners.get(name) || null; } };
  try {
    for (const name of PRODUCTION_INIT_ORDER) owners.get(name)?.init({ state, bus, helpers: {}, registry });
    assert.ok((win.listeners.get('pagehide') || []).length >= 1,
      'init installs the pagehide unload listener on a window host');
    assert.equal(storage.getItem('sf.save.auto'), null, 'nothing written before the unload edge');
    win.dispatch('pagehide');
    const raw = storage.getItem('sf.save.auto');
    assert.ok(raw, 'pagehide writes the autosave slot synchronously');
    assert.equal(save._prepareEnvelopeString(raw).ok, true, 'the unload write passes the envelope gate');
  } finally {
    session.destroy();
    save.state = prev.state; save.bus = prev.bus;
    save.helpers = prev.helpers; save.registry = prev.registry;
    save._removeUnloadExitSave?.();
    if (previousStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previousStorage;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

// ---------------------------------------------------------------------------------------
// Main-thread holder (main.js): newest autosave bytes flushed on the unload edges.
// The factory is pure over injected storage; main.js is exercised by extracting its exact
// source (the pattern test/boot-chunk-split.test.mjs uses for main.js) plus wiring pins.
// ---------------------------------------------------------------------------------------

function extractHolder() {
  const start = MAIN_SOURCE.indexOf('function unloadHomeSavedAt');
  const end = MAIN_SOURCE.indexOf('// unload-home holder end');
  assert.ok(start > 0 && end > start, 'main.js carries the unload-home holder factory');
  const code = MAIN_SOURCE.slice(start, end);
  return new Function(`${code}\nreturn { createUnloadHomeHolder, unloadHomeSavedAt };`)();
}

function envelopeAt(savedAt, marker) {
  return JSON.stringify({ fmt: 'spaceface-save', version: 99, savedAt, slot: 'auto', data: { marker } });
}

test('unload-home holder: pagehide flush writes the newest held snapshot once, and nothing when none was pushed', () => {
  const { createUnloadHomeHolder } = extractHolder();
  const storage = memoryStorage();
  const holder = createUnloadHomeHolder(storage, 'sf.save.auto');

  assert.equal(holder.flush(), false, 'no snapshot pushed: the unload flush writes nothing');
  assert.equal(storage.writes.filter((k) => k === 'sf.save.auto').length, 0);

  const held = envelopeAt('2026-12-10T00:00:30.000Z', 'held');
  holder.capture(held);
  assert.equal(holder.flush(), true, 'stored autosave missing: flush restores the held bytes');
  assert.equal(storage.getItem('sf.save.auto'), held);
  assert.equal(holder.flush(), false, 'a second unload edge (pagehide then beforeunload) writes nothing more');
  assert.equal(storage.writes.filter((k) => k === 'sf.save.auto').length, 1, 'exactly one write');
});

test('unload-home holder: flush never overwrites a newer stored save, and replaces an older one', () => {
  const { createUnloadHomeHolder } = extractHolder();
  const storage = memoryStorage();
  const holder = createUnloadHomeHolder(storage, 'sf.save.auto');
  holder.capture(envelopeAt('2026-12-10T00:00:30.000Z', 'held'));

  const newer = envelopeAt('2026-12-10T00:01:00.000Z', 'newer');
  storage.setItem('sf.save.auto', newer);
  storage.writes.length = 0;
  assert.equal(holder.flush(), false, 'stored save is newer than the holder: fail closed');
  assert.equal(storage.getItem('sf.save.auto'), newer, 'the newer stored bytes survive');
  assert.equal(storage.writes.length, 0);

  const older = envelopeAt('2026-12-10T00:00:00.000Z', 'older');
  storage.setItem('sf.save.auto', older);
  storage.writes.length = 0;
  assert.equal(holder.flush(), true, 'stored save is older than the holder: flush lands the held bytes');
  assert.equal(JSON.parse(storage.getItem('sf.save.auto')).data.marker, 'held');
});

test('unload-home holder: clear() retires held bytes — a loaded other run flushes nothing of the prior run', () => {
  const { createUnloadHomeHolder } = extractHolder();
  const storage = memoryStorage();
  const holder = createUnloadHomeHolder(storage, 'sf.save.auto');
  // The exact main.js wiring, pinned by source below: any load clears the holder.
  const onLoaded = () => holder.clear();

  holder.capture(envelopeAt('2026-12-10T00:00:30.000Z', 'prior-run'));
  onLoaded();
  assert.equal(holder.has, false, 'loading another run empties the holder');
  storage.writes.length = 0;
  assert.equal(holder.flush(), false, 'closing after the load flushes nothing');
  assert.equal(storage.writes.length, 0, 'no write touches storage');
  assert.equal(storage.getItem('sf.save.auto'), null, 'prior-run bytes never land');

  // A fresh capture in the loaded run works again.
  const fresh = envelopeAt('2026-12-10T00:02:00.000Z', 'loaded-run');
  holder.capture(fresh);
  assert.equal(holder.flush(), true, 'the loaded run\'s own snapshot flushes normally');
  assert.equal(storage.getItem('sf.save.auto'), fresh);
});

test('unload-home: main.js wires capture, pagehide, beforeunload and the dead-worker quit flush', () => {
  const captureAt = MAIN_SOURCE.indexOf("bus.on('save:completed'");
  assert.ok(captureAt > 0, 'main captures autosave bytes when an autosave completes');
  assert.match(MAIN_SOURCE.slice(captureAt, captureAt + 300), /payload\.slot !== 'auto'/,
    'only autosave completions feed the holder');
  assert.match(MAIN_SOURCE, /window\.addEventListener\('pagehide', \(\) => \{ unloadHome\.flush\(\); \}\)/,
    'pagehide flushes the holder synchronously');
  const beforeunloadAt = MAIN_SOURCE.indexOf("window.addEventListener('beforeunload'");
  const flushAt = MAIN_SOURCE.indexOf('unloadHome.flush();', beforeunloadAt);
  const closeAt = MAIN_SOURCE.indexOf('const receipt = closeRuntime();', beforeunloadAt);
  assert.ok(beforeunloadAt > 0 && flushAt > beforeunloadAt && flushAt < closeAt,
    'beforeunload flushes the holder before runtime teardown closes the lane');
  assert.match(MAIN_SOURCE, /if \(noLane\) \{\s*unloadHome\.flush\(\);/,
    'an Electron quit with a dead worker still flushes the holder');
  assert.match(MAIN_SOURCE, /bus\.on\('save:loaded', \(\) => \{ unloadHome\.clear\(\); \}\);/,
    'loading a save clears the holder so a prior run\'s bytes can never flush');
  assert.match(MAIN_SOURCE, /bus\.on\('save:deleted', \(payload\) => \{\s*if \(payload && payload\.slot === 'auto'\) unloadHome\.clear\(\);\s*\}\);/,
    'deleting the autosave clears the holder so close cannot resurrect it');
  assert.match(SAVE_SOURCE, /this\.bus\?\.\emit\?\.\('save:deleted', \{ slot \}\);/,
    'deleteSlot emits save:deleted through the live bus (bridged to main in the worker lane)');
  // The Electron close path itself is the landed prepare-quit bridge: preload exposes
  // onPrepareQuit, the shell asks through it, and main.js answers via the save owner.
  assert.match(PRELOAD_SOURCE, /onPrepareQuit\(handler\)/, 'preload exposes the prepare-quit request');
  assert.match(ELECTRON_SOURCE, /spaceface:prepare-quit/, 'the shell asks the renderer to flush before closing');
  assert.match(MAIN_SOURCE, /onPrepareQuit\?\.\(async/, 'main.js registers the save-owner quit handler');
});
