// FND:TIME-24 — global key listeners on the input router (flight overlays, HUD, tools).
// Drives the real modules and the real flight input host through the one capture listener.
import test from 'node:test';
import assert from 'node:assert/strict';

import { installDom } from './helpers/mini-dom.mjs';
import { registerScreenHandler } from '../src/core/inputCapture.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { input } from '../src/systems/input.js';
import { createPromptDeck } from '../src/ui/promptDeck.js';
import { createWingmanRadial } from '../src/ui/wingmanRadial.js';
import { createContactHailPrompt } from '../src/ui/contactHailPrompt.js';
import { createContextWheel } from '../src/ui/contextWheel.js';

function attachEventTable(target) {
  const listeners = new Map();
  target._listeners = listeners;
  target.addEventListener = (type, fn, options) => {
    const capture = options === true || options?.capture === true;
    const list = listeners.get(type) || [];
    list.push({ fn, capture });
    listeners.set(type, list);
  };
  target.removeEventListener = (type, fn, options) => {
    const capture = options === true || options?.capture === true;
    const list = listeners.get(type) || [];
    listeners.set(type, list.filter((entry) => entry.fn !== fn || entry.capture !== capture));
  };
  return listeners;
}

function fireKey(doc, win, type, init = {}) {
  const target = init.target || doc.body;
  const event = {
    type,
    target,
    code: init.code || '',
    key: init.key || '',
    repeat: init.repeat === true,
    ctrlKey: init.ctrlKey === true,
    altKey: init.altKey === true,
    metaKey: init.metaKey === true,
    shiftKey: init.shiftKey === true,
    defaultPrevented: false,
    cancelBubble: false,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this.cancelBubble = true; },
    stopImmediatePropagation() { this.cancelBubble = true; this.immediate = true; },
  };
  const entries = (targetNode, eventType) => targetNode._listeners?.get(eventType) || [];
  if (type === 'keydown') {
    for (const entry of entries(doc, type)) if (entry.capture) entry.fn(event);
    if (!event.cancelBubble && target !== doc && target.listeners?.[type]) {
      for (const fn of [...target.listeners[type]]) fn(event);
    }
    if (!event.cancelBubble) for (const entry of entries(doc, type)) if (!entry.capture) entry.fn(event);
    if (!event.cancelBubble) for (const entry of entries(win, type)) entry.fn(event);
  } else {
    for (const entry of entries(win, type)) if (entry.capture) entry.fn(event);
    for (const entry of entries(win, type)) if (!entry.capture) entry.fn(event);
  }
  return event;
}

function setup(t) {
  const dom = installDom();
  const doc = dom.document;
  const previousWindow = globalThis.window;
  const win = {
    document: doc,
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    requestAnimationFrame: () => 1,
  };
  attachEventTable(doc);
  attachEventTable(win);
  doc.defaultView = win;
  globalThis.window = win;
  for (const id of ['ui-root', 'hud']) {
    const host = doc.createElement('div');
    host.id = id;
    doc.body.appendChild(host);
  }
  const state = createGameState(823);
  state.mode = 'flight';
  state.simTime = 10;
  state.ui.screenStack = [];
  state.playerId = 1;
  state.entities.set(1, {
    id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, data: {}, team: 0,
  });
  state.settings.controls.bindings = {};
  const bus = createBus();
  const host = Object.create(input);
  host.init({ state, bus, helpers: { raycastToPlane: () => ({ x: 0, z: 0 }) } });
  const tick = () => { state.tick++; host.update(1 / 60, state); };
  const cleanups = [() => host.destroy()];
  t.after(() => {
    for (const cleanup of cleanups.splice(0).reverse()) {
      try { cleanup(); } catch (_) { /* keep teardown moving */ }
    }
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    dom.restore();
  });
  return { doc, win, state, bus, host, tick, key: (type, init) => fireKey(doc, win, type, init), onCleanup: (fn) => cleanups.push(fn) };
}

function pressKey(f, code, init = {}) {
  const key = init.key ?? (code.startsWith('Key') ? code.slice(3).toLowerCase() : code.startsWith('Digit') ? code.slice(5) : code);
  const down = f.key('keydown', { code, key, ...init });
  f.key('keyup', { code, key, ...init });
  return down;
}

test('a raised decision consumes its digit, keeps live flight steering and pad navigation, and returns the verb on close', (t) => {
  const f = setup(t);
  const deck = createPromptDeck({ state: f.state, bus: f.bus });
  f.onCleanup(() => deck.destroy());
  // A player rebind puts a flight verb on the same key the deck answers with.
  f.state.settings.controls.bindings = { pull: ['Digit6'], forward: ['KeyW'] };
  const chosen = [];

  pressKey(f, 'Digit6');
  f.tick();
  assert.equal(f.state.input.actions.deployWell, true, 'baseline: Digit6 reaches the rebound flight verb');
  f.tick();

  deck.offerDecision({
    id: 'router:decision', sender: 'ROUTER', headline: 'Pick one',
    ttlAt: 100,
    choices: [{ id: 'alpha', label: 'Alpha' }, { id: 'beta', label: 'Beta' }],
    onChoose: (choiceId, source) => chosen.push([choiceId, source]),
  });
  assert.equal(deck.el.hidden, false, 'the decision overlay is up');

  // Keyboard auto-repeat must not answer or leak the press to flight.
  const repeated = pressKey(f, 'Digit6', { repeat: true });
  assert.equal(repeated.defaultPrevented, true, 'the repeat is consumed by the deck');
  assert.deepEqual(chosen, [], 'repeat does not choose');
  f.tick();
  assert.equal(f.state.input.actions.deployWell, false, 'repeat does not reach the flight verb');

  // A fresh press answers the card and still never reaches flight.
  const answered = pressKey(f, 'Digit6');
  assert.equal(answered.defaultPrevented, true);
  assert.deepEqual(chosen, [['alpha', 'keyboard']]);
  f.tick();
  assert.equal(f.state.input.actions.deployWell, false, 'the answered digit never fires the flight verb underneath');

  // Pad navigation and a non-deck flight key both stay live beside the raised decision.
  const padChosen = [];
  deck.offerDecision({
    id: 'router:pad', sender: 'ROUTER', headline: 'Pad pick', ttlAt: 100,
    choices: [{ id: 'padA', label: 'A' }, { id: 'padB', label: 'B' }],
    onChoose: (choiceId, source) => padChosen.push([choiceId, source]),
  });
  deck.raise('router:pad');
  f.state.settings.controls.bindings.forward = ['KeyW'];
  f.key('keydown', { code: 'KeyW', key: 'w' });
  f.tick();
  assert.equal(f.state.input.moveZ, 1, 'a non-deck flight key still steers while the decision is up');
  f.key('keyup', { code: 'KeyW', key: 'w' });
  assert.equal(deck.gamepadNav('down'), true, 'pad navigation still walks the live choices');
  assert.equal(deck.gamepadCapture({ accept: { pressed: true } }), true);
  assert.deepEqual(padChosen, [['padB', 'gamepad']], 'the pad accepts the highlighted choice');

  deck.clearAll();
  pressKey(f, 'Digit6');
  f.tick();
  assert.equal(f.state.input.actions.deployWell, true, 'closing the deck returns Digit6 to the flight verb');
});

test('the wingman radial consumes its order key without firing flight and gives it back on close', (t) => {
  const f = setup(t);
  f.state.settings.controls.bindings = { pull: ['Digit7'] };
  f.state.automation = { fleet: [{ id: 'wing-a', name: 'Wing A' }] };
  f.state.player.targetId = null;
  const orders = [];
  f.bus.on('ui:wingOrder', (payload) => orders.push(payload));
  const radial = createWingmanRadial({ state: f.state, bus: f.bus });
  f.onCleanup(() => radial.close());

  f.bus.emit('ui:wingmanRadial');
  assert.equal(radial.isOpen, true, 'the radial opens through its ordinary bus key');
  pressKey(f, 'Digit7');
  assert.equal(orders.length, 1, 'Digit7 issues the Screen order');
  assert.equal(orders[0].order, 'screen');
  assert.equal(radial.isOpen, false, 'issuing the order closes the radial');
  f.tick();
  assert.equal(f.state.input.actions.deployWell, false, 'the order digit never fires the rebound flight verb');

  f.bus.emit('ui:wingmanRadial');
  assert.equal(radial.isOpen, true);
  const escaped = pressKey(f, 'Escape');
  assert.equal(escaped.defaultPrevented, true);
  assert.equal(radial.isOpen, false, 'Escape closes the radial');
  pressKey(f, 'Digit7');
  f.tick();
  assert.equal(orders.length, 1, 'with the radial closed the order key does not issue again');
  assert.equal(f.state.input.actions.deployWell, true, 'after close the same key reaches flight again');
});

test('the hail prompt consumes its answer digit and Escape, then returns them after it hides', (t) => {
  const f = setup(t);
  f.state.settings.controls.bindings = { pull: ['Digit6'], boost: ['Escape'] };
  f.state.player.targetId = 2;
  f.state.entities.set(2, {
    id: 2, type: 'ship', alive: true, team: 2, pos: { x: 120, z: 0 }, data: { trafficRole: 'patrol' },
  });
  const prompt = createContactHailPrompt({ state: f.state, bus: f.bus });
  f.onCleanup(() => prompt.destroy());
  const choices = [];
  f.bus.on('contactHail:choice', (payload) => choices.push(payload));

  f.bus.emit('contactHail:availability', { enabled: true, targetId: 2, kind: 'patrol', label: 'HAIL' });
  f.bus.emit('contactHail:offer', {
    targetId: 2, requestId: 'hail-1', kind: 'patrol', expiresAt: f.state.simTime + 30,
    lines: ['Hello there'], actions: [
      { id: 'identify', label: 'IDENTIFY' }, { id: 'status', label: 'STATUS' }, { id: 'route', label: 'ROUTE' },
    ],
  });
  pressKey(f, 'Digit6');
  assert.equal(choices.length, 1, 'Digit6 chooses the first hail answer');
  assert.equal(choices[0].choice, 'identify');
  f.tick();
  assert.equal(f.state.input.actions.deployWell, false, 'the answer digit never fires the rebound flight verb');

  const escape = pressKey(f, 'Escape');
  assert.equal(escape.defaultPrevented, true);
  f.tick();
  assert.equal(f.state.input.boost, false, 'Escape owned by the open hail panel does not fly');
  f.key('keydown', { code: 'Escape', key: 'Escape' });
  f.tick();
  assert.equal(f.state.input.boost, true, 'after the panel hides, Escape reaches the rebound flight verb');
  f.key('keyup', { code: 'Escape', key: 'Escape' });
  f.tick();
  assert.equal(f.state.input.boost, false);
  pressKey(f, 'Digit6');
  f.tick();
  assert.equal(f.state.input.actions.deployWell, true, 'and the answer digit reaches flight too');
});

test('only a deliberate wheel release chooses a slice, including after focus returns', t => {
  const f = setup(t);
  f.tick();
  const wheel = createContextWheel({ state: f.state, bus: f.bus,
    gamepad: { isConnected: () => true, axes: { rightX: 1 } } });
  f.onCleanup(() => wheel.destroy());
  const decisions = [];
  f.bus.on('audio:cue', e => { if (['ui_confirm', 'ui_deny'].includes(e.id)) decisions.push(e.id); });
  const tick = held => { f.state.input.actions.contextWheel = held; wheel.tick(); };
  for (const cancel of [() => f.key('blur', {}), () => pressKey(f, 'Escape'),
    () => f.bus.emit('ui:screenTop', { id: 'pause' })]) {
    tick(true);
    assert.equal(wheel.isOpen, true);
    cancel();
    tick(true);
    assert.equal(wheel.isOpen, false, 'a late held sample cannot reopen the wheel');
    tick(false);
    assert.deepEqual(decisions, []);
  }
  tick(true);
  tick(false);
  assert.equal(decisions.length, 1, 'a fresh hold still makes one choice');
});

test('the context wheel owns Escape while click-opened and returns it on close', (t) => {
  const f = setup(t);
  f.state.settings.controls.bindings = { boost: ['Escape'] };
  const wheel = createContextWheel({ state: f.state, bus: f.bus });
  f.onCleanup(() => wheel.destroy());
  f.bus.emit('ui:contextWheelToggle');
  assert.equal(wheel.isOpen, true);
  const escape = pressKey(f, 'Escape');
  assert.equal(escape.defaultPrevented, true, 'Escape closes the click-opened wheel and is consumed');
  assert.equal(wheel.isOpen, false);
  f.tick();
  assert.equal(f.state.input.boost, false, 'the closing Escape never fires the rebound flight verb');
  f.key('keydown', { code: 'Escape', key: 'Escape' });
  f.tick();
  assert.equal(f.state.input.boost, true, 'with the wheel closed, Escape reaches flight again');
  f.key('keyup', { code: 'Escape', key: 'Escape' });
  f.tick();
  assert.equal(f.state.input.boost, false);
});

test('typing in a focused edit stays with the control and does not fire a rebound flight verb', (t) => {
  const f = setup(t);
  f.state.settings.controls.bindings = { pull: ['Digit6'], forward: ['KeyW'] };
  const deck = createPromptDeck({ state: f.state, bus: f.bus });
  f.onCleanup(() => deck.destroy());
  const answers = [];
  deck.offerDecision({
    id: 'router:typing', sender: 'ROUTER', headline: 'Pick one', ttlAt: 100,
    choices: [{ id: 'answer', label: 'Answer' }],
    onChoose: id => answers.push(id),
  });
  const inputEl = { tagName: 'INPUT', isContentEditable: false, listeners: {} };
  let localEdits = 0;
  inputEl.listeners.keydown = [() => { localEdits += 1; }];
  f.key('keydown', { code: 'Digit6', key: '6', target: inputEl });
  f.key('keydown', { code: 'KeyW', key: 'w', target: inputEl });
  f.key('keyup', { code: 'Digit6', key: '6', target: inputEl });
  f.key('keyup', { code: 'KeyW', key: 'w', target: inputEl });
  f.tick();
  assert.deepEqual(answers, [], 'typing a digit cannot answer a raised card');
  assert.equal(localEdits, 2, 'the focused input still receives its own key events');
  assert.equal(f.state.input.actions.deployWell, false);
  assert.equal(f.state.input.moveZ, 0, 'typing in the field never thrusts the ship');
  const seen = [];
  const closePause = registerScreenHandler({
    getScreenId: () => 'pause',
    onKeyDown(e) { seen.push(e.code); return true; },
  });
  pressKey(f, 'Digit6');
  assert.deepEqual(seen, ['Digit6']);
  assert.deepEqual(answers, [], 'a flight shortcut cannot answer behind a paused screen');
  closePause();
  pressKey(f, 'Digit6');
  assert.deepEqual(answers, ['answer']);
  deck.clearAll();
  pressKey(f, 'Digit6');
  f.tick();
  assert.equal(f.state.input.actions.deployWell, true, 'the same key outside the field still reaches flight');
});
