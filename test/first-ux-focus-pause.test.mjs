// FIRST-UX-1 (doc 25 F3 / doc 24 F2.5): focus loss pauses the game in both modes and no
// key, mouse button or pad control survives the blur as a held flight command.
//
// Scope: the REAL presentation lifecycle (src/core/loop.js, the owner of window
// blur / native shell occlusion), the REAL input owner (src/systems/input.js, which owns the
// held-control release), the REAL screen manager aggregate pause, and the REAL gamepad sampler.
// Each case asserts the committed contract consumers read (state.timeScale + state.input.*),
// not only private mirrors.
import test from 'node:test';
import assert from 'node:assert/strict';

import { LOOP_FIXED_DT, startLoop } from '../src/core/loop.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { createScreenManager } from '../src/ui/screenManager.js';
import { input } from '../src/systems/input.js';

class FakeEventTarget {
  constructor() { this.listeners = new Map(); }
  addEventListener(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(listener);
  }
  removeEventListener(type, listener) { this.listeners.get(type)?.delete(listener); }
  dispatch(type, event = {}) {
    const payload = event;
    payload.type = type;
    if (typeof payload.preventDefault !== 'function') payload.preventDefault = () => { payload.defaultPrevented = true; };
    for (const listener of [...(this.listeners.get(type) || [])]) listener(payload);
    return payload;
  }
}

class FakeClassList {
  constructor() { this.values = new Set(); }
  add(...values) { values.forEach((value) => this.values.add(value)); }
  remove(...values) { values.forEach((value) => this.values.delete(value)); }
  contains(value) { return this.values.has(value); }
  toggle(value, force) {
    const want = force === undefined ? !this.values.has(value) : force === true;
    if (want) this.values.add(value); else this.values.delete(value);
    return want;
  }
}

class FakeElement extends FakeEventTarget {
  constructor(tagName = 'div') {
    super();
    this.tagName = String(tagName).toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.style = {};
    this.dataset = {};
    this.classList = new FakeClassList();
    this.attributes = new Map();
    this.hidden = false;
    this.disabled = false;
    this.isConnected = true;
    this.inert = false;
    this.id = '';
    this.textContent = '';
    this.innerHTML = '';
  }
  appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
  append(...nodes) { for (const node of nodes) this.appendChild(node); }
  prepend(child) { child.parentNode = this; this.children.unshift(child); return child; }
  removeChild(child) { this.children = this.children.filter((node) => node !== child); child.parentNode = null; return child; }
  remove() { this.parentNode?.removeChild(this); }
  querySelectorAll() { return []; }
  querySelector() { return null; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  removeAttribute(name) { this.attributes.delete(name); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  hasAttribute(name) { return this.attributes.has(name); }
  contains(candidate) {
    for (let node = candidate; node; node = node.parentNode) if (node === this) return true;
    return false;
  }
  focus() { globalThis.document.activeElement = this; }
  blur() { if (globalThis.document.activeElement === this) globalThis.document.activeElement = globalThis.document.body; }
}

function installDom() {
  const previous = new Map();
  const install = (name, value) => {
    previous.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  };
  const windowTarget = new FakeEventTarget();
  windowTarget.innerWidth = 1280;
  windowTarget.innerHeight = 800;
  const canvas = new FakeEventTarget();
  const documentTarget = new FakeEventTarget();
  const body = new FakeElement('body');
  const screens = new FakeElement('div');
  screens.id = 'screens';
  body.appendChild(screens);
  documentTarget.body = body;
  documentTarget.createElement = (tagName) => new FakeElement(tagName);
  documentTarget.getElementById = (id) => (id === 'gl-canvas' ? canvas : id === 'screens' ? screens : null);
  documentTarget.activeElement = body;
  documentTarget.pointerLockElement = null;
  install('window', windowTarget);
  install('document', documentTarget);
  install('innerWidth', 1280);
  install('innerHeight', 800);
  return {
    windowTarget, canvas, documentTarget, body, screens,
    restore() {
      for (const [name, descriptor] of previous) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else delete globalThis[name];
      }
    },
  };
}

function button(down) { return { pressed: !!down, value: down ? 1 : 0 }; }

function fakePad(held = [], axes = [0, 0, 0, 0]) {
  const buttons = [];
  for (let i = 0; i < 17; i++) buttons.push(button(held.includes(i)));
  return { connected: true, id: 'testpad', axes, buttons };
}

function installNavigator(pads) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    value: { getGamepads: () => pads }, configurable: true, writable: true,
  });
  return () => {
    if (previous) Object.defineProperty(globalThis, 'navigator', previous);
    else delete globalThis.navigator;
  };
}

function createRaf() {
  let nextId = 1;
  const pending = new Map();
  return {
    requestFrame(callback) { const id = nextId++; pending.set(id, callback); return id; },
    cancelFrame(id) { pending.delete(id); },
    flushOne(now) {
      const entry = pending.entries().next().value;
      assert.ok(entry, 'expected one presentation callback');
      pending.delete(entry[0]);
      entry[1](now);
    },
    count: () => pending.size,
  };
}

function createFocusTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, listener) { listeners.set(type, listener); },
    removeEventListener(type, listener) { if (listeners.get(type) === listener) listeners.delete(type); },
    emit(type) {
      const listener = listeners.get(type);
      assert.ok(listener, `expected a ${type} listener`);
      listener({ type });
    },
  };
}

/**
 * One live-ish session: real GameState + real input owner + real screen manager + the real
 * presentation runner. Only the simulation advance and rendering are stubbed (nothing here
 * depends on a sim step; the input owner is stepped by hand).
 */
function makeSession({ swarm = false } = {}) {
  const dom = installDom();
  const state = createGameState(4242);
  state.mode = 'flight';
  state.timeScale = 1;
  state.accumulator = 0;
  state.ui.screenStack = [];
  state.world = { currentSectorId: 'sector_helios_prime' };
  state.playerId = 1;
  state.entities.set(1, {
    id: 1, type: 'ship', alive: true, team: 0, radius: 14,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
    data: { defId: 'ship_kestrel' },
  });
  if (swarm) state.run = { kind: 'survival', phase: 'active', wave: 3, level: 2 };
  state.settings.controls.gamepad.enabled = true;
  state.settings.controls.gamepad.scheme = 'drive';
  const bus = createBus();
  const effects = createTimeEffects(state);
  const host = Object.create(input);
  host.init({ state, bus, helpers: { raycastToPlane: () => ({ x: 0, z: 0 }) } });
  const manager = createScreenManager({ state, bus, timeEffects: effects });
  manager.register({ id: 'pause' });
  manager.register({ id: 'settings' });

  const raf = createRaf();
  let now = 1000;
  const focusTarget = createFocusTarget();
  let shellListener = null;
  const visibilityTarget = {
    visibilityState: 'visible',
    addEventListener() {},
    removeEventListener() {},
  };
  const lifecycles = [];
  const controller = startLoop(state, {
    get(name) { return name === 'input' ? host : null; },
    renderUpdate() {},
  }, {
    simulationRunner: {
      clockOwner: 'worker-local',
      fixedDt: LOOP_FIXED_DT,
      maxSteps: 4,
      advance() { return { steps: 0, shedBacklog: false, shedSteps: 0, accumulator: 0 }; },
      prepareWithoutAdvance() { return { steps: 0, shedBacklog: false, shedSteps: 0, accumulator: 0 }; },
      consumeLatestCompletedTick() { return 0; },
      interpolationAlpha() { return 0; },
      setLifecycleGeneration() {},
      setClockActive() {},
      close() { return true; },
      getDiagnostics() { return {}; },
    },
    requestFrame: raf.requestFrame,
    cancelFrame: raf.cancelFrame,
    nowMs: () => now,
    visibilityTarget,
    focusTarget,
    inputResumeTarget: null,
    lifecyclePort: {
      subscribe(listener) { shellListener = listener; return () => { shellListener = null; }; },
    },
  });

  const key = (type, code) => dom.windowTarget.dispatch(type, { code, target: null });
  const mouse = (type, b = 0) => dom.canvas.dispatch(type, {
    button: b, target: type === 'mousedown' ? dom.canvas : null, clientX: 640, clientY: 400,
  });
  const step = (n = 1) => {
    for (let i = 0; i < n; i += 1) { state.tick += 1; host.update(1 / 60, state); }
  };
  const blur = () => {
    dom.windowTarget.dispatch('blur');
    focusTarget.emit('blur');
    now += 17;
    if (raf.count()) raf.flushOne(now);
  };
  const focus = () => {
    dom.windowTarget.dispatch('focus');
    focusTarget.emit('focus');
    now += 17;
    if (raf.count()) raf.flushOne(now);
  };
  const shell = (command) => shellListener(command);

  return {
    dom, state, bus, effects, host, manager, controller, raf,
    key, mouse, step, blur, focus, shell,
    close() {
      try { controller.stop(); } catch (_) { /* teardown */ }
      try { host.destroy(); } catch (_) { /* teardown */ }
      try { manager.destroy(); } catch (_) { /* teardown */ }
      dom.restore();
    },
  };
}

function assertNoHeldFlightCommand(state, label) {
  const inp = state.input;
  assert.equal(inp.moveX ?? 0, 0, `${label}: no lateral thrust`);
  assert.equal(inp.moveZ ?? 0, 0, `${label}: no forward thrust`);  assert.equal(inp.turnIntent ?? 0, 0, `${label}: no turn`);
  assert.equal(inp.fire, false, `${label}: no held gun`);
  assert.equal(inp.boost, false, `${label}: no held boost`);
  assert.equal(inp.brake, false, `${label}: no held brake`);
  assert.ok(!inp.pointerScreen || inp.pointerScreen.active !== true, `${label}: no live pointer`);
  assert.equal(inp.aimIntentActive === true, false, `${label}: no live aim intent`);
}

test('FIRST-UX-1 a window blur pauses Adventure and releases every held control', () => {
  const s = makeSession();
  try {
    s.key('keydown', 'KeyW');
    s.key('keydown', 'KeyD');
    s.key('keydown', 'ShiftLeft');
    s.mouse('mousedown', 0);
    s.step();
    assert.notEqual(s.state.input.moveZ, 0, 'setup: held W thrusts');
    assert.equal(s.state.input.boost, true, 'setup: held Shift boosts');
    assert.equal(s.state.input.fire, true, 'setup: held LMB fires');
    assert.notEqual(s.state.input.turnIntent, 0, 'setup: held D yaws under thrust in the default scheme');

    s.blur();
    assert.equal(s.state.timeScale, 0, 'losing focus pauses the world by default');
    s.step();
    assertNoHeldFlightCommand(s.state, 'after blur');
    assert.equal(s.host._keys.KeyW, false, 'the raw key map no longer remembers W');
    assert.equal(s.host._m0, false, 'the raw mouse level no longer remembers LMB');

    // The world stays held while focus is away, even if an event arrives.
    s.step(4);
    assert.equal(s.state.timeScale, 0, 'the focus hold owns the clock until focus returns');
    assertNoHeldFlightCommand(s.state, 'still blurred');

    s.focus();
    assert.equal(s.state.timeScale, 1, 'focus return releases only the focus hold');
    s.step();
    assertNoHeldFlightCommand(s.state, 'after focus return');

    // Ruling 2026-11-21: a key still physically held works again without a re-press.
    s.key('keydown', 'KeyW');
    s.step();
    assert.notEqual(s.state.input.moveZ, 0, 'a fresh press flies again');
  } finally { s.close(); }
});

test('FIRST-UX-1 a Swarm run pauses on focus loss and comes back neutral', () => {
  const s = makeSession({ swarm: true });
  try {
    s.key('keydown', 'KeyW');
    s.mouse('mousedown', 0);
    s.step();
    assert.notEqual(s.state.input.moveZ, 0, 'setup: the Swarm hull answers W');
    assert.equal(s.state.input.fire, true, 'setup: the Swarm hull fires');

    s.blur();
    s.step();
    assert.equal(s.state.timeScale, 0, 'a Swarm run pauses on Alt-Tab too');
    assertNoHeldFlightCommand(s.state, 'swarm blur');

    s.focus();
    s.step();
    assert.equal(s.state.timeScale, 1, 'the Swarm run resumes with focus');
    assertNoHeldFlightCommand(s.state, 'swarm resume');
  } finally { s.close(); }
});

test('FIRST-UX-1 the pause menu path keeps the focus hold and never resumes a ghost command', () => {
  const s = makeSession();
  try {
    s.key('keydown', 'KeyW');
    s.mouse('mousedown', 0);
    s.step();
    assert.notEqual(s.state.input.moveZ, 0, 'setup: flying under thrust');

    // Escape opens the pause screen; the screen aggregate freezes the world.
    s.manager.pushScreen('pause');
    assert.equal(s.state.input.moveZ, 0, 'the pause edge clears the committed thrust at once');
    assert.equal(s.state.input.fire, false, 'the pause edge clears the committed gun at once');
    s.step();
    assert.equal(s.state.timeScale, 0, 'the pause menu freezes the world');
    assertNoHeldFlightCommand(s.state, 'pause menu open');

    // Alt-Tab under the open pause menu: an independent focus hold.
    s.blur();
    assert.equal(s.state.timeScale, 0, 'the focus hold layers under the pause screen');
    // The controls physically leave the window while it is away.
    s.key('keyup', 'KeyW');
    s.key('keyup', 'KeyD');
    s.key('keyup', 'ShiftLeft');
    s.mouse('mouseup', 0);

    s.focus();
    assert.equal(s.state.timeScale, 0, 'focus return cannot release the menu hold');
    // Resume through the normal screen close.
    s.manager.popScreen();
    s.step();
    assert.equal(s.state.timeScale, 1, 'closing the pause menu releases its hold');
    assertNoHeldFlightCommand(s.state, 'pause menu closed after focus lost');

    // A fresh press is the only way to fly again.
    s.key('keydown', 'KeyW');
    s.step();
    assert.notEqual(s.state.input.moveZ, 0, 'a fresh press after the menu flies');
  } finally { s.close(); }
});

test('FIRST-UX-1 controller holds do not survive focus loss and need a neutral sample', () => {
  const pads = [fakePad([10, 7], [0, -1, 0.5, -0.25])]; // left stick click + RT + both sticks out
  const restore = installNavigator(pads);
  const s = makeSession();
  try {
    s.step();
    assert.equal(s.state.input.fire, true, 'setup: held RT fires');
    assert.equal(s.state.input.boost, true, 'setup: the left stick click boosts');
    assert.notEqual(s.state.input.moveZ, 0, 'setup: the left stick drives');

    s.blur();
    s.step();
    assert.equal(s.state.timeScale, 0, 'focus loss pauses the controller session');
    assert.equal(s.state.input.fire, false, 'the trigger does not stay held through the blur');
    assert.equal(s.state.input.boost, false, 'the boost does not stay held through the blur');
    assert.equal(s.state.input.moveZ, 0, 'the stick does not stay held through the blur');
    assert.equal(s.host.gamepad.actions.fire.held, true, 'the raw pad stays truthful');
    assert.equal(s.host._gamepadLifecycleActionAllowed('fire'), false, 'fire waits for a neutral sample');

    // The pad is still physically held on resume: it must stay quarantined, not become flight.
    s.focus();
    s.step();
    assert.equal(s.state.timeScale, 1, 'focus returns');
    assert.equal(s.state.input.fire, false, 'a still-held trigger is not a new fire command');
    assert.equal(s.state.input.moveZ, 0, 'a still-held stick is not a new drive command');

    // Releasing and pressing again is the deliberate way back.
    pads[0] = fakePad([], [0, 0, 0, 0]);
    s.step();
    pads[0] = fakePad([10, 7], [0, -1, 0.5, -0.25]);
    s.step();
    assert.equal(s.state.input.fire, true, 'a released then pressed trigger fires again');
    assert.notEqual(s.state.input.moveZ, 0, 'a released then pushed stick drives again');
  } finally { s.close(); restore(); }
});

test('FIRST-UX-1 a native Electron occluded edge pauses and releases without a DOM blur', () => {
  const s = makeSession();
  try {
    s.key('keydown', 'KeyW');
    s.mouse('mousedown', 0);
    s.step();
    assert.notEqual(s.state.input.moveZ, 0, 'setup: flying under thrust');

    // Electron sends the shell edge; neither window blur nor document focus fires.
    s.shell({ state: 'foreground-occluded', sequence: 1, reason: 'blur' });
    s.step();
    assert.equal(s.state.timeScale, 0, 'the native occluded edge pauses the world');
    assertNoHeldFlightCommand(s.state, 'native occluded');

    s.shell({ state: 'foreground-visible', sequence: 2, reason: 'focus' });
    s.step();
    assert.equal(s.state.timeScale, 1, 'the native focus edge resumes the world');
    assertNoHeldFlightCommand(s.state, 'native focus');
  } finally { s.close(); }
});
