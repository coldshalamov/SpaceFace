import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createGamepad } from '../src/systems/gamepad.js';
import { createUiInput } from '../src/ui/input.js';
import { attachHoldVerb } from '../src/ui/kit/holdVerb.js';
import { crucibleRefitScreen } from '../src/ui/screens/crucibleDraft.js';
import { settingsScreen } from '../src/ui/screens/settings.js';
import { createTitlePadPoller } from '../src/ui/titlePadPoller.js';
import { installDom } from './helpers/mini-dom.mjs';

function padMenu(t, simLane) {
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
  const manager = {
    isOpen: () => !!state.ui.screenStack.length,
    top: () => state.ui.screenStack.at(-1),
    getActiveScreenDef: () => ({ id: 'settings' }),
  };
  const ui = createUiInput({ state, bus, gamepad, simLane }, manager);
  t.after(() => {
    ui.dispose();
    dom.restore();
    globalThis.window = win;
    if (original) Object.defineProperty(globalThis, 'navigator', original);
    else delete globalThis.navigator;
  });
  const press = (index, ticks = 1, dt = 0.05) => {
    pad.buttons.forEach((b, i) => { b.pressed = i === index; b.value = Number(b.pressed); });
    for (let i = 0; i < ticks; i++) { state.tick++; ui.tick(dt); }
  };
  return { document, state, manager, press };
}

test('X must start a fresh refit hold after flight, focus loss or a menu change', t => {
  const { document, state, manager, press } = padMenu(t, 'worker');
  let extracted = 0;
  const refit = Object.create(crucibleRefitScreen);
  refit._extractHold = attachHoldVerb(document.createElement('button'), { ms: 600, onFire: () => extracted++ });
  manager.getActiveScreenDef = () => manager.top() === refit.id ? refit : { id: manager.top() };
  state.ui.screenStack.pop();
  state.mode = 'flight';
  press(-1);
  press(2);
  state.mode = 'paused';
  state.run = { kind: 'survival', phase: 'refit', ruleset: 'swarm', wave: 10, score: 5 };
  state.ui.screenStack.push(refit.id);
  press(2, 16);
  assert.equal(extracted, 0, 'holding X across the refit transition cannot end a run');
  press(-1);
  press(2, 1, 0.8);
  assert.equal(extracted, 0, 'a stalled frame before the press is not hold time');
  press(2, 6);
  window.dispatchEvent(new Event('blur'));
  press(-1);
  press(2, 16);
  window.dispatchEvent(new Event('focus'));
  press(2, 16);
  assert.equal(extracted, 0, 'background input cannot complete or re-arm a hold');
  press(-1);
  press(2, 7);
  state.ui.screenStack.push('settings');
  press(2);
  state.ui.screenStack.pop();
  press(2, 16);
  assert.equal(extracted, 0, 'returning to refit requires a new press');
  press(-1);
  press(2, 16);
  assert.equal(extracted, 1, 'a fresh hold still extracts exactly once');
});

test('a controller walks Reset, cancels with B, then commits only a fresh full hold', async t => {
  const { document, press } = padMenu(t);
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
