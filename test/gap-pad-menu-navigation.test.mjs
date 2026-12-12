import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createGamepad } from '../src/systems/gamepad.js';
import { createUiInput } from '../src/ui/input.js';
import { settingsScreen } from '../src/ui/screens/settings.js';
import { createTitlePadPoller } from '../src/ui/titlePadPoller.js';
import { installDom } from './helpers/mini-dom.mjs';

test('a controller walks Reset, cancels with B, then commits only a fresh full hold', async t => {
  const dom = installDom();
  const { document } = dom;
  document.addEventListener ||= () => {};
  document.removeEventListener ||= () => {};
  const pad = { id: 'pad', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const win = globalThis.window;
  globalThis.window = new EventTarget();
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { getGamepads: () => [pad] } });
  const state = createGameState(42);
  state.mode = 'paused';
  state.ui.screenStack.push('settings');
  const bus = createBus();
  const gamepad = createGamepad({ state, bus });
  const manager = { isOpen: () => true, top: () => 'settings', getActiveScreenDef: () => ({ id: 'settings' }) };
  const ui = createUiInput({ state, bus, gamepad }, manager);
  t.after(() => {
    ui.dispose();
    dom.restore();
    globalThis.window = win;
    if (original) Object.defineProperty(globalThis, 'navigator', original);
    else delete globalThis.navigator;
  });
  const press = (index, ticks = 1) => {
    pad.buttons.forEach((b, i) => { b.pressed = i === index; b.value = Number(b.pressed); });
    for (let i = 0; i < ticks; i++) { state.tick++; ui.tick(0.05); }
  };
  async function choose(cancel) {
    const result = settingsScreen._askBindingReset('pad layout');
    const ok = document.querySelector('.sf-confirm__ok');
    assert.match(ok.textContent, /Hold 1.2s/);
    assert.ok(ok.querySelector('.dp-holdring'));
    assert.notEqual(document.activeElement, ok);
    press(-1);
    press(15); press(-1);
    assert.equal(document.activeElement, ok);
    press(0, 8); press(-1);
    assert.ok(document.querySelector('.sf-confirm__ok'));
    if (cancel) press(1);
    else press(0, 27);
    press(-1);
    return result;
  }
  assert.equal(await choose(true), false);
  assert.equal(await choose(false), true);
});

test('title B routes one Escape to the focused surface and never double-accepts', () => {
  const log = [];
  const button = { matches: () => true, click: () => log.push('click'), dispatchEvent: e => log.push(e.key) };
  const doc = { activeElement: button, defaultView: { KeyboardEvent: class {
    constructor(type, init) { this.key = init.key; }
  } } };
  const pad = { buttons: [{ pressed: false }, { pressed: false }] };
  const poller = createTitlePadPoller({ document: doc, navigator: { getGamepads: () => [pad] } });
  poller.poll(0);
  pad.buttons.forEach(b => { b.pressed = true; });
  poller.poll(16); poller.poll(32);
  assert.deepEqual(log, ['Escape']);
});
