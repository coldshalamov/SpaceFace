import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { applyFlightKeyEvent, input } from '../src/systems/input.js';
import { bindFlightInput, flightMouseDownDescriptor } from '../src/core/inputCapture.js';
import { shouldNeutralizeFlightInput } from '../src/data/inputCapturePredicates.js';
import { createMasslineInputGrammar } from '../src/systems/masslineInputGrammar.js';
import { createLaneTouchReducer } from '../src/systems/mobile/laneTouchReducer.js';
import { FakeEventTarget, installFakeInputDom } from './helpers/inputDom.mjs';

function makeDomInputState() {
  return {
    mode: 'flight',
    playerId: 1,
    entities: new Map(),
    input: {
      blocked: false,
      pointerScreen: { x: 0, y: 0, active: false },
      actions: {},
    },
    settings: {
      gameplay: { controlScheme: 'pilot' },
      controls: {
        bindings: {},
        gamepad: { enabled: false },
        touch: { enabled: false },
      },
    },
  };
}

function workerMouse(t) {
  const dom = installFakeInputDom();
  const state = makeDomInputState(), bus = createBus(), host = Object.create(input);
  host.init({ state, bus, helpers: {} });
  const canvas = dom.canvasTarget;
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600 });
  let cursor, hit = null;
  const rays = [], events = [];
  const project = (x = cursor?.clientX, y = cursor?.clientY) => {
    rays.push([x, y]);
    return hit;
  };
  const unbind = bindFlightInput({
    state, bus, workerLane: true, captureWorld: project, cursorAim: project,
    beforeMouseEdge(position) { cursor = position; },
    emit(d) { events.push(d); host.ingestLaneDomEvent(d); },
  });
  t.after(() => { unbind(); host.destroy(); dom.restore(); });
  return {
    state, host, rays, events, canvas, win: dom.windowTarget, cursor: () => cursor,
    down(button = 0) { canvas.dispatch('mousedown', { button, target: canvas, clientX: 640, clientY: 120 }); },
    up(button = 0, x = 640) { dom.windowTarget.dispatch('mouseup', { button, target: canvas, clientX: x, clientY: 120 }); },
    aim(world) { hit = world; },
  };
}

test('a passive HUD press gets flight capture and keeps firing during a held trip outside', t => {
  const mouse = workerMouse(t);
  const captured = [];
  mouse.canvas.setPointerCapture = id => captured.push(id);
  const press = { pointerId: 8, pointerType: 'mouse', isTrusted: true, target: {},
    clientX: 610, clientY: 100, button: 0, buttons: 1 };
  mouse.win.dispatch('pointerdown', { ...press, pointerType: 'touch' });
  mouse.win.dispatch('pointerdown', { ...press, isTrusted: false });
  mouse.win.dispatch('pointerdown', { ...press, target: { closest: selector => selector.includes('button') } });
  mouse.win.dispatch('pointerdown', { ...press });
  assert.deepEqual(captured, [8]);
  mouse.win.dispatch('mousedown', { ...press });
  mouse.win.dispatch('pointerout', { ...press, relatedTarget: null });
  mouse.win.dispatch('pointerover', { ...press });
  assert.equal(mouse.host._m0, true);
  mouse.win.dispatch('pointerup', { ...press, buttons: 0 });
  mouse.up();
  assert.equal(mouse.host._m0, false);
  assert.equal(mouse.events.some(e => e.cancelMouse), false);
});

test('without capture a missed mouse release is noticed on return, without a dead first click', t => {
  const mouse = workerMouse(t);
  const press = { pointerId: 8, pointerType: 'mouse', isTrusted: true, target: {},
    clientX: 610, clientY: 100, button: 0, buttons: 1 };
  mouse.win.dispatch('pointerdown', { ...press });
  mouse.win.dispatch('mousedown', { ...press });
  mouse.win.dispatch('pointerout', { ...press, relatedTarget: null });
  const back = { ...press, buttons: 0 };
  for (const other of [{ pointerType: 'touch' }, { pointerType: 'pen' }, { pointerId: 9 },
    { isTrusted: false }, { sourceCapabilities: { firesTouchEvents: true } }]) {
    mouse.win.dispatch('pointerover', { ...back, ...other });
    mouse.win.dispatch('pointermove', { ...back, ...other });
  }
  assert.equal(mouse.host._m0, true);
  mouse.win.dispatch('pointerover', { ...back });
  assert.equal(mouse.host._m0, false);
  mouse.win.dispatch('pointermove', { ...back });
  assert.equal(mouse.events.filter(e => e.cancelMouse).length, 1);
  mouse.down();
  assert.equal(mouse.host._m0, true);
  mouse.win.dispatch('pointerout', { ...press, relatedTarget: null });
  mouse.win.dispatch('pointermove', { ...press });
  assert.equal(mouse.host._m0, true);
  mouse.win.dispatch('pointermove', { ...back });
  assert.equal(mouse.host._m0, false, 'a return can arrive as movement alone');
  mouse.up();
});

test('worker click misses project once per edge and a hit carries release coordinates and the picked life', t => {
  const mouse = workerMouse(t);
  mouse.down(); mouse.up();
  assert.deepEqual(mouse.rays, [[640, 120], [640, 120]]);
  mouse.aim({ x: 42, z: -17, pickId: 91, pickGeneration: 3 });
  mouse.down(); mouse.up(0, 642);
  assert.equal(mouse.rays.length, 4);
  assert.equal(mouse.events.at(-1).tap, true);
  assert.deepEqual(mouse.host._laneTetherPointer,
    { x: 42, z: -17, active: true, screenX: 642, screenY: 120, pickId: 91, pickGeneration: 3 });
});

test('a modal mouseup releases fire without seating a new cursor on the world behind the screen', t => {
  const mouse = workerMouse(t);
  mouse.aim({ x: 9, z: -6 });
  mouse.down();
  assert.equal(mouse.host._m0, true);
  const cursor = mouse.cursor();
  mouse.state.ui = { screenStack: ['pause'] };
  mouse.aim({ x: 42, z: -17 });
  mouse.up(0, 100);
  assert.equal(mouse.host._m0, false);
  assert.equal(mouse.rays.length, 1, 'no projection for a blocked release');
  assert.equal(mouse.cursor(), cursor, 'the next worker frame retains the flight pointer');
  assert.equal(mouse.events.at(-1).modalBlocked, true);
  assert.equal(mouse.events.at(-1).neutralize, true);
  assert.equal(mouse.events.at(-1).cursorWorld, undefined);
  assert.deepEqual(mouse.host._laneCursorProjection, { x: 9, z: -6 });
  assert.equal(mouse.host._laneTetherPointer.screenX, 640);
});

test('a right drag out of bounds keeps its endpoint without making it a Rope target', t => {
  const mouse = workerMouse(t);
  mouse.aim({ x: 20, z: 40 });
  mouse.down(2);
  mouse.aim({ x: 200, z: 60 });
  mouse.up(2, 900);
  assert.deepEqual(mouse.rays, [[640, 120], [900, 120]]);
  assert.deepEqual(mouse.host._laneCursorProjection, { x: 200, z: 60 });
  assert.equal(mouse.host._laneTetherPointer, null);
});

test('flight pointer listeners move to the replacement canvas and dispose with the input owner', () => {
  const dom = installFakeInputDom();
  const host = Object.create(input);
  const bus = createBus();
  const replacement = new FakeEventTarget();
  const replaced = { previousCanvas: dom.canvasTarget, canvas: replacement };
  const press = (canvas, target = canvas) => {
    canvas.dispatch('mousedown', { button: 0, target, clientX: 640, clientY: 400 });
  };
  try {
    host.init({ state: makeDomInputState(), bus, helpers: {} });
    bus.emit('render:canvas-replaced', replaced);
    bus.emit('render:canvas-replaced', replaced);
    for (const type of ['mousedown', 'contextmenu']) {
      assert.equal(dom.canvasTarget.listenerCount(type), 0);
      assert.equal(replacement.listenerCount(type), 1);
    }
    press(dom.canvasTarget);
    press(replacement, { closest: () => ({}) });
    assert.equal(host._m0, false);
    assert.equal(host._keyEdgeQueue?.length ?? 0, 0);
    press(replacement);
    press(replacement);
    assert.equal(host._m0, true);
    assert.deepEqual(host._keyEdgeQueue.map(({ action }) => action), ['fire']);
    dom.windowTarget.dispatch('mouseup', { button: 0 });
    assert.equal(host._m0, false);

    host.destroy();
    bus.emit('render:canvas-replaced', { previousCanvas: replacement, canvas: dom.canvasTarget });
    for (const type of ['mousedown', 'contextmenu']) {
      assert.equal(dom.canvasTarget.listenerCount(type), 0);
      assert.equal(replacement.listenerCount(type), 0);
    }
  } finally {
    if (host._initialized) host.destroy();
    dom.restore();
  }
});

test('a restored graphics context re-arms movement repeats and requires a fresh Line press', () => {
  const host = Object.create(input);
  const state = makeDomInputState();
  host.init({ state, bus: { emit() {} }, helpers: {} });
  try {
    assert.equal(applyFlightKeyEvent(host, { code: 'KeyF', pressed: true }), true);
    host.releaseHeldControls('graphics-context-lost');
    assert.equal(applyFlightKeyEvent(host, { code: 'KeyF', pressed: true, repeat: true }), false);
    assert.equal(host._keys.KeyF, false);
    assert.equal(host._keyEdgeQueue.length, 0);
    assert.equal(applyFlightKeyEvent(host, { code: 'KeyW', pressed: true, repeat: true }), true);
    applyFlightKeyEvent(host, { code: 'KeyF', pressed: false });
    const press = { code: 'KeyF', pressed: true, tetherAttachment: null, tetherPreview: { displayed: true } };
    assert.equal(applyFlightKeyEvent(host, press), true);
    assert.equal(host._keyEdgeQueue[0].tetherPreview, press.tetherPreview);
  } finally { host.destroy(); }
});

test('right mouse is telekinesis, not the Line: no tether edge from the right button', () => {
  const host = Object.create(input);
  const state = makeDomInputState();
  host.init({ state, bus: { emit() {} }, helpers: {} });
  try {
    host.ingestLaneDomEvent(flightMouseDownDescriptor(
      { button: 2, timeStamp: 1000 }, null, { clientX: 640, clientY: 400 }, state,
    ));
    host.ingestLaneDomEvent({ type: 'mouseup', button: 2, timeStamp: 1080 });
    assert.equal(host._keyEdgeQueue?.length ?? 0, 0, 'the Line is F, pad LT and the touch key only');
  } finally { host.destroy(); }
});

test('a buffered F keeps the displayed catch or cut even if the scene changes before the next tick', () => {
  for (const attachment of [null, { targetId: 31, occupantGeneration: 2 }]) {
    const host = Object.create(input);
    const state = makeDomInputState();
    Object.assign(state.input, { mouseNdc: { x: 0, y: 0 }, aimWorld: { x: 1, z: 2 }, aimAngle: 0 });
    host.init({ state, bus: createBus(), helpers: {} });
    try {
      state.input.blocked = true;
      const preview = { displayed: true, aim: { x: 15, z: 17, active: true } };
      applyFlightKeyEvent(host, { code: 'KeyF', pressed: true, tetherAttachment: attachment, tetherPreview: preview });
      assert.equal(host._edgeBuffer.size(), 1);
      state.input.blocked = false;
      host.update(1 / 60, state);
      const actions = state.input.actions;
      assert.equal(actions.tetherFire, !attachment, 'a cut cannot grab something else after the line breaks');
      if (!attachment) assert.deepEqual(actions.tetherPreview, preview);
    } finally { host.destroy(); }
  }
});

test('a full discrete flight queue faults and releases every held control', () => {
  const host = Object.create(input);
  const state = makeDomInputState();
  host.init({ state, bus: { emit() {} }, helpers: {} });
  try {
    applyFlightKeyEvent(host, { code: 'KeyW', pressed: true });
    for (let i = 0; i < 64; i++) {
      assert.equal(applyFlightKeyEvent(host, { code: 'KeyF', pressed: i % 2 === 0 }), true);
    }
    assert.equal(applyFlightKeyEvent(host, { code: 'KeyF', pressed: true }), false);
    assert.equal(host._keys.KeyF, false);
    assert.equal(host._keys.KeyW, false);
    assert.equal(host._keyEdgeQueue.length, 0);
    assert.throws(() => host.update(1 / 60, state), /Flight action capacity exceeded at tether/);
  } finally { host.destroy(); }
});

test('DOM input init is idempotent and destroy removes only owned listeners', () => {
  const dom = installFakeInputDom();
  const host = Object.create(input);
  const state = makeDomInputState();
  const ctx = { state, bus: { emit() {} }, helpers: {} };
  const foreignKeydown = () => {};
  dom.windowTarget.addEventListener('keydown', foreignKeydown);

  try {
    host.init(ctx);
    host.init(ctx);

    for (const type of ['resize', 'keydown', 'keyup', 'blur', 'mousemove', 'pointermove', 'mouseup', 'pointercancel']) {
      assert.equal(dom.windowTarget.listenerCount(type), type === 'keydown' ? 2 : 1, type);
    }
    assert.equal(dom.canvasTarget.listenerCount('mousedown'), 1);
    assert.equal(dom.canvasTarget.listenerCount('contextmenu'), 1);

    dom.windowTarget.dispatch('keydown', { code: 'KeyW', target: null });
    dom.canvasTarget.dispatch('mousedown', { button: 0, target: dom.canvasTarget, clientX: 640, clientY: 400 });
    assert.equal(host._keys.KeyW, true);
    assert.equal(host._m0, true);
    assert.equal(host._screen.active, true);
    assert.equal(state.input.pointerScreen.active, true);

    const contextMenu = { target: dom.canvasTarget, defaultPrevented: false };
    dom.canvasTarget.dispatch('contextmenu', contextMenu);
    assert.equal(contextMenu.defaultPrevented, true);

    dom.windowTarget.dispatch('blur');
    assert.equal(host._keys.KeyW, false);
    assert.equal(host._m0, false);
    assert.equal(host._screen.active, false);
    assert.equal(state.input.pointerScreen.active, false);

    host.destroy();
    assert.equal(host._domAdapterAttached, false);
    for (const type of ['resize', 'keyup', 'blur', 'mousemove', 'pointermove', 'mouseup', 'pointercancel']) {
      assert.equal(dom.windowTarget.listenerCount(type), 0, type);
    }
    assert.equal(dom.windowTarget.listenerCount('keydown'), 1, 'foreign keydown listener survives');
    assert.equal(dom.canvasTarget.listenerCount('mousedown'), 0);
    assert.equal(dom.canvasTarget.listenerCount('contextmenu'), 0);

    host.init(ctx);
    for (const type of ['resize', 'keydown', 'keyup', 'blur', 'mousemove', 'pointermove', 'mouseup', 'pointercancel']) {
      assert.equal(dom.windowTarget.listenerCount(type), type === 'keydown' ? 2 : 1, type);
    }
    assert.equal(dom.canvasTarget.listenerCount('mousedown'), 1);
    assert.equal(dom.canvasTarget.listenerCount('contextmenu'), 1);
    host.destroy();
  } finally {
    dom.restore();
  }
});

test('back and forward belong to a flight press until release, even off the glass', () => {
  const dom = installFakeInputDom();
  const host = Object.create(input);
  const press = button => ({ button, target: dom.canvasTarget, clientX: 640, clientY: 400 });
  try {
    host.init({ state: makeDomInputState(), bus: { emit() {} }, helpers: {} });
    assert.equal(dom.canvasTarget.listenerCount('auxclick'), 1);
    for (const button of [3, 4]) {
      const down = press(button);
      dom.canvasTarget.dispatch('mousedown', down);
      assert.equal(down.defaultPrevented, true);
      const up = { button, clientX: -1, clientY: -1 };
      dom.windowTarget.dispatch('mouseup', up);
      assert.equal(up.defaultPrevented, true);
      const click = press(button);
      dom.canvasTarget.dispatch('auxclick', click);
      assert.equal(click.defaultPrevented, true);
      const outside = { button, defaultPrevented: false };
      dom.windowTarget.dispatch('mouseup', outside);
      assert.equal(outside.defaultPrevented, false);
      dom.canvasTarget.dispatch('mousedown', press(button));
      dom.windowTarget.dispatch('blur');
      dom.windowTarget.dispatch('mouseup', outside);
      assert.equal(outside.defaultPrevented, false, 'a lost thumb press cannot swallow a later release');
    }
    host.destroy();
    assert.equal(dom.canvasTarget.listenerCount('auxclick'), 0);
  } finally {
    host.destroy();
    dom.restore();
  }
});

test('flight input fence neutralizes controls while a drill approach owns the handoff', () => {
  const state = { mode: 'flight', ui: { screenStack: [] }, input: { blocked: false } };
  assert.equal(shouldNeutralizeFlightInput(state, false), false);

  state.input.blocked = true;
  assert.equal(shouldNeutralizeFlightInput(state, false), true);

  state.input.blocked = false;
  assert.equal(shouldNeutralizeFlightInput(state, true), true);
  assert.equal(shouldNeutralizeFlightInput({ ...state, ui: { screenStack: ['drill'] } }, false), true);
});

test('input lifecycle owner releases keyboard, pointer, gamepad, and touch holds', () => {
  const host = Object.create(input);
  const grammarResetBlocks = [];
  let gamepadResets = 0;
  host._keys = { KeyW: true, ShiftLeft: true, Mouse4: true, Mouse5: true };
  host._m0 = true;
  host._m1 = true;
  // (_prevM1 is gone with the hull burst's middle-click trigger: the upgrade rides the boost now,
  // so the middle button keeps no previous-frame flag.)
  host._kbmActivityPending = true;
  host._travelEdge = true;
  host._cmHeld = true;
  host._gamepadLifecycleQuarantine = null;
  host._edgePrev = { cruise: true, tether: true };
  host._masslineGrammar = { reset(block) { grammarResetBlocks.push(block); } };
  host.gamepad = {
    _prev: { massline: true, countermeasure: true },
    _resetState() { gamepadResets++; },
  };
  // The touch device input builds in play: the phone deck's worker-lane reducer, holding a thumb on
  // the stick, the gun and Boost as the deck's own frame left it.
  host.touch = createLaneTouchReducer();
  host.touch.applyLaneFrame({
    active: true,
    axes: { leftX: 1, leftY: -1, rightX: 0.5, rightY: -0.5, heading: Math.PI / 4 },
    actions: { fire: true, boost: true },
    activityPending: true,
  });
  assert.equal(host.touch.actions.fire.held, true, 'the deck frame holds fire before the release');
  assert.equal(host.touch.axes.heading, Math.PI / 4);

  host.releaseHeldControls('hidden');

  assert.deepEqual(host._keys, { KeyW: false, ShiftLeft: false, Mouse4: false, Mouse5: false });
  assert.equal(host._m0, false);
  assert.equal(host._m1, false);
  assert.equal(host._kbmActivityPending, false);
  assert.equal(host._travelEdge, false);
  assert.equal(host._cmHeld, false);
  assert.deepEqual(host._gamepadLifecycleQuarantine, {
    massline: true,
    countermeasure: true,
    travelBurn: true,
    autoTarget: true,
    // The five powers (owner 2026-10-22) are the pad's ordnance and field verbs now.
    shove: true,
    bomb: true,
    cycleBomb: true,
    // FB-003 chord verbs carry the same neutral-sample guarantee.
    scanPulse: true,
    cruise: true,
    deployBeacon: true,
    deployShieldPylon: true,
    pin: true,
    pull: true,
    rig: true,
    siteBeam: true,
    cloak: true,
    jettisonLot: true,
    breakRoll: true,
    // The Gyre Snare pad chord (LB+Y) is a held verb: a grip carried across a dock or
    // tab-hide stays quarantined until a connected neutral sample.
    gyreSnare: true, reelIn: true, reelOut: true,
    // Continuous pad flight controls retain raw samples but cannot become authoritative
    // again until their connected neutral sample proves a release.
    fire: true,
    mine: true,
    boost: true,
    brake: true,
    leftStick: true,
    rightStick: true,
  });
  assert.deepEqual(host._edgePrev, { cruise: false, tether: false });
  assert.deepEqual(grammarResetBlocks, [undefined]);
  assert.equal(gamepadResets, 1);
  assert.deepEqual(host.gamepad._prev, { massline: true, countermeasure: true });
  assert.deepEqual(host.touch.axes, { leftX: 0, leftY: 0, rightX: 0, rightY: 0, heading: null });
  assert.deepEqual(host.touch._btnHeld, {});
  assert.deepEqual(host.touch._btnPulse, {});
  assert.equal(host.touch._activityPending, false);
  assert.deepEqual({ ...host.touch.actions }, {
    fire: { held: false, pressed: false, released: false, value: 0 },
    boost: { held: false, pressed: false, released: false, value: 0 },
  });
});

test('gamepad lifecycle quarantine waits for a connected neutral sample without blocking keyboard', () => {
  const host = Object.create(input);
  host._cmHeld = false;
  host._gamepadLifecycleQuarantine = {
    massline: true,
    countermeasure: true,
    travelBurn: true,
    autoTarget: true,
  };
  const actions = {
    massline: { held: false },
    countermeasure: { held: false },
    travelBurn: { held: false },
    autoTarget: { held: false },
  };

  host._refreshGamepadLifecycleQuarantine({ isConnected: () => false, actions });
  assert.equal(host._gamepadLifecycleActionAllowed('countermeasure'), false,
    'a missing pad is not proof that the physical button was released');

  const heldActions = {
    massline: { held: true },
    countermeasure: { held: true },
    travelBurn: { held: true },
    autoTarget: { held: true },
  };
  host._refreshGamepadLifecycleQuarantine({ isConnected: () => true, actions: heldActions });
  assert.equal(host._gamepadLifecycleActionAllowed('massline'), false,
    'a reconnected held pad remains quarantined');

  const inp = { deployCountermeasure: false };
  host._updateCountermeasureHold(true, inp);
  assert.equal(inp.deployCountermeasure, true,
    'a fresh keyboard press remains authoritative while the gamepad is quarantined');
  host._updateCountermeasureHold(false, inp);

  host._refreshGamepadLifecycleQuarantine({ isConnected: () => true, actions });
  assert.equal(host._gamepadLifecycleActionAllowed('massline'), true);
  assert.equal(host._gamepadLifecycleActionAllowed('countermeasure'), true);
  assert.equal(host._gamepadLifecycleActionAllowed('travelBurn'), true);
  assert.equal(host._gamepadLifecycleActionAllowed('autoTarget'), true);
});

test('gamepad lifecycle quarantine protects the detonation edge after resume', () => {
  const host = Object.create(input);
  host._keys = {};
  host._edgePrev = {};
  host.gamepad = null;
  host.touch = null;

  // SHOVE carries the detonation since the five powers (its pad seats are Y and D-Pad Down).
  host.releaseHeldControls('hidden');
  assert.equal(host._gamepadLifecycleActionAllowed('shove'), false,
    'a resumed held D-pad-down must not detonate ordnance');

  const connected = { isConnected: () => true };
  host._refreshGamepadLifecycleQuarantine(connected);
  assert.equal(host._gamepadLifecycleActionAllowed('shove'), false,
    'a missing action sample is not proof that the detonation button was released');

  connected.actions = { shove: { held: true } };
  host._refreshGamepadLifecycleQuarantine(connected);
  assert.equal(host._gamepadLifecycleActionAllowed('shove'), false,
    'a reconnected held detonation button remains quarantined');

  connected.actions.shove.held = false;
  host._refreshGamepadLifecycleQuarantine(connected);
  assert.equal(host._gamepadLifecycleActionAllowed('shove'), true,
    'a connected neutral sample releases the detonation quarantine');
});

test('input release preserves the committed Massline packet before resetting grammar state', () => {
  const grammar = createMasslineInputGrammar();
  const published = grammar.step(1 / 60, {
    held: true,
    attached: false,
    source: 'gamepad',
  });
  const committed = { ...published };
  const host = Object.create(input);
  host._keys = {};
  host._masslineGrammar = grammar;
  host.state = {
    input: {
      actions: {
        massline: published,
        tetherFire: published.latch,
      },
    },
  };
  host.gamepad = null;
  host.touch = null;

  host.releaseHeldControls('hidden');

  assert.deepEqual(host.state.input.actions.massline, committed);
  assert.notEqual(host.state.input.actions.massline, grammar.command);
  assert.equal(host.state.input.actions.tetherFire, true);
  assert.equal(grammar.command.latch, false);
});

test('Massline grammar can block a physically held source until release', () => {
  const grammar = createMasslineInputGrammar();
  assert.equal(grammar.step(1 / 60, { held: true, attached: false, source: 'gamepad' }).latch, true);

  grammar.reset(true);
  assert.equal(grammar.step(1 / 60, { held: true, attached: false, source: 'gamepad' }).latch, false);
  grammar.step(1 / 60, { held: false, attached: false, source: null });
  assert.equal(grammar.step(1 / 60, { held: true, attached: false, source: 'gamepad' }).latch, true);
});

test('pointer cancel drops a held fire and the committed thrust before the next tick', () => {
  const dom = installFakeInputDom();
  const host = Object.create(input);
  const state = makeDomInputState();
  state.input.moveX = 1;
  state.input.moveZ = 1;
  state.input.fire = true;
  state.input.brake = true;
  const ctx = { state, bus: { emit() {} }, helpers: {} };
  try {
    host.init(ctx);
    host._m0 = true;
    host._keys.KeyW = true;
    dom.windowTarget.dispatch('pointercancel');
    assert.equal(host._m0, false);
    assert.equal(host._keys.KeyW, false);
    assert.equal(state.input.moveX, 0);
    assert.equal(state.input.moveZ, 0);
    assert.equal(state.input.fire, false);
    assert.equal(state.input.brake, false);
    host.destroy();
  } finally {
    dom.restore();
  }
});

test('same-frame remapped taps survive release exactly once and focus loss cancels buffered actions', () => {
  const dom = installFakeInputDom();
  const host = Object.create(input);
  const state = makeDomInputState();
  Object.assign(state.input, { mouseNdc:{x:0,y:0}, aimWorld:{x:0,z:0}, aimAngle:0 });
  Object.assign(state, { ui:{screenStack:[]}, tick: 1, simTime: 0 });
  state.settings.controls.bindings = { countermeasure: ['Quote'], scoop: ['Semicolon'] };
  const key = (code, down) => dom.windowTarget.dispatch(down ? 'keydown' : 'keyup', { code, target:null });
  try {
    host.init({ state, bus:createBus(), helpers:{} });
    for (const code of ['Quote', 'Quote', 'Semicolon']) { key(code, true); key(code, false); }
    for (let turn = 0; turn < 3; turn++) {
      state.input.deployCountermeasure = false;
      host.update(1 / 60, state);
      assert.equal(state.input.deployCountermeasure, turn < 2);
      assert.equal(state.input.actions.toggleSkimCollector, turn === 0);
      host.commitFlightActions(state.tick++);
    }
    assert.deepEqual(host.takeFlightActionReceipts().map(r => r.action), ['countermeasure', 'countermeasure', 'scoop']);
    state.input.blocked = true;
    applyFlightKeyEvent(host, { code:'Digit2', pressed:true });
    assert.equal(host._edgeBuffer.size(), 1);
    dom.windowTarget.dispatch('blur');
    state.input.blocked = false;
    host.update(1 / 60, state);
    assert.equal(state.input.actions.deployRepulsor, false);
  } finally { host.destroy(); dom.restore(); }
});

test('a hold-to-toggle verb held through a dock does not re-latch on the way back', () => {
  const dom = installFakeInputDom();
  const host = Object.create(input);
  const state = makeDomInputState();
  state.ui = { screenStack: [] };
  state.input.mouseNdc = { x: 0, y: 0 };
  state.input.aimWorld = { x: 0, z: 0 };
  state.input.aimAngle = 0;
  state.input.aimIntentActive = false;
  state.input.autoTargetVector = { active: false, screenX: 0, screenY: 0, worldX: 0, worldZ: 0, magnitude: 0 };
  state.input.autoTargetPath = { points: [], active: false };
  state.settings.accessibility = { holdToToggle: { gyreSnare: true } };
  // G18-02: gyreSnare ships on the wheel, not a key — this profile deliberately rebound it.
  state.settings.controls.bindings = { gyreSnare: ['Quote'] };
  const ctx = { state, bus: { emit() {} }, helpers: {} };
  try {
    host.init(ctx);
    // Quote held BEFORE the screen opens — not a press that wants a toggle.
    dom.windowTarget.dispatch('keydown', { code: 'Quote', target: null });
    host.update(1 / 60, state);
    assert.equal(state.input.actions.gyreSnare, true, 'held key runs the lash');

    state.ui.screenStack.push('station');
    host.update(1 / 60, state);
    assert.equal(state.input.actions.gyreSnare, true,
      'a screen preserves a physically held key — zeroing would synthesize a falling edge ' +
      'that bowls the clump (massline modal-preservation parity)');
    assert.equal(host._holdToggleEdges.gyreSnare, true,
      'the still-held key pins the toggle edge so it cannot re-arm as a fresh press');

    state.ui.screenStack.pop();
    host.update(1 / 60, state);
    assert.equal(state.input.actions.gyreSnare, true,
      'the still-held key is a hold, not a new edge — the verb rides the physical sample');
    dom.windowTarget.dispatch('keyup', { code: 'Quote', target: null });
    host.update(1 / 60, state);
    assert.equal(state.input.actions.gyreSnare, false,
      'releasing after the dock actually drops the beam — no phantom latch left behind');
    host.destroy();
  } finally {
    dom.restore();
  }
});

test('a pad-held gyre chord survives a screen opening — acts.gyreSnare stays latched', () => {
  const dom = installFakeInputDom();
  const host = Object.create(input);
  const state = makeDomInputState();
  state.ui = { screenStack: [] };
  state.input.mouseNdc = { x: 0, y: 0 };
  state.input.aimWorld = { x: 0, z: 0 };
  state.input.aimAngle = 0;
  state.input.aimIntentActive = false;
  state.input.autoTargetVector = { active: false, screenX: 0, screenY: 0, worldX: 0, worldZ: 0, magnitude: 0 };
  state.input.autoTargetPath = { points: [], active: false };
  const ctx = { state, bus: { emit() {} }, helpers: {} };
  try {
    host.init(ctx);
    // The RB+Y chord reports held only through the pad's actions table — the keyboard
    // side never touched Quote. Same modal-preservation contract as the held key.
    host.gamepad = {
      isConnected: () => true,
      actions: { gyreSnare: { held: false, pressed: false, released: false, value: 0 } },
      axes: { leftX: 0, leftY: 0, rightX: 0, rightY: 0 },
      tick() {},
      _resetState() {},
    };
    host.update(1 / 60, state); // connected neutral sample — clears the init quarantine
    assert.equal(host._gamepadLifecycleActionAllowed('gyreSnare'), true,
      'a connected neutral sample re-arms the chord');
    host.gamepad.actions.gyreSnare.held = true;
    host.update(1 / 60, state);
    assert.equal(state.input.actions.gyreSnare, true, 'pad-held chord runs the lash');

    state.ui.screenStack.push('station');
    host.update(1 / 60, state);
    assert.equal(state.input.actions.gyreSnare, true,
      'a screen preserves the pad-held chord — zeroing would bowl the clump mid-modal');
    assert.equal(host._holdToggleEdges.gyreSnare, true,
      'the still-held pad chord pins the toggle edge — same live-sample rule as the key');

    state.ui.screenStack.pop();
    host.update(1 / 60, state);
    assert.equal(state.input.actions.gyreSnare, true, 'the still-held chord rides on the way back');
    host.gamepad.actions.gyreSnare.held = false;
    host.update(1 / 60, state);
    assert.equal(state.input.actions.gyreSnare, false, 'releasing the chord drops the beam');
    host.destroy();
  } finally {
    dom.restore();
  }
});

test('a pad-held gyre chord survives input.blocked — preserved hold, real edge on release', () => {
  const dom = installFakeInputDom();
  const host = Object.create(input);
  const state = makeDomInputState();
  state.ui = { screenStack: [] };
  state.input.mouseNdc = { x: 0, y: 0 };
  state.input.aimWorld = { x: 0, z: 0 };
  state.input.aimAngle = 0;
  state.input.aimIntentActive = false;
  state.input.autoTargetVector = { active: false, screenX: 0, screenY: 0, worldX: 0, worldZ: 0, magnitude: 0 };
  state.input.autoTargetPath = { points: [], active: false };
  const ctx = { state, bus: { emit() {} }, helpers: {} };
  try {
    host.init(ctx);
    host.gamepad = {
      isConnected: () => true,
      actions: { gyreSnare: { held: false, pressed: false, released: false, value: 0 } },
      axes: { leftX: 0, leftY: 0, rightX: 0, rightY: 0 },
      tick() {},
      _resetState() {},
    };
    host.update(1 / 60, state); // connected neutral sample — clears the init quarantine
    host.gamepad.actions.gyreSnare.held = true;
    host.update(1 / 60, state);
    assert.equal(state.input.actions.gyreSnare, true, 'pad-held chord runs the lash');

    // input.blocked is the LIVE modal path — the sim keeps ticking behind it, so
    // the preserve must hold here or the sim sees a phantom release it would
    // defer-bowl the instant the block lifts.
    state.input.blocked = true;
    host.update(1 / 60, state);
    assert.equal(state.input.actions.gyreSnare, true,
      'input.blocked preserves the pad-held chord — the lifecycle quarantine can\'t eat it');
    // A genuine release under the block still reaches the sim as a falling edge —
    // gyreSnare defers it to the first visible tick (pinned in gyreSnare.test.mjs).
    host.gamepad.actions.gyreSnare.held = false;
    host.update(1 / 60, state);
    assert.equal(state.input.actions.gyreSnare, false,
      'a pad release under input.blocked produces the falling edge the sim defers');

    state.input.blocked = false;
    host.update(1 / 60, state);
    assert.equal(state.input.actions.gyreSnare, false,
      'no phantom re-arm on the way back — the released verb stays released');
    host.destroy();
  } finally {
    dom.restore();
  }
});

test('a keyboard-held gyre verb survives a screen opening — preserve is not toggle-only', () => {
  const dom = installFakeInputDom();
  const host = Object.create(input);
  const state = makeDomInputState();
  state.ui = { screenStack: [] };
  state.input.mouseNdc = { x: 0, y: 0 };
  state.input.aimWorld = { x: 0, z: 0 };
  state.input.aimAngle = 0;
  state.input.aimIntentActive = false;
  state.input.autoTargetVector = { active: false, screenX: 0, screenY: 0, worldX: 0, worldZ: 0, magnitude: 0 };
  state.input.autoTargetPath = { points: [], active: false };
  // G18-02: gyreSnare ships on the wheel, not a key — this profile deliberately rebound it.
  state.settings.controls.bindings = { gyreSnare: ['Quote'] };
  const ctx = { state, bus: { emit() {} }, helpers: {} };
  try {
    host.init(ctx);
    // Plain hold (no holdToToggle): the modal-preserve contract must keep the
    // physically held key — zeroing would bowl the clump out from under it.
    dom.windowTarget.dispatch('keydown', { code: 'Quote', target: null });
    host.update(1 / 60, state);
    assert.equal(state.input.actions.gyreSnare, true, 'held key runs the lash');

    state.ui.screenStack.push('station');
    host.update(1 / 60, state);
    assert.equal(state.input.actions.gyreSnare, true,
      'a screen preserves a physically held key — the falling edge would be a phantom bowl');

    state.ui.screenStack.pop();
    host.update(1 / 60, state);
    assert.equal(state.input.actions.gyreSnare, true, 'the still-held key rides on the way back');
    dom.windowTarget.dispatch('keyup', { code: 'Quote', target: null });
    host.update(1 / 60, state);
    assert.equal(state.input.actions.gyreSnare, false, 'releasing drops the beam');
    host.destroy();
  } finally {
    dom.restore();
  }
});
