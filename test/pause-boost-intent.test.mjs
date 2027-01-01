// A pause screen stops the fixed clock, so input.update() normally never runs while it is open.
// Boost that outlives its press (the hold-to-toggle latch, the stick-click latch, an unread tap)
// must still end at the pause. A key that is physically held still resumes (ruling 2026-11-21).
//
// Real parts: the input owner and its DOM listeners, gamepad sampler, screen manager, time effects
// and fixed-step function. Every pause here asserts that it ran no steps.
import test from 'node:test';
import assert from 'node:assert/strict';

import { advanceFixedTimestep, LOOP_FIXED_DT } from '../src/core/simulationRunner.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { createScreenManager } from '../src/ui/screenManager.js';
import { input } from '../src/systems/input.js';

class Target {
  listeners = new Map();
  addEventListener(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(listener);
  }
  removeEventListener(type, listener) { this.listeners.get(type)?.delete(listener); }
  dispatch(type, fields) {
    const event = { type, target: null, preventDefault() {}, stopPropagation() {}, ...fields };
    for (const listener of [...(this.listeners.get(type) || [])]) listener(event);
  }
}

class ClassList {
  names = new Set();
  add(...names) { for (const name of names) this.names.add(name); }
  remove(...names) { for (const name of names) this.names.delete(name); }
  contains(name) { return this.names.has(name); }
  toggle(name, on = !this.names.has(name)) {
    if (on) this.names.add(name); else this.names.delete(name);
    return on;
  }
}

class Element extends Target {
  parentNode = null;
  isConnected = true;
  style = {};
  dataset = {};
  children = [];
  classList = new ClassList();
  attributes = new Map();
  appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
  append(...nodes) { for (const node of nodes) this.appendChild(node); }
  prepend(child) { child.parentNode = this; this.children.unshift(child); }
  removeChild(child) { this.children = this.children.filter(node => node !== child); child.parentNode = null; return child; }
  remove() { this.parentNode?.removeChild(this); }
  querySelector() { return null; }
  querySelectorAll() { return []; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  removeAttribute(name) { this.attributes.delete(name); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  hasAttribute(name) { return this.attributes.has(name); }
  contains(node) {
    for (; node; node = node.parentNode) if (node === this) return true;
    return false;
  }
  focus() { globalThis.document.activeElement = this; }
  blur() { globalThis.document.activeElement = globalThis.document.body; }
}

const L3 = 10;
const RB = 5;
const SHIFT = 'ShiftLeft';

function session(t, { toggle = false, padBindings = null } = {}) {
  const originals = new Map();
  const install = (name, value) => {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  };
  const win = Object.assign(new Target(), { innerWidth: 1280, innerHeight: 800 });
  const canvas = new Target();
  const body = new Element();
  const screens = new Element();
  body.appendChild(screens);
  const doc = Object.assign(new Target(), {
    body, activeElement: body, pointerLockElement: null,
    createElement: () => new Element(),
    getElementById: id => (id === 'gl-canvas' ? canvas : id === 'screens' ? screens : null),
  });
  const pads = [];
  install('window', win);
  install('document', doc);
  install('innerWidth', 1280);
  install('innerHeight', 800);
  install('navigator', { getGamepads: () => pads });

  const state = createGameState(4242);
  state.mode = 'flight';
  state.timeScale = 1;
  state.ui.screenStack = [];
  state.playerId = 1;
  state.entities.set(1, {
    id: 1, type: 'ship', alive: true, team: 0, radius: 14,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, data: { defId: 'ship_kestrel' },
  });
  state.settings.accessibility.holdToToggle = toggle ? { boost: true } : {};
  state.settings.controls.gamepad.enabled = true;
  state.settings.controls.gamepad.scheme = 'drive'; // stick up is moveZ whatever the camera does
  if (padBindings) state.settings.controls.gamepad.bindings = padBindings;

  const bus = createBus();
  const host = Object.create(input);
  host.init({ state, bus, helpers: { raycastToPlane: () => ({ x: 0, z: 0 }) } });
  const manager = createScreenManager({ state, bus, timeEffects: createTimeEffects(state) });
  manager.register({ id: 'pause' });

  t.after(() => {
    host.destroy();
    manager.destroy();
    for (const [name, original] of originals) {
      if (original) Object.defineProperty(globalThis, name, original);
      else delete globalThis[name];
    }
  });

  /** Present n frames on the live clock. Returns boost as each fixed step published it. */
  const frames = (n = 1) => {
    const seen = [];
    for (let i = 0; i < n; i++) {
      advanceFixedTimestep(0, LOOP_FIXED_DT * 1.0001, state.timeScale, (dt) => {
        state.tick += 1;
        state.simTime += dt;
        host.update(dt, state);
        seen.push(state.input.boost);
      });
    }
    return seen;
  };
  const down = code => win.dispatch('keydown', { code });
  const up = code => win.dispatch('keyup', { code });
  const pad = (held = [], stickY = 0) => {
    pads[0] = {
      id: 'test-pad', connected: true, axes: [0, stickY, 0, 0],
      buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: held.includes(i), value: held.includes(i) ? 1 : 0 })),
    };
  };
  const pause = (during = () => {}) => {
    manager.pushScreen('pause');
    assert.equal(state.input.boost, false, 'the pause publishes neutral boost at once');
    during();
    assert.deepEqual(frames(10), [], 'no fixed step runs while the screen is open');
    manager.popScreen();
  };
  return { state, frames, down, up, pad, pause };
}

/** Click the stick while pushing it, then keep pushing: the boost is now latched. */
function clickStickBoost(s) {
  s.pad([L3], -1);
  s.frames();
  s.pad([], -1);
  assert.deepEqual(s.frames(2), [true, true], 'the click latched');
}

test('a toggled boost ends at the pause; thrust afterwards does not boost', t => {
  const s = session(t, { toggle: true });
  s.down(SHIFT);
  s.frames();
  s.up(SHIFT);
  assert.deepEqual(s.frames(2), [true, true], 'the tap latched');

  s.pause();
  s.down('KeyW');
  assert.deepEqual(s.frames(3), [false, false, false]);
  assert.equal(s.state.input.moveZ, 1, 'thrust itself works');

  s.down(SHIFT);
  s.frames();
  s.up(SHIFT);
  assert.deepEqual(s.frames(2), [true, true], 'one fresh tap latches again');
});

for (const toggle of [false, true]) {
  test(`a stick-click boost ends at the pause, hold-to-toggle ${toggle ? 'on' : 'off'}`, t => {
    const s = session(t, { toggle });
    s.pad();
    s.frames();
    clickStickBoost(s);

    s.pause(() => s.pad());
    s.frames(); // the neutral sample that hands the stick back
    s.pad([], -1);
    assert.deepEqual(s.frames(3), [false, false, false]);
    assert.notEqual(s.state.input.moveZ, 0, 'the stick itself works');
    clickStickBoost(s);
  });
}

test('a stick kept pushed through the pause does not boost a ship it may not steer yet', t => {
  const s = session(t);
  s.pad();
  s.frames();
  clickStickBoost(s);
  assert.notEqual(s.state.input.moveZ, 0);
  s.pause();
  assert.deepEqual(s.frames(3), [false, false, false]);
  assert.equal(s.state.input.moveZ, 0, 'the carried stick is still fenced');
});

test('a tap released before the pause does not boost after it', t => {
  const s = session(t);
  s.frames();
  s.down(SHIFT);
  s.up(SHIFT);
  s.pause();
  assert.deepEqual(s.frames(2), [false, false]);
});

test('a physically held boost key resumes and its release still ends it', t => {
  const s = session(t);
  s.down(SHIFT);
  assert.deepEqual(s.frames(), [true]);
  s.pause();
  assert.deepEqual(s.frames(2), [true, true]);
  s.up(SHIFT);
  assert.deepEqual(s.frames(2), [false, false]);
});

test('a boost key released inside the screen stays released', t => {
  const s = session(t);
  s.down(SHIFT);
  s.frames();
  s.pause(() => s.up(SHIFT));
  assert.deepEqual(s.frames(2), [false, false]);
});

test('with toggle on, a key held through the pause boosts while held but does not latch', t => {
  const s = session(t, { toggle: true });
  s.down(SHIFT);
  s.frames();
  s.pause();
  assert.deepEqual(s.frames(2), [true, true]);
  s.up(SHIFT);
  assert.deepEqual(s.frames(2), [false, false]);
});

for (const toggle of [false, true]) {
  for (const carried of [false, true]) {
    test(`a tap before the first step after the pause counts: toggle ${toggle}, key down at the pause ${carried}`, t => {
      const s = session(t, { toggle });
      if (carried) {
        s.down(SHIFT);
        s.frames();
      }
      s.pause();
      if (carried) s.up(SHIFT);
      s.down(SHIFT);
      s.up(SHIFT);
      assert.deepEqual(s.frames(3), [true, toggle, toggle]);
    });
  }
}

test('an ordinary pad boost button stays fenced after the pause until it is let go', t => {
  const s = session(t, { padBindings: { boost: ['r1'], breakRoll: [], gyreSnare: [] } });
  s.pad();
  s.frames();
  s.pad([RB]);
  assert.deepEqual(s.frames(2), [true, true]);
  s.pause();
  assert.deepEqual(s.frames(2), [false, false]);
  s.pad();
  s.frames();
  s.pad([RB]);
  assert.deepEqual(s.frames(2), [true, true]);
});
