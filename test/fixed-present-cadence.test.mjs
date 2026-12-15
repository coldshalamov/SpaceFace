import assert from 'node:assert/strict';
import test from 'node:test';
import { DirectionalLight } from 'three';
import { createPresentationRunner } from '../src/core/loop.js';
import { mulberry32 } from '../src/core/rng.js';
import { feel } from '../src/render/feel.js';
import { render } from '../src/render/renderer.js';

test('30 fps presents repaint the wake every time and refresh only dirty shadows', (t) => {
  const oldWindow = globalThis.window;
  globalThis.window = { innerWidth: 1280, innerHeight: 720 };
  t.after(() => {
    if (oldWindow === undefined) delete globalThis.window;
    else globalThis.window = oldWindow;
  });
  t.mock.method(Math, 'random', mulberry32(47));
  const player = {
    id: 1, pos: { x: 0, z: 0 }, vel: { x: 180, z: 0 },
    maxSpeed: 150, combatSpeed: 150, flags: { boosting: true },
  };
  const state = {
    mode: 'flight', playerId: player.id, entities: new Map([[player.id, player]]),
    accumulator: 0, timeScale: 1, tick: 0, simTime: 0, input: { actions: {} },
    render: { displayHz: 60 }, settings: { video: { frameCap: 30, vsync: true } },
  };
  let clears = 0, strokes = 0;
  const overlay = Object.assign(Object.create(feel), {
    state, _slOpacity: 0, _slCanvas: { isConnected: true, style: {} },
    _slCtx: {
      clearRect() { clears++; },
      createLinearGradient() { return { addColorStop() {} }; },
      save() {}, transform() {}, beginPath() {}, moveTo() {}, lineTo() {}, restore() {},
      stroke() { strokes++; },
    },
  });
  const light = new DirectionalLight();
  const shadowMap = { autoUpdate: false };
  const world = Object.assign(Object.create(render), {
    state, renderer: { shadowMap }, _keyLight: light,
    _shadowSettingOn: true, _shadowReceiverCount: 1,
    _frameMembrane: { toLocal: pos => pos },
  });

  // Let the cap publish lastPresentDtMs. Hold the follow point after the first
  // draw, then cross shadow texels on consecutive presents with the same timing.
  const frames = [];
  const registry = {
    get() { return null; },
    renderUpdate(presentationFrame) {
      if (frames.length >= 4) player.pos.x += player.vel.x * presentationFrame.worldFrame.wallDt;
      clears = strokes = 0;
      overlay._updateSpeedLines(presentationFrame.worldFrame.wallDt);
      world._preparePresentedShadows(160, false);
      frames.push({ ms: state.render.lastPresentDtMs, clears, strokes,
        map: shadowMap.needsUpdate, light: light.shadow.needsUpdate });
      // Consume the pass as Three and drawPreparedFrame do. A pending request
      // must not be what makes the next moving frame pass.
      shadowMap.needsUpdate = light.shadow.needsUpdate = false;
      world._shadowRefreshScheduled = world._shadowMapDirty = false;
    },
  };
  const worker = {
    clockOwner: 'worker-local', fixedDt: 1 / 60,
    prepareWithoutAdvance() { return { steps: 0, accumulator: 0 }; },
    consumeLatestCompletedTick() { return 0; }, interpolationAlpha() { return 0; },
    setLifecycleGeneration() {}, setClockActive() {}, getDiagnostics() { return {}; },
    close() { return true; },
  };
  let next, now = 0;
  const runner = createPresentationRunner(state, registry, worker, {
    requestFrame(callback) { next = callback; return 1; }, cancelFrame() {},
    nowMs: () => now, visibilityTarget: null, lifecyclePort: null, inputResumeTarget: null,
  });
  t.after(() => runner.close());
  for (let i = 0; i < 20; i++) next(now += 1000 / 60);
  assert.ok(frames.length >= 9);
  // Exclude the forced opening frame and the cap's initial debt.
  for (const [i, frame] of frames.entries()) {
    if (i < 2) continue;
    assert.ok(Math.abs(frame.ms - 1000 / 30) < 0.01, `present ${i}: ${frame.ms} ms`);
    assert.equal(frame.clears, 1, `present ${i} repaints the overlay`);
    assert.ok(frame.strokes > 0, `present ${i} draws the wake`);
    assert.equal(frame.map, i >= 4, `map on present ${i}`);
    assert.equal(frame.light, i >= 4, `light on present ${i}`);
  }
});
