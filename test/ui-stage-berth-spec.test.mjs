// Helios's berth window shows its own painted harbour, lit by warm bay lamps. Every other station
// keeps the shared berth spec exactly.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { SpaceRenderGraph, scaleViewportRect } from '../src/render/post/spaceRenderGraph.js';
import { rendererSectorPost } from '../src/render/rendererSectorPost.js';
import { runRenderUpdatePhase } from '../src/core/renderUpdatePhase.js';
import { presentUiStage, releaseWorksBoard, retireUiStageForContextLoss, worksBufferRect, uiStageBerthSpecFor } from '../src/render/uiStage.js';
import { SECTOR_VISUAL_PROFILES, resolveBackgroundSky } from '../src/data/sectorVisualProfiles.js';

const shared = uiStageBerthSpecFor('station_ceres');

test('stations without a look get the shared berth spec untouched', () => {
  for (const id of ['station_ceres', 'station_tethys', null, undefined]) {
    assert.equal(uiStageBerthSpecFor(id), shared);
  }
  assert.equal(shared.sky.plate, undefined);
  assert.equal(shared.lights.key.color, 0xffd8b6);
  assert.equal(shared.fog.density, 0.0055);
});

test('Helios stands its window on the painted harbour sky plate', () => {
  const helios = uiStageBerthSpecFor('station_helios');
  const painted = resolveBackgroundSky(SECTOR_VISUAL_PROFILES.helios_core);
  assert.equal(helios.sky.plate.plate, painted.plate);
  assert.match(helios.sky.plate.url, /sky-helios-sundered-orbit\.png$/);
  assert.ok(helios.sky.plate.strength > 0.5, 'the painting is the window, not a faint accent');
  assert.equal(uiStageBerthSpecFor('station_helios'), helios, 'one frozen spec, built once');
});

test('Helios lights its bay warm and thins the haze, leaving the hull mark and props alone', () => {
  const helios = uiStageBerthSpecFor('station_helios');
  assert.equal(helios.lights.key.color, 0xffb46b);
  assert.ok(Math.abs(helios.lights.key.intensity - shared.lights.key.intensity * 1.3) < 1e-9);
  assert.ok(Math.abs(helios.fog.density - shared.fog.density * 0.5) < 1e-12);
  assert.equal(helios.hull, shared.hull);
  assert.equal(helios.props, shared.props);
  assert.equal(helios.camera, shared.camera);
});

function worksHost() {
  const viewport = new THREE.Vector4(1, 2, 30, 40);
  const scissor = new THREE.Vector4(3, 4, 50, 60);
  const color = new THREE.Color(0x123456);
  const renderer = {
    isWebGLRenderer: true, capabilities: {}, target: { name: 'flight' },
    autoClear: false, test: false, alpha: 0.25, shadowMap: { enabled: false, needsUpdate: false },
    getSize: v => v.set(800, 600), getDrawingBufferSize: v => v.set(1600, 1200), getPixelRatio: () => 2,
    getViewport: v => v.copy(viewport), setViewport: v => viewport.copy(v),
    getScissor: v => v.copy(scissor), setScissor: v => scissor.copy(v),
    getScissorTest() { return this.test; }, setScissorTest(v) { this.test = v; },
    getClearColor: v => v.copy(color), getClearAlpha() { return this.alpha; },
    setClearColor(c, a) { color.set(c); this.alpha = a; },
    getRenderTarget() { return this.target; }, setRenderTarget(t) { this.target = t; },
    clear() {}, render() {},
  };
  const board = {
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    boardBounds: { left: 50, top: 20, width: 600, height: 400 },
    present(ctx) { this.renderer = ctx.renderer; this.graph = ctx.graph; return ctx.draw(); },
    retire() { this.retired = true; }, dispose() { this.disposed = true; },
  };
  const snapshot = () => [renderer.target, viewport.toArray(), scissor.toArray(), renderer.test,
    renderer.autoClear, color.getHex(), renderer.alpha, { ...renderer.shadowMap }, board.scene.overrideMaterial];
  const state = { mode: 'flight', ui: { worksBoard: board }, render: { renderer, envMap: {} } };
  return { renderer, state, board, snapshot };
}

test('Works scales cached CSS edges to the display and proportional world target', () => {
  const logical = { width: 800, height: 600 };
  const bounds = { left: -15, top: 480, width: 615, height: 300 };
  assert.deepEqual(worksBufferRect(bounds, logical, logical), { x: 0, y: 0, width: 600, height: 120 });
  const buffer = { width: 1600, height: 1200 };
  const rect = worksBufferRect(bounds, logical, buffer);
  assert.deepEqual(rect, { x: 0, y: 0, width: 1200, height: 240 });
  assert.deepEqual(scaleViewportRect(rect, buffer, logical), { x: 0, y: 0, width: 600, height: 120 });
  assert.equal(worksBufferRect({ ...bounds, left: 800 }, logical, buffer), null);
});

test('Works takes the unfrozen flight frame once, resizes and releases the shared display', () => {
  const { state, renderer, board, snapshot } = worksHost();
  const before = snapshot();
  const calls = [];
  const options = Object.freeze({ exposure: 0.9 });
  state.render.renderGraph = { options, renderSceneViewport(scene, camera, rect) {
    assert.equal(this.options, options);
    assert.equal(scene.environment, state.render.envMap);
    assert.equal(camera, board.camera);
    assert.equal(renderer.test, true);
    assert.equal(renderer.shadowMap.enabled, true);
    assert.deepEqual(snapshot()[1], [rect.x / 2, rect.y / 2, rect.width / 2, rect.height / 2]);
    assert.deepEqual(snapshot()[2], snapshot()[1]);
    calls.push(rect);
  } };
  let frames = 0;
  let resizes = 0;
  const render = { renderer, _windowResizePending: true,
    _applySize() { resizes++; this._windowResizePending = false; },
    prepareFrame() { assert.fail('flight prepared'); }, drawPreparedFrame() {} };
  assert.equal(runRenderUpdatePhase({ state, render, ui: { frame() { frames++; } },
    presentationFrame: { worldFrame: { wallDt: 0.016, gameDt: 0.016 } } }), false);
  assert.equal(frames, 1);
  assert.equal(resizes, 1);
  assert.deepEqual(calls, [{ x: 100, y: 360, width: 1200, height: 800 }]);
  board.boardBounds = { left: 10, top: 40, width: 500, height: 350 };
  assert.equal(presentUiStage({ state }), true);
  assert.deepEqual(calls[1], { x: 20, y: 420, width: 1000, height: 700 });
  assert.equal(state.render.uiStageFrames, 2);
  assert.deepEqual(snapshot(), before);
  releaseWorksBoard(state, board);
  assert.equal(board.scene.environment, null);
  assert.equal(board.disposed, true);
  assert.equal(state.ui.worksBoard, undefined);
  assert.equal(presentUiStage({ state }), false);
  assert.equal(calls.length, 2);
  for (const file of ['render/uiStage', 'render/post/spaceRenderGraph', 'ui/asteroid/asteroidRenderer3d', 'ui/asteroid/asteroidScreen']) {
    const source = readFileSync(new URL(`../src/${file}.js`, import.meta.url), 'utf8');
    assert.equal(source.match(/new\s+(?:THREE\.)?WebGLRenderer\b/g)?.length || 0, 0);
  }
});

test('Works restores the host on a failed composite and retires on context loss', () => {
  const { state, renderer, board, snapshot } = worksHost();
  const before = snapshot();
  state.render.renderGraph = { renderSceneViewport(scene) {
    renderer.setRenderTarget({});
    renderer.setClearColor(0xff0000, 1);
    scene.overrideMaterial = {};
    throw new Error('failed composite');
  } };
  assert.throws(() => presentUiStage({ state }), /failed composite/);
  assert.deepEqual(snapshot(), before);
  assert.equal(state.render.uiStageFrames, undefined);
  assert.equal(retireUiStageForContextLoss(renderer), 1);
  assert.equal(board.retired, true);
  assert.equal(board.scene.environment, null);
  assert.equal(presentUiStage({ state }), false);
});

test('Works bloom covers the full filter footprint on odd targets and leaves flight unscissored', (t) => {
  const { renderer, board } = worksHost();
  const graph = new SpaceRenderGraph(renderer, {
    bloom: true, bloomLevels: 2, ao: false, renderScale: 1, packedHdr: 'off',
  });
  t.after(() => graph.dispose());
  const size = { width: 1279, height: 751 };
  graph.setSize(size.width, size.height);
  const rect = { x: 404, y: 203, width: 438, height: 220 };
  const passes = [];
  renderer.render = (scene) => {
    const target = renderer.target;
    if (!graph.bloomTargets.includes(target)) return;
    const { width, height } = target;
    assert.deepEqual(target.viewport.toArray(), [0, 0, width, height]);
    const clip = target.scissorTest ? target.scissor : target.viewport;
    passes.push({ x: clip.x, y: clip.y, w: clip.z, h: clip.w, width, height,
      down: scene.children[0].material === graph.bloomDownsampleMaterial });
  };
  const draw = () => graph.renderSceneViewport(board.scene, board.camera, rect, size);
  assert.equal(draw(), true);
  assert.equal(passes.length, 7);
  assert.ok(passes.every((p) => p.w * p.h < p.width * p.height));
  // At either edge of each destination, even the outermost sample and
  // both its linear neighbours must have been written this frame.
  let dest = { ...size, x: rect.x, y: rect.y, w: rect.width, h: rect.height };
  for (const src of passes.reverse()) {
    const reach = dest.down === undefined ? 0 : dest.down ? 2 : 1;
    for (const [axis, span, size] of [['x', 'w', 'width'], ['y', 'h', 'height']]) {
      const start = dest[axis] + 0.5;
      const end = dest[axis] + dest[span] - 0.5;
      const first = Math.floor(start * src[size] / dest[size] - 0.5) - reach;
      const last = Math.floor(end * src[size] / dest[size] - 0.5) + reach + 1;
      assert.ok(src[axis] <= Math.max(0, first));
      assert.ok(src[axis] + src[span] > Math.min(src[size] - 1, last));
    }
    dest = src;
  }
  renderer.render = () => {
    if (graph.bloomTargets.includes(renderer.target)) throw new Error('bloom interrupted');
  };
  assert.throws(draw, /bloom interrupted/);
  renderer.render = () => assert.equal(renderer.target.scissorTest, false);
  assert.equal(graph._renderBloom(), true);
});

test('main graph scopes the world before drawing and bypasses the full-display flight hook', () => {
  const { renderer, board, snapshot } = worksHost();
  const graph = new SpaceRenderGraph(renderer, { bloom: false, ao: true, renderScale: 1, packedHdr: 'off' });
  graph.setSize(800, 600);
  const hook = () => assert.fail('flight reset the viewport');
  graph.quad.scene.onBeforeRender = hook;
  const u = graph.compositeMaterial.uniforms;
  const before = snapshot();
  const passes = [];
  renderer.render = (scene, camera) => {
    if (scene === board.scene) {
      assert.equal(renderer.target, graph.sceneTarget);
      assert.equal(renderer.target.scissorTest, true);
      assert.deepEqual(renderer.target.viewport.toArray(), [50, 180, 600, 400]);
      assert.deepEqual(renderer.target.scissor.toArray(), [50, 180, 600, 400]);
      passes.push('world');
    } else {
      scene.onBeforeRender(renderer, scene, camera, null);
      assert.equal(renderer.target, null);
      assert.deepEqual(snapshot()[2], [50, 180, 600, 400]);
      assert.equal(renderer.test, true);
      assert.equal(u.uAoStrength.value, 0);
      assert.deepEqual(u.uSceneUvRect.value.toArray(), [50 / 800, 180 / 600, 600 / 800, 400 / 600]);
      passes.push('composite');
    }
  };
  const draw = () => graph.renderSceneViewport(board.scene, board.camera,
    { x: 100, y: 360, width: 1200, height: 800 }, { width: 1600, height: 1200 });
  assert.equal(draw(), true);
  assert.deepEqual(passes, ['world', 'composite']);
  assert.deepEqual(u.uSceneUvRect.value.toArray(), [0, 0, 1, 1]);
  assert.equal(graph.quad.scene.onBeforeRender, hook);
  renderer.render = () => { throw new Error('world failed'); };
  assert.throws(draw, /world failed/);
  assert.equal(graph.sceneTarget.scissorTest, false);
  assert.deepEqual(graph.sceneTarget.viewport.toArray(), [0, 0, 800, 600]);
  assert.deepEqual(snapshot(), before);
  graph.dispose();
});

test('Works keeps MSAA depth testing but resolves only color, then hands depth back to flight', () => {
  const { renderer, board, state } = worksHost();
  state.settings = { video: { qualityPreset: 'high' } };
  state.render.gpu = { tier: 'discrete', renderer: 'NVIDIA GeForce' };
  const gl = { FRAMEBUFFER: 0x8d40, FRAMEBUFFER_COMPLETE: 0x8cd5, checkFramebufferStatus: () => gl.FRAMEBUFFER_COMPLETE };
  renderer.capabilities = { isWebGL2: true, maxSamples: 4 };
  renderer.getContext = () => gl;
  renderer.initRenderTarget = () => {};
  const graph = new SpaceRenderGraph(renderer, { ...rendererSectorPost, state }._worldGraphOptions());
  graph.setSize(800, 600);
  const target = graph.sceneTarget;
  assert.equal(target.samples, 4);
  const draw = () => graph.renderSceneViewport(board.scene, board.camera,
    { x: 50, y: 180, width: 600, height: 400 }, { width: 800, height: 600 });
  const resolves = [];
  renderer.render = () => {
    if (renderer.target === target) {
      assert.equal(target.depthBuffer, true);
      resolves.push(target.resolveDepthBuffer);
    }
  };
  try {
    assert.equal(draw(), true);
    assert.equal(graph.render(new THREE.Scene(), board.camera), true);
    assert.deepEqual(resolves, [false, true]);
    assert.ok(graph.aoMaterial.uniforms.tDepth.value === target.depthTexture);
    renderer.render = () => { throw new Error('board interrupted'); };
    assert.throws(draw, /board interrupted/);
    assert.equal(target.resolveDepthBuffer, true);
  } finally { graph.dispose(); }
});

test('Works retires the old host before a replacement can submit its board', () => {
  const { state, board } = worksHost();
  let draws = 0;
  state.render.renderGraph = { renderSceneViewport() { draws++; } };
  assert.equal(presentUiStage({ state }), true);
  state.render.renderer = worksHost().renderer;
  assert.equal(presentUiStage({ state }), false);
  assert.equal(board.retired, true);
  assert.equal(draws, 1);
});
