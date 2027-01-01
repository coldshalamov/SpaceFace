import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { capturePresentedCamera, presentedRaycast } from '../src/render/frameView.js';
import { createPointerRay } from '../src/core/pointerRay.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { laneDomEvent } from '../src/core/simLaneCommands.js';
import { createBus } from '../src/core/eventBus.js';
import { vfx } from '../src/render/vfx.js';
import { beginWorldFrame } from '../src/render/worldFrame.js';

test('chase ray distinguishes a ground intercept from sky on the same cached camera', () => {
  const camera = new THREE.PerspectiveCamera(60, 16/9, .1, 4000);
  camera.position.set(0, 17, 30);
  camera.lookAt(0, 17, 0);
  camera.updateMatrixWorld();
  const state = { render: { camera }, camera: { zoomView: 'racing' } };
  capturePresentedCamera(state);
  const ray = createPointerRay((ndc, out) => presentedRaycast(state, ndc, out));
  const aim = y => ray.screenToGround(640, y, 1280, 720, state, true, 1);
  const ground = aim(540);
  assert.equal(ground.y, 0);
  assert.ok(ground.z < 0);
  assert.equal(aim(540).y, 0);
  assert.equal(aim(180).y, undefined);
  assert.equal(aim(540).y, 0);
  // Keep both the cursor and the displayed picture still across the switch.
  state.camera.zoomView = 'overhead';
  assert.equal(aim(540).y, undefined);
  state.camera.zoomView = 'racing';
  assert.equal(aim(540).y, 0);
  // A steering contract can keep the stern camera with a planar helm.
  state.missions = { active: [{ status: 'active', params: { steerLock: 'racing' } }] };
  assert.equal(aim(540).y, undefined);
  state.missions.active.length = 0;
  assert.equal(aim(540).y, 0);
});

test('free aim and the Line follow the physical cursor regardless of combat stick calibration', () => {
  let seed = 893;
  const random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
  let zoom, pan;
  const ray = createPointerRay((ndc, out) => {
    out.x = ndc.x * zoom + pan;
    out.z = ndc.y * zoom - pan;
    return out;
  });
  for (let i = 0; i < 1000; i++) {
    const mouse = { sensitivity: i % 7 ? random() * 3 : NaN, invertY: random() > 0.5 };
    const state = { settings: { controls: { mouse } }, input: { autoFire: i % 17 === 0 } };
    const w = i % 47 ? 1280 + random() * 1000 : 0, h = i % 49 ? 720 + random() * 500 : 0;
    const x = i % 37 ? w * random() : null, y = h * random();
    const physical = i % 3 === 0;
    zoom = random() * 300; pan = random() * 500;
    const centered = (!physical && state.input.autoFire) || x == null;
    const nx = centered || w <= 0 ? 0 : x / w * 2 - 1;
    const ny = centered || h <= 0 ? 0 : 1 - y / h * 2;
    const point = ray.screenToGround(x, y, w, h, state, physical);
    assert.equal(point.x, nx * zoom + pan);
    assert.equal(point.z, ny * zoom - pan);
  }
});

test('the lane feeds a single camera sample to the telekinesis box and the reticle while panning', async t => {
  let pan = 0, cursorHits = 0;
  const helpers = { raycastToPlane(ndc, out) {
    if (ndc.x === 0.5 && ndc.y === 0.5) cursorHits++;
    out.x = ndc.x * 100 + pan; out.z = ndc.y * 100;
    return out;
  } };
  const state = {
    mode: 'flight', playerId: 1, player: { telekinesis: { phase: 'aim', boxes: [], level: 1 } },
    entities: new Map(), entityList: [], settings: { controls: { mouse: { sensitivity: 3, invertY: true } } }, render: {},
    meta: { seed: 1 }, input: {}, ui: { screenStack: [] }, tick: 0, simTime: 0, accumulator: 0, timeScale: 0.03,
  };
  let receive, init;
  const lane = createSimLaneRuntime({
    state, registry: {}, helpers, bus: createBus(), flags: { lane: 'worker', warnings: [], sab: false },
    channelFactory: () => ({
      post(msg) { if (msg.kind === 'init') init = msg; },
      onMessage(fn) { receive = fn; },
      terminate() {},
    }),
  });
  const previousWindow = globalThis.window, previousDocument = globalThis.document;
  globalThis.window = Object.assign(new EventTarget(), { innerWidth: 1200, innerHeight: 800 });
  globalThis.document = { body: { classList: { contains: c => c === 'sf-flight-pointer' } } };
  const host = { _scene: new THREE.Scene(), helpers, state, _isReduced: () => false, _sustainEffect() {},
    _toLocalXZ(x, z, out) { out.x = x; out.z = z; return out; } };
  t.after(() => {
    host._targetReticle?.dispose(); host._telekinesisVfx?.dispose(); lane.close();
    globalThis.window = previousWindow; globalThis.document = previousDocument;
  });
  receive({ kind: 'ready', seq: init.seq, leanTransport: { enabled: true, renderTable: false } });
  await lane.readyPromise;
  vfx._initTelekinesisVfx.call(host);
  vfx._initTargetReticle.call(host);
  laneDomEvent({ type: 'mousemove', clientX: 900, clientY: 200, overFlightCanvas: true });
  for (pan of [0, 23]) {
    cursorHits = 0;
    beginWorldFrame({ wallDt: 1 / 60, free: true });
    vfx._updateVerbMarks.call(host);
    assert.equal(cursorHits, 1);
    assert.equal(host._telekinesisVfx._debug.cursor.x, 50 + pan);
    assert.equal(host._telekinesisVfx._debug.cursor.z, 50);
    assert.equal(state.render.pointerWorld.x, 50 + pan);
    assert.equal(state.render.pointerWorld.z, 50);
  }
});
