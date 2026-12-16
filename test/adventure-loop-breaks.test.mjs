// Adventure loop breaks: a save loaded away from a berth must not keep the old station's dock
// range live; a station submenu opened during the undock fade must not reveal a phantom station;
// and leaving to the title while docked must clear the dock latch on the page and the worker.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { resolveDockRange } from '../src/core/dockRange.js';
import { commitDockedUiState } from '../src/ui/dockStateCommit.js';
import { createUiInput } from '../src/ui/input.js';
import { createScreenManager } from '../src/ui/screenManager.js';
import { pauseScreen } from '../src/ui/screens/pause.js';
import { completeUndockPresentation, wireMenuExit } from '../src/ui/uiRoot.js';
import { workerIntentLane } from './helpers/workerIntentLane.mjs';
import { installDom } from './helpers/mini-dom.mjs';

class EventTargetStub {
  constructor() { this.listeners = new Map(); }
  addEventListener(type, fn, options = false) {
    const capture = options === true || Boolean(options && options.capture);
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push({ fn, capture });
  }
  removeEventListener(type, fn) {
    this.listeners.set(type, (this.listeners.get(type) || []).filter((row) => row.fn !== fn));
  }
  dispatch(type, fields = {}) {
    const event = {
      type, target: null, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false,
      repeat: false, defaultPrevented: false, cancelBubble: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.cancelBubble = true; },
      stopImmediatePropagation() { this.cancelBubble = true; },
      ...fields,
    };
    const rows = [...(this.listeners.get(type) || [])];
    for (const row of rows) if (row.capture) row.fn(event);
    if (!event.cancelBubble) for (const row of rows) if (!row.capture) row.fn(event);
    return event;
  }
}

function setupInputDom(t) {
  const previous = { document: globalThis.document, window: globalThis.window };
  const doc = new EventTargetStub();
  const win = new EventTargetStub();
  doc.documentElement = { classList: { add() {}, remove() {}, contains() { return false; } } };
  doc.body = {
    tagName: 'BODY', parentNode: null, style: { opacity: '1' }, dataset: {},
    classList: { contains: () => false, add() {}, remove() {} },
    addEventListener() {}, removeEventListener() {},
  };
  doc.activeElement = doc.body;
  doc.getElementById = () => null;
  win.getComputedStyle = () => ({ display: 'block', visibility: 'visible', opacity: '1', getPropertyValue() { return ''; } });
  globalThis.document = doc;
  globalThis.window = win;
  t.after(() => {
    globalThis.document = previous.document;
    globalThis.window = previous.window;
  });
  return {
    doc, win,
    key(key, code) {
      const ev = {
        type: 'keydown', key, code, target: doc.body, repeat: false, shiftKey: false,
        ctrlKey: false, altKey: false, metaKey: false, defaultPrevented: false, cancelBubble: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.cancelBubble = true; },
      };
      doc.dispatch('keydown', ev);
      return ev;
    },
  };
}

test('loading a save in deep space drops the old berth range so E cannot dock remotely', async t => {
  const { page, worker, flush } = await workerIntentLane(t);
  const { bus, state, registry, runtime } = worker;
  state.mode = page.state.mode = 'flight';
  const station = runtime.spawn({
    type: 'station', alive: true, collides: false, pos: { x: 100, z: 0 }, vel: { x: 0, z: 0 },
    radius: 40, mass: 1e9, hull: 1e9, hullMax: 1e9,
    data: { stationId: 'station_test_berth', name: 'Test Berth', dockRadius: 90 },
  });
  assert.ok(station, 'the test station spawned');
  const player = runtime.spawn({
    type: 'ship', alive: true, team: 0, pos: { x: 100, z: 0 }, vel: { x: 0, z: 0 },
    radius: 8, mass: 12, hull: 100, hullMax: 100,
  });
  state.playerId = player.id;

  const dom = setupInputDom(t);
  const manager = { isOpen: () => false, top: () => null, getActiveScreenDef: () => null };
  const input = createUiInput({ state: page.state, bus: page.bus, registry: { get: () => null } }, manager);
  t.after(() => input.dispose?.());
  const docked = [];
  const pageRanges = [];
  const workerRanges = [];
  page.bus.on('dock:docked', (payload) => docked.push(payload));
  page.bus.on('dock:range', (payload) => pageRanges.push(payload));
  bus.on('dock:range', (payload) => workerRanges.push(payload));

  const range = resolveDockRange(state, {});
  assert.equal(range.stationId, 'station_test_berth', JSON.stringify({
    player: !!state.entities.get(state.playerId),
    alive: player.alive,
    stations: state.entityIndex?.stations?.length ?? null,
    list: state.entityList.length,
    mode: state.mode,
  }));
  registry.get('physics').updateDockRange(state);
  await flush();
  assert.ok(workerRanges.some((payload) => payload && payload.stationId === 'station_test_berth'
    && payload.inRange === true), 'physics publishes the berth range before the load');
  assert.ok(pageRanges.some((payload) => payload && payload.stationId === 'station_test_berth'
    && payload.inRange === true), 'the berth range reached the page before the load');
  // The restored save has the hull in deep space, far from every berth.
  player.pos.x = 50000;
  player.pos.z = 50000;
  bus.emit('save:loaded', {});
  await flush();

  assert.ok(pageRanges.some((payload) => payload && payload.stationId === 'station_test_berth'
    && payload.inRange === false), 'the page is told the old berth range closed on load');
  assert.ok(workerRanges.some((payload) => payload && payload.stationId === 'station_test_berth'
    && payload.inRange === false), 'physics publishes the range exit when a load clears its berth cache');

  dom.key('e', 'KeyE');
  await flush();
  assert.equal(docked.length, 0, 'E in empty space does not dock at the previous station');
});

test('J during the undock fade leaves Mission Log over flight, not a phantom station', (t) => {
  const dom = installDom();
  const { document } = dom;
  document.addEventListener = (type, fn) => document.body.addEventListener(type, fn);
  document.removeEventListener = (type, fn) => {
    const list = document.body.listeners[type] || [];
    document.body.listeners[type] = list.filter((entry) => entry !== fn);
  };
  t.after(() => dom.restore());
  const screens = document.createElement('div');
  screens.id = 'screens';
  const backdrop = document.createElement('div');
  backdrop.id = 'modal-backdrop';
  document.body.append(screens, backdrop);
  const win = new EventTargetStub();
  const previousWindow = globalThis.window;
  globalThis.window = win;
  t.after(() => { globalThis.window = previousWindow; });

  const bus = createBus();
  const state = createGameState(4242);
  state.mode = 'flight';
  assert.ok(commitDockedUiState(state, { stationId: 'station_test_berth' }, bus));
  const manager = createScreenManager({ state, bus, registry: { get: () => null }, helpers: {} });
  for (const id of ['station', 'missionLog', 'codex']) {
    manager.register({
      id,
      mount(root) { root.textContent = id; },
    });
  }
  const opener = document.createElement('button');
  document.body.append(opener);
  opener.isConnected = true;
  opener.focus();
  manager.pushScreen('station');
  const input = createUiInput({ state, bus, registry: { get: () => null } }, manager);
  t.after(() => {
    try { input.dispose(); } catch { /* best-effort */ }
    try { manager.destroy(); } catch { /* best-effort */ }
  });

  // The player presses J over the station while the 180 ms undock dip is still running.
  const event = {
    key: 'j', code: 'KeyJ', target: document.body, repeat: false, shiftKey: false,
    ctrlKey: false, altKey: false, metaKey: false, defaultPrevented: false, cancelBubble: false,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this.cancelBubble = true; },
  };
  for (const fn of [...(document.body.listeners.keydown || [])]) {
    if (!event.cancelBubble) fn(event);
  }
  assert.equal(manager.top(), 'missionLog');
  assert.deepEqual([...state.ui.screenStack], ['station', 'missionLog']);

  // The undock timer fires at the dip's foot.
  completeUndockPresentation({ state, screenManager: manager });
  assert.equal(state.ui.docked, false);
  assert.deepEqual([...state.ui.screenStack], ['missionLog'], 'the station is gone beneath the log');
  manager.popScreen();
  assert.equal(manager.top(), null, 'closing Mission Log lands in flight');
  assert.ok(document.activeElement === opener, 'keyboard focus returns to flight after the station is removed');
});

test('leaving to the title from pause clears the dock latch on page and worker', async t => {
  const { page, worker, flush } = await workerIntentLane(t);
  const { state } = worker;
  state.mode = page.state.mode = 'flight';
  assert.ok(commitDockedUiState(page.state, { stationId: 'station_test_berth' }, page.bus));
  await flush();
  assert.equal(state.ui.docked, true);
  assert.equal(page.state.ui.docked, true);
  const calls = [];
  const manager = {
    closeAll() { calls.push('closeAll'); },
    replaceScreen(id) { calls.push(`replace:${id}`); },
  };
  const owner = {
    bus: page.bus,
    state: page.state,
    screenManager: manager,
    _cancelPendingScreenRetry() {},
  };
  wireMenuExit(owner);
  t.after(() => { try { page.bus.off?.('game:exitToMenu'); } catch { /* best-effort */ } });

  pauseScreen._toMenu({ state: page.state, bus: page.bus, screenManager: manager });
  assert.deepEqual(calls, ['closeAll', 'replace:mainMenu']);
  assert.equal(page.state.ui.docked, false, 'the title page holds no stale dock latch');
  assert.equal(page.state.ui.dockedStationId, null);
  await flush();
  assert.equal(state.ui.docked, false, 'the worker copy is cleared too');
  assert.equal(state.ui.dockedStationId, null);
});
