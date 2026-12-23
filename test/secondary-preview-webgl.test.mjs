// One graphics context for the game and every ship preview (FX-7-MOUNT).
//
// The Shipworks pad and the New Game / Save Load hull used to open a second WebGLRenderer each. That
// context was refused outright on Intel GPUs (the old `secondaryPreviewWebGlBlocked` gate, which these
// cases used to pin) and TDR'd the live one where it was not. A preview now hands its scene to the UI
// stage, which draws it into the host's rectangle on the game's one renderer. These cases pin that:
// the mount constructs no renderer whatever the GPU or the context state, its picture reaches the
// glass only through the stage's draw, and the stage owns what a loss, a restore and a second
// request do to it.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { registerHooks } from 'node:module';
import * as THREE from 'three';
import { presentUiStage, releaseUiStage, retireUiStageForContextLoss, resumeUiStageAfterContextRestore } from '../src/render/uiStage.js';

// Any module in the preview's graph that constructs a WebGLRenderer fails this file by name.
const constructions = [];
globalThis.__noPreviewRenderer = class {
  constructor() { constructions.push(new Error().stack); }
};
const hook = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'three' && /\/src\//.test(context.parentURL || '')) {
      return { url: 'fixture:no-renderer-three', shortCircuit: true };
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url === 'fixture:no-renderer-three') return { format: 'module', shortCircuit: true,
      source: `export * from ${JSON.stringify(import.meta.resolve('three'))}; export const WebGLRenderer = globalThis.__noPreviewRenderer;` };
    return next(url, context);
  },
});
let createShipPreviewMount;
try {
  ({ createShipPreviewMount } = await import('../src/ui/shipPreviewMount.js'));
} finally { hook.deregister(); }

const gradient = { addColorStop() {} };
const context2d = new Proxy({}, { get(target, key) {
  if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => gradient;
  if (key === 'measureText') return () => ({ width: 10 });
  if (key === 'getImageData' || key === 'createImageData') return () => ({ data: new Uint8ClampedArray(256 * 256 * 4) });
  return target[key] ?? (() => {});
} });
const previousGlobals = new Map(['window', 'document', 'requestAnimationFrame', 'cancelAnimationFrame', 'SF', '__noPreviewRenderer']
  .map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
after(() => {
  for (const [key, descriptor] of previousGlobals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  }
});
globalThis.window = { devicePixelRatio: 1 };
globalThis.document = { createElement: element, createElementNS: (_ns, tag) => element(tag) };
globalThis.requestAnimationFrame = () => 1;
globalThis.cancelAnimationFrame = () => {};

/** A host element with a real box on a 1280x720 window. */
function element(tag = 'canvas', box = { left: 100, top: 50, width: 320, height: 200 }) {
  return {
    tagName: tag.toUpperCase(), clientWidth: box.width, clientHeight: box.height, isConnected: true,
    style: {}, dataset: {},
    getBoundingClientRect: () => box,
    getContext: () => context2d, addEventListener() {}, removeEventListener() {},
    prepend() {}, remove() {},
  };
}

/** The game's one renderer, as the UI stage drives it. Records every draw with the GL state it ran under. */
class SharedRenderer {
  constructor() {
    this.shadowMap = { enabled: false, needsUpdate: false };
    this.autoClear = true;
    this.autoClearColor = true;
    this.target = null;
    this.viewport = new THREE.Vector4(0, 0, 1280, 720);
    this.scissor = new THREE.Vector4();
    this.scissorTest = false;
    this.clearColor = new THREE.Color(0x060912);
    this.clearAlpha = 1;
    this.draws = [];
    this.disposals = 0;
    this.lost = false;
    this.properties = { get: () => ({}) };
    this.extensions = { has: () => false };
    this.info = { programs: [] };
  }
  render(scene, camera) {
    this.draws.push({
      scene, camera,
      viewport: this.viewport.clone(), scissor: this.scissor.clone(), scissorTest: this.scissorTest,
      autoClearColor: this.autoClearColor, clear: this.clearColor.getHex(), clearAlpha: this.clearAlpha,
    });
  }
  getSize(target) { return target.set(1280, 720); }
  getDrawingBufferSize(target) { return target.set(2560, 1440); }
  getPixelRatio() { return 2; }
  getRenderTarget() { return this.target; }
  getViewport(v) { return v.copy(this.viewport); }
  getScissor(v) { return v.copy(this.scissor); }
  getScissorTest() { return this.scissorTest; }
  getClearColor(c) { return c.copy(this.clearColor); }
  getClearAlpha() { return this.clearAlpha; }
  setRenderTarget(t) { this.target = t; }
  setViewport(v) { this.viewport.copy(v); }
  setScissor(v) { this.scissor.copy(v); }
  setScissorTest(on) { this.scissorTest = on; }
  setClearColor(color, alpha = 1) { this.clearColor.set(color); this.clearAlpha = alpha; }
  getContext() { return { isContextLost: () => this.lost }; }
  dispose() { this.disposals++; }
  forceContextLoss() { this.lost = true; }
}

const state = { mode: 'menu', ui: {}, render: {} };
function stage(renderer) {
  renderer.draws.length = 0;
  presentUiStage({ render: { renderer }, state });
  return renderer.draws;
}
function hulls(scene) {
  const roots = [];
  scene.traverse((object) => { if (object.userData?.previewDefId) roots.push(object); });
  return roots;
}
function hullsIn(scene) {
  return [...new Set(hulls(scene).map((root) => root.userData.previewDefId))];
}
function previewMount(options = {}) {
  const firstFrames = [];
  const mount = createShipPreviewMount(element(), { authoredShips: false, authoredWarmup: false, ...options,
    onFirstFrame: (frame) => firstFrames.push(frame.defId) });
  return { mount, firstFrames };
}

test('the mount constructs no WebGLRenderer of its own, on Intel, on a discrete GPU or on a lost context', () => {
  // The inputs the old gate refused a second context for. None of them is read any more.
  const intel = 'ANGLE (Intel, Intel(R) Graphics (0x00007D45) Direct3D11 vs_5_0 ps_5_0, D3D11)';
  const contexts = [
    { mode: 'flight', ui: { docked: false }, render: { renderer: { getContext: () => ({ RENDERER: 0x1f01, getParameter: () => intel }) } } },
    { mode: 'flight', ui: { docked: true }, render: { renderer: { getContext: () => ({ RENDERER: 0x1f01, getParameter: () => intel }) } } },
    { mode: 'flight', ui: { docked: true }, render: { renderer: { getContext: () => ({ isContextLost: () => true }) } } },
    { mode: 'flight', ui: { docked: true }, render: { renderer: { getContext: () => ({ RENDERER: 0x1f01, getParameter: () => 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070)' }) } } },
  ];
  const mounts = [];
  for (const live of contexts) {
    globalThis.SF = { state: live };
    mounts.push(previewMount({ dockId: 'place_dock_interior' }).mount);
  }
  try {
    assert.deepEqual(constructions, [], 'no preview path constructs a WebGLRenderer');
    assert.equal(globalThis.__SF_UI_STAGE__().contexts, 1, 'the stage reports the one context the game has');
  } finally {
    for (const mount of mounts) mount.dispose();
    delete globalThis.SF;
  }
});

test('a preview reaches the glass only through the stage, drawn into its host rectangle with the shared renderer', () => {
  const renderer = new SharedRenderer();
  stage(renderer); // the stage has presented: that is what publishes the surface a preview adopts
  const host = element();
  const firstFrames = [];
  const mount = createShipPreviewMount(host, { authoredShips: false, authoredWarmup: false,
    onFirstFrame: ({ defId }) => firstFrames.push(defId) });

  mount.show('ship_pelican', { rotating: false });
  assert.equal(renderer.draws.length, 0, 'show() submits; it draws nothing itself');
  assert.deepEqual(firstFrames, [], 'nothing has drawn, so no first frame is reported yet');
  assert.equal(globalThis.__SF_UI_STAGE__().previews, 1);

  const [draw] = stage(renderer);
  assert.ok(draw, 'the stage drew the preview');
  assert.deepEqual(hullsIn(draw.scene), ['ship_pelican']);
  assert.deepEqual(firstFrames, ['ship_pelican'], 'the first frame is reported after the stage drew it');
  // The host sits at (100, 50) in a 1280x720 window whose buffer is 2560x1440. CSS pixels scale to
  // the buffer with the y flip, and Three's canvas viewport takes them back in logical units.
  assert.deepEqual(draw.viewport.toArray(), [100, 470, 320, 200], 'the viewport is the host box, bottom-left origin');
  assert.deepEqual(draw.scissor.toArray(), [100, 470, 320, 200], 'and so is the scissor');
  assert.equal(draw.scissorTest, true, 'the draw cannot spill outside the host');
  assert.equal(draw.autoClearColor, false, 'a hull with no hangar is see-through: it keeps the picture beneath it');
  assert.deepEqual([renderer.viewport.toArray(), renderer.scissorTest, renderer.autoClearColor, renderer.clearColor.getHex()],
    [[0, 0, 1280, 720], false, true, 0x060912], 'and the renderer gets its canvas state back');

  // The turntable poses on the mount's clock; the stage keeps drawing the same submission.
  const before = stage(renderer)[0];
  const yawBefore = hulls(before.scene)[0].rotation.y;
  mount.rotateBy(0.5);
  const after = stage(renderer)[0];
  assert.equal(after.scene, before.scene, 'one view per mount, re-registered rather than multiplied');
  assert.equal(hulls(after.scene)[0].rotation.y, yawBefore + 0.5, 'the next draw shows the hull turned');

  host.getBoundingClientRect = () => ({ left: 0, top: 0, width: 0, height: 0 }); // a host out of layout
  assert.equal(stage(renderer).length, 0, 'a host with no box is not drawn');

  mount.dispose();
  assert.equal(globalThis.__SF_UI_STAGE__().previews, 0);
  assert.equal(stage(renderer).length, 0, 'a disposed mount is never drawn again');
  assert.deepEqual([renderer.disposals, renderer.lost], [0, false], 'and the game keeps its renderer and its context');
});

test('a hangar preview clears its rectangle to its own ground, as its opaque canvas did', () => {
  const renderer = new SharedRenderer();
  stage(renderer);
  const mount = previewMount({ dockId: 'place_dock_interior' }).mount;
  try {
    mount.show('ship_pelican', { rotating: false });
    const docked = stage(renderer)[0];
    assert.equal(docked.clear, 0x0a0908, 'the hangar is an opaque room');
    assert.equal(docked.clearAlpha, 1);
    assert.equal(docked.autoClearColor, true);
    mount.setDockId(null); // For Sale draws the hull alone on the ring's glass
    const bare = stage(renderer)[0];
    assert.equal(bare.autoClearColor, false, 'without a hangar the hull stands on what is beneath it');
  } finally { mount.dispose(); }
});

test('two previews requested before the first is ready leave only the second submitted', () => {
  const renderer = new SharedRenderer();
  stage(renderer);
  const { mount, firstFrames } = previewMount();
  try {
    mount.show('ship_pelican', { rotating: false });
    mount.show('ship_bastion', { rotating: false }); // the player moved on before the first hull drew
    assert.equal(globalThis.__SF_UI_STAGE__().previews, 1, 'one mount submits one view');
    const draws = stage(renderer);
    assert.equal(draws.length, 1);
    assert.deepEqual(hullsIn(draws[0].scene), ['ship_bastion'], 'the stage draws the hull that was asked for last');
    assert.deepEqual(firstFrames, ['ship_bastion'], 'the superseded hull never reports a frame');
  } finally { mount.dispose(); }
});

test('a hidden host keeps no picture, and a deactivated mount withdraws its view', () => {
  const renderer = new SharedRenderer();
  stage(renderer);
  const host = element();
  const mount = createShipPreviewMount(host, { authoredShips: false, authoredWarmup: false });
  try {
    mount.show('ship_pelican', { rotating: false });
    assert.equal(stage(renderer).length, 1);
    let visibility = 'visible';
    globalThis.getComputedStyle = () => ({ visibility }); // a vacant save slot hides its host
    try {
      visibility = 'hidden';
      assert.equal(stage(renderer).length, 0, 'a host hidden with visibility is not drawn');
    } finally { delete globalThis.getComputedStyle; }
    mount.setActive(false); // Shipworks on hide
    assert.equal(globalThis.__SF_UI_STAGE__().previews, 0);
    assert.equal(stage(renderer).length, 0);
    mount.setActive(true);
    assert.equal(stage(renderer).length, 1, 'and on show it is back');
  } finally { mount.dispose(); }
});

test('a lost context drops every preview and the restored one rebuilds them before they draw again', () => {
  const renderer = new SharedRenderer();
  stage(renderer);
  const { mount } = previewMount();
  try {
    mount.show('ship_pelican', { rotating: false });
    assert.equal(stage(renderer).length, 1);

    renderer.lost = true;
    retireUiStageForContextLoss(renderer);
    assert.equal(stage(renderer).length, 0, 'nothing is submitted to a lost context');
    assert.equal(globalThis.__SF_UI_STAGE__().previews, 1, 'the view is kept for its owner');

    renderer.lost = false;
    resumeUiStageAfterContextRestore(renderer);
    const [rebuilt] = stage(renderer);
    assert.ok(rebuilt, 'the stage hands the restored surface to the view and draws it in the same frame');
    assert.deepEqual(hullsIn(rebuilt.scene), ['ship_pelican']);
    assert.equal(stage(renderer)[0].scene, rebuilt.scene, 'and goes on drawing it');
  } finally { mount.dispose(); }
});

test('the stage drops its previews when the canvas goes back to a world picture, and a live mount re-submits', () => {
  const renderer = new SharedRenderer();
  stage(renderer);
  const { mount } = previewMount();
  try {
    mount.show('ship_pelican', { rotating: false });
    stage(renderer);
    releaseUiStage('hull-swap'); // the berth re-seats another ship under the station
    assert.equal(globalThis.__SF_UI_STAGE__().previews, 1, 'a stage scene swap is not a preview\'s business');
    releaseUiStage('flight-resumed'); // the loop, on the frame the canvas goes back to the world
    assert.equal(globalThis.__SF_UI_STAGE__().previews, 0, 'no preview may cover a flight picture');
    assert.equal(stage(renderer).length, 0);
    mount.rotateBy(0.25); // the mount's next pose hands it back
    assert.equal(stage(renderer).length, 1);
  } finally { mount.dispose(); }
});
