// fh2-hands-blur: losing focus mid-gesture (a full telekinesis box, a fast Massline tow) must
// never launch the catch on return, and slow time must not linger. Interrupted holds are
// cleared; a deliberate release completed BEFORE the blur still counts; a fresh gesture after
// refocus throws normally. The blur is driven through the real DOM producer (the input
// system's own window listener), not by calling the release seam directly.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { SpatialHash } from '../src/core/spatialHash.js';
import { primeCoreRows } from './helpers/primeCoreRows.js';
import { SWARM_RULESET } from '../src/data/swarmRuleset.js';
import { input } from '../src/systems/input.js';
import { telekinesis } from '../src/systems/telekinesis.js';

const DT = 1 / 60;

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
    if (typeof payload.preventDefault !== 'function') payload.preventDefault = () => {};
    for (const listener of [...(this.listeners.get(type) || [])]) listener(payload);
  }
}

function installFakeDom() {
  const previous = {};
  for (const name of ['window', 'document', 'innerWidth', 'innerHeight', 'addEventListener', 'removeEventListener']) {
    previous[name] = { present: Object.prototype.hasOwnProperty.call(globalThis, name), value: globalThis[name] };
  }
  const windowTarget = new FakeEventTarget();
  windowTarget.innerWidth = 1280; windowTarget.innerHeight = 800;
  const canvasTarget = new FakeEventTarget();
  const documentTarget = new FakeEventTarget();
  documentTarget.pointerLockElement = null;
  documentTarget.body = { classList: { contains: () => false } };
  documentTarget.getElementById = (id) => (id === 'gl-canvas' ? canvasTarget : null);
  documentTarget.activeElement = null;
  globalThis.window = windowTarget;
  globalThis.document = documentTarget;
  globalThis.innerWidth = 1280; globalThis.innerHeight = 800;
  globalThis.addEventListener = windowTarget.addEventListener.bind(windowTarget);
  globalThis.removeEventListener = windowTarget.removeEventListener.bind(windowTarget);
  return {
    windowTarget, canvasTarget, documentTarget,
    restore() {
      for (const [name, entry] of Object.entries(previous)) {
        if (entry.present) globalThis[name] = entry.value; else delete globalThis[name];
      }
    },
  };
}

function body(id, x, z, team) {
  return {
    id, occupantGeneration: id, type: 'ship', alive: true, collides: true,
    pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, radius: 12, mass: 16,
    hull: 100, team, data: {},
    physicsBody: { schemaVersion: 1, dynamic: true, mass: 16, radius: 12, inertiaY: 40, shape: 'ball', useMeasuredSkin: false, material: 'ship', ccd: true },
  };
}

function makeFixture() {
  const dom = installFakeDom();
  const state = createGameState(99);
  state.mode = 'flight';
  state.playerId = 1;
  state.tick = 1; state.simTime = 1;
  state.run = { kind: 'survival', phase: 'active', ruleset: SWARM_RULESET, wave: 1 };
  state.ui.screenStack = [];
  const player = body(1, 0, 0, 0);
  const rock = body(2, 50, 50, 1);
  state.entities = new Map([[1, player], [2, rock]]);
  state.entityList = [player, rock];
  state.entityIndex = { shipLike: [player, rock], ships: [player, rock], projectiles: [], wrecks: [] };
  state.spatialHash = new SpatialHash(32);
  state.spatialHash.rebuild(state.entityList);
  primeCoreRows(state);
  state.player.tether = { active: false, targetId: null, attachmentId: null, strain: 0, load: 0, restLength: 0, phase: 'slack' };

  const bus = createBus();
  const events = [];
  bus.on('telekinesis:cast', (p) => events.push(['cast', p]));
  bus.on('bulletTime:start', () => events.push(['bulletTime:start']));
  bus.on('bulletTime:end', (p) => events.push(['bulletTime:end', p]));

  const host = Object.create(input);
  host.init({
    state, bus,
    helpers: { raycastToPlane: (ndc, out) => { out.x = ndc.x * 400; out.z = -ndc.y * 400; return out; } },
  });
  const tk = Object.create(telekinesis);
  tk.init({ state, bus, helpers: {}, registry: null, timeEffects: createTimeEffects(state) });

  const step = (n = 1) => {
    for (let i = 0; i < n; i++) {
      state.tick += 1; state.simTime += DT;
      host.update(DT, state);
      tk.update(DT, state);
    }
  };
  const mouse = (button, pressed, x = 640, y = 400) => {
    // A real pointer move precedes the release (the adapter reads the cursor from the
    // move stream), so move first, then press/release at that point.
    dom.windowTarget.dispatch('mousemove', { target: dom.canvasTarget, clientX: x, clientY: y });
    const target = pressed ? dom.canvasTarget : dom.windowTarget;
    target.dispatch(pressed ? 'mousedown' : 'mouseup', { button, target: dom.canvasTarget, clientX: x, clientY: y });
  };
  // A full telekinesis gesture: RMB box around the rock, LMB arrow drag still held down.
  const boxAndArrowHeld = () => {
    mouse(2, true, 480, 300);
    mouse(2, false, 800, 500);
    mouse(0, true, 200, 400);
  };
  const tkState = () => state.player.telekinesis;
  const casts = () => events.filter(([n]) => n === 'cast');
  return { dom, state, host, tk, events, step, mouse, boxAndArrowHeld, tkState, casts };
}

test('blur with a full box and the arrow held (queued, unpublished) never throws and restores normal time', () => {
  const f = makeFixture();
  try {
    f.boxAndArrowHeld();
    // The window loses focus before any fixed tick publishes the queued edges.
    f.dom.windowTarget.dispatch('blur');
    f.step();
    assert.equal(f.tkState().phase, 'idle', 'the interrupted cast is ended, not left open in slow time');
    assert.equal(f.state.timeScale, 1, 'normal time is restored');
    assert.equal(f.tkState().boxes.length, 0);
    assert.equal(f.casts().length, 0, 'no automatic throw on the far side of blur');
    assert.equal(f.tkState().lastCast, null);

    // The held buttons are let go after focus returns; still nothing throws.
    f.mouse(0, false);
    f.mouse(2, false);
    f.step(3);
    assert.equal(f.casts().length, 0, 'the late releases are not a throw gesture');
    assert.equal(f.tkState().phase, 'idle');
    assert.equal(f.state.timeScale, 1);

    // A fresh, deliberate gesture after refocus throws normally.
    f.boxAndArrowHeld();
    f.mouse(0, false, 900, 400);
    f.step();
    assert.equal(f.casts().length, 1, 'fresh input throws');
    assert.equal(f.casts()[0][1].thrown, 1, 'the boxed rock is thrown');
    assert.equal(f.state.timeScale, 1);
  } finally { f.host.destroy(); f.tk.destroy(); f.dom.restore(); }
});

test('blur mid-arrow with the cast already open ends the cast without throwing', () => {
  const f = makeFixture();
  try {
    f.mouse(2, true, 480, 300); f.mouse(2, false, 800, 500);
    f.step(); // aim opens, box closes
    assert.equal(f.tkState().phase, 'aim');
    assert.equal(f.tkState().boxes.length, 1);
    f.mouse(0, true, 200, 400);
    f.step(); // arrow drag begins
    assert.equal(f.state.timeScale, 0.03, 'slow time while aiming');

    f.dom.windowTarget.dispatch('blur');
    f.step();
    assert.equal(f.tkState().phase, 'idle');
    assert.equal(f.state.timeScale, 1, 'normal time restored on blur');
    assert.equal(f.casts().length, 0);

    f.mouse(0, false, 900, 400); // the held arrow is released after refocus
    f.step(3);
    assert.equal(f.casts().length, 0, 'no throw from the interrupted drag');
    assert.equal(f.tkState().phase, 'idle');
  } finally { f.host.destroy(); f.tk.destroy(); f.dom.restore(); }
});

test('a deliberate arrow release completed before the blur still throws exactly once', () => {
  const f = makeFixture();
  try {
    f.mouse(2, true, 480, 300); f.mouse(2, false, 800, 500);
    f.step();
    f.mouse(0, true, 200, 400);
    f.step();
    f.mouse(0, false, 900, 400); // deliberate release, delivered while focused
    f.dom.windowTarget.dispatch('blur');
    f.step();
    assert.equal(f.casts().length, 1, 'the completed release is a real throw, not an interrupted hold');
    assert.equal(f.casts()[0][1].thrown, 1);
    assert.equal(f.tkState().phase, 'idle');
    assert.equal(f.state.timeScale, 1);
    f.step(2);
    assert.equal(f.casts().length, 1, 'and only once');
  } finally { f.host.destroy(); f.tk.destroy(); f.dom.restore(); }
});

test('blur during a fast Massline tow cuts nothing and keeps the latched rope; a fresh tap still cuts', () => {
  const f = makeFixture();
  try {
    const { state, dom } = f;
    Object.assign(state.player.tether, { active: true, targetId: 2, attachmentId: 8 });
    const key = (code, pressed) => dom.windowTarget.dispatch(pressed ? 'keydown' : 'keyup', { code, target: null });

    key('KeyF', true);
    f.step(12); // past the hold threshold: towing / reeling
    assert.equal(state.input.actions.massline.lineControl, true, 'the hold is towing');
    assert.ok(state.input.actions.massline.reelIn > 0, 'fast tow reels in');

    dom.windowTarget.dispatch('blur'); // F never comes up inside the window
    assert.equal(f.host._holdThrowReady, false, 'the interrupted tow leaves no hold-throw armed');
    f.step();
    const acts = state.input.actions;
    assert.equal(acts.massline.lineControl, false, 'the tow stops at blur');
    assert.equal(acts.massline.cut, false, 'blur is not a tap-cut');
    assert.equal(acts.throwTap, undefined, 'blur does not throw the towed body');
    assert.ok(!acts.throwLaunch, 'no hold-throw on the far side of blur');
    assert.equal(state.player.tether.active, true, 'the latched rope itself is retained');

    key('KeyF', false); // the OS delivers the held key's release after refocus
    f.step(3);
    assert.equal(state.input.actions.massline.cut, false, 'the late release cannot cut');
    assert.equal(state.input.actions.throwTap, undefined, 'or throw');

    // A fresh deliberate tap (press + release while focused) still cuts once.
    key('KeyF', true);
    f.step();
    key('KeyF', false);
    f.step();
    assert.equal(state.input.actions.tetherCut, true, 'a fresh tap cuts normally after refocus');
    f.step();
    assert.equal(state.input.actions.tetherCut, false, 'exactly once');
  } finally { f.host.destroy(); f.tk.destroy(); f.dom.restore(); }
});

test('pad telekinesis throw state does not survive a blur into the next cast', () => {
  const f = makeFixture();
  try {
    const { host } = f;
    const actions = {};
    for (const n of ['telekinesis', 'fire', 'boost', 'brake', 'mine', 'countermeasure', 'massline', 'cargo']) {
      actions[n] = { held: false, pressed: false, released: false, value: 0 };
    }
    host.gamepad = {
      axes: { leftX: 0, leftY: 0, rightX: 0, rightY: 0, l2: 0, r2: 0 },
      actions,
      isConnected() { return true; },
      tick() {},
    };
    host.gamepad._resetState = () => {
      for (const n in actions) actions[n] = { held: false, pressed: false, released: false, value: 0 };
    };
    const set = (name, held, pressed) => { actions[name] = { held, pressed, released: !held, value: held ? 1 : 0 }; };

    f.mouse(2, true, 480, 300);
    f.mouse(2, false, 800, 500);
    f.step();
    assert.equal(f.tkState().phase, 'aim');
    set('fire', true, true);
    f.step();
    assert.equal(host._tkDevLeft, true, 'pad fire began the throw drag');

    f.dom.windowTarget.dispatch('blur');
    assert.equal(host._tkDevLeft, false, 'blur clears the pad throw drag');
    assert.equal(host._tkDevFirePrev, false, 'and its held-fire memory, so the next press is fresh');
  } finally { f.host.destroy(); f.tk.destroy(); f.dom.restore(); }
});
