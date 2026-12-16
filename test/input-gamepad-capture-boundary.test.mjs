import { stageLoadSession } from '../src/core/loadSession.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGamepad } from '../src/systems/gamepad.js';
import { createLoadingPresenter } from '../src/ui/loadingPresenter.js';
import { createUiInput } from '../src/ui/input.js';
import { getPromptDevice, promptLabel, setGamepadCaptureHandler } from '../src/ui/bindings.js';
import { setPromptDeck } from '../src/ui/promptDeck.js';

function fixture({ cargoOpen = false, flight = false, simLane, connected = true } = {}) {
  const originals = new Map();
  const install = (name, value) => {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  };
  const element = {
    style: {}, dataset: {}, classList: { add() {}, remove() {}, contains: () => false },
    addEventListener() {}, removeEventListener() {}, querySelectorAll: () => [],
    querySelector: () => null, closest: () => null, contains: () => false,
  };
  const doc = Object.assign(new EventTarget(), {
    body: element, documentElement: element, activeElement: null,
    getElementById: () => element, querySelector: () => null,
  });
  const pad = {
    id: 'capture-boundary', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
  };
  install('document', doc);
  install('window', new EventTarget());
  const pads = [connected ? pad : null];
  install('navigator', { getGamepads: () => pads });
  const bus = createBus();
  let confirms = 0;
  bus.on('ui:confirm', () => { confirms++; });
  const state = {
    tick: 1, mode: 'paused', timeScale: 0, ui: { screenStack: ['settings'] },
    player: {}, entities: new Map(), settings: { controls: { gamepad: { enabled: true } } },
  };
  const gamepad = createGamepad({ state, bus }, { connectionEvents: false });
  const opened = [];
  const manager = {
    isOpen: () => state.ui.screenStack.length > 0,
    top: () => state.ui.screenStack.at(-1) ?? null,
    getActiveScreenDef: () => ({ id: 'settings' }),
    popScreen() {},
    pushScreen(id) { opened.push(id); state.ui.screenStack.push(id); },
    locked: () => false,
  };
  if (cargoOpen || flight) {
    state.mode = 'flight';
    state.timeScale = 1;
    state.ui = { cargoPanelOpen: cargoOpen, screenStack: [] };
    state.playerId = 1;
    state.entities.set(1, { alive: true });
  }
  const ui = createUiInput({ state, bus, gamepad, simLane }, manager);
  const tick = () => {
    state.tick++;
    ui.tick(1 / 60);
  };
  tick();
  return {
    gamepad, tick, doc, state, bus, opened, confirms: () => confirms,
    axis(index, value) { pad.axes[index] = value; },
    button(index, held) { pad.buttons[index] = { pressed: held, value: held ? 1 : 0 }; },
    keyboard() { doc.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Shift', code: 'ShiftLeft' })); },
    plug() { pads[0] = pad; },
    unplug() { pads[0] = null; },
    cleanup() {
      setGamepadCaptureHandler(null);
      ui.dispose();
      for (const [name, original] of originals) {
        if (original) Object.defineProperty(globalThis, name, original);
        else delete globalThis[name];
      }
    },
  };
}

test('worker flight relabels on the first pad gesture, never a neutral hot-plug', () => {
  const f = fixture({ flight: true, simLane: 'worker', connected: false });
  try {
    assert.equal(getPromptDevice(), 'kbm');
    assert.equal(promptLabel('dock'), '[ E ]');
    const lastActivity = f.gamepad.lastActiveSeq;
    f.plug();
    f.tick();
    assert.equal(f.gamepad.isConnected(), true);
    assert.equal(getPromptDevice(), 'kbm');
    assert.equal(f.gamepad.lastActiveSeq, lastActivity);
    assert.equal(f.gamepad.helmGestureEdge, false);

    f.button(7, true);
    f.tick();
    assert.equal(getPromptDevice(), 'gamepad');
    assert.equal(promptLabel('dock'), '[ ↑ ]');

    f.keyboard();
    f.tick();
    f.tick();
    assert.equal(getPromptDevice(), 'kbm');
    assert.equal(promptLabel('dock'), '[ E ]');
  } finally { f.cleanup(); }
});

test('focus loss drops the pad immediately and refocus needs a fresh button and stick', () => {
  const f = fixture({ flight: true, simLane: 'worker' });
  try {
    f.axis(0, 0.8);
    f.button(7, true);
    f.tick();
    assert.equal(f.gamepad.actions.fire.held, true);
    window.dispatchEvent(new Event('blur'));
    assert.equal(f.gamepad.actions.fire.held, false);
    assert.equal(f.gamepad.axes.leftX, 0);
    f.button(9, true);
    f.tick();
    window.dispatchEvent(new Event('focus'));
    f.tick();
    assert.equal(f.gamepad.actions.fire.held, false);
    assert.equal(f.gamepad.axes.leftX, 0);
    assert.deepEqual(f.opened, []);
    f.axis(0, 0);
    f.button(7, false);
    f.button(9, false);
    f.tick();
    f.axis(0, 0.8);
    f.button(7, true);
    f.tick();
    assert.equal(f.gamepad.actions.fire.pressed, true);
    assert.ok(f.gamepad.axes.leftX > 0.5);
  } finally { f.cleanup(); }
});

test('Start is sampled under the loading veil without pausing the hidden flight', () => {
  const f = fixture({ flight: true, simLane: 'worker' });
  f.state.render = {};
  const classes = new Set(['hidden']);
  const overlay = {
    style: {}, dataset: {}, setAttribute() {},
    classList: { add: id => classes.add(id), remove: id => classes.delete(id), contains: id => classes.has(id) },
  };
  const presenter = createLoadingPresenter({
    document: { getElementById: () => overlay }, bus: f.bus, state: f.state,
  });
  try {
    f.bus.emit('game:load', { slot: 'latest' });
    f.button(9, true);
    f.tick();
    assert.equal(f.gamepad.actions.pause.pressed, true);
    assert.deepEqual(f.opened, []);
    presenter.hide({ completed: false });
    f.tick();
    assert.deepEqual(f.opened, [], 'the held press cannot leak through reveal');
    f.button(9, false);
    f.tick();
    f.button(9, true);
    f.tick();
    assert.deepEqual(f.opened, ['pause'], 'a fresh press reaches the uncovered flight');
  } finally { presenter.destroy(); f.cleanup(); }
});

test('worker flight pauses once when a controller is unplugged under thrust and fire', () => {
  const f = fixture({ flight: true, simLane: 'worker' });
  let broadcasts = 0;
  f.bus.on('gamepad:disconnected', () => { broadcasts++; });
  try {
    f.axis(0, 0.8);
    f.button(7, true);
    f.tick();
    assert.ok(f.gamepad.axes.leftX > 0.5);
    assert.equal(f.gamepad.actions.fire.held, true);
    f.unplug();
    f.tick();
    assert.equal(f.gamepad.axes.leftX, 0);
    assert.equal(f.gamepad.actions.fire.held, false);
    assert.equal(broadcasts, 0);
    assert.deepEqual(f.opened, ['pause']);
    f.state.ui.screenStack.length = 0;
    f.tick();
    assert.deepEqual(f.opened, ['pause'], 'remaining disconnected does not pause again');
  } finally { f.cleanup(); }
});

test('worker pad loss leaves explicit disable and existing flight holds alone', () => {
  for (const reason of ['initially absent', 'disabled', 'modal', 'flight veil', 'sector admission', 'context recovery']) {
    const f = fixture({ flight: true, simLane: 'worker', connected: reason !== 'initially absent' });
    try {
      if (reason === 'disabled') f.state.settings.controls.gamepad.enabled = false;
      if (reason === 'modal') f.state.ui.screenStack.push('settings');
      if (reason === 'flight veil') f.state.render = stageLoadSession({ 'veil.holdsSim': true });
      if (reason === 'sector admission') f.state.render = stageLoadSession({ 'holds.sectorShellAdmission': true });
      if (reason === 'context recovery') f.state.render = { contextRecovery: { pending: true } };
      if (reason !== 'disabled') f.unplug();
      f.tick();
      assert.deepEqual(f.opened, [], reason);
      f.state.ui.screenStack.length = 0;
      f.state.render = {};
      f.tick();
      assert.deepEqual(f.opened, [], `${reason} leaves no delayed pause`);
    } finally { f.cleanup(); }
  }
});

test('the first sampled button during a rebind waits for release', () => {
  const f = fixture();
  try {
    const captured = [];
    setGamepadCaptureHandler((name) => captured.push(name));
    f.button(0, true);
    f.tick();
    assert.deepEqual(captured, [], 'capture applies before sampling the first held button');
    assert.equal(f.confirms(), 0);
    f.button(0, false);
    f.tick();
    assert.deepEqual(captured, ['accept']);
  } finally { f.cleanup(); }
});

test('Cargo owns Pad Back and Pad Accept has to focus the timed decision deliberately', () => {
  const f = fixture({ cargoOpen: true, simLane: 'worker' });
  try {
    const seen = [];
    const button = (name, x, y = 20) => ({
      tagName: 'BUTTON', closest: () => null, getAttribute: () => null,
      getBoundingClientRect: () => ({ left: x, right: x + 80, top: y, bottom: y + 40, width: 80, height: 40 }),
      focus() { f.doc.activeElement = this; },
      click() { seen.push(name); },
    });
    const holdButton = button('Cargo row', 20);
    const choice = button('Rell of the Moisture Column', 200, 120);
    const root = child => ({ contains: node => node === child, querySelectorAll: () => [child] });
    const cargo = root(holdButton);
    const deck = root(choice);
    // CARGO-BAG-UI: the open bag (#hud .sf-bag.is-open) is the cargo surface the pad drives.
    f.doc.querySelector = selector => String(selector).includes('#hud .sf-bag.is-open') ? cargo : null;
    setPromptDeck({ el: deck, size: 1, gamepadCapture() { throw new Error('automatic deck acceptance stole Cargo'); } });
    f.bus.on('ui:closeCargo', () => { seen.push('Close cargo hold'); f.state.ui.cargoPanelOpen = false; });

    holdButton.focus();
    f.button(0, true); f.tick();
    f.button(0, false); f.tick();
    assert.deepEqual(seen, ['Cargo row']);
    // G18-02: dRight is the cargo toggle now — the bag swallows it; dDown walks focus into the deck.
    f.button(13, true); f.tick();
    f.button(13, false); f.tick();
    assert.equal(f.doc.activeElement, choice);
    f.button(0, true); f.tick();
    f.button(0, false); f.tick();
    assert.deepEqual(seen, ['Cargo row', 'Rell of the Moisture Column']);
    f.button(1, true); f.tick();
    assert.deepEqual(seen, ['Cargo row', 'Rell of the Moisture Column', 'Close cargo hold']);
    assert.equal(f.state.ui.cargoPanelOpen, false);
  } finally { setPromptDeck(null); f.cleanup(); }
});

test('a modifier pressed on the first capture frame still forms a complete chord', () => {
  const f = fixture();
  try {
    const captured = [];
    setGamepadCaptureHandler((name) => captured.push(name));
    f.button(4, true); // LB
    f.tick();
    f.button(12, true); // D-pad up
    f.tick();
    assert.deepEqual(captured, ['l1+dUp'], 'the modifier must not commit as a lone button first');
  } finally { f.cleanup(); }
});

test('the first press after capture cancellation reaches the menu normally', () => {
  const f = fixture();
  try {
    setGamepadCaptureHandler(() => {});
    f.tick();
    setGamepadCaptureHandler(null);
    f.button(0, true);
    f.tick();
    assert.equal(f.confirms(), 1, 'capture has ended before the next button is polled');
    assert.equal(f.gamepad.captureMode, false);
  } finally { f.cleanup(); }
});
