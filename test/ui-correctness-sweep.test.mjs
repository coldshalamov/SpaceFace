import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { BINDINGS } from '../src/ui/bindings.js';
import { confirmGamepadAccept, confirmGamepadCancel, isConfirmOpen } from '../src/ui/confirm.js';
import { createUiInput } from '../src/ui/input.js';
import { cargoQty } from '../src/ui/market/tradeLogic.js';
import { tab } from './helpers/tabSelect.mjs';
import { createGamepad } from '../src/systems/gamepad.js';
import { input } from '../src/systems/input.js';
import { createTouch } from '../src/systems/touch.js';

const INPUT_SRC = readFileSync(fileURLToPath(new URL('../src/ui/input.js', import.meta.url)), 'utf8');
const MARKET_SRC = readFileSync(fileURLToPath(new URL('../src/ui/market/tradeLogic.js', import.meta.url)), 'utf8');
const STATION_MARKET_SRC = readFileSync(
  fileURLToPath(new URL('../src/ui/station/screens/market.js', import.meta.url)),
  'utf8',
);
const CONTRACTS_SRC = readFileSync(
  fileURLToPath(new URL('../src/ui/station/screens/contracts.js', import.meta.url)),
  'utf8',
);
const SETTINGS_SRC = readFileSync(
  fileURLToPath(new URL('../src/ui/screens/settings.js', import.meta.url)),
  'utf8',
);

function entity(id, extras = {}) {
  return {
    id,
    type: 'ship',
    alive: true,
    team: 1,
    pos: { x: 40, z: 0 },
    vel: { x: 0, z: 0 },
    ...extras,
  };
}

function installDomHarness() {
  const listeners = new Map();
  const body = { tagName: 'BODY', isContentEditable: false };
  globalThis.document = {
    activeElement: body,
    body,
    documentElement: { classList: { add() {}, remove() {} } },
    addEventListener(type, handler, options) {
      const capture = options === true || !!(options && options.capture);
      const list = listeners.get(type) || [];
      list.push({ handler, capture });
      listeners.set(type, list);
    },
    removeEventListener(type, handler) {
      const list = listeners.get(type) || [];
      listeners.set(type, list.filter((entry) => entry.handler !== handler));
    },
    getElementById() { return null; },
  };
  globalThis.window = {
    addEventListener() {},
    removeEventListener() {},
  };
  return listeners;
}

function press(listeners, key, code, extra = {}) {
  const event = {
    key,
    code,
    target: globalThis.document.body,
    defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() {},
    stopImmediatePropagation() {},
    ...extra,
  };
  for (const { handler } of listeners.get('keydown') || []) handler(event);
  return event;
}

test('cargoQty is 0 when player, cargo, or items are missing', () => {
  assert.equal(cargoQty(null, 'cmdty_ore'), 0);
  assert.equal(cargoQty({}, 'cmdty_ore'), 0);
  assert.equal(cargoQty({ player: {} }, 'cmdty_ore'), 0);
  assert.equal(cargoQty({ player: { cargo: {} } }, 'cmdty_ore'), 0);
  assert.equal(cargoQty({ player: { cargo: { items: { cmdty_ore: 4.8 } } } }, 'cmdty_ore'), 4);
});

test('Tab cycle skips contacts without a position and does not throw without a player bag', () => {
  const player = entity('player', { team: 0, pos: { x: 0, z: 0 } });
  const ghost = entity('ghost', { pos: null });
  const hostile = entity('foe', { pos: { x: 30, z: 0 }, data: { ai: { huntPlayer: true } } });
  const entities = new Map([[player.id, player], [ghost.id, ghost], [hostile.id, hostile]]);
  const state = {
    playerId: player.id,
    entities,
    entityList: [player, ghost, hostile],
    player: {},
  };
  assert.doesNotThrow(() => tab(state));
  assert.equal(state.player.targetId, hostile.id);

  const empty = {
    playerId: 'missing',
    entities: new Map(),
    entityList: [entity('orphan', { pos: undefined })],
  };
  assert.doesNotThrow(() => tab(empty));
});

test('gamepad reset clears previous button edges so a reconnect cannot stick fire', () => {
  const gp = createGamepad({});
  gp._prev = { fire: true, pause: true };
  gp._wasActive = true;
  gp.actions.fire = { held: true, pressed: false, released: false, value: 1 };
  gp._resetState();
  assert.deepEqual(gp._prev, {});
  assert.equal(gp._wasActive, false);
  assert.equal(gp.actions.fire.held, false);
  assert.equal(gp.actions.fire.pressed, false);
  assert.equal(gp.axes.leftX, 0);
});

test('disabling touch releases sticks and buttons instead of latching fire on re-enable', () => {
  const touch = createTouch({ state: {}, bus: { emit() {} } });
  touch.axes.leftX = 1;
  touch.axes.leftY = -1;
  touch.axes.heading = Math.PI / 4;
  touch._btnHeld = { fire: true, boost: true };
  touch._btnPulse = { fire: true };
  touch.actions.fire = { held: true, pressed: true, released: false, value: 1 };
  touch.setEnabled(false);
  assert.equal(touch.active, false);
  assert.deepEqual(touch.axes, { leftX: 0, leftY: 0, rightX: 0, rightY: 0, heading: null });
  assert.deepEqual(touch._btnHeld, {});
  assert.equal(touch.actions.fire.held, false);
  assert.equal(touch.actions.fire.pressed, false);
});

test('T / K / F1 close the matching instrument instead of no-op while it is open', () => {
  const listeners = installDomHarness();
  const popped = [];
  const state = { mode: 'flight', ui: {}, settings: {} };
  const bus = { on() { return () => {}; }, emit() {} };
  let topId = 'techTree';
  const screenManager = {
    isOpen() { return true; },
    locked() { return false; },
    getActiveScreenDef() { return { id: topId }; },
    popScreen() { popped.push(topId); },
    pushScreen() {},
  };
  const ui = createUiInput({ state, bus }, screenManager);

  press(listeners, BINDINGS.techTree.label, BINDINGS.techTree.code);
  assert.deepEqual(popped, ['techTree']);

  topId = 'codex';
  press(listeners, BINDINGS.codex.label, BINDINGS.codex.code);
  assert.deepEqual(popped, ['techTree', 'codex']);

  topId = 'help';
  press(listeners, 'F1', 'F1');
  assert.deepEqual(popped, ['techTree', 'codex', 'help']);

  ui.dispose();
});

test('F2 delegates Shipworks loading and Escape cancels only a pending open', () => {
  const listeners = installDomHarness();
  const state = { mode: 'flight', ui: {}, settings: {} };
  const emitted = [];
  const bus = { on() { return () => {}; }, emit(name, payload) { emitted.push([name, payload]); } };
  const popped = [];
  const pushed = [];
  let modal = false;
  let topId = null;
  let pending = false;
  let toggles = 0;
  let cancels = 0;
  const screenManager = {
    isOpen() { return modal; },
    locked() { return false; },
    getActiveScreenDef() { return topId ? { id: topId } : null; },
    popScreen() { popped.push(topId); topId = null; modal = false; },
    pushScreen(id) { pushed.push(id); },
  };
  const input = createUiInput({ state, bus }, screenManager, {
    isShipScreenRequestPending: () => pending,
    toggleShipScreenRequest: () => { toggles++; pending = !pending; },
    cancelShipScreenRequest: () => { cancels++; pending = false; },
  });

  try {
    const firstF2 = press(listeners, 'F2', 'F2');
    assert.equal(firstF2.defaultPrevented, true);
    assert.equal(toggles, 1, 'F2 delegates one demand-load intent to uiRoot');
    assert.deepEqual(pushed, [], 'input never pushes the unregistered screen directly');

    let escapedPropagation = false;
    const escapePending = press(listeners, 'Escape', 'Escape', {
      stopPropagation() { escapedPropagation = true; },
    });
    assert.equal(escapePending.defaultPrevented, true);
    assert.equal(escapedPropagation, true);
    assert.equal(cancels, 1);
    assert.deepEqual(pushed, [], 'Escape cancels the pending import instead of opening Pause');

    press(listeners, 'F2', 'F2');
    assert.equal(pending, true);
    press(listeners, 'F2', 'F2');
    assert.equal(toggles, 3);
    assert.equal(pending, false, 'a fresh F2 press cancels the outstanding open intent');
    assert.deepEqual(pushed, [], 'a canceled F2 request still does not open Pause or Ship');

    const escapeFlight = press(listeners, 'Escape', 'Escape');
    assert.equal(escapeFlight.defaultPrevented, true);
    assert.deepEqual(pushed, ['pause'], 'ordinary Escape still opens Pause without a pending Ship request');

    modal = true;
    topId = 'ship';
    const closeF2 = press(listeners, 'F2', 'F2');
    assert.equal(closeF2.defaultPrevented, true);
    assert.deepEqual(popped, ['ship'], 'F2 closes the already-open Ship screen');
  } finally {
    input.dispose();
  }
});

test('time-trial restart leaves the shared F8 travel key available outside its race context', () => {
  const listeners = installDomHarness();
  const state = { mode: 'flight', ui: {}, settings: {}, missions: { active: [] } };
  const emitted = [];
  const ui = createUiInput({ state, bus: { on: () => () => {}, emit: (name) => emitted.push(name) } }, {
    isOpen: () => false,
    getActiveScreenDef: () => null,
    pushScreen() {},
  });
  const key = () => press(listeners, 'F8', 'F8');
  try {
    for (const mission of [null,
      { type: 'race', status: 'completed', params: { racingContractId: 'trial', raceMode: 'time-trial' } },
      { type: 'race', status: 'active', params: { racingContractId: 'pack', raceMode: 'race' } },
      { type: 'haul', status: 'active', params: { racingContractId: 'cargo', raceMode: 'time-trial' } },
    ]) {
      state.missions.active = mission ? [mission] : [];
      let stopped = false;
      const ev = press(listeners, 'F8', 'F8', { stopPropagation() { stopped = true; } });
      assert.equal(ev.defaultPrevented, false, 'ordinary flight keeps the travel-drive key');
      assert.equal(stopped, false, 'the event can reach the flight input owner');
      assert.equal(emitted.includes('race:restart'), false);
    }
    state.missions.active = [{ type: 'race', status: 'active', params: { racingContractId: 'trial', raceMode: 'time-trial' } }];
    assert.equal(key().defaultPrevented, true);
    assert.deepEqual(emitted.filter(name => name === 'race:restart'), ['race:restart']);
    press(listeners, 'F8', 'F8', { repeat: true });
    assert.equal(emitted.filter(name => name === 'race:restart').length, 1, 'one intentional restart per press');
  } finally { ui.dispose(); }
});

test('gamepad A/B own an open confirm instead of falling through to the screen', () => {
  // b2009a8a9d (UI-PASS) rewrote the pad grammar: `confirming` gate, optional-chained
  // presses, hold-to-confirm on accept, nav between Cancel and the verb.
  assert.match(
    INPUT_SRC,
    /if \(confirming\) \{\s*cancelPadVerbs\(\);\s*if \(gp\.actions\.cancel\?\.\pressed\) \{ confirmGamepadCancel\(\); return; \}/,
  );
  assert.match(INPUT_SRC, /if \(!holding && gp\.actions\.accept\?\.\pressed\) confirmGamepadAccept\(\);/);
  assert.match(INPUT_SRC, /if \(directionStep\(d\)\) confirmGamepadNav\(d\);/);
  assert.equal(isConfirmOpen(), false);
  assert.equal(confirmGamepadAccept(), false);
  assert.equal(confirmGamepadCancel(), false);
});

// NXI-218: canceling a rebind capture consumes the Escape (it cannot leak into flight or close the
// screen) and restores routing — the capture listeners are removed and the pad capture handler
// cleared so ordinary navigation works again.
test('a canceled rebind capture eats its Escape and restores routing', () => {
  // e160c16f94 added the repeat guard and the ev.key Escape alias inside the window.
  assert.match(SETTINGS_SRC, /const onKey = \(ev\) => \{\s*ev\.preventDefault\(\); ev\.stopPropagation\(\);[\s\S]{0,300}ev\.code === 'Escape' \|\| ev\.key === 'Escape'\) \{ done\(false\); return; \}/);
  assert.match(SETTINGS_SRC, /window\.removeEventListener\('keydown', onKey, true\)/);
  assert.match(SETTINGS_SRC, /setGamepadCaptureHandler\(null\)/);
});

test('market and contract UIs gate double-submit of buy/sell/accept', () => {
  assert.match(MARKET_SRC, /if \(tradeBusy\) return/);
  assert.match(STATION_MARKET_SRC, /if \(tradeBusy\) return/);
  assert.match(CONTRACTS_SRC, /acc\.disabled = true/);
});

test('flight aim does not throw when raycast misses and the player entity is gone', () => {
  const host = Object.create(input);
  host._keys = Object.create(null);
  host._ndc = { x: 0, y: 0 };
  host._screen = { x: 0, y: 0, active: false };
  host._m0 = host._m1 = host._m2 = false;
  host._kbmActivityPending = false;
  host.helpers = { raycastToPlane() { return null; } };
  host.gamepad = null;
  host.touch = null;
  const state = {
    mode: 'flight',
    tick: 1,
    simTime: 0,
    playerId: 'gone',
    entities: new Map(),
    ui: { screenStack: [] },
    player: {},
    input: {
      actions: {},
      aimWorld: { x: 1, z: 1 },
      mouseNdc: { x: 0, y: 0 },
      pointerScreen: { x: 0, y: 0, active: false },
    },
  };
  assert.doesNotThrow(() => host.update(1 / 60, state));
  assert.equal(state.input.aimWorld.x, 0);
  assert.equal(state.input.aimWorld.z, 0);
});
