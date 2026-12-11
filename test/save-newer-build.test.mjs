import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { save } from '../src/save/saveSystem.js';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import { slotRowSubLine } from '../src/ui/screens/saveLoad.js';
import { saveErrorText } from '../src/ui/saveFeedback.js';

test('newer autosave stays visible and both Continue and named load refuse it without recovery or writes', async () => {
  const original = globalThis.localStorage;
  const future = JSON.stringify({ fmt: 'spaceface-save', version: CURRENT_VERSION + 1, savedAt: '2030-01-01T00:00:00Z', data: { future: true } });
  const older = JSON.stringify({ fmt: 'spaceface-save', version: CURRENT_VERSION, savedAt: '2029-01-01T00:00:00Z', data: {} });
  const map = new Map([['sf.save.auto', future], ['sf.recovery.auto', older]]);
  globalThis.localStorage = { getItem: (k) => map.get(k) ?? null, setItem: (k,v) => map.set(k,String(v)), removeItem: (k) => map.delete(k), key: (i) => [...map.keys()][i] ?? null, get length() { return map.size; } };
  try {
    const bus = createBus(); const errors = []; bus.on('save:error', (event) => errors.push(event));
    save.init({ state: createGameState(1), bus, helpers: {}, registry: { get: () => null } });
    const card = save.listSlots().auto;
    assert.equal(card.reason, 'newer_version');
    assert.equal(slotRowSubLine(card), 'This save is from a newer version of SpaceFace');
    assert.equal(save.load('latest'), false);
    assert.equal(await save.loadAsync('latest'), false);
    assert.equal(await save.loadAsync('auto'), false);
    assert.deepEqual(errors.map((event) => event.reason), ['newer_version', 'newer_version', 'newer_version']);
    assert.equal(saveErrorText(errors[0]), 'This save is from a newer version of SpaceFace');
    assert.equal(map.get('sf.save.auto'), future);
    assert.equal(map.get('sf.recovery.auto'), older);
  } finally { if (original === undefined) delete globalThis.localStorage; else globalThis.localStorage = original; }
});

test('manual and autosave writers preserve newer slot bytes and report once per slot', () => {
  const original = globalThis.localStorage;
  const future = JSON.stringify({ fmt: 'spaceface-save', version: CURRENT_VERSION + 1, data: { future: true } });
  const map = new Map([['sf.save.auto', future], ['sf.save.pilot', future]]);
  let writes = 0;
  globalThis.localStorage = { getItem: (k) => map.get(k) ?? null, setItem: (k,v) => { writes++; map.set(k,String(v)); }, removeItem: (k) => { writes++; map.delete(k); }, key: (i) => [...map.keys()][i] ?? null, get length() { return map.size; } };
  try {
    const state = createGameState(1);
    const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, flags: { isPlayer: true }, data: {} };
    state.playerId = player.id; state.entities.set(player.id, player); state.entityList.push(player);
    const bus = createBus(); const errors = []; bus.on('save:error', (event) => errors.push(event));
    save.init({ state, bus, helpers: {}, registry: { get: () => null } });
    writes = 0;
    for (const slot of ['auto', 'pilot', 'auto']) assert.equal(save.save(slot), false);
    assert.equal(writes, 0);
    assert.equal(map.get('sf.save.auto'), future);
    assert.equal(map.get('sf.save.pilot'), future);
    assert.deepEqual(errors.map(({ slot, reason }) => [slot, reason]), [['auto', 'newer_version'], ['pilot', 'newer_version']]);
    assert.equal(saveErrorText(errors[0]), 'This save is from a newer version of SpaceFace');
  } finally { if (original === undefined) delete globalThis.localStorage; else globalThis.localStorage = original; }
});

test('queued autosave settles on a newer primary without retrying or writing', async () => {
  const originalStorage = globalThis.localStorage;
  const originalSchedule = save._scheduleAutosaveWork;
  const originalWorker = save._createSaveWorker;
  const future = JSON.stringify({ fmt: 'spaceface-save', version: CURRENT_VERSION + 1, data: { future: true } });
  const map = new Map([['sf.save.auto', future]]);
  let writes = 0;
  globalThis.localStorage = { getItem: (k) => map.get(k) ?? null, setItem: (k,v) => { writes++; map.set(k,String(v)); }, removeItem: (k) => { writes++; map.delete(k); }, key: (i) => [...map.keys()][i] ?? null, get length() { return map.size; } };
  try {
    const state = createGameState(1); state.mode = 'flight';
    const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, flags: { isPlayer: true }, data: {} };
    state.playerId = player.id; state.entities.set(player.id, player); state.entityList.push(player);
    const bus = createBus(); const errors = []; bus.on('save:error', (event) => errors.push(event));
    save.init({ state, bus, helpers: {}, registry: { get: () => null } });
    const tasks = [];
    save._scheduleAutosaveWork = (task) => { tasks.push(task); };
    save._createSaveWorker = () => null;
    writes = 0;
    assert.equal(save.requestAutosave('opening', { force: true }), true);
    for (let i = 0; i < 400 && (tasks.length || save._autosaveInFlight); i++) {
      if (tasks.length) await tasks.shift()();
      else await new Promise((resolve) => setTimeout(resolve, 0));
    }
    assert.equal(tasks.length, 0);
    assert.equal(save._autosaveInFlight, false);
    assert.equal(writes, 0);
    assert.equal(map.get('sf.save.auto'), future);
    assert.deepEqual(errors.map((event) => event.reason), ['newer_version']);
  } finally {
    save._scheduleAutosaveWork = originalSchedule; save._createSaveWorker = originalWorker;
    if (originalStorage === undefined) delete globalThis.localStorage; else globalThis.localStorage = originalStorage;
  }
});
