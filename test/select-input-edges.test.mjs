// Selection input: Tab, Shift-Tab and Backspace become ordered `state.input.selectEdges`; the pointer
// leash (src/ui/pointerLeash.js) lets go only on a long drag, never on jitter or a click.
import assert from 'node:assert/strict';
import test from 'node:test';

import { input } from '../src/systems/input.js';
import { flightKeyDownDescriptor } from '../src/core/inputCapture.js';
import { createGameState } from '../src/core/gameState.js';
import { SWARM_RULESET } from '../src/data/swarmRuleset.js';
import {
  createPointerLeash, stepPointerLeash, movePointerLeash, leashBreakPx,
} from '../src/ui/pointerLeash.js';

function makeState() {
  const state = createGameState(7);
  state.mode = 'flight';
  state.playerId = 1;
  state.ui = { screenStack: [] };
  state.player = { id: 1, alive: true };
  state.entities = new Map([[1, {
    id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
  }]]);
  state.run = { kind: 'survival', phase: 'active', ruleset: SWARM_RULESET, wave: 1 };
  return state;
}

function makeHost(state) {
  const handlers = new Map();
  const bus = {
    emit(name, payload) { for (const fn of handlers.get(name) || []) fn(payload); },
    on(name, fn) { (handlers.get(name) || handlers.set(name, []).get(name)).push(fn); return () => {}; },
  };
  const host = Object.create(input);
  host.init({ state, bus, helpers: {} });
  return { host, bus };
}

const key = (host, state, code, extra = {}) => host.ingestLaneDomEvent({
  ...flightKeyDownDescriptor(state, { code, key: code, timeStamp: 1000, ...extra }), blocked: false,
});
const tick = (host, state) => { host.update(1 / 60, state); return state.input.selectEdges.map((e) => ({ ...e })); };

test('Tab is a tab edge, Shift-Tab a shiftTab edge, Backspace a clear edge, all at the pointer', () => {
  const state = makeState();
  const { host } = makeHost(state);
  try {
    host.ingestLaneDomEvent({ type: 'cursorProjection', x: 30, z: -40 });
    key(host, state, 'Tab');
    key(host, state, 'Tab', { shiftKey: true });
    key(host, state, 'Backspace');
    const edges = tick(host, state);
    assert.deepEqual(edges.map((e) => e.kind), ['tab', 'shiftTab', 'clear']);
    assert.deepEqual([edges[0].x, edges[0].z], [30, -40]);
    assert.deepEqual(tick(host, state), [], 'the list is reset every tick');
  } finally { host.destroy(); }
});

test('a held Tab (key repeat) is one edge, and Tab never reaches the key-edge queue', () => {
  const state = makeState();
  const { host } = makeHost(state);
  try {
    key(host, state, 'Tab');
    key(host, state, 'Tab', { repeat: true });
    assert.deepEqual(tick(host, state).map((e) => e.kind), ['tab']);
  } finally { host.destroy(); }
});

test('Backspace while a cast is open cancels the cast and clears no lock; Tab still picks', () => {
  const state = makeState();
  state.player.telekinesis = { phase: 'aim' };
  const { host } = makeHost(state);
  try {
    key(host, state, 'Backspace');
    key(host, state, 'Tab');
    assert.deepEqual(tick(host, state).map((e) => e.kind), ['tab'], 'Tab still locks during a cast; Backspace does not clear');
    assert.deepEqual(state.input.telekinesisEdges.map((e) => e.kind), ['cancel']);
  } finally { host.destroy(); }
});

test('the leash break from the main thread is a break edge, and never while aiming', () => {
  const state = makeState();
  const { host, bus } = makeHost(state);
  try {
    bus.emit('ui:selectBreak', { x: 1, y: 0 });
    assert.deepEqual(tick(host, state).map((e) => e.kind), ['break']);
    state.player.telekinesis = { phase: 'aim' };
    bus.emit('ui:selectBreak', { x: 1, y: 0 });
    assert.deepEqual(tick(host, state), []);
  } finally { host.destroy(); }
});

test('leash: jitter and a click never break; the offset springs back when the pointer is still', () => {
  const leash = createPointerLeash();
  const max = leashBreakPx(1280, 800);
  assert.equal(max, 100);
  for (let i = 0; i < 40; i++) {
    assert.equal(movePointerLeash(leash, i % 2 ? 3 : -3, i % 2 ? 2 : -2, max), null);
    stepPointerLeash(leash, 1 / 60);
  }
  assert.equal(movePointerLeash(leash, 60, 0, max), null, 'room for a short correction');
  for (let i = 0; i < 60; i++) stepPointerLeash(leash, 1 / 60); // one second of stillness
  assert.ok(leash.x < 60 * 0.2, 'a second of stillness drains most of the stretch');
});

test('leash: a long drag breaks in its own direction; the short side widens the distance', () => {
  const leash = createPointerLeash();
  const max = leashBreakPx(1920, 1080);
  assert.equal(max, 135);
  let dir = null;
  for (let i = 0; i < 30 && !dir; i++) dir = movePointerLeash(leash, 0, -12, max);
  assert.ok(dir && dir.y < -0.99 && Math.abs(dir.x) < 1e-9, 'breaks upward, along the drag');
  assert.ok(leash.y < -max, 'the offset is held until the sim drops the lock');
  assert.equal(movePointerLeash(leash, 0, -50, max), null, 'and the break is sent once');
  for (let i = 0; i < 60; i++) stepPointerLeash(leash, 1 / 60);
  assert.deepEqual([leash.x, leash.y, leash.broken], [0, 0, false], 'a break the sim refused springs back instead of staying pinned');
});

test('leash: the same spatial pull works at a crawl or a flick across frame rates', () => {
  const max = leashBreakPx(1280, 800);
  for (const hz of [30, 60, 120, 240]) {
    const wobble = createPointerLeash();
    for (let i = 0; i < 2 * hz; i++) {
      const sign = i % 2 ? -1 : 1;
      assert.equal(movePointerLeash(wobble, sign * 3, sign * 2, max), null);
      stepPointerLeash(wobble, 1 / hz);
    }
    for (const speed of [120, 1200]) {
      const drag = createPointerLeash(), stride = speed / hz;
      let at = 0, dir = null;
      for (let i = 0; i < 2 * hz && !dir; i++) {
        at += stride;
        dir = movePointerLeash(drag, stride, 0, max, at, 0);
        stepPointerLeash(drag, 1 / hz);
      }
      assert.deepEqual(dir, { x: 1, y: 0 }, `${speed} px/s at ${hz} Hz`);
      assert.ok(at > max && at <= max + stride, `break on first sample past ${max} px, got ${at}`);
    }
  }
});

test('leash: tracking, closing on the mark and camera motion cannot supply the pull', () => {
  const leash = createPointerLeash(), max = leashBreakPx(1280, 800);
  for (let i = 0; i < 100; i++) {
    assert.equal(movePointerLeash(leash, 5, 0, max, 12, 0), null, 'keep leading a moving target');
    stepPointerLeash(leash, 1 / 60);
  }
  assert.equal(movePointerLeash(leash, 0, 0, max, 800, 0), null, 'camera pans with a still hand');
  assert.equal(movePointerLeash(leash, 40, 0, max, -250, 0), null, 'catch up to the mark');
  assert.equal(movePointerLeash(leash, 300, 0, max, 50, 0), null, 'only 50 px beyond the mark');
  assert.deepEqual(movePointerLeash(leash, 55, 0, max, 105, 0), { x: 1, y: 0 });
  assert.deepEqual(movePointerLeash(createPointerLeash(), 105, 0, max, -80, 230), { x: 1, y: 0 },
    'a pull toward a different bearing can still finish closer to the old mark');
});
