import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { inPureFlightForLock } from '../src/systems/input.js';
import { createPointerLockWatchdog, pointerLockIsLegitimate } from '../src/ui/uiRoot.js';

class Events {
  listeners = new Map();
  addEventListener(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(listener);
  }
  removeEventListener(type, listener) { this.listeners.get(type)?.delete(listener); }
  dispatch(type, fields = {}) {
    const event = { type, preventDefault() {}, stopImmediatePropagation() {}, ...fields };
    for (const listener of [...(this.listeners.get(type) || [])]) listener(event);
  }
}

function fixture({ pending = false } = {}) {
  const originals = new Map();
  const install = (name, value) => {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  };
  const win = new Events();
  const doc = new Events();
  const canvas = {};
  let focused = true;
  let grant;
  let requests = 0;
  doc.hidden = false;
  doc.visibilityState = 'visible';
  doc.hasFocus = () => focused;
  doc.body = { classList: { contains: () => false } };
  doc.getElementById = (id) => id === 'gl-canvas' ? canvas : null;
  doc.pointerLockElement = null;
  doc.exitPointerLock = () => {
    doc.pointerLockElement = null;
    doc.dispatch('pointerlockchange');
  };
  canvas.requestPointerLock = () => {
    requests += 1;
    const acquire = () => {
      doc.pointerLockElement = canvas;
      doc.dispatch('pointerlockchange');
    };
    if (!pending) { acquire(); return Promise.resolve(); }
    return new Promise((resolve) => { grant = () => { acquire(); resolve(); }; });
  };
  install('document', doc);
  install('addEventListener', win.addEventListener.bind(win));
  install('removeEventListener', win.removeEventListener.bind(win));
  const state = createGameState(821);
  state.mode = 'flight';
  state.ui.screenStack = [];
  // G18-02: combat-stick mode is a wheel action by default; a saved custom seat on G is what
  // drives this fixture — the rebind keeps working even though the verb left the default table.
  state.settings.controls.bindings = { autoFire: ['KeyG'] };
  const watchdog = createPointerLockWatchdog({ state, bus: createBus(), doc, win, workerLane: false });
  return {
    state, watchdog, doc, win, canvas,
    arm() { state.input.autoFire = true; watchdog.sync(true); },
    blur() { focused = false; win.dispatch('blur'); },
    focus() { focused = true; win.dispatch('focus'); },
    grant() { assert.ok(grant, 'a lock request is pending'); grant(); },
    get requests() { return requests; },
    cleanup() {
      watchdog.destroy();
      for (const [name, original] of originals) {
        if (original) Object.defineProperty(globalThis, name, original);
        else delete globalThis[name];
      }
    },
  };
}

test('an input fence and a screen stack revoke the combat pointer lock', () => {
  for (const fence of [
    (state) => { state.input.blocked = true; },
    (state) => { state.ui.screenStack.push('drill'); },
  ]) {
    const f = fixture();
    try {
      f.arm();
      assert.equal(f.doc.pointerLockElement, f.canvas);
      fence(f.state);
      assert.equal(inPureFlightForLock(f.state), false);
      assert.equal(pointerLockIsLegitimate(f.state, true, f.doc), false,
        'a stale render-visible flag cannot preserve a lock after flight input is fenced');
      f.watchdog.sync(true);
      assert.equal(f.doc.pointerLockElement, null);
      assert.equal(f.state.input.autoFire, true, 'the mode survives; only cursor ownership is revoked');
    } finally { f.cleanup(); }
  }
});

test('a pointer lock arriving after blur is released without waiting for a simulation tick', async () => {
  const f = fixture({ pending: true });
  try {
    f.arm();
    f.blur();
    f.grant();
    await Promise.resolve();
    assert.equal(f.doc.pointerLockElement, null, 'late grant must not hide the cursor while unfocused');
    f.focus();
    assert.equal(inPureFlightForLock(f.state), true, 'focus restores eligibility without disabling G mode');
    assert.equal(pointerLockIsLegitimate(f.state, true, f.doc), true, 'page facts allow the lock again');
    assert.equal(f.doc.pointerLockElement, null, 'focus alone does not recapture the mouse');
    f.watchdog.sync(true);
    assert.equal(f.doc.pointerLockElement, null, 'the render loop does not force a new lock on resume');
    assert.equal(f.requests, 1, 'no second lock request was initiated by focus or sync');
  } finally { f.cleanup(); }
});

test('hiding the page releases a held combat lock before any further tick', () => {
  const f = fixture();
  try {
    f.arm();
    assert.equal(f.doc.pointerLockElement, f.canvas);
    f.doc.hidden = true;
    f.doc.visibilityState = 'hidden';
    f.doc.dispatch('visibilitychange');
    assert.equal(f.doc.pointerLockElement, null, 'hidden pages cannot own the mouse');
    assert.equal(inPureFlightForLock(f.state), true, 'state-only flight gate stays deterministic');
    assert.equal(pointerLockIsLegitimate(f.state, true, f.doc), false);
  } finally { f.cleanup(); }
});

test('a pending lock cannot outlive destruction of its page owner', async () => {
  const f = fixture({ pending: true });
  try {
    f.arm();
    f.watchdog.destroy();
    f.grant();
    await Promise.resolve();
    assert.equal(f.doc.pointerLockElement, null, 'the request completion releases even after listeners detach');
  } finally { f.cleanup(); }
});
