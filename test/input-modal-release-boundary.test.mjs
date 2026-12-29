import test from 'node:test';
import assert from 'node:assert/strict';
import { registerScreenHandler, installCarriedConfirmFence } from '../src/core/inputCapture.js';
import { createUiInput } from '../src/ui/input.js';
import { input } from '../src/systems/input.js';
import { recordDynamicFlightStick, projectDynamicFlightStick } from '../src/systems/dynamicFlightStick.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';

class Events {
  listeners = new Map();
  addEventListener(type, listener, options) {
    const capture = options === true || options?.capture === true;
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push({ listener, capture });
  }
  removeEventListener(type, listener) {
    this.listeners.set(type, (this.listeners.get(type) || []).filter((entry) => entry.listener !== listener));
  }
  dispatch(type, fields = {}, consumeUnderWindow = false) {
    const event = fields.type ? fields : { type, target: null,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.cancelBubble = true; }, ...fields };
    const listeners = [...(this.listeners.get(type) || [])];
    for (const { listener, capture } of listeners) if (capture) listener(event);
    // A document/element handler may stop propagation after the window capture phase.
    if (!consumeUnderWindow && !event.cancelBubble) {
      for (const { listener, capture } of listeners) if (!capture) listener(event);
    }
    return event;
  }
}

function fixture() {
  const originals = new Map();
  const install = (name, value) => {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  };
  const win = new Events();
  const doc = new Events();
  const canvas = new Events();
  doc.body = { classList: { contains: () => false } };
  doc.documentElement = { classList: { add() {}, remove() {} } };
  doc.activeElement = doc.body;
  doc.getElementById = (id) => id === 'gl-canvas' ? canvas : null;
  install('window', win);
  install('document', doc);
  install('innerWidth', 1280);
  install('innerHeight', 800);
  const state = createGameState(821);
  state.mode = 'flight';
  state.ui.screenStack = [];
  // G18-02: cruise moved to the Q context wheel; a saved custom seat on V keeps this test's
  // tap-edge meaningful and exercises the wheel action's rebind path.
  state.settings.controls.bindings = { cruise: ['KeyV'] };
  state.playerId = 1;
  state.entities.set(1, { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0 });
  const host = Object.create(input);
  host.init({ state, bus: createBus(), helpers: { raycastToPlane: () => ({ x: 0, z: 0 }) } });
  const tick = () => { state.tick++; host.update(1 / 60, state); };
  return {
    host, state, win, doc, canvas, tick,
    cleanup() {
      host.destroy();
      for (const [name, original] of originals) {
        if (original) Object.defineProperty(globalThis, name, original);
        else delete globalThis[name];
      }
    },
  };
}

test('Chase receives the subscribed stick through the live input owner and retires it on world changes', t => {
  const f = fixture();
  t.after(() => f.cleanup());
  const { host, state, win } = f;
  const callbacks = [];
  let stopped = 0;
  win.spacefaceTrackpad = { subscribe(read) { callbacks.push(read); return () => stopped++; } };
  const { ui, manager } = keyboardRoute(f);
  t.after(() => ui.dispose());
  Object.assign(state.settings.gameplay, { steeringView: 'racing', chaseTrackpad: 'precision' });
  const frame = () => { ui.tick(1 / 60); f.tick(); };
  const pair = x => [{ id: 1, x, y: 0 }, { id: 2, x: x + 20, y: 0 }];
  frame();
  assert.equal(callbacks.length, 1);
  callbacks[0](pair(0));
  callbacks[0](pair(15));
  frame();
  assert.equal(state.input.turnIntent, 1);
  host.bus.emit('save:loaded', {});
  assert.equal(stopped, 1);
  frame();
  callbacks[0](pair(-15));
  frame();
  assert.equal(state.input.turnIntent, 0, 'a late contact must not steer the new pilot');
  assert.equal(callbacks.length, 2);
  manager.pushScreen('pause');
  frame();
  assert.equal(stopped, 2);
  callbacks[1](pair(0));
  callbacks[1](pair(-20));
  manager.popScreen();
  frame();
  assert.equal(state.input.turnIntent, 0, 'no cached movement from a paused screen');
});

test('a key released inside a modal cannot remain held when flight resumes', () => {
  const f = fixture();
  try {
    f.win.dispatch('keydown', { code: 'KeyW' });
    f.tick();
    assert.equal(f.state.input.moveZ, 1);
    // The modal freezes sim ticks and owns/consumes its keyboard events.
    f.state.ui.screenStack.push('range');
    f.win.dispatch('keyup', { code: 'KeyW' }, true);
    f.state.ui.screenStack.pop();
    f.tick();
    assert.equal(f.state.input.moveZ, 0, 'physical release reaches the flight owner before the modal consumes it');
    f.win.dispatch('keydown', { code: 'KeyW' });
    f.tick();
    assert.equal(f.state.input.moveZ, 1, 'a fresh hold remains usable');
  } finally { f.cleanup(); }
});

test('a rebound legacy arrow drives only its assigned action', () => {
  // Helm-assist: the arrow is the yaw key and always turns (also under thrust); classic keeps its
  // arrow-strafes-under-thrust rule.
  for (const [scheme, formerAction] of [['classic', 'yawLeft'], ['helm-assist', 'yawLeft']]) {
    const f = fixture();
    try {
      const { settings, input: flight } = f.state;
      settings.gameplay.controlScheme = scheme;
      f.win.dispatch('keydown', { code: 'ArrowLeft' });
      f.tick();
      assert.equal(flight.turnIntent, -1, `${scheme}: the stock arrow steers while coasting`);
      f.win.dispatch('keydown', { code: 'KeyW' });
      f.tick();
      if (scheme === 'classic') {
        assert.equal(flight.moveX, -1, `${scheme}: the stock arrow strafes under thrust`);
      } else {
        assert.equal(flight.turnIntent, -1, `${scheme}: the stock arrow still turns under thrust`);
        assert.equal(flight.moveX, 0, `${scheme}: the stock arrow does not strafe`);
      }
      f.win.dispatch('keyup', { code: 'ArrowLeft' });
      f.win.dispatch('keyup', { code: 'KeyW' });

      // A primary bound under the other scheme has no default arrow secondary. The player
      // can then assign that arrow to Boost using the current scheme's rebind grid.
      settings.controls.bindings = { [formerAction]: ['KeyJ'], boost: ['ArrowLeft', 'ShiftRight'] };
      f.win.dispatch('keydown', { code: 'ArrowLeft' });
      f.tick();
      assert.equal(flight.boost, true, `${scheme}: the arrow activates Boost`);
      assert.equal(flight.turnIntent, 0, `${scheme}: the rebound arrow does not steer`);
      f.win.dispatch('keydown', { code: 'KeyW' });
      f.tick();
      assert.equal(flight.moveX, 0, `${scheme}: the rebound arrow does not strafe`);
      f.win.dispatch('keyup', { code: 'ArrowLeft' });
      f.win.dispatch('keyup', { code: 'KeyW' });
      f.tick();
      assert.equal(flight.boost, false, `${scheme}: release ends Boost`);

      f.win.dispatch('keydown', { code: 'KeyJ' });
      f.tick();
      assert.equal(flight.turnIntent, -1, `${scheme}: the alternative movement binding still works`);
    } finally { f.cleanup(); }
  }
});

test('destroy discards a released one-shot edge before the input owner is reinitialized', () => {
  const f = fixture();
  try {
    // A fast tap can be queued between fixed ticks. Focus loss deliberately preserves that tap
    // for the next tick, but teardown has no old-owner tick left to consume it.
    f.win.dispatch('keydown', { code: 'KeyV' });
    f.win.dispatch('keyup', { code: 'KeyV' });
    assert.equal(f.host._keyEdgeQueue.length, 1, 'cruise press waits for the next input sample');

    f.host.destroy();
    f.host.init({ state: f.state, bus: createBus(), helpers: { raycastToPlane: () => ({ x: 0, z: 0 }) } });
    f.tick();

    assert.equal(f.state.input.actions.cruise, false,
      'a tap from the destroyed input owner must not engage cruise in the new owner');
  } finally { f.cleanup(); }
});

test('a mouse released inside a modal cannot keep the gun firing on resume', () => {
  const f = fixture();
  try {
    f.canvas.dispatch('mousedown', { button: 0, target: f.canvas, clientX: 640, clientY: 400 });
    f.tick();
    assert.equal(f.state.input.fire, true);
    f.state.ui.screenStack.push('pause');
    f.win.dispatch('mouseup', { button: 0 }, true);
    f.state.ui.screenStack.pop();
    f.tick();
    assert.equal(f.state.input.fire, false, 'a consumed release cannot become a held gun command');
  } finally { f.cleanup(); }
});

function shoveCombatStick(f) {
  // A flat raycast collapses the camera basis and the stick publishes nothing.
  f.host.helpers = {
    raycastToPlane: (n) => ({ x: (n.x || 0) * 40, z: -(n.y || 0) * 40 }),
    worldToScreen: () => ({ x: 640, y: 400 }),
  };
  f.state.input.autoFire = true;
  f.tick();
  recordDynamicFlightStick(f.host, 90, 0, 1280, 800);
  f.tick();
  assert.equal(f.state.input.autoTargetVector.active, true);
  assert.equal(projectDynamicFlightStick(f.host, 1280, 800).active, true);
}

test('closing the map does not resume a combat-stick shove', () => {
  const f = fixture();
  try {
    shoveCombatStick(f);
    f.state.ui.screenStack.push('map');
    f.tick();
    assert.equal(f.state.input.autoTargetVector.active, false);
    assert.equal(projectDynamicFlightStick(f.host, 1280, 800).magnitude, 0);
    assert.equal(f.state.input.fire, false);
    f.state.ui.screenStack.pop();
    f.tick();
    assert.equal(f.state.input.autoTargetVector.active, false, 'the shove does not resume');
    assert.equal(f.state.input.autoFire, true, 'combat stick stays armed');
    recordDynamicFlightStick(f.host, 90, 0, 1280, 800);
    f.tick();
    assert.equal(f.state.input.autoTargetVector.active, true, 'a fresh shove still steers');
  } finally { f.cleanup(); }
});

test('losing focus drops a combat-stick shove and does not leave the gun firing', () => {
  const f = fixture();
  try {
    shoveCombatStick(f);
    f.state.input.fire = true;
    f.host.releaseHeldControls('window-blur');
    assert.equal(f.state.input.fire, false);
    assert.equal(f.state.input.autoFire, true);
    assert.equal(f.state.input.autoTargetVector.active, false);
    assert.equal(projectDynamicFlightStick(f.host, 1280, 800).magnitude, 0);
    f.tick();
    assert.equal(f.state.input.autoTargetVector.active, false, 'the next flight tick stays neutral');
    recordDynamicFlightStick(f.host, 90, 0, 1280, 800);
    f.tick();
    assert.equal(f.state.input.autoTargetVector.active, true);
  } finally { f.cleanup(); }
});

function keyboardRoute(f) {
  const { state, doc, win, host } = f;
  const stack = state.ui.screenStack;
  const calls = [];
  const manager = {
    top: () => stack.at(-1),
    isOpen: () => stack.length > 0,
    pushScreen(id) {
      stack.push(id);
      host.bus.emit('ui:screenTop', { id });
      if (stack.length === 1) host.bus.emit('sim:pause', {});
    },
    popScreen() {
      stack.pop();
      host.bus.emit('ui:screenTop', { id: stack.at(-1) });
      if (!stack.length) host.bus.emit('sim:resume', {});
    },
    getActiveScreenDef: () => ({
      id: stack.at(-1),
      onKey(e) {
        calls.push([stack.at(-1), e.key]);
        if (e.key === 'Enter' && stack.at(-1) === 'pause') manager.pushScreen('settings');
        return true;
      },
    }),
  };
  const ui = createUiInput({ state, bus: host.bus }, manager);
  function down(code, key, extra = {}) {
    const event = doc.dispatch('keydown', { target: doc.body, code, key, ...extra });
    if (!event.cancelBubble) win.dispatch('keydown', event);
    return event;
  }
  const up = code => win.dispatch('keyup', { code, target: doc.body });
  return { down, up, calls, ui, manager };
}

test('one UI and flight route owns quick taps, carried confirm and the first Tab, F and W after pause', () => {
  const f = fixture();
  const { down, up, calls, ui } = keyboardRoute(f);
  try {
    f.state.settings.controls.bindings.fire = ['Space'];
    down('KeyW', 'w');
    down('Space', ' ');
    f.tick();
    assert.equal(f.state.input.moveZ, 1);
    assert.equal(f.state.input.fire, true);
    down('Escape', 'Escape'); up('Escape');
    assert.equal(f.state.input.moveZ, 0);
    up('KeyW');
    assert.equal(down('Space', ' ', { repeat: true }).defaultPrevented, true);
    down('Enter', 'Enter');
    assert.equal(down('Enter', 'Enter', { repeat: true }).defaultPrevented, true);
    assert.equal(up('Enter').defaultPrevented, true);
    down('Enter', 'Enter'); up('Enter');
    assert.deepEqual(calls, [['pause', 'Enter'], ['settings', 'Enter']]);
    down('KeyF', 'f'); up('KeyF');
    down('Escape', 'Escape'); up('Escape');
    down('Escape', 'Escape'); up('Escape');
    down('Space', ' ', { repeat: true });
    f.tick();
    assert.equal(f.state.input.fire, false);
    assert.equal(up('Space').defaultPrevented, true);
    assert.equal(f.state.input.actions.tetherFire, false);
    assert.equal(f.state.input.moveZ, 0);

    const text = { tagName: 'INPUT' };
    assert.ok(!down('KeyF', 'f', { target: text }).defaultPrevented);
    up('KeyF');
    assert.ok(!down('Tab', 'Tab', { target: text }).defaultPrevented);
    up('Tab');
    f.tick();
    assert.equal(f.state.input.actions.tetherFire, false);
    assert.deepEqual(f.state.input.selectEdges, []);

    assert.equal(down('Tab', 'Tab').defaultPrevented, true);
    down('Tab', 'Tab', { repeat: true }); up('Tab');
    down('KeyF', 'f'); down('KeyF', 'f', { repeat: true }); up('KeyF');
    down('KeyW', 'w');
    f.tick();
    assert.deepEqual(f.state.input.selectEdges.map(e => e.kind), ['tab']);
    assert.equal(f.state.input.actions.tetherFire, true);
    assert.equal(f.state.input.moveZ, 1);
    up('KeyW'); f.tick();
    assert.equal(f.state.input.moveZ, 0);
    assert.equal(f.state.input.actions.tetherFire, false);
    assert.deepEqual(f.state.input.selectEdges, []);
  } finally { ui.dispose(); f.cleanup(); }
});

test('blur and visibility drop held commands without losing a completed tap or firing on repeat', () => {
  const f = fixture();
  try {
    for (const type of ['blur', 'visibilitychange']) {
      const press = (code, repeat = false) => f.win.dispatch('keydown', { code, repeat });
      const release = code => f.win.dispatch('keyup', { code });
      press('KeyW');
      f.canvas.dispatch('mousedown', { target: f.canvas, button: 0, clientX: 600, clientY: 280 });
      f.tick();
      assert.equal(f.state.input.fire, true);
      press('KeyV'); release('KeyV');
      press('Tab'); release('Tab');
      press('KeyF'); press('Tab');
      if (type === 'blur') f.win.dispatch(type);
      else { f.doc.visibilityState = 'hidden'; f.doc.dispatch(type); }
      assert.equal(f.state.input.fire, false);
      assert.equal(f.state.input.moveZ, 0);
      f.doc.visibilityState = 'visible';
      f.win.dispatch('focus');
      press('KeyF', true); press('Tab', true);
      release('KeyF'); release('Tab'); release('KeyW');
      f.win.dispatch('mouseup', { button: 0 });
      f.tick();
      assert.equal(f.state.input.actions.cruise, true);
      assert.equal(f.state.input.actions.tetherFire, false);
      assert.deepEqual(f.state.input.selectEdges.map(edge => edge.kind), ['tab'], 'only the completed tap survives');
      assert.equal(f.state.input.fire, false);
      press('KeyW'); press('KeyF'); release('KeyF');
      f.tick();
      assert.equal(f.state.input.actions.cruise, false);
      assert.equal(f.state.input.actions.tetherFire, true);
      assert.equal(f.state.input.moveZ, 1);
      release('KeyW'); f.tick();
    }
  } finally { f.cleanup(); }
});

test('nested handlers, station fence and re-entry share one disposable set of physical listeners', () => {
  const f = fixture();
  const route = keyboardRoute(f);
  const seen = [];
  const push = name => registerScreenHandler({
    onKeyDown(e) { seen.push([name, e.code]); return true; },
    onWheel() { seen.push([name, 'wheel']); return true; },
  });
  try {
    const first = push('panel');
    const second = push('confirm');
    const fence = installCarriedConfirmFence(f.win);
    route.down('Enter', 'Enter');
    second(); second();
    route.down('Enter', 'Enter', { repeat: true });
    route.up('Enter');
    f.win.dispatch('wheel', { deltaY: 1 });
    route.down('KeyF', 'f'); route.down('KeyF', 'f', { repeat: true }); route.up('KeyF');
    assert.deepEqual(seen, [['confirm', 'Enter'], ['panel', 'wheel'], ['panel', 'KeyF']]);
    f.tick();
    assert.equal(f.state.input.actions.tetherFire, false);
    first(); fence();
    route.ui.dispose();
    f.host.init({ state: f.state, bus: createBus(), helpers: {} });
    const next = keyboardRoute(f);
    for (const type of ['keydown', 'keyup', 'blur', 'focus', 'wheel', 'pointermove', 'mousemove', 'mouseup']) {
      assert.equal(f.win.listeners.get(type).length, 1, type);
    }
    assert.equal(f.doc.listeners.get('visibilitychange').length, 1);
    assert.equal(f.canvas.listeners.get('mousedown').length, 1);
    next.down('KeyF', 'f'); next.up('KeyF');
    f.tick();
    assert.equal(f.state.input.actions.tetherFire, true);
    f.tick();
    assert.equal(f.state.input.actions.tetherFire, false);
    next.ui.dispose();
    f.host.destroy();
    for (const target of [f.win, f.doc, f.canvas]) {
      for (const [type, list] of target.listeners) assert.equal(list.length, 0, type);
    }
  } finally { f.cleanup(); }
});
