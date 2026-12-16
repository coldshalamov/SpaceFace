import test from 'node:test';
import assert from 'node:assert/strict';
import { autoTargetAssist } from '../src/systems/autoTargetAssist.js';
import { input, applyFlightKeyEvent } from '../src/systems/input.js';
import { createSimulation } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { createPointerLockWatchdog } from '../src/ui/uiRoot.js';

// The canvas pointer lock belongs to the PAGE owner (createPointerLockWatchdog), not the
// worker simulation. The worker assist reads only deterministic state; the page watchdog owns
// the OS cursor lease and releases it on blur, menu, hidden page and a late-landing grant.
// These fixtures exercise the page watchdog and the pure assist separately.

class Target {
  constructor() { this.listeners = new Map(); }
  addEventListener(type, cb, opts) {
    const capture = !!(opts && typeof opts === 'object' ? opts.capture : opts);
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add({ cb, capture });
  }
  removeEventListener(type, cb, opts) {
    const capture = !!(opts && typeof opts === 'object' ? opts.capture : opts);
    const set = this.listeners.get(type);
    if (!set) return;
    for (const entry of [...set]) if (entry.cb === cb && entry.capture === capture) set.delete(entry);
  }
  dispatch(type, props = {}) {
    const e = { type, preventDefault() {}, stopImmediatePropagation() {}, ...props };
    for (const entry of [...(this.listeners.get(type) || [])]) entry.cb(e);
  }
}

function dom() {
  const originals = new Map();
  const canvas = new Target(), win = new Target(), doc = new Target();
  doc.getElementById = (id) => (id === 'gl-canvas' ? canvas : null);
  doc.body = { classList: { contains: () => false } };
  doc.pointerLockElement = null;
  doc.exitCalls = 0;
  doc.hidden = false;
  doc.visibilityState = 'visible';
  const focused = { value: true };
  doc.hasFocus = () => focused.value;
  doc.exitPointerLock = () => {
    doc.exitCalls += 1;
    doc.pointerLockElement = null;
    doc.dispatch('pointerlockchange');
  };
  const replacements = {
    window: win, document: doc, innerWidth: 1000, innerHeight: 600,
    addEventListener: win.addEventListener.bind(win),
    removeEventListener: win.removeEventListener.bind(win),
  };
  for (const [k, v] of Object.entries(replacements)) {
    originals.set(k, Object.getOwnPropertyDescriptor(globalThis, k));
    Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
  }
  return {
    win, canvas, doc, focused,
    restore() {
      for (const [k, desc] of originals) {
        if (desc) Object.defineProperty(globalThis, k, desc);
        else delete globalThis[k];
      }
    },
  };
}

function host() {
  const state = {
    mode: 'flight',
    simTime: 0,
    entities: new Map(),
    playerId: 1,
    player: {},
    ui: { screenStack: [] },
    settings: { gameplay: { controlScheme: 'pilot' }, controls: { bindings: {} } },
    input: {
      autoFire: false,
      actions: {},
      aimWorld: { x: 0, z: 0 },
      autoTargetPath: { active: false, drawing: false, pointIndex: 1, points: [] },
      autoTargetVector: { active: false, screenX: 0, screenY: 0, worldX: 0, worldZ: 0, magnitude: 0 },
      pointerScreen: { active: false },
      mouseNdc: { x: 0, y: 0 },
    },
  };
  return { state };
}

function bootWatchdog({ workerLane = false } = {}) {
  const d = dom();
  const h = host();
  const bus = createBus();
  const watchdog = createPointerLockWatchdog({
    state: h.state, bus, doc: d.doc, win: d.win, workerLane,
  });
  return { d, h, bus, watchdog };
}

test('a page pointer-lock request still pending when the mode turns off is released when it lands', () => {
  const { d, h, watchdog } = bootWatchdog();
  let grant = null;
  d.canvas.requestPointerLock = () => new Promise((resolve) => {
    grant = () => {
      d.doc.pointerLockElement = d.canvas;
      d.doc.dispatch('pointerlockchange');
      resolve();
    };
  });
  try {
    h.state.input.autoFire = true;
    watchdog.sync(true);
    assert.equal(grant != null, true, 'lock request was issued on the mode edge');
    h.state.input.autoFire = false;
    watchdog.sync(true);
    assert.equal(d.doc.exitCalls, 0, 'nothing was held to release at toggle-off');
    grant();
    assert.equal(d.doc.exitCalls, 1, 'the late-landing lock is released, not kept');
    assert.equal(d.doc.pointerLockElement, null);
  } finally { watchdog.destroy(); d.restore(); }
});

test('a lock held while autoFire is cleared by a non-toggle writer releases on the next page sync', () => {
  const { d, h, watchdog } = bootWatchdog();
  d.canvas.requestPointerLock = () => {
    d.doc.pointerLockElement = d.canvas;
    d.doc.dispatch('pointerlockchange');
    return Promise.resolve();
  };
  try {
    h.state.input.autoFire = true;
    watchdog.sync(true);
    assert.equal(d.doc.pointerLockElement, d.canvas);
    // main.js resetCombatInputMode clears autoFire directly — no lock API call.
    h.state.input.autoFire = false;
    watchdog.sync(true);
    assert.equal(d.doc.exitCalls, 1, 'the orphaned canvas lock is reconciled away');
    assert.equal(d.doc.pointerLockElement, null);
  } finally { watchdog.destroy(); d.restore(); }
});

test('a held lock is NOT released while combat-stick mode is still on', () => {
  const { d, h, watchdog } = bootWatchdog();
  d.canvas.requestPointerLock = () => {
    d.doc.pointerLockElement = d.canvas;
    d.doc.dispatch('pointerlockchange');
    return Promise.resolve();
  };
  try {
    h.state.input.autoFire = true;
    watchdog.sync(true);
    assert.equal(d.doc.pointerLockElement, d.canvas);
    watchdog.sync(true);
    watchdog.sync(true);
    assert.equal(d.doc.exitCalls, 0, 'the live-mode lock is left alone');
    assert.equal(d.doc.pointerLockElement, d.canvas);
  } finally { watchdog.destroy(); d.restore(); }
});

test('worker play never initiates a new pointer lock from mode toggle or canvas mousedown', () => {
  const { d, h, watchdog } = bootWatchdog({ workerLane: true });
  let requests = 0;
  d.canvas.requestPointerLock = () => { requests += 1; return Promise.resolve(); };
  try {
    h.state.input.autoFire = true;
    watchdog.sync(true);
    d.doc.dispatch('mousedown', { target: d.canvas });
    assert.equal(requests, 0, 'the page owner does not request a lock in worker play');
    assert.equal(d.doc.pointerLockElement, null);
  } finally { watchdog.destroy(); d.restore(); }
});

test('pure assist: G reaches the mode through the input reducer and toggles without any DOM', () => {
  const sim = createSimulation({ seed: 26, bus: createBus(), systems: [input, autoTargetAssist] });
  const { state } = sim;
  state.mode = 'flight';
  state.ui.screenStack = [];
  state.settings.gameplay.controlScheme = 'pilot';
  state.settings.controls.bindings = { autoFire: ['KeyG'] };
  const host = sim.registry.get('input');
  const pressG = () => {
    applyFlightKeyEvent(host, { code: 'KeyG', pressed: true });
    sim.step();
    applyFlightKeyEvent(host, { code: 'KeyG', pressed: false });
    sim.step();
  };
  pressG();
  assert.equal(state.input.autoFire, true, 'G enables combat-stick mode through the sampled input edge');
  pressG();
  assert.equal(state.input.autoFire, false, 'a second G disables it');
});

test('pure assist: a menu clears autoAim while the mode survives, and save transitions reset it', () => {
  const bus = createBus();
  const state = host().state;
  const inst = Object.create(autoTargetAssist);
  inst.init({ state, bus });
  try {
    state.input.autoFire = true;
    state.input.autoAim = { targetId: 7 };
    state.ui.screenStack.push('pause');
    inst.update(1 / 60, state);
    assert.equal(state.input.autoAim, null, 'the assist stops aiming under a menu');
    assert.equal(state.input.autoFire, true, 'the mode survives; only cursor ownership was page-side');
    state.ui.screenStack.length = 0;
    bus.emit('dock:docked', {});
    assert.equal(state.input.autoFire, false, 'docking disarms the mode');
    state.input.autoFire = true;
    bus.emit('save:restoring', {});
    assert.equal(state.input.autoFire, false, 'a save transition releases the mode');
  } finally { inst.destroy(); }
});
