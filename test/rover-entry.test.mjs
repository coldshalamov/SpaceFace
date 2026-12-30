// Every device can put the rover down: the key, the pad's context wheel, the phone's Gear page.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createGamepad } from '../src/systems/gamepad.js';
import { ALL_POWERS } from '../src/systems/mobile/catalog.js';
import { setPromptDevice } from '../src/ui/bindings.js';
import { WHEEL_MAX_SLICES, contextWheelSlices, createContextWheel } from '../src/ui/contextWheel.js';
import { createUiInput } from '../src/ui/input.js';
import { installDom } from './helpers/mini-dom.mjs';

function flight(t) {
  const dom = installDom();
  const { document } = dom;
  document.addEventListener ||= () => {};
  document.removeEventListener ||= () => {};
  const root = document.createElement('div');
  root.id = 'ui-root';
  document.body.appendChild(root);
  const pad = { id: 'pad', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const win = globalThis.window;
  globalThis.window = new EventTarget();
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { getGamepads: () => [pad] } });

  const state = createGameState(42);
  state.mode = 'flight';
  state.playerId = 'me';
  const add = (id, type, x, extra = {}) => {
    const e = { id, type, alive: true, pos: { x, z: 0 }, vel: { x: 0, z: 0 }, radius: 10, data: {}, ...extra };
    state.entities.set(id, e);
    state.entityList.push(e);
    return e;
  };
  add('me', 'ship', 0);
  const bus = createBus();
  const asked = [];
  const toasts = [];
  bus.on('drill:approachRequested', (p) => asked.push(p.asteroidId));
  bus.on('toast', (p) => toasts.push(p.text));
  const manager = {
    isOpen: () => !!state.ui.screenStack.length, top: () => state.ui.screenStack.at(-1), getActiveScreenDef: () => null,
  };
  const ctx = { state, bus, gamepad: createGamepad({ state, bus }), simLane: 'worker' };
  const ui = createUiInput(ctx, manager);
  t.after(() => {
    ui.dispose();
    setPromptDevice('kbm');
    dom.restore();
    globalThis.window = win;
    if (original) Object.defineProperty(globalThis, 'navigator', original);
    else delete globalThis.navigator;
  });
  const press = (index) => {
    pad.buttons.forEach((b, i) => { b.pressed = i === index; b.value = Number(b.pressed); });
    state.tick += 1;
    ui.tick(0.05);
  };
  const onWheel = () => contextWheelSlices(state).some((s) => s.action === 'drill');
  return { state, bus, ctx, document, add, asked, toasts, press, onWheel };
}

test('the wheel offers the rover beside a rock, and choosing it sets the rover down there', (t) => {
  const f = flight(t);
  assert.equal(f.onWheel(), false, 'no rock');
  f.add('far', 'asteroid', 500);
  assert.equal(f.onWheel(), false, 'out of reach');
  f.add('near', 'asteroid', 180);
  f.add('nearer', 'asteroid', 90);
  assert.equal(f.onWheel(), true);

  f.state.massline2 = { cloak: { available: true } };
  const ring = contextWheelSlices(f.state);
  assert.equal(ring[0].action, 'drill', 'a full ring never pushes it off');
  assert.equal(ring.length, WHEEL_MAX_SLICES);
  const wheel = createContextWheel(f.ctx);
  assert.equal(wheel.choose(ring[0]), true);
  wheel.destroy();
  assert.deepEqual(f.asked, ['nearer']);
});

test('the rover is not offered when the selected rock is too far, or in a Swarm run', (t) => {
  const f = flight(t);
  f.add('near', 'asteroid', 90);
  f.add('far', 'asteroid', 500);
  f.state.player.targetId = 'far';
  assert.equal(f.onWheel(), false, 'the selected rock is the one it would go down on');
  f.state.player.targetId = null;
  assert.equal(f.onWheel(), true);
  f.state.run = { kind: 'survival', phase: 'active', ruleset: 'swarm' };
  assert.equal(f.onWheel(), false);
  f.bus.emit('touch:uiAction', { action: 'drill' });
  assert.deepEqual(f.asked, [], 'nor does the phone, whose Gear page is up in a run');
});

test('the phone has a Rover power, and its advice names what the thumb can press', (t) => {
  const f = flight(t);
  const power = ALL_POWERS.find((p) => p.id === 'drill');
  assert.equal(power.kind, 'ui', 'the page answers it, not the ship');
  setPromptDevice('touch');
  f.bus.emit('touch:uiAction', { action: power.id });
  assert.deepEqual(f.toasts, ['No rock in reach. Fly up to an asteroid and tap More, Gear, Rover to set the rover down.']);
  f.add('near', 'asteroid', 90);
  f.bus.emit('touch:uiAction', { action: power.id });
  assert.deepEqual(f.asked, ['near']);
});

test('pad B closes the mine\'s plan or extraction report, and a closed one stops taking the pad', (t) => {
  const f = flight(t);
  const report = f.document.createElement('div');
  const close = f.document.createElement('button');
  close.setAttribute('data-pad-back', '');
  let closed = 0;
  close.addEventListener('click', () => { closed += 1; report.remove(); });
  report.appendChild(close);
  f.document.body.appendChild(report);
  if (report.isConnected === undefined) {
    Object.defineProperty(report, 'isConnected', { get: () => !!report.parentNode });
  }
  f.ctx.padDialog = report;
  f.press(-1);
  f.press(1);
  assert.equal(closed, 1);
  f.press(-1);
  f.press(1);
  assert.equal(closed, 1);
});
