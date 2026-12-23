// VERB-14: reel in/out are held keys, [ and ] in both schemes (design/bible CTRL-01).
//
// The Rope key only latches and lets go, so without these a keyboard pilot cannot reel at all.
//   1. reelIn/reelOut ship on the brackets in pilot and classic and collide with nothing;
//   2. the stock key and a rebound key drive the winch and release cleanly;
//   3. a rebind moves the verb and the old key stops meaning it;
//   4. no reel while a modal owns input;
//   5. Settings can rebind it; Help teaches the keys and drops an emptied row; labels print as [ and ].
import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { input } from '../src/systems/input.js';
import { DEFAULTS, PILOT_BINDINGS, formatBindingCode, resolveActionCodes } from '../src/data/inputBindingLabels.js';
import { BINDINGS as UI_BINDINGS } from '../src/ui/bindings.js';
import { REBINDABLE, REBIND_LABELS } from '../src/ui/screens/settings.js';
import { controlSections } from '../src/ui/screens/help.js';

class FakeEventTarget {
  constructor() { this.listeners = new Map(); }
  addEventListener(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(listener);
  }
  removeEventListener(type, listener) { this.listeners.get(type)?.delete(listener); }
  dispatch(type, event = {}) {
    event.type = type;
    if (typeof event.preventDefault !== 'function') event.preventDefault = () => { event.defaultPrevented = true; };
    for (const listener of [...(this.listeners.get(type) || [])]) listener(event);
  }
}

function withInput(bindings, fn, scheme = 'pilot') {
  const names = ['window', 'document', 'innerWidth', 'innerHeight', 'addEventListener', 'removeEventListener'];
  const previous = {};
  for (const name of names) previous[name] = { present: Object.hasOwn(globalThis, name), value: globalThis[name] };
  const win = new FakeEventTarget();
  win.innerWidth = 1280; win.innerHeight = 800;
  const canvas = new FakeEventTarget();
  globalThis.window = win;
  globalThis.document = { getElementById(id) { return id === 'gl-canvas' ? canvas : null; } };
  globalThis.innerWidth = 1280; globalThis.innerHeight = 800;
  globalThis.addEventListener = win.addEventListener.bind(win);
  globalThis.removeEventListener = win.removeEventListener.bind(win);
  const state = createGameState(4242);
  state.mode = 'flight';
  state.ui = { screenStack: [], docked: false, dockInRange: false };
  state.settings.gameplay.controlScheme = scheme;
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, data: { defId: 'ship_kestrel' } };
  state.entities.set(1, player);
  state.entityList = [player];
  state.playerId = 1;
  state.player.tether = { active: false };
  state.settings.controls.bindings = bindings;
  const host = Object.create(input);
  host.init({ state, bus: { on() { return () => {}; }, emit() {} }, helpers: { raycastToPlane: (ndc) => ({ x: ndc.x * 100, z: -ndc.y * 100 }) } });
  const tick = () => { state.tick += 1; host.update(1 / 60, state); };
  try {
    return fn({ win, canvas, state, tick, host });
  } finally {
    host.destroy();
    for (const name of names) {
      if (previous[name].present) globalThis[name] = previous[name].value; else delete globalThis[name];
    }
  }
}

function schemeTables() {
  return {
    classic: DEFAULTS.BINDINGS,
    pilot: PILOT_BINDINGS,
  };
}

test('reelIn/reelOut ship on the brackets in every scheme and nothing else uses them', () => {
  const tables = schemeTables();
  for (const [scheme, table] of Object.entries(tables)) {
    assert.deepEqual(table.reelIn, ['BracketLeft'], `${scheme}: [ reels in`);
    assert.deepEqual(table.reelOut, ['BracketRight'], `${scheme}: ] pays out`);
  }
  for (const [scheme, table] of Object.entries(tables)) {
    for (const [action, codes] of Object.entries(table)) {
      if (action === 'reelIn' || action === 'reelOut') continue;
      assert.ok(!(codes || []).includes('BracketLeft'), `${scheme}: ${action} must not also answer to BracketLeft`);
      assert.ok(!(codes || []).includes('BracketRight'), `${scheme}: ${action} must not also answer to BracketRight`);
    }
  }
  for (const [name, def] of Object.entries(UI_BINDINGS)) {
    assert.notEqual(def && def.code, 'BracketLeft', `UI shortcut ${name} must not own BracketLeft`);
    assert.notEqual(def && def.code, 'BracketRight', `UI shortcut ${name} must not own BracketRight`);
  }
});

test('the stock brackets drive the winch in either scheme', () => {
  for (const scheme of ['pilot', 'classic']) {
    withInput(null, ({ win, state, tick }) => {
      for (const [code, delta] of [['BracketLeft', -1], ['BracketRight', 1]]) {
        win.dispatch('keydown', { code, target: null });
        tick();
        assert.equal(state.input.actions.reelDelta, delta, `${scheme}: ${code}`);
        win.dispatch('keyup', { code, target: null });
        tick();
        assert.equal(state.input.actions.reelDelta, 0, `${scheme}: ${code} released`);
      }
    }, scheme);
  }
});

// NXI-217: an explicitly emptied binding is a deliberate unbind — the runtime resolves no codes and
// the default is not silently restored. Deleting the override restores the scheme default.
test('an explicit empty binding stays unbound and restores on delete', () => {
  withInput({ forward: [] }, ({ state }) => {
    assert.deepEqual(resolveActionCodes(state, 'forward'), [], 'an emptied binding is unbound, not defaulted');
    delete state.settings.controls.bindings.forward;
    assert.deepEqual(resolveActionCodes(state, 'forward'), ['KeyW', 'ArrowUp'], 'removing the override restores the default');
  });
});

test('a rebound key drives the winch and releases cleanly', () => {
  withInput({ reelIn: ['KeyJ'], reelOut: ['KeyK'] }, ({ win, state, tick }) => {
    tick();
    assert.equal(state.input.actions.reelDelta, 0, 'idle');
    win.dispatch('keydown', { code: 'BracketLeft', target: null });
    tick();
    assert.equal(state.input.actions.reelDelta, 0, 'an unbound bracket key does nothing');
    win.dispatch('keyup', { code: 'BracketLeft', target: null });
    win.dispatch('keydown', { code: 'KeyJ', target: null });
    tick();
    assert.equal(state.input.actions.reelDelta, -1, 'reel in shortens');
    win.dispatch('keyup', { code: 'KeyJ', target: null });
    tick();
    assert.equal(state.input.actions.reelDelta, 0, 'release stops');
    win.dispatch('keydown', { code: 'KeyK', target: null });
    tick();
    assert.equal(state.input.actions.reelDelta, 1, 'reel out lengthens');
    win.dispatch('keyup', { code: 'KeyK', target: null });
    tick();
    assert.equal(state.input.actions.reelDelta, 0, 'release stops');
  });
});

test('a rebind moves the verb and the old key stops meaning it', () => {
  withInput({ reelIn: ['KeyJ'], reelOut: ['KeyK'] }, ({ win, state, tick }) => {
    win.dispatch('keydown', { code: 'BracketLeft', target: null });
    tick();
    assert.equal(state.input.actions.reelDelta, 0, 'the old default is free again');
    win.dispatch('keyup', { code: 'BracketLeft', target: null });
    win.dispatch('keydown', { code: 'KeyJ', target: null });
    tick();
    assert.equal(state.input.actions.reelDelta, -1, 'the new key reels in');
  });
});

test('no reel while a screen owns input', () => {
  withInput({ reelIn: ['KeyJ'], reelOut: ['KeyK'] }, ({ win, state, tick }) => {
    state.ui.screenStack = ['cargo'];
    win.dispatch('keydown', { code: 'KeyJ', target: null });
    tick();
    assert.equal(state.input.actions.reelDelta, 0);
    win.dispatch('keyup', { code: 'KeyJ', target: null });
    win.dispatch('keydown', { code: 'KeyK', target: null });
    tick();
    assert.equal(state.input.actions.reelDelta, 0);
  });
});

test('Settings can rebind it, Help teaches the keys and drops an emptied row, labels print as brackets', () => {
  assert.ok(REBINDABLE.includes('reelIn'), 'reelIn remap row exists');
  assert.ok(REBINDABLE.includes('reelOut'), 'reelOut remap row exists');
  assert.ok(REBIND_LABELS.reelIn && REBIND_LABELS.reelIn.length > 0, 'reelIn has a plain-words label');
  assert.ok(REBIND_LABELS.reelOut && REBIND_LABELS.reelOut.length > 0, 'reelOut has a plain-words label');
  const flightActions = (state) => controlSections(state).find(([title]) => title === 'Flight')[1].map((row) => row[1]);
  const stock = flightActions({});
  assert.ok(stock.includes('reelIn') && stock.includes('reelOut'), 'the stock reel keys are taught');
  const emptied = createGameState(4242);
  emptied.settings.controls.bindings = { reelIn: [], reelOut: [] };
  const bare = flightActions(emptied);
  assert.ok(!bare.includes('reelIn') && !bare.includes('reelOut'), 'an emptied reel key drops its row');
  assert.equal(formatBindingCode('BracketLeft'), '[');
  assert.equal(formatBindingCode('BracketRight'), ']');
});
