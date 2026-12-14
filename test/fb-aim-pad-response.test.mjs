// FB-004 — aim and pad response are tunable.
//
// Packet done-when: an expo curve exists and is monotonic; the right stick's deadzone is
// its own axis; aim and fly sensitivity scale DERIVED intent only (gp.axes stay the raw
// deadzoned truth); controls.mouse shapes only relative combat-stick motion.
// 'linear' + sensitivity 1 reproduces the shipped numbers exactly.
// Run: node --test test/fb-aim-pad-response.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { setLaneViewport } from '../src/core/inputCapture.js';
import { createPointerRay } from '../src/core/pointerRay.js';
import { toggleAutoTarget } from '../src/combat/autoTargetMode.js';
import { TELEKINESIS_NODE_ID } from '../src/data/pilotRecord.js';
import { dynamicFlightStickRadius } from '../src/systems/dynamicFlightStick.js';
import {
  createGamepad,
  applyRadialDeadzone,
  GAMEPAD_AXIS_CURVES,
  GAMEPAD_OUTER_DEADZONE,
  shapePadAxis,
  shapePadVector,
} from '../src/systems/gamepad.js';
import { input } from '../src/systems/input.js';

// --- Pure shaping ------------------------------------------------------------------

test('the expo curve is monotonic and preserves the stick endpoints', () => {
  assert.deepEqual(GAMEPAD_AXIS_CURVES, ['linear', 'expo']);
  let prev = -Infinity;
  for (let x = -1; x <= 1.0001; x += 0.005) {
    const y = shapePadAxis(x, 'expo', 1);
    assert.ok(y >= prev, `expo must not descend at x=${x}`);
    prev = y;
  }
  assert.equal(shapePadAxis(-1, 'expo'), -1, 'full deflection still reaches -1');
  assert.equal(shapePadAxis(1, 'expo'), 1, 'full deflection still reaches +1');
  // Expo softens the center without moving zero.
  assert.equal(shapePadAxis(0, 'expo'), 0);
  assert.ok(Math.abs(shapePadAxis(0.5, 'expo')) < 0.5, 'expo softens the center');
  assert.ok(shapePadAxis(0.95, 'expo') > shapePadAxis(0.5, 'expo') * 2 * 0.95,
    'the edge still approaches the corner faster than the softened center implies');
});

test('linear + sensitivity 1 is the shipped numbers, bit for bit', () => {
  for (const x of [-1, -0.73, -0.31, 0, 0.42, 0.87, 1]) {
    assert.equal(shapePadAxis(x, 'linear', 1), x);
    const v = shapePadVector(x, -x, 'linear', 1);
    if (x === 0) {
      assert.deepEqual(v, { x: 0, y: 0 }, 'a quiet stick publishes dead zero');
    } else {
      assert.equal(v.x, x);
      assert.equal(v.y, -x);
    }
  }
  // Vector shaping reshapes the magnitude, never the direction.
  const v = shapePadVector(0.3, 0.4, 'expo', 1);
  const dirIn = Math.atan2(0.4, 0.3), dirOut = Math.atan2(v.y, v.x);
  assert.ok(Math.abs(dirOut - dirIn) < 1e-9, 'expo never turns the stick');
  assert.ok(Math.hypot(v.x, v.y) < 0.5, 'expo softens the pushed magnitude');
  // Sensitivity scales derived intent and saturates at ±1 per axis.
  assert.equal(shapePadAxis(0.4, 'linear', 2), 0.8);
  assert.equal(shapePadAxis(0.7, 'linear', 2), 1);
  assert.equal(shapePadAxis(-0.7, 'linear', 2), -1);
});


test('both sticks use a scaled radial deadzone that preserves direction and reaches full before the rim', () => {
  assert.equal(GAMEPAD_OUTER_DEADZONE, 0.05);
  assert.deepEqual(applyRadialDeadzone(0.08, 0.08, 0.12), { x: 0, y: 0, magnitude: 0 },
    'a diagonal inside the inner zone reads zero even when each axis is below it');
  const insideAxesButOutsideCircle = applyRadialDeadzone(0.11, 0.11, 0.12);
  assert.ok(insideAxesButOutsideCircle.magnitude > 0,
    'the radial magnitude, not either axis alone, decides contact');
  const angleIn = Math.atan2(0.11, 0.11);
  const angleOut = Math.atan2(insideAxesButOutsideCircle.y, insideAxesButOutsideCircle.x);
  assert.ok(Math.abs(angleOut - angleIn) < 1e-9, 'direction is preserved');
  const half = applyRadialDeadzone(0.3, 0.4, 0.1);
  assert.ok(Math.abs(Math.hypot(half.x, half.y) - half.magnitude) < 1e-9);
  assert.ok(half.magnitude > 0 && half.magnitude < 1, 'mid-stick scales progressively');
  assert.equal(applyRadialDeadzone(0.95, 0, 0.12).magnitude, 1, 'the outer 5% is already full');
  assert.equal(applyRadialDeadzone(1, 0, 0.12).x, 1);
});

// --- Independent right-stick deadzone -----------------------------------------------

function makePad() {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0, touched: false }));
  return {
    id: 'SpaceFace Synthetic Pad', index: 0, connected: true, mapping: 'standard', timestamp: 1,
    axes: [0, 0, 0, 0], buttons,
    vibrationActuator: { playEffect() { return Promise.resolve('complete'); }, reset() {} },
  };
}
const pad = makePad();
Object.defineProperty(globalThis, 'navigator', {
  value: { getGamepads: () => [pad] }, configurable: true,
});
function makeState(gamepadCfg) {
  return {
    tick: 1, mode: 'flight', playerId: 1,
    player: { tether: { active: false, load: 0 } }, input: {},
    settings: { controls: { gamepad: gamepadCfg }, accessibility: { haptics: 'full' } },
    entities: new Map([[1, { id: 1, type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } }]]),
  };
}

test('the right stick deadzone is an axis of its own', () => {
  const gp = createGamepad({ bus: { on() {}, emit() {} } });
  const state = makeState({ enabled: true, deadzone: 0.10, deadzoneRight: 0.30 });
  pad.axes = [0.2, 0, 0.2, 0];
  gp.tick(1 / 60, state);
  assert.ok(gp.axes.leftX > 0, 'left stick is outside the shared 10% deadzone');
  assert.equal(gp.axes.rightX, 0, 'right stick at the same deflection sits inside its 30% zone');
  pad.axes = [0, 0, 0, 0];
});

test('an absent deadzoneRight inherits the shared deadzone (shipped feel)', () => {
  const gp = createGamepad({ bus: { on() {}, emit() {} } });
  const state = makeState({ enabled: true, deadzone: 0.12 });
  pad.axes = [0.2, 0, 0.2, 0];
  gp.tick(1 / 60, state);
  assert.ok(Math.abs(gp.axes.leftX - gp.axes.rightX) < 1e-9, 'both sticks deadzone identically');
  pad.axes = [0, 0, 0, 0];
});

// --- Derived intent (never the raw axes) --------------------------------------------

const raycastToPlane = (ndc) => ({ x: ndc.x * 100, z: -ndc.y * 100 });

function makeHost(gp) {
  const host = Object.create(input);
  host._keys = Object.create(null);
  host._ndc = { x: 0, y: 0 };
  host._screen = { x: 0, y: 0, active: false };
  host._m0 = host._m1 = host._m2 = false;
  host.helpers = { raycastToPlane };
  host.bus = { emit() {} };
  host.gamepad = gp;
  host.touch = null;
  return host;
}

function flightState() {
  const state = createGameState(4004);
  state.mode = 'flight';
  state.playerId = 1;
  state.ui = { screenStack: [] };
  state.player = { id: 1, targetId: null, tether: { active: false, targetId: null, load: 0 } };
  state.entities = new Map([[1, {
    id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
  }]]);
  return state;
}

function fakeGp(axes, actions = {}) {
  return {
    axes: { leftX: 0, leftY: 0, rightX: 0, rightY: 0, l2: 0, r2: 0, ...axes },
    actions,
    lastActiveTick: 0, lastActiveSeq: 0,
    isConnected() { return true; },
    tick() {},
  };
}

test('fly sensitivity scales derived turn/throttle and leaves the raw axes alone', () => {
  const state = flightState();
  // CONTROLLER-1: the yaw/throttle axes this pins are the legacy 'drive' scheme — under the
  // shipped twin-stick default the left stick is a world-frame drive vector, not a rudder.
  state.settings.controls.gamepad.scheme = 'drive';
  const gp = fakeGp({ leftX: 0.5 });
  const host = makeHost(gp);
  host._movementSource = 'gamepad';
  host.update(1 / 60, state);
  assert.ok(Math.abs(state.input.turnIntent - 0.5) < 1e-9, 'shipped linear response');

  state.settings.controls.gamepad.sensitivityFly = 2;
  host.update(1 / 60, state);
  assert.ok(Math.abs(state.input.turnIntent - 1) < 1e-9, 'sensitivity 2 doubles derived intent');
  assert.equal(gp.axes.leftX, 0.5, 'the raw axis is untouched');

  state.settings.controls.gamepad.curve = 'expo';
  state.settings.controls.gamepad.sensitivityFly = 1;
  host.update(1 / 60, state);
  assert.ok(Math.abs(state.input.turnIntent - shapePadAxis(0.5, 'expo', 1)) < 1e-9,
    'the derived channel follows the expo curve');
});

test('aim sensitivity shapes pad aim intent only', () => {
  const state = flightState();
  const gp = fakeGp({ rightX: 0.6 });
  gp.lastActiveTick = 999; // the pad owns aim this tick
  const host = makeHost(gp);
  host._movementSource = 'gamepad';
  host.update(1 / 60, state);
  // Stick aim publishes through mouseNdc/aimAngle; autoTargetVector is the draw-to-fly channel
  // and stays neutral unless that gesture is live.
  assert.ok(Math.abs(state.input.mouseNdc.x - 0.6) < 1e-9, 'pad aim publishes the aimed axis');
  assert.ok(Math.abs(state.input.aimAngle) < 1e-9, 'aiming straight out the +X nose');

  state.settings.controls.gamepad.sensitivityAim = 0.5;
  state.tick += 1;
  host.update(1 / 60, state);
  assert.ok(Math.abs(state.input.mouseNdc.x - 0.3) < 1e-9,
    'aim sensitivity 0.5 halves the derived aim axis');
  assert.equal(gp.axes.rightX, 0.6, 'the raw aim axis is untouched');
});

test('the cursor ignores sensitivity and invert-Y while combat stick mouse motion scales and flips', (t) => {
  const state = flightState();
  state.settings.controls.mouse = { sensitivity: 3, invertY: true };
  state.settings.controls.gamepad.enabled = false;
  state.player.pilot = { nodes: [TELEKINESIS_NODE_ID] };
  const bus = createBus();
  const host = Object.create(input);
  const previousWindow = globalThis.window;
  globalThis.window = new EventTarget();
  setLaneViewport(1280, 720);
  t.after(() => {
    host.destroy();
    setLaneViewport(null, null);
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  });
  host.init({ state, bus, helpers: { raycastToPlane } });
  const tick = () => { state.tick++; host.update(1 / 60, state); };
  const mouse = (type, fields) => window.dispatchEvent(Object.assign(new Event(type),
    { clientX: 960, clientY: 180 }, fields));
  mouse('mousemove');
  mouse('mousedown', { button: 2 });
  tick();

  const { pointerScreen, aimWorld, mouseNdc, telekinesisEdges } = state.input;
  assert.deepEqual([pointerScreen.x, pointerScreen.y], [960, 180]);
  assert.deepEqual([mouseNdc.x, mouseNdc.y], [0.5, 0.5]);
  assert.deepEqual([aimWorld.x, aimWorld.z], [50, -50], 'guns aim under the drawn pointer');
  assert.deepEqual(telekinesisEdges, [{ kind: 'right', pressed: true, x: 50, z: -50 }]);
  const ray = createPointerRay(raycastToPlane);
  assert.deepEqual(ray.screenToGround(pointerScreen.x, pointerScreen.y, 1280, 720, state),
    { x: 50, z: -50 }, 'the worker and telekinesis projection agrees with the gun');
  mouse('mouseup', { button: 2 });

  toggleAutoTarget(state, bus);
  tick();
  mouse('mousemove', { movementX: 12, movementY: 8 });
  tick();
  const radius = dynamicFlightStickRadius(1280, 720);
  const stick = state.input.autoTargetVector;
  assert.equal(stick.active, true);
  assert.equal(stick.screenX, 36 / radius);
  assert.equal(stick.screenY, -24 / radius);
});

test('fresh defaults carry the shipped feel', () => {
  const state = flightState();
  const gp = state.settings.controls.gamepad;
  assert.equal(gp.curve, 'linear');
  assert.equal(gp.sensitivityAim, 1);
  assert.equal(gp.sensitivityFly, 1);
  assert.equal(gp.deadzoneRight, 0.12, 'right stick starts on the shared deadzone');
  assert.deepEqual(state.settings.controls.mouse, { sensitivity: 1, invertY: false });
});
