import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { render, runWebGlContextRestoreRebuild, disposeObjectNode, disposeRendererOwnedResources } from '../src/render/renderer.js';
import { runRenderUpdatePhase } from '../src/core/renderUpdatePhase.js';
import { beginWorldFrame, resetWorldFrame } from '../src/render/worldFrame.js';
import { createChaseCamera } from '../src/render/camera.js';
import { getFrameInsets, setFrameInsets } from '../src/core/frameInsets.js';
import { createPointerRay } from '../src/core/pointerRay.js';
import { createHudGeometry } from '../src/ui/hudGeometry.js';
import { readWorldRasterSize } from '../src/render/worldRaster.js';
import { createUnreadyDrawableGuard } from '../src/render/pipelineReadiness.js';
import { clearWorldHoldPlate, prepareWorldHoldPicture, worldHoldPlateVisible } from '../src/render/focusPausePlate.js';
import {
  createPackageDetachManifest,
  detachPackageGeometry,
  detachPackageTexture,
  LIVE_PACKAGE_CPU_PAYLOAD,
  measureLivePackageCpuPayloads,
  orientationDetachedHoldActive,
  presentedDetachRehydrateInFlight,
  resetPackageDetachManifestsForTests,
} from '../src/render/packageCpuDetach.js';

// Run the live post graph. The fake driver implements Three's two spaces.
// Target rectangles are physical, display rectangles are logical x DPR.
function harness() {
  const sizes = [], postSizes = [], draws = [];
  let ratio = 1, width = 390, height = 664, target = null;
  const rect = new THREE.Vector4(0, 0, width, height), scissor = rect.clone();
  const canvas = { width, height, style: {}, picture: 'last complete world' };
  const renderer = {
    isWebGLRenderer: true, capabilities: { isWebGL2: true }, autoClear: false,
    domElement: canvas, properties: new Map(), info: { programs: [] },
    renderBufferDirect() {}, clear() {},
    getRenderTarget: () => target,
    setRenderTarget(next) { target = next; },
    getViewport: out => out.copy(rect),
    getScissor: out => out.copy(scissor),
    setViewport(x, y, w, h) { x?.isVector4 ? rect.copy(x) : rect.set(x, y, w, h); },
    setScissor(x, y, w, h) { x?.isVector4 ? scissor.copy(x) : scissor.set(x, y, w, h); },
    getScissorTest() { return this.scissorTest; },
    setScissorTest(value) { this.scissorTest = value; },
    getPixelRatio: () => ratio,
    getDrawingBufferSize(out) { return out.set(canvas.width, canvas.height); },
    getSize(out) { return out.set(width, height); },
    setDrawingBufferSize(w, h, nextRatio) {
      ratio = nextRatio;
      width = w; height = h;
      sizes.push([w, h]);
      canvas.width = Math.floor(w * ratio);
      canvas.height = Math.floor(h * ratio);
      rect.set(0, 0, w, h);
      canvas.picture = 'cleared by buffer resize';
    },
    render(scene, camera) {
      scene.onBeforeRender(this, scene, camera, target);
      const pixels = r => r.clone().multiplyScalar(ratio).floor();
      draws.push({
        target, width: (target || canvas).width, height: (target || canvas).height,
        viewport: target ? target.viewport.clone() : pixels(rect),
        scissor: target ? target.scissor.clone() : pixels(scissor),
        clipped: target ? target.scissorTest : this.scissorTest,
        material: scene.children[0]?.material,
      });
      if (!target) canvas.picture = 'complete world';
    },
  };
  const owner = Object.assign(Object.create(render), {
    renderer, scene: new THREE.Scene(),
    state: { mode: 'menu', settings: { video: {} }, render: {} },
    _rendererGeneration: 1, _rendererResourcesDisposed: false,
    _contextRecovery: { generation: 0 }, _authoredPreparationEpoch: 0,
    _dynamicBuffers: { arm: () => null },
    cam: { obj: new THREE.OrthographicCamera(), onResize() {} },
  });
  const previous = globalThis.window;
  try {
    globalThis.window = { innerWidth: width, innerHeight: height, devicePixelRatio: 1 };
    owner.onResize();
    assert.equal(owner._ensureRenderGraph(), true);
  } finally { globalThis.window = previous; }
  const graph = owner._renderGraph;
  const setSize = graph.setSize.bind(graph);
  graph.setSize = (w, h, options) => { postSizes.push([w, h]); setSize(w, h, options); };
  owner.state.mode = 'flight';
  return { owner, renderer, canvas, sizes, postSizes, draws, graph };
}

function resizeAndDraw(owner) {
  owner.onResize();
  return owner.drawPreparedFrame();
}

function checkFullFrame({ owner, renderer, canvas, draws, graph }, hud, ray) {
  const { width, height } = owner.state.render.viewport;
  assert.deepEqual([width, height], [window.innerWidth, window.innerHeight]);
  assert.equal(hud.viewport(), owner.state.render.viewport);
  assert.equal(owner.cam.viewport, hud.viewport());
  assert.equal(owner.cam.obj.aspect, width / height);
  const buffer = [Math.floor(width * window.devicePixelRatio), Math.floor(height * window.devicePixelRatio)];
  assert.deepEqual([canvas.width, canvas.height], buffer);
  assert.deepEqual([graph.width, graph.height], buffer);
  const raster = readWorldRasterSize(renderer, new THREE.Vector2());
  assert.deepEqual(raster.toArray(), [graph.sceneTarget.width, graph.sceneTarget.height]);
  assert.ok(draws.some(d => d.target === graph.sceneTarget));
  assert.equal(draws.at(-1).target, null);
  const scaled = raster.x < buffer[0] || raster.y < buffer[1];
  assert.equal(draws.at(-1).material, scaled ? graph.casMaterial : graph.compositeMaterial);
  for (const draw of draws) {
    const full = [0, 0, draw.width, draw.height];
    assert.deepEqual(draw.viewport.toArray(), full);
    assert.deepEqual(draw.scissor.toArray(), full);
    assert.equal(draw.clipped, false);
  }
  assert.equal(renderer.getRenderTarget(), null);
  assert.equal(renderer.autoClear, false);
  for (const x of [0, width]) for (const y of [0, height]) {
    const hit = ray.screenToGround(x, y, width, height, owner.state, true);
    const screen = owner.worldToScreen(hit);
    assert.ok(Math.hypot(screen.x - x, screen.y - y) < 1e-6, 'pointer returns to its CSS corner');
  }
  draws.length = 0;
}

test('flight, paused resize, display-scale change and restore share one complete frame with the pointer and HUD', t => {
  const previous = globalThis.window;
  globalThis.window = { innerWidth: 1393, innerHeight: 817, devicePixelRatio: 1.25 };
  const h = harness();
  const { owner, sizes, postSizes, graph, canvas, renderer } = h;
  const hud = createHudGeometry({ windowRef: window, defer: fn => fn() });
  t.after(() => { hud.destroy(); resetWorldFrame(); globalThis.window = previous; });
  const { state } = owner;
  const ship = { id: 1, type: 'ship', alive: true, radius: 14, team: 0, isPlayer: true, maxSpeed: 153,
    pos: { x: 50, z: 120 }, vel: { x: -120, z: 10 }, flags: { boosting: true }, data: {} };
  Object.assign(state, {
    run: { kind: 'adventure' }, player: {}, playerId: 1, entities: new Map([[1, ship]]),
    input: {}, camera: { zoom: 144, tilt: 60 }, ui: { screenStack: [] }, tick: 0, simTime: 0,
  });
  owner.cam = state.render.cameraCtrl = createChaseCamera(state, owner.viewport);
  owner.cam.snapToPlayer();
  const ray = createPointerRay(owner.raycastToPlane.bind(owner));

  // Keep the real split loop, camera pose, graph and submission. Skip the
  // unrelated worker/scene population, lighting and instance upload work.
  Object.assign(owner, {
    _readPresentedPicture() {}, _bindPresentedRows() {}, _maintainPresentedWorld() {},
    syncEntityViews() {}, _updateCameraOccluders() {}, _prepareInstanceFeed() {},
    _prepareWorldLighting() {}, _preparePresentedShadows() {}, _syncAsteroidInstanceSubmission() {},
  });
  function frame() {
    state.tick++;
    state.simTime = state.tick / 60;
    const worldFrame = beginWorldFrame({ wallDt: 1 / 60, presentedS: state.simTime });
    const presentationFrame = { worldFrame };
    runRenderUpdatePhase({ state, render: owner, presentationFrame });
    return presentationFrame.worldSubmitted === true;
  }

  owner.onResize();
  assert.equal(frame(), true);
  checkFullFrame(h, hud, ray);
  const distance = state.camera.displayedZoom;
  for (const delta of [72, 160, -60, -44, 36]) {
    owner.cam.applyZoomCommand({ delta });
    // Simulate a tile left active by private work between two normal frames.
    renderer.setViewport(0, 0, 1, 1);
    renderer.setScissor(0, 0, 1, 1);
    renderer.setScissorTest(true);
    graph.sceneTarget.scissorTest = true;
    graph.sceneTarget.scissor.set(0, 0, 1, 1);
    graph.sceneTarget.viewport.set(0, 0, 1, 1);
    assert.equal(frame(), true);
    checkFullFrame(h, hud, ray);
  }
  assert.notEqual(state.camera.displayedZoom, distance);
  assert.equal(sizes.length, 1, 'zoom cannot rewrite the canvas');
  assert.equal(postSizes.length, 1, 'zoom cannot reallocate the world or post targets');

  window.devicePixelRatio = 1.5; // Same CSS size, no resize event.
  assert.equal(frame(), true);
  checkFullFrame(h, hud, ray);
  assert.equal(sizes.length, 2);
  state.mode = 'paused';
  state.ui.screenStack.push('pause');
  const held = hud.viewport();
  const aim = { ...ray.screenToGround(974, 172, held.width, held.height, state, true) };
  window.innerWidth = 820;
  owner.onResize();
  window.innerHeight = 1024;
  owner.onResize();
  assert.equal(frame(), false);
  assert.equal(hud.viewport(), held);
  assert.equal(state.render.viewport, held);
  // The canvas is 100vw x 100vh: the held picture stretched with the window, so
  // the same relative spot on screen is still the same spot in the world.
  const sx = window.innerWidth / held.width, sy = window.innerHeight / held.height;
  const stretched = ray.screenToGround(974 * sx, 172 * sy, window.innerWidth, window.innerHeight, state, true);
  assert.ok(Math.hypot(stretched.x - aim.x, stretched.z - aim.z) < 1e-6);
  const overlay = owner.worldToScreen(aim);
  assert.ok(Math.hypot(overlay.x - 974 * sx, overlay.y - 172 * sy) < 1e-6, 'overlays follow the stretched picture');
  assert.equal(canvas.picture, 'complete world');
  assert.equal(sizes.length, 2, 'pause cannot clear the held picture');

  state.ui.screenStack.pop();
  state.mode = 'flight';
  window.innerWidth = 0;
  owner.onResize();
  assert.equal(frame(), false);
  assert.equal(owner.cam.viewport, held);
  assert.equal(h.draws.length, 0);
  assert.equal(sizes.length, 2);
  Object.assign(window, { innerWidth: 721, innerHeight: 1281, devicePixelRatio: 1 });
  owner.onResize();
  window.innerWidth = 720;
  owner.onResize();
  assert.equal(frame(), true);
  assert.equal(sizes.length, 3);
  assert.deepEqual(sizes.at(-1), [720, 1281]);
  checkFullFrame(h, hud, ray);
});

test('HUD clearance never divides a measured plate by a queued or zero height', t => {
  const previous = globalThis.window;
  const priorInsets = { ...getFrameInsets() };
  let resize;
  globalThis.window = {
    innerWidth: 1600, innerHeight: 900,
    addEventListener(type, fn) { if (type === 'resize') resize = fn; },
  };
  const { owner } = harness();
  const plate = {
    getBoundingClientRect() {
      return { left: 600, top: window.innerHeight - 90, width: 180, height: 90 };
    },
  };
  const hud = createHudGeometry({
    windowRef: window, doc: { querySelectorAll: () => [plate] }, avoidSelectors: ['.deck'],
    makeObserver: () => ({ observe() {} }), defer: fn => fn(),
  });
  t.after(() => {
    hud.destroy();
    setFrameInsets(priorInsets);
    globalThis.window = previous;
  });
  assert.equal(resizeAndDraw(owner), true);
  assert.equal(getFrameInsets().bottom, 0.1);
  const held = hud.viewport();
  window.innerHeight = 0;
  resize();
  assert.equal(resizeAndDraw(owner), false);
  window.innerHeight = 720;
  resize();
  assert.equal(hud.viewport(), held);
  assert.equal(getFrameInsets().bottom, 0.1);
  assert.equal(owner.drawPreparedFrame(), true);
  assert.equal(hud.viewport(), owner.state.render.viewport);
  assert.equal(getFrameInsets().bottom, 0.125);
});

test('a declined offscreen post pass cannot publish or clear a pending size', t => {
  const previous = globalThis.window;
  t.after(() => { globalThis.window = previous; });
  const { owner, renderer, sizes, canvas, graph } = harness();
  globalThis.window = { innerWidth: 1511, innerHeight: 857, devicePixelRatio: 1.5 };
  const held = owner.state.render.viewport;
  owner.state.camera = { zoom: 144, tilt: 60 };
  owner.cam = createChaseCamera(owner.state, held);
  const draw = renderer.render;
  renderer.render = function(scene, camera) {
    if (this.getRenderTarget() && scene === graph.quad.scene) return false;
    return draw.call(this, scene, camera);
  };
  assert.equal(resizeAndDraw(owner), false);
  assert.equal(canvas.picture, 'last complete world');
  assert.deepEqual(sizes, []);
  assert.equal(owner.state.render.viewport, held);
  assert.equal(owner.cam.viewport, held, 'a press still uses the displayed projection');
  assert.deepEqual(readWorldRasterSize(renderer, new THREE.Vector2()).toArray(), [390, 664]);
  assert.equal(renderer.getRenderTarget(), null);
  assert.equal(renderer.autoClear, false);
  renderer.render = draw;
  assert.equal(owner.drawPreparedFrame(), true);
  assert.deepEqual(sizes, [[1511, 857]]);
  assert.equal(owner.cam.viewport, owner.state.render.viewport);
  assert.equal(canvas.picture, 'complete world');
});

test('window resizes preserve the complete flight picture until one replacement draw', () => {
  const previous = globalThis.window;
  const { owner, canvas, sizes } = harness();
  try {
    globalThis.window = { innerWidth: 420, innerHeight: 720, devicePixelRatio: 1 };
    owner.onResize();
    window.innerWidth = 488;
    window.innerHeight = 866;
    owner.onResize();
    assert.deepEqual(sizes, []);
    assert.equal(canvas.picture, 'last complete world');
    // Stop at the first presentation consumer, after the real resize and before scene traversal.
    const reachedRows = new Error('reached rows');
    owner._readPresentedPicture = () => 0;
    owner._bindPresentedRows = () => { throw reachedRows; };
    assert.throws(() => owner._preparePresentedFrame(0, 1 / 60), error => error === reachedRows);
    assert.deepEqual(sizes, [], 'preparation cannot clear the canvas');
    assert.equal(owner.state.render.viewport.width, 390, 'no publication before a composite');
    assert.equal(owner.drawPreparedFrame(), true);
    assert.deepEqual(sizes, [[488, 866]]);
    assert.deepEqual(owner.state.render.viewport, { width: 488, height: 866 });
    assert.equal(canvas.picture, 'complete world');
    assert.deepEqual(canvas.style, {}, 'the stylesheet must track the viewport during a stall');
    assert.equal(owner._windowResizePending, false);
    owner.state.mode = 'menu';
    window.innerWidth = 520;
    owner.onResize();
    assert.deepEqual(sizes.at(-1), [520, 866]);
  } finally { globalThis.window = previous; }
});

test('minimizing during flight keeps the last camera and world until a valid resize', () => {
  const previous = globalThis.window;
  const { owner, sizes, canvas } = harness();
  let cameraUpdates = 0;
  owner.cam.onResize = () => { cameraUpdates++; };
  try {
    globalThis.window = { innerWidth: 0, innerHeight: 0, devicePixelRatio: 1 };
    assert.equal(resizeAndDraw(owner), false);
    assert.equal(owner._windowResizePending, true);
    assert.equal(cameraUpdates, 0);
    assert.equal(canvas.picture, 'last complete world');
    window.innerWidth = 480;
    window.innerHeight = 768;
    assert.equal(resizeAndDraw(owner), true);
    assert.deepEqual(sizes, [[480, 768]]);
    assert.equal(cameraUpdates, 1);
    assert.equal(owner._windowResizePending, false);
  } finally { globalThis.window = previous; }
});

test('a skipped or lost world draw gives no fresh submission credit', () => {
  const { owner, renderer } = harness();
  owner.scene = new THREE.Scene();
  owner.cam.obj = new THREE.PerspectiveCamera();
  owner._dynamicBuffers = { arm: () => null };
  owner.state.render.worldSubmittedFrames = 4;
  let contextLost = false;
  renderer.getContext = () => ({ isContextLost: () => contextLost });

  const previousDocument = globalThis.document;
  const previousRaf = globalThis.requestAnimationFrame;
  const overlay = { style: {}, remove() {} };
  globalThis.document = { createElement: () => overlay, body: { appendChild() {} } };
  globalThis.requestAnimationFrame = () => 0;
  try {
    prepareWorldHoldPicture(true);
    prepareWorldHoldPicture(false);
    owner._renderPostRoute = () => false;
    assert.equal(owner.drawPreparedFrame(), false);
    assert.equal(owner.state.render.worldSubmittedFrames, 4);
    assert.equal(worldHoldPlateVisible(), true);

    owner._renderPostRoute = () => { contextLost = true; };
    assert.equal(owner.drawPreparedFrame(), false);
    assert.equal(owner.state.render.worldSubmittedFrames, 4);
    assert.equal(worldHoldPlateVisible(), true);

    contextLost = false;
    owner._renderPostRoute = () => {};
    prepareWorldHoldPicture(false);
    assert.equal(owner.drawPreparedFrame(), true);
    assert.equal(owner.state.render.worldSubmittedFrames, 5);
    assert.equal(worldHoldPlateVisible(), false);
  } finally {
    clearWorldHoldPlate();
    globalThis.document = previousDocument;
    globalThis.requestAnimationFrame = previousRaf;
  }
});

test('live shared payloads resize immediately without decoding the scene or a cached package', async () => {
  resetPackageDetachManifestsForTests();
  const previousWindow = globalThis.window;
  globalThis.window = { innerWidth: 844, innerHeight: 390, devicePixelRatio: 1 };
  const h = harness(), scene = new THREE.Scene();
  h.owner.scene = scene;
  h.owner._installLivePackageCpuPayloads(scene);
  const geometry = new THREE.BoxGeometry();
  const texture = new THREE.DataTexture(new Uint8Array([20, 40, 60, 255]), 1, 1);
  texture.needsUpdate = true;
  let decodes = 0;
  createPackageDetachManifest({ contentHash: 'live-shared-resize', resources: [geometry, texture] }, {
    redecode: () => { decodes++; throw new Error('live resources were unexpectedly cold'); },
    collectResources: value => value.resources,
  });
  const material = new THREE.MeshBasicMaterial({ map: texture });
  const first = new THREE.Mesh(geometry, material), second = new THREE.Mesh(geometry, material.clone());
  const a = new THREE.Group(), b = new THREE.Group();
  a.add(first); b.add(second); scene.add(a, b);
  a.userData.presentationEntityId = 1;
  b.userData.presentationEntityId = 2;
  h.owner.state.entities = new Map([[1, { id: 1, alive: true }], [2, { id: 2, alive: true }]]);
  try {
    const retain = scene[LIVE_PACKAGE_CPU_PAYLOAD];
    const releaseFirst = retain(a, first, new Set([first]));
    retain(b, second, new Set([second]));
    assert.equal(retain(new THREE.Group(), new THREE.Group(), new Set([first])), null,
      'an unmounted speculative owner cannot retain live CPU bytes');
    const warm = new THREE.Group(); warm.userData.rosterPrewarm = 'existing-species-warm';
    warm.userData.presentationEntityId = 1; scene.add(warm);
    assert.equal(retain(warm, new THREE.Group(), new Set([first])), null,
      'a mounted roster specimen is still speculative, even when it copies a real entity ID');
    const unbound = new THREE.Group(); scene.add(unbound);
    assert.equal(retain(unbound, new THREE.Group(), new Set([first])), null);
    assert.equal(detachPackageGeometry(geometry), false);
    assert.equal(detachPackageTexture(texture), false);
    const bytes = measureLivePackageCpuPayloads(h.owner._livePackageCpuPayloads);
    const one = measureLivePackageCpuPayloads([{ geometries: [geometry], textures: [texture] }]);
    assert.equal(bytes.liveCpuBufferBytes, one.liveCpuBufferBytes, 'shared owners do not double-count backing buffers');
    resizeAndDraw(h.owner);
    assert.deepEqual(h.sizes, [[844, 390]], 'CPU-ready orientation commits on the next draw');
    assert.equal(h.owner._orientationResizePending, undefined);
    assert.equal(orientationDetachedHoldActive(h.renderer), false);
    assert.equal(presentedDetachRehydrateInFlight(), null);
    assert.equal(decodes, 0);
    releaseFirst();
    assert.equal(detachPackageGeometry(geometry), false, 'the second live owner still holds the geometry');
    assert.equal(detachPackageTexture(texture), false);
    // Private pass reparenting is not resource disposal and cannot expire the lease.
    const staging = new THREE.Scene(); staging.add(second); b.add(second);
    assert.equal(detachPackageTexture(texture), false);
    disposeObjectNode(second);
    assert.equal(detachPackageGeometry(geometry), true);
    assert.equal(detachPackageTexture(texture), true);
    assert.equal(h.owner._livePackageCpuPayloads.size, 0);
    disposeRendererOwnedResources(h.owner);
    assert.equal(scene[LIVE_PACKAGE_CPU_PAYLOAD], undefined);
  } finally {
    h.owner._releaseLivePackageCpuPayloads?.();
    globalThis.window = previousWindow;
    resetPackageDetachManifestsForTests();
  }
});

async function withPendingRefill(run, { failFirstRefill = false } = {}) {
  resetPackageDetachManifestsForTests();
  const previousWindow = globalThis.window;
  globalThis.window = { innerWidth: 844, innerHeight: 390, devicePixelRatio: 1 };
  const h = harness();
  const geometry = new THREE.BoxGeometry();
  const fresh = geometry.clone();
  let release;
  let decodeCount = 0;
  const ready = new Promise(resolve => { release = resolve; });
  createPackageDetachManifest({
    contentHash: 'orientation-resize-fixture', assetId: 'orientation-resize-fixture', resources: [geometry],
  }, {
    redecode: async () => {
      await ready;
      if (failFirstRefill && ++decodeCount === 1) throw new Error('actual fixture refill failure');
      return { resources: [fresh] };
    },
    collectResources: value => value.resources,
  });
  assert.equal(detachPackageGeometry(geometry, h.renderer), true);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
  const scene = new THREE.Scene();
  scene.add(mesh);
  h.owner.scene = scene;
  try {
    await run({ ...h, mesh, scene, release });
  } finally {
    release();
    await presentedDetachRehydrateInFlight();
    await h.owner._orientationResizePending;
    resetPackageDetachManifestsForTests();
    globalThis.window = previousWindow;
  }
}

test('rotation keeps the last complete world until detached resources can draw again', async () => {
  await withPendingRefill(async ({ owner, renderer, canvas, sizes, postSizes, scene, mesh, release }) => {
    resizeAndDraw(owner);
    assert.equal(orientationDetachedHoldActive(renderer), true);
    const guard = createUnreadyDrawableGuard(renderer);
    guard.hide(scene);
    assert.equal(mesh.layers.mask, 0, 'the real draw guard must still protect released arrays');
    guard.restore();
    assert.deepEqual(sizes, [], 'do not clear the canvas before the refill finishes');
    assert.deepEqual(postSizes, [], 'keep the last complete post targets too');
    assert.equal(canvas.picture, 'last complete world');
    assert.equal(owner.drawPreparedFrame(), false, 'never replace it with a frame that hides the hull');

    // Repeated resize/dynamic-size callbacks must share the refill and consume the latest size.
    const pending = owner._orientationResizePending;
    window.innerWidth = 900;
    resizeAndDraw(owner);
    assert.equal(owner._orientationResizePending, pending);
    assert.deepEqual(sizes, []);
    release();
    await pending;
    assert.equal(orientationDetachedHoldActive(renderer), false);
    assert.equal(detachPackageGeometry(mesh.geometry, renderer), false,
      'an admission cannot re-release restored bytes before the resized scene draws');
    assert.deepEqual(sizes, [], 'refill completion alone cannot clear the last picture');
    owner._renderPostRoute('bloom', new THREE.Scene(), new THREE.PerspectiveCamera());
    assert.deepEqual(sizes, [], 'a private warm pass cannot consume the pending resize');
    assert.equal(owner.drawPreparedFrame(), true);
    assert.deepEqual(sizes, [[900, 390]]);
    assert.deepEqual(postSizes, [[900, 390]]);
    assert.deepEqual(owner.state.render.viewport, { width: 900, height: 390 });
    guard.hide(scene);
    assert.equal(mesh.layers.mask, 1, 'the resumed scene includes the refilled hull');
    guard.restore();
    assert.equal(detachPackageGeometry(mesh.geometry, renderer), true,
      'the resize releases its temporary CPU lease in the draw task');
  });
});

test('the actual resize owner requests its scene cohort rather than an offscreen package', async () => {
  await withPendingRefill(async ({ owner, scene, sizes, release }) => {
    const cached = new THREE.BoxGeometry(), fresh = cached.clone();
    let releaseCached, cachedDecodes = 0;
    const wait = new Promise(resolve => { releaseCached = resolve; });
    createPackageDetachManifest({ contentHash: 'offscreen-resize-fixture', resources: [cached] }, {
      redecode: async () => { cachedDecodes++; await wait; return { resources: [fresh] }; },
      collectResources: value => value.resources,
    });
    assert.equal(detachPackageGeometry(cached), true);
    try {
      resizeAndDraw(owner);
      release();
      await new Promise(setImmediate);
      assert.equal(owner._orientationResizeReady, true, 'the real canonical scene collectors exclude cached geometry');
      assert.equal(cachedDecodes, 0);
      assert.equal(owner.drawPreparedFrame(), true);
      assert.deepEqual(sizes, [[844, 390]]);
    } finally { releaseCached(); }
  });
});

test('rotation does not wait on hidden scene branches or an empty pool texture', async () => {
  resetPackageDetachManifestsForTests();
  const previousWindow = globalThis.window;
  globalThis.window = { innerWidth: 844, innerHeight: 390, devicePixelRatio: 1 };
  const h = harness(), scene = new THREE.Scene();
  h.owner.scene = scene;
  let releaseDecode, decodes = 0;
  const wait = new Promise(resolve => { releaseDecode = resolve; });
  const geometry = new THREE.BoxGeometry(), freshGeometry = geometry.clone();
  const texture = new THREE.DataTexture(new Uint8Array([20, 40, 60, 255]), 1, 1);
  const freshTexture = new THREE.DataTexture(new Uint8Array([20, 40, 60, 255]), 1, 1);
  texture.needsUpdate = true;
  createPackageDetachManifest({ contentHash: 'hidden-orientation-resources', resources: [geometry, texture] }, {
    redecode: async () => { decodes++; await wait; return { resources: [freshGeometry, freshTexture] }; },
    collectResources: value => value.resources,
  });
  assert.equal(detachPackageGeometry(geometry), true);
  assert.equal(detachPackageTexture(texture), true);
  const hidden = new THREE.Group();
  hidden.visible = false;
  hidden.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map: texture })));
  const emptyPool = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ map: texture }), 1);
  emptyPool.count = 0;
  scene.add(hidden, emptyPool);
  try {
    resizeAndDraw(h.owner);
    assert.deepEqual(h.sizes, [[844, 390]], 'resources with no possible presented draw cannot hold the current picture');
    await Promise.resolve();
    assert.equal(decodes, 0, 'hidden and zero-count owners keep their existing later admission path');
    assert.equal(h.owner._orientationResizePending, undefined);
    assert.equal(orientationDetachedHoldActive(h.renderer), false);
  } finally {
    releaseDecode();
    await presentedDetachRehydrateInFlight();
    await h.owner._orientationResizePending;
    resetPackageDetachManifestsForTests();
    globalThis.window = previousWindow;
  }
});

function attachOrientationCamera(owner, scene, mesh, x) {
  const camera = new THREE.PerspectiveCamera(60, 390 / 664, 1, 100);
  camera.updateMatrixWorld(true);
  mesh.position.set(x, 0, -10);
  scene.updateMatrixWorld(true);
  owner.cam = { obj: camera, onResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  } };
  owner.renderer.shadowMap = { enabled: false };
  return camera;
}

test('rotation does not decode a package outside the resized native picture', async () => {
  await withPendingRefill(async ({ owner, scene, mesh, sizes }) => {
    attachOrientationCamera(owner, scene, mesh, 100);
    resizeAndDraw(owner);
    assert.deepEqual(sizes, [[844, 390]], 'an offscreen cold package must not freeze the visible world');
    assert.equal(owner._orientationResizePending, undefined);
  });
});

test('rotation protects a hull entering the wider landscape picture', async () => {
  await withPendingRefill(async ({ owner, scene, mesh, sizes, release }) => {
    const camera = attachOrientationCamera(owner, scene, mesh, 8);
    const portrait = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(
      camera.projectionMatrix, camera.matrixWorldInverse,
    ));
    assert.equal(portrait.intersectsObject(mesh), false, 'the fixture starts outside portrait');
    resizeAndDraw(owner);
    assert.deepEqual(sizes, [], 'the pending landscape projection must keep its incoming hull protected');
    release();
    await owner._orientationResizePending;
    assert.equal(owner.drawPreparedFrame(), true);
    assert.deepEqual(sizes, [[844, 390]]);
  });
});

test('a wider final rotation protects a second incoming hull before drawing', async () => {
  await withPendingRefill(async ({ owner, scene, mesh, sizes, release, renderer }) => {
    attachOrientationCamera(owner, scene, mesh, 8);
    const second = new THREE.BoxGeometry(), decoded = second.clone();
    createPackageDetachManifest({ contentHash: 'wider-rotation', resources: [second] }, {
      redecode: async () => ({ resources: [decoded] }), collectResources: value => value.resources,
    });
    assert.equal(detachPackageGeometry(second, renderer), true);
    const incoming = new THREE.Mesh(second, new THREE.MeshBasicMaterial());
    incoming.position.set(18, 0, -10);
    scene.add(incoming);
    scene.updateMatrixWorld(true);
    assert.equal(resizeAndDraw(owner), false);
    window.innerWidth = 1600;
    owner.onResize();
    release();
    await owner._orientationResizePending;
    assert.equal(owner.drawPreparedFrame(), false, 'the last frustum includes another cold hull');
    assert.deepEqual(sizes, []);
    await owner._orientationResizePending;
    assert.equal(owner.drawPreparedFrame(), true);
    assert.deepEqual(sizes, [[1600, 390]]);
  });
});

test('an unknown pending projection cannot exclude an incoming authored hull', async () => {
  await withPendingRefill(async ({ owner, scene, mesh, sizes, release }) => {
    attachOrientationCamera(owner, scene, mesh, 8);
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 100);
    camera.updateMatrixWorld(true);
    owner.cam = { obj: camera, onResize() {
      camera.left = -20; camera.right = 20;
      camera.updateProjectionMatrix();
    } };
    resizeAndDraw(owner);
    assert.deepEqual(sizes, [], 'an unsupported projection adapter must retain authored refill protection');
    release();
    await owner._orientationResizePending;
    assert.equal(owner.drawPreparedFrame(), true);
    assert.deepEqual(sizes, [[844, 390]]);
  });
});

for (const protectedPass of ['unculled', 'shadow']) {
  test(`rotation still refills an offscreen ${protectedPass} drawable`, async () => {
    await withPendingRefill(async ({ owner, scene, mesh, sizes, release }) => {
      const camera = attachOrientationCamera(owner, scene, mesh, 100);
      if (protectedPass === 'unculled') mesh.frustumCulled = false;
      else {
        mesh.castShadow = true;
        owner.renderer.shadowMap.enabled = true;
        owner.keyLight = new THREE.DirectionalLight();
        owner.keyLight.castShadow = true;
        owner.keyLight.shadow.camera = new THREE.OrthographicCamera(90, 110, 10, -10, 1, 100);
        owner.keyLight.shadow.camera.updateMatrixWorld(true);
      }
      resizeAndDraw(owner);
      assert.deepEqual(sizes, [], 'a real unculled or shadow draw cannot upload empty bytes');
      release();
      await owner._orientationResizePending;
      assert.equal(owner.drawPreparedFrame(), true);
      assert.deepEqual(sizes, [[844, 390]]);
    });
  });
}

for (const retire of ['disposed', 'replaced']) {
  test(`a ${retire} renderer cannot resize from an old refill completion`, async () => {
    await withPendingRefill(async ({ owner, sizes, release }) => {
      resizeAndDraw(owner);
      const pending = owner._orientationResizePending;
      if (retire === 'disposed') owner._rendererResourcesDisposed = true;
      else owner.renderer = {};
      release();
      await pending;
      assert.deepEqual(sizes, []);
      assert.equal(owner._orientationResizePending, null);
      assert.equal(owner._orientationResizeRelease, null);
      assert.equal(owner._orientationResizeReady, false);
    });
  });
}

for (const restoreBeforeRefill of [false, true]) {
  test(`context recovery ${restoreBeforeRefill ? 'before' : 'after'} refill settlement retires the old resize and permits a fresh draw`, async () => {
    await withPendingRefill(async ({ owner, sizes, scene, release }) => {
      resizeAndDraw(owner);
      const pending = owner._orientationResizePending;
      owner._contextLost = true;
      const restore = () => runWebGlContextRestoreRebuild(owner, owner._contextRecovery, async () => {});
      if (restoreBeforeRefill) assert.equal((await restore()).ok, true);
      release();
      await pending;
      assert.equal(owner._orientationResizePending, null, 'retired promise must not leave drawing permanently gated');
      assert.equal(owner._orientationResizeReady, false, 'an old context cannot publish resize readiness');
      assert.equal(owner._orientationResizeRelease, null);
      if (!restoreBeforeRefill) assert.equal((await restore()).ok, true);
      assert.equal(owner._contextLost, false);
      resizeAndDraw(owner);
      const current = owner._orientationResizePending;
      assert.notEqual(current, pending);
      await current;
      assert.equal(owner.drawPreparedFrame(), true);
      assert.deepEqual(sizes, [[844, 390]], 'the actual restored owner can resize and draw');
    });
  });
}

test('a retired refill cannot clear a newer renderer resize owner', async () => {
  await withPendingRefill(async ({ owner, release }) => {
    resizeAndDraw(owner);
    const old = owner._orientationResizePending;
    const current = Promise.resolve();
    owner._rendererGeneration++;
    owner._orientationResizePending = current;
    release();
    await old;
    assert.equal(owner._orientationResizePending, current);
    owner._orientationResizePending = null;
  });
});

test('rotation back during refill uses the latest viewport without clearing early', async () => {
  await withPendingRefill(async ({ owner, sizes, canvas, scene, release }) => {
    resizeAndDraw(owner);
    const pending = owner._orientationResizePending;
    window.innerWidth = 390; window.innerHeight = 664;
    resizeAndDraw(owner);
    assert.equal(owner._orientationResizePending, pending);
    assert.equal(canvas.picture, 'last complete world');
    release();
    await pending;
    assert.equal(owner.drawPreparedFrame(), true);
    assert.deepEqual(sizes, [], 'returning to the current size must not clear the buffer');
    assert.deepEqual([canvas.width, canvas.height], [390, 664]);
    assert.deepEqual(owner.state.render.viewport, { width: 390, height: 664 });
  });
});

test('a genuine refill failure releases its resize owner and allows a later real retry', async () => {
  const previousWarn = console.warn;
  const warnings = [];
  console.warn = (...args) => warnings.push(args);
  try {
    await withPendingRefill(async ({ owner, sizes, canvas, scene, release }) => {
      resizeAndDraw(owner);
      release();
      await owner._orientationResizePending;
      assert.equal(owner._orientationResizePending, null);
      assert.equal(owner._orientationResizeRelease, null);
      assert.equal(owner._orientationResizeReady, false);
      assert.equal(canvas.picture, 'last complete world');
      assert.ok(warnings.some(args => args.some(value => String(value).includes('orientation resize refill failed'))));
      resizeAndDraw(owner);
      await owner._orientationResizePending;
      assert.equal(owner.drawPreparedFrame(), true);
      assert.deepEqual(sizes, [[844, 390]]);
    }, { failFirstRefill: true });
  } finally { console.warn = previousWarn; }
});

test('a package that never refills cannot freeze the flight picture', async () => {
  const previousWarn = console.warn;
  console.warn = () => {};
  resetPackageDetachManifestsForTests();
  const previousWindow = globalThis.window;
  globalThis.window = { innerWidth: 844, innerHeight: 390, devicePixelRatio: 1 };
  const { owner, renderer, sizes } = harness();
  const geometry = new THREE.BoxGeometry();
  createPackageDetachManifest({ contentHash: 'never-refills', resources: [geometry] }, {
    redecode: async () => { throw new Error('package unreadable'); },
    collectResources: value => value.resources,
  });
  try {
    assert.equal(detachPackageGeometry(geometry, renderer), true);
    owner.scene = new THREE.Scene();
    owner.scene.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial()));
    owner.onResize();
    assert.equal(owner.drawPreparedFrame(), false);
    await owner._orientationResizePending;
    assert.equal(owner.drawPreparedFrame(), true, 'no further window event is needed');
    assert.deepEqual(sizes, [[844, 390]]);
  } finally {
    console.warn = previousWarn;
    globalThis.window = previousWindow;
    resetPackageDetachManifestsForTests();
  }
});

test('a menu rotation applies when its refill lands, with no further window event', async () => {
  await withPendingRefill(async ({ owner, sizes, release }) => {
    owner.state.mode = 'menu';
    owner.onResize();
    assert.deepEqual(sizes, []);
    release();
    await owner._orientationResizePending;
    assert.deepEqual(sizes, [[844, 390]]);
  });
});

test('same-aspect sizing needs only the next draw', () => {
  const previousWindow = globalThis.window;
  globalThis.window = { innerWidth: 400, innerHeight: 700, devicePixelRatio: 1 };
  try {
    const { owner, sizes } = harness();
    resizeAndDraw(owner);
    assert.deepEqual(sizes, [[400, 700]]);
    assert.equal(owner._orientationResizePending, undefined);
  } finally { globalThis.window = previousWindow; }
});
