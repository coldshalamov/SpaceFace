import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { render } from '../src/render/renderer.js';
import { input, domPointerMoveEvent } from '../src/systems/input.js';
import { flightBearingAngle } from '../src/ui/flightViewProjection.js';
import { padAimReticlePosition } from '../src/ui/uiRoot.js';
import { createBus } from '../src/core/eventBus.js';

const near = (a, b, message) => assert.ok(Math.abs(a - b) < 1e-6, `${message}: ${a} != ${b}`);
function cameraHost(yaw = 0, origin = { x: 700, z: -900 }) {
  const cam = new THREE.PerspectiveCamera(50, 16 / 9, 1, 14000);
  const fx = Math.cos(yaw), fz = Math.sin(yaw);
  cam.position.set(origin.x - fx * 58, 22, origin.z - fz * 58);
  cam.lookAt(origin.x + fx * 36, 0, origin.z + fz * 36);
  const host = Object.assign(Object.create(render), { cam: { obj: cam }, _frameMembrane: null });
  return { host, cam, origin, fx, fz };
}

test('cursor above the chase horizon keeps a finite forward aim at every heading', () => {
  for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const { host, cam, origin, fx, fz } = cameraHost(yaw);
    for (const x of [-0.7, 0, 0.7]) {
      const out = {};
      assert.equal(host.raycastToPlane({ x, y: 1 }, out), out);
      const dx = out.x - origin.x, dz = out.z - origin.z;
      assert.ok(Number.isFinite(dx) && Number.isFinite(dz));
      assert.ok(dx * fx + dz * fz > 1000, 'sky cursor aims down the course, not at world origin');
      const lateral = -fz * dx + fx * dz;
      assert.ok(x === 0 ? Math.abs(lateral) < 1e-6 : lateral * x > 0, 'cursor side is preserved');
      assert.ok(Math.hypot(out.x - cam.position.x, out.z - cam.position.z) <= cam.far + 1e-6);
    }
  }
});

test('ordinary plane hits are exact and horizon aim survives floating-origin rebases', () => {
  const { host, cam } = cameraHost(0);
  const ndc = { x: 0.2, y: -0.3 };
  cam.updateMatrixWorld();
  const ray = new THREE.Raycaster(); ray.setFromCamera(ndc, cam);
  const expected = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
  const actual = host.raycastToPlane(ndc);
  near(actual.x, expected.x, 'ordinary hit x'); near(actual.z, expected.z, 'ordinary hit z');
  const before = host.raycastToPlane({ x: 0.2, y: 1 });
  const shift = { x: 11000, z: -23000 };
  cam.position.x -= shift.x; cam.position.z -= shift.z;
  host._frameMembrane = { toGlobal: (p, out) => Object.assign(out, { x: p.x + shift.x, z: p.z + shift.z }) };
  const after = host.raycastToPlane({ x: 0.2, y: 1 });
  near(before.x, after.x, 'rebased horizon x'); near(before.z, after.z, 'rebased horizon z');
});

test('plane picking updates a turned camera before the next rendered frame', () => {
  const { host, cam, origin } = cameraHost(0);
  host.raycastToPlane({ x: 0, y: 0 });
  cam.position.set(origin.x, 22, origin.z - 58);
  cam.lookAt(origin.x, 0, origin.z + 36);
  const hit = host.raycastToPlane({ x: 0, y: 1 });
  near(hit.x, origin.x, 'turn follows new camera x');
  assert.ok(hit.z > origin.z + 1000, 'new camera matrices drive the aiming ray');
});

function padFixture(yaw, view, touch = false) {
  const previousNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const pad = { connected: true, id: 'chase aim test', index: 0, mapping: 'standard', axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { getGamepads: () => touch ? [] : [pad] } });
  const { host } = cameraHost(yaw, { x: 0, z: 0 });
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: yaw + 0.4, data: {} };
  const state = { mode: 'flight', tick: 1, simTime: 0, entities: new Map([[1, player]]), playerId: 1, player: {},
    settings: { gameplay: { controlScheme: 'pilot', steeringView: view }, controls: {
      bindings: {}, gamepad: { enabled: true, deadzone: 0.1, responseCurve: 'linear' }, touch: { enabled: false } } },
    input: { autoFire: true, actions: {}, aimWorld: { x: 0, z: 0 }, mouseNdc: { x: 0, y: 0 } } };
  const owner = Object.create(input);
  owner.init({ state, bus: createBus(), helpers: {
    raycastToPlane: (ndc, out) => host.raycastToPlane(ndc, out),
    screenToWorldDirection: (axes, out) => host.screenToWorldDirection(axes, out),
  } });
  owner.update(1 / 60, state);
  if (touch) {
    owner.touch = { enabled: true, axes: { leftX: 0, leftY: 0, rightX: 0, rightY: 0 }, actions: {},
      tick() {}, destroy() {}, isConnected: () => true, lastActiveTick: 10, lastActiveSeq: 10 };
  }
  return { state, owner, pad, aim(x, y) {
    state.tick++; state.simTime += 1 / 60;
    if (touch) { owner.touch.axes.rightX = x; owner.touch.axes.rightY = y; }
    else { pad.axes[2] = x; pad.axes[3] = y; }
    owner.update(1 / 60, state);
    return state.input;
  }, dispose() { owner.destroy(); if (previousNavigator) Object.defineProperty(globalThis, 'navigator', previousNavigator); else delete globalThis.navigator; } };
}

for (const touch of [false, true]) {
  test(`${touch ? 'touch' : 'gamepad'} aim follows the live stern camera and preserves raw device axes`, () => {
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const f = padFixture(yaw, 'racing', touch);
      try {
        for (const [x, y] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
          const aim = f.aim(x, y);
          const wantX = Math.cos(yaw) * -y - Math.sin(yaw) * x;
          const wantZ = Math.sin(yaw) * -y + Math.cos(yaw) * x;
          near(Math.cos(aim.aimAngle), wantX, 'camera-relative aim x');
          near(Math.sin(aim.aimAngle), wantZ, 'camera-relative aim z');
          const axes = touch ? f.owner.touch.axes : f.owner.gamepad.axes;
          near(axes.rightX, x, 'raw device x'); near(axes.rightY, y, 'raw device y');
          if (!touch) {
            near(aim.autoTargetVector.worldX, wantX, 'draw-to-fly x');
            near(aim.autoTargetVector.worldZ, wantZ, 'draw-to-fly z');
          }
        }
      } finally { f.dispose(); }
    }
  });
}

test('worker stick, Line and tracker agree with each displayed pose across a reversal', () => {
  const f = padFixture(0, 'racing');
  try {
    const player = f.state.entities.get(1);
    f.owner.helpers.screenToWorldDirection = undefined;
    for (const [mix, yaw, requested] of [[0, Math.PI/2, 'racing'], [.42, .78, 'racing'],
      [.42, .78, 'overhead'], [.26, 1.1, 'overhead'], [0, Math.PI/2, 'overhead']]) {
      f.state.settings.gameplay.steeringView = requested;
      const q = cameraHost(yaw).cam.quaternion;
      f.state.camera = { viewMix: mix, quatX:q.x, quatY:q.y, quatZ:q.z, quatW:q.w };
      for (const [x,y] of [[0,-1], [1,0], [-1,0]]) {
        const i = f.aim(x,y);
        const dx = -y*Math.cos(yaw)-x*Math.sin(yaw), dz = -y*Math.sin(yaw)+x*Math.cos(yaw);
        near(Math.cos(i.aimAngle), dx, 'forward/right x');
        near(Math.sin(i.aimAngle), dz, 'forward/right z');
        near(flightBearingAngle(f.state,player,i.tetherPointer), Math.atan2(x,-y), 'bearing');
      }
    }
  } finally { f.dispose(); }
});

test('mobile bridge aim is already world-space when the worker reads it', () => {
  const f = padFixture(Math.PI/2, 'racing', true);
  try {
    f.owner.touch.mobile = {frame: {axes: f.owner.touch.axes}};
    near(f.aim(0,-1).aimAngle, Math.PI/2, 'no second rotation');
  } finally { f.dispose(); }
});

test('local overhead aim and F use canvas coordinates while the HUD keeps client pixels', () => {
  const f = padFixture(0, 'overhead');
  try {
    f.state.input.autoFire = false;
    f.aim(0, 0);
    const pointerViewport = () => ({ left: 90, top: 30, width: 800, height: 400 });
    f.owner._inputContext.registry = new Map([['ui', { worldObject: { pointerViewport } }]]);
    f.owner.helpers.raycastToPlane = ({ x, y }) => ({ x: 100 * x, z: -100 * y });
    domPointerMoveEvent(f.owner, { clientX: 690, clientY: 130, overFlightCanvas: true });
    const { aimWorld, tetherPointer, pointerScreen } = f.aim(0, 0);
    assert.deepEqual([aimWorld.x, aimWorld.z], [50, -50]);
    assert.deepEqual([tetherPointer.x, tetherPointer.z], [50, -50]);
    assert.deepEqual([pointerScreen.x, pointerScreen.y], [690, 130]);
  } finally { f.dispose(); }
});

test('a stationary mouse keeps its real point through switching until a deliberate move', () => {
  for (const worker of [false,true]) {
    const f = padFixture(0,'overhead');
    try {
      f.state.input.autoFire = false;
      f.state.camera = {viewMix:0};
      f.aim(0,0);
      let point = {x:90,y:12,z:24};
      f.owner.helpers.raycastToPlane = worker ? undefined : () => point;
      f.owner._laneCursorProjection = point;
      const move = x => domPointerMoveEvent(f.owner, {clientX:x,clientY:120,overFlightCanvas:true});
      move(200);
      near(f.aim(0,0).aimWorld.x,90,'first pointer');
      point = f.owner._laneCursorProjection = {x:-30,z:45};
      for (const mix of [.25,.63,.32,0]) {
        f.state.camera.viewMix = mix;
        move(202);
        const i = f.aim(0,0);
        near(i.aimWorld.x,90,'no automatic sweep');
        assert.equal(i.viewAimHeld,true);
        assert.equal(i.aimWorld.y,12);
        const pos = padAimReticlePosition({helpers:{worldToScreen: a=>({x:a.x,y:a.z-a.y,onScreen:true})}}, f.state,1280,720);
        assert.deepEqual(pos,{x:90,y:12});
      }
      move(206);
      near(f.aim(0,0).aimWorld.x,-30,'pilot takes back aim');
      assert.ok(!f.state.input.viewAimHeld);
    } finally { f.dispose(); }
  }
});

test('overhead right-stick aim retains its existing world-axis contract', () => {
  const f = padFixture(Math.PI, 'overhead');
  try {
    near(f.aim(1, 0).aimAngle, 0, 'overhead right');
    near(f.aim(0, -1).aimAngle, Math.PI / 2, 'overhead up');
  } finally { f.dispose(); }
});

test('twin-stick chase banks and pitches independently of aim, then restores overhead drive', () => {
  for (const yaw of [0, .77]) {
    const f = padFixture(yaw, 'racing');
    try {
      f.state.settings.controls.gamepad.scheme = 'twinstick';
      f.state.input.autoFire = false;
      const p = f.state.entities.get(1);
      const axes = [[0, -1], [0, 1], [-1, 0], [1, 0]];
      for (const [x, y] of axes) {
        f.pad.axes[0] = x; f.pad.axes[1] = y;
        for (const [rightX, rightY, angle] of [[0, -1, yaw], [1, 0, yaw + Math.PI / 2]]) {
          const inp = f.aim(rightX, rightY);
          near(inp.aimAngle, angle, 'right stick follows camera');
          near(inp.pitchIntent, y, 'push dives, pull climbs');
          near(inp.turnIntent, x, 'left stick alone turns');
          near(inp.moveX, 0, 'bank does not strafe');
          near(inp.moveZ, 0, 'pitch does not reverse or thrust');
          assert.equal(inp.brake, false);
        }
      }
      f.state.settings.gameplay.steeringView = 'overhead';
      for (const [x, y] of axes) {
        f.pad.axes[0] = x; f.pad.axes[1] = y;
        const inp = f.aim(0, -1);
        assert.equal(inp.pitchIntent, undefined);
        near(inp.moveZ * Math.cos(p.rot) - inp.moveX * Math.sin(p.rot), x, 'overhead drive x');
        near(inp.moveZ * Math.sin(p.rot) + inp.moveX * Math.cos(p.rot), -y, 'overhead drive z');
      }
    } finally { f.dispose(); }
  }
});

test('a view change cannot carry the old hull’s held aim across a new occupant or focus loss', () => {
  const f = padFixture(0, 'overhead');
  try {
    f.state.input.autoFire = false;
    f.state.camera = { viewMix: 0 };
    f.aim(0, 0);
    let x = 90;
    f.owner.helpers.raycastToPlane = () => ({ x, z: 24 });
    domPointerMoveEvent(f.owner, { clientX: 200, clientY: 120, overFlightCanvas: true });
    f.aim(0, 0);
    f.state.camera.viewMix = 0.25;
    x = -30;
    assert.equal(f.aim(0, 0).viewAimHeld, true);
    f.state.entities.get(1).occupantGeneration = 2;
    near(f.aim(0, 0).aimWorld.x, -30, 'replacement hull sees current projection');
    assert.ok(!f.state.input.viewAimHeld);
    f.state.camera.viewMix = 0.5;
    assert.equal(f.aim(0, 0).viewAimHeld, true);
    f.owner.releaseHeldControls('blur');
    assert.ok(!f.state.input.viewAimHeld);
  } finally { f.dispose(); }
});
