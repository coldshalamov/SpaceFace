// Feed focus, controller and wake events into the production owners across two flights.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createScreenAwake } from '../src/core/screenAwake.js';
import { bindFlightInput, createGamepadCapture } from '../src/core/inputCapture.js';
import { createGamepad } from '../src/systems/gamepad.js';

const flush = () => new Promise(resolve => setImmediate(resolve));

// --- screenAwake: a late-settling request must not reach a retired flight ---

function fakeWakeDoc(initial = 'visible') {
  const listeners = new Set();
  return {
    visibilityState: initial,
    addEventListener(type, cb) { assert.equal(type, 'visibilitychange'); listeners.add(cb); },
    removeEventListener(type, cb) { assert.equal(type, 'visibilitychange'); listeners.delete(cb); },
    setVisibility(state) {
      this.visibilityState = state;
      for (const cb of [...listeners]) cb();
    },
    listenerCount: () => listeners.size,
  };
}

function fakeSentinel() {
  const listeners = new Set();
  return {
    released: false,
    addEventListener(type, cb) { assert.equal(type, 'release'); listeners.add(cb); },
    fireRelease() { for (const cb of [...listeners]) cb(); },
    release() { this.released = true; this.fireRelease(); return Promise.resolve(); },
  };
}

function deferredNav() {
  const calls = [];
  const pending = [];
  return {
    calls,
    pending,
    wakeLock: {
      request(type) {
        calls.push(type);
        let settle;
        const promise = new Promise((resolve, reject) => { settle = { resolve, reject }; });
        pending.push(settle);
        return promise;
      },
    },
  };
}

test('x38 wake lock: a late rejection from a retired flight cannot poison the next flight', async () => {
  const doc = fakeWakeDoc();
  const nav = deferredNav();
  const awake = createScreenAwake({ nav, doc });

  awake.start(); // flight 1 request in flight
  assert.deepEqual(nav.calls, ['screen']);
  awake.stop(); // retire flight 1 while its request is still pending
  const restarted = awake.start(); // flight 2 on the same owner
  assert.deepEqual(nav.calls, ['screen', 'screen']);

  // Flight 1's request refuses late. It must not arm the new flight's
  // retry block or steal its pending slot.
  nav.pending[0].reject(new Error('NotAllowedError'));
  await flush();

  const sentinel = fakeSentinel();
  nav.pending[1].resolve(sentinel);
  await restarted;
  assert.equal(sentinel.released, false, 'flight 2 holds its lock');

  // The system takes flight 2's lock away while visible: re-ask once.
  sentinel.fireRelease();
  await flush();
  assert.equal(nav.calls.length, 3, 'a system release after a late stale rejection still re-asks');

  nav.pending[2].resolve(fakeSentinel());
  await flush();
  awake.stop();
});

test('x38 wake lock: a late grant after stop is handed straight back, never attached', async () => {
  const doc = fakeWakeDoc();
  const nav = deferredNav();
  const awake = createScreenAwake({ nav, doc });

  awake.start();
  awake.stop();
  const orphan = fakeSentinel();
  nav.pending[0].resolve(orphan);
  await flush();
  assert.equal(orphan.released, true, 'a sentinel granted to a retired flight is released at once');
  assert.equal(doc.listenerCount(), 0, 'stop unregisters the visibility listener');

  doc.setVisibility('hidden');
  doc.setVisibility('visible');
  await flush();
  assert.deepEqual(nav.calls, ['screen'], 'no requests escape a stopped owner');
});

// --- gamepad capture seam: blur masks held controls until physical release ---

function rawPad(pressedIdx = -1) {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
  if (pressedIdx >= 0) buttons[pressedIdx] = { pressed: true, value: 1 };
  return { id: 'pad-1', connected: true, axes: [0, 0, 0, 0], buttons };
}

test('x38 pad capture: blur zeroes the sample and focus rearms held controls silent', () => {
  const ctx = { state: { settings: { controls: { gamepad: { deadzone: 0.12 } } } } };
  const capture = createGamepadCapture(ctx);
  const held = rawPad(5); // RB held
  const nav = { getGamepads: () => [held] };

  assert.equal(capture.poll(nav).pads[0].buttons[5].pressed, true);
  capture.blur();
  assert.equal(capture.current.pads[0].buttons.length, 0, 'blur hands off a zeroed sample');
  assert.equal(capture.poll(nav).pads[0].buttons.length, 0, 'poll stays silent while blurred');

  capture.focus();
  assert.equal(capture.poll(nav).pads[0].buttons[5].pressed, false,
    'a control still held at focus stays masked until release');

  held.buttons[5] = { pressed: false, value: 0 };
  assert.equal(capture.poll(nav).pads[0].buttons[5].pressed, false);
  held.buttons[5] = { pressed: true, value: 1 };
  assert.equal(capture.poll(nav).pads[0].buttons[5].pressed, true,
    'the first fresh press after release publishes normally');
});

// --- gamepad reducer: disconnect drops held state; a takeover pad inherits silent ---

function snapPads(pads) {
  return { pads, sampledAtMs: null };
}

function padFrame(id, pressedIdxs = []) {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
  for (const idx of pressedIdxs) buttons[idx] = { pressed: true, value: 1 };
  return { id, connected: true, axes: [0, 0, 0, 0], buttons };
}

function padRig() {
  const state = { tick: 1, settings: { controls: { gamepad: {} } } };
  return { gp: createGamepad({ bus: null, state }), state };
}

// e18edc6d6f ("[FND:PLAY-BREAK-ROLL] Space (RB on a pad) rolls the ship... (moves
// replays)") deliberately moved boost off RB (index 5, now breakRoll) onto the
// L3 stick click (index 10). These edge pins follow the boost binding.
test('x38 gamepad: disconnect clears held boost with no stuck edge after', () => {
  const { gp, state } = padRig();
  gp.tick(1 / 60, state, null, snapPads([padFrame('pad-a', [10])])); // L3 = boost
  assert.equal(gp.actions.boost.held, true);
  assert.equal(gp.actions.boost.pressed, true);

  gp.tick(1 / 60, state, null, snapPads([null]));
  assert.equal(gp.connected, false);
  assert.equal(gp.actions.boost.held, false, 'held boost does not survive disconnect');
  assert.equal(gp.actions.boost.released, false, 'disconnect publishes no phantom release');

  gp.tick(1 / 60, state, null, snapPads([null]));
  assert.equal(gp.actions.boost.pressed, false, 'no duplicate first action on the idle frame');
  gp.destroy();
});

test('x38 gamepad: a takeover pad fires only its fresh edge, inherited holds stay silent', () => {
  const { gp, state } = padRig();
  const a = padFrame('pad-a');
  const bQuiet = padFrame('pad-b');
  gp.tick(1 / 60, state, null, snapPads([a, null]));
  gp.tick(1 / 60, state, null, snapPads([a, bQuiet])); // pad-b seen, sampled neutral

  // Pad-b takes over with A (0) freshly pressed and L3 (10) already held down.
  gp.tick(1 / 60, state, null, snapPads([a, padFrame('pad-b', [0, 10])]));
  assert.equal(gp.actions.pull.pressed, true, 'the deliberate fresh edge fires once');
  assert.equal(gp.actions.boost.held, false, 'the inherited held L3 does not ride the swap');
  assert.equal(gp.actions.boost.pressed, false);

  gp.tick(1 / 60, state, null, snapPads([a, padFrame('pad-b', [0])]));
  assert.equal(gp.actions.boost.released, false, 'releasing an inherited hold is not a release edge');

  gp.tick(1 / 60, state, null, snapPads([a, padFrame('pad-b', [10])]));
  assert.equal(gp.actions.boost.pressed, true, 'a fresh L3 press after release fires normally');
  gp.destroy();
});

// --- flight capture: hidden/pointercancel cancel once; a second flight rebinds clean ---

function fakeTarget() {
  const handlers = new Map();
  return {
    addEventListener(type, handler) {
      if (!handlers.has(type)) handlers.set(type, []);
      handlers.get(type).push(handler);
    },
    removeEventListener(type, handler) {
      const list = handlers.get(type) || [];
      const at = list.indexOf(handler);
      if (at >= 0) list.splice(at, 1);
    },
    dispatch(type, ev = {}) {
      const event = {
        type, target: null, timeStamp: 1, preventDefault() {}, stopPropagation() {}, ...ev,
      };
      for (const handler of [...(handlers.get(type) || [])]) handler(event);
      return event;
    },
    count: (type) => (handlers.get(type) || []).length,
  };
}

function flightRig() {
  const win = fakeTarget();
  const doc = fakeTarget();
  doc.visibilityState = 'visible';
  doc.hasFocus = () => true;
  win.document = doc;
  const state = { ui: { screenStack: [] }, settings: { gameplay: {} }, player: {}, tick: 0 };
  return { win, doc, state };
}

const keyW = (repeat = false) => ({
  code: 'KeyW', key: 'w', repeat, shiftKey: false, target: null, timeStamp: 1,
});

test('x38 flight capture: pointercancel and hidden each cancel the flight exactly once', () => {
  const { win, doc, state } = flightRig();
  const emits = [];
  const dispose = bindFlightInput({ state, bus: null, emit: (d) => emits.push(d), windowTarget: win });

  win.dispatch('keydown', keyW());
  assert.equal(emits.filter((d) => d.type === 'keydown').length, 1);
  win.dispatch('keydown', keyW(true));
  assert.equal(emits.at(-1).repeat, true, 'OS repeats ride as repeats, never fresh edges');

  win.dispatch('pointercancel', { pointerType: 'mouse' });
  assert.deepEqual(emits.at(-1), { type: 'blur', reason: 'pointercancel' });

  doc.visibilityState = 'hidden';
  doc.dispatch('visibilitychange');
  assert.deepEqual(emits.at(-1), { type: 'blur', reason: 'visibility-hidden' });

  dispose();
  win.dispatch('pointercancel', { pointerType: 'mouse' });
  assert.equal(emits.at(-1).reason, 'visibility-hidden', 'a disposed flight receives nothing more');
});

test('x38 flight capture: second flight rebind leaves no listener or callback behind', () => {
  const { win, state } = flightRig();
  const first = [];
  const disposeFirst = bindFlightInput({ state, bus: null, emit: (d) => first.push(d), windowTarget: win });
  win.dispatch('keydown', keyW());
  assert.equal(first.filter((d) => d.type === 'keydown').length, 1);
  disposeFirst();
  assert.equal(win.count('keydown'), 0, 'dispose unregisters the window keydown capture');

  const second = [];
  const disposeSecond = bindFlightInput({ state, bus: null, emit: (d) => second.push(d), windowTarget: win });
  win.dispatch('keydown', keyW());
  assert.equal(second.filter((d) => d.type === 'keydown').length, 1, 'the new flight owns the press');
  assert.equal(first.filter((d) => d.type === 'keydown').length, 1, 'the retired flight never sees it');
  disposeSecond();
  assert.equal(win.count('keydown'), 0);
});
