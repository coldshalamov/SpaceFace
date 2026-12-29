// A mouse-and-keyboard player never enables the touch deck, so the lane touch surface must stop
// building and stringifying a touch frame every animation frame after the first inert one.
// Built on the fake-window setup of test/sf-276-focus-loss-release.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { installSimCommandSink } from '../src/core/simLaneCommands.js';
import { createLaneTouchSurface } from '../src/systems/mobile/laneTouchSurface.js';

class FakeEventTarget {
  constructor() { this.listeners = new Map(); }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
  }
  removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
  dispatch(type, event = {}) {
    event.type = type;
    for (const fn of [...(this.listeners.get(type) || [])]) fn(event);
  }
}

function installDom() {
  const names = ['window', 'document', 'innerWidth', 'innerHeight', 'addEventListener', 'removeEventListener'];
  const prev = {};
  for (const n of names) prev[n] = { present: Object.prototype.hasOwnProperty.call(globalThis, n), value: globalThis[n] };
  const win = new FakeEventTarget();
  win.innerWidth = 1280; win.innerHeight = 800;
  const doc = new FakeEventTarget();
  doc.body = { classList: { contains: () => false } };
  doc.getElementById = () => null;
  globalThis.window = win; globalThis.document = doc;
  globalThis.innerWidth = 1280; globalThis.innerHeight = 800;
  globalThis.addEventListener = win.addEventListener.bind(win);
  globalThis.removeEventListener = win.removeEventListener.bind(win);
  return { win, restore() { for (const [n, e] of Object.entries(prev)) { if (e.present) globalThis[n] = e.value; else delete globalThis[n]; } } };
}

test('idle touch deck: one inert frame, then no per-frame stringify; enabling and disabling still ship', () => {
  const dom = installDom();
  const state = createGameState(1);
  state.mode = 'flight';
  state.ui.screenStack = [];
  state.settings.controls.touch = { enabled: false };
  const sent = [];
  const removeSink = installSimCommandSink(({ d }) => { if (d && d.type === 'touchFrame') sent.push(d); });
  const realStringify = JSON.stringify;
  let stringifies = 0;
  JSON.stringify = function spy(value, ...rest) {
    if (value && typeof value === 'object' && !Array.isArray(value) && 'active' in value) stringifies += 1;
    return realStringify.call(this, value, ...rest);
  };
  let surface;
  try {
    surface = createLaneTouchSurface({ state, helpers: {
      mobileSeams: { mountView({ model, reset }) { return { root: {}, render() {}, destroy() {}, cancelAll() { model.reset(); reset(); } }; } },
    } });
    for (let i = 0; i < 30; i += 1) surface.tick();
    assert.ok(stringifies <= 1, `inactive frames stringified ${stringifies} times`);
    assert.equal(sent.length, 0, 'an inert deck ships nothing');

    state.settings.controls.touch = { enabled: true };
    dom.win.dispatch('resize');
    surface.tick();
    assert.equal(sent.at(-1)?.frame.active, true, 'enabling ships an active frame');
    assert.equal(sent.at(-1).edge, false, 'the deck explicitly permits folding idle sticks');
    assert.ok(stringifies >= 2, 'the full path ran again once the deck was on');

    state.settings.controls.touch = { enabled: false };
    dom.win.dispatch('resize');
    const before = sent.length;
    surface.tick();
    assert.equal(sent.length, before + 1, 'the deactivation frame ships once');
    assert.equal(sent.at(-1).frame.active, false);
    const after = stringifies;
    for (let i = 0; i < 10; i += 1) surface.tick();
    assert.equal(stringifies, after, 'idle again: no more frames built');
    assert.equal(sent.length, before + 1);
  } finally {
    JSON.stringify = realStringify;
    surface?.dispose();
    removeSink();
    dom.restore();
  }
});
