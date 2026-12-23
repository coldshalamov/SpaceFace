// One tone curve wherever the world or a hull is drawn: Khronos PBR Neutral.
//
// Flight's composite (pipelineReadiness.js, LOOK_BASE.post.toneNeutral = 1) already runs it. These tests pin the
// other places a hull or the world reaches the canvas: the renderer's straight-to-canvas route
// (context loss, degraded post-processor); the shipworks, hangar and new-game hull pad, which draws
// through that same renderer in a scoped rectangle of the UI stage (FX-7-MOUNT); and the Pip and
// Spanner crew in the armory. Before this they ran ACES Filmic, so the same paint rolled off and
// desaturated differently on the pad than in flight.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, test } from 'node:test';
import * as THREE from 'three';

import { LOOK_BASE } from '../src/data/lookMoods.js';
import { render } from '../src/render/renderer.js';
import { presentUiStage } from '../src/render/uiStage.js';
import { createPipSpannerPreview } from '../src/ui/orrery/pipSpannerPreview.js';

// Flight's base exposure: pipelineReadiness.js's composite default and the renderer's own fallback value.
// Sector profiles only trim it by a few percent either side.
const FLIGHT_BASE_EXPOSURE = 1;

// CPU fixture for the hull pad. The mount owns no renderer: it hands its scene to the UI stage, which
// draws with the game's one. The recorder stands in for that renderer with the values renderer.js
// gives it at start-up, and reports the curve each draw ran under. The mount, its scene and its lights
// are real.
const state = { mode: 'menu', ui: {}, render: {} };
class SharedRenderer {
  constructor() {
    this.toneMapping = THREE.NeutralToneMapping;
    this.toneMappingExposure = FLIGHT_BASE_EXPOSURE;
    this.outputColorSpace = THREE.SRGBColorSpace;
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
    this.properties = { get: () => ({}) };
    this.extensions = { has: () => false };
    this.info = { programs: [] };
  }
  render(scene, camera) {
    this.draws.push({ scene, camera, tone: [this.toneMapping, this.toneMappingExposure, this.outputColorSpace] });
  }
  getSize(target) { return target.set(1280, 720); }
  getDrawingBufferSize(target) { return target.set(1280, 720); }
  getPixelRatio() { return 1; }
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
  getContext() { return { isContextLost: () => false }; }
  dispose() {}
}
const previousGlobals = new Map(['window', 'document', 'requestAnimationFrame', 'cancelAnimationFrame']
  .map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
after(() => {
  for (const [key, descriptor] of previousGlobals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  }
});
const { createShipPreviewMount } = await import('../src/ui/shipPreviewMount.js');

const gradient = { addColorStop() {} };
const context2d = new Proxy({}, { get(target, key) {
  if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => gradient;
  if (key === 'measureText') return () => ({ width: 10 });
  if (key === 'getImageData' || key === 'createImageData') return () => ({ data: new Uint8ClampedArray(256 * 256 * 4) });
  return target[key] ?? (() => {});
} });
function element(tag = 'canvas') {
  const attributes = new Map();
  return {
    tagName: tag.toUpperCase(), width: 320, height: 200, clientWidth: 320, clientHeight: 200, isConnected: true,
    style: {}, dataset: {}, children: [], classList: { toggle() {} },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 320, height: 200 }),
    getContext: () => context2d, addEventListener() {}, removeEventListener() {},
    setAttribute(key, value) { attributes.set(key, String(value)); },
    getAttribute(key) { return attributes.get(key) ?? null; },
    removeAttribute(key) { attributes.delete(key); },
    prepend(child) { child.parentNode = this; this.children.unshift(child); },
    remove() { this.parentNode?.children.splice(this.parentNode.children.indexOf(this), 1); this.parentNode = null; },
  };
}
globalThis.window = { devicePixelRatio: 1 };
globalThis.document = { createElement: element, createElementNS: (_ns, tag) => element(tag) };
globalThis.requestAnimationFrame = () => 1;
globalThis.cancelAnimationFrame = () => {};

function fallbackHarness(video = {}) {
  const renderer = { toneMappingExposure: 0, toneMapping: THREE.NeutralToneMapping };
  const harness = Object.create(render);
  Object.assign(harness, {
    state: { settings: { video }, render: {} },
    _sectorPost: null,
    _postOptionsSig: null,
    bloom: { setOptions() {} },
    _renderGraph: null,
    renderer,
  });
  return { harness, renderer };
}

test('flight\'s house curve is PBR Neutral, the curve every other canvas now matches', () => {
  assert.equal(LOOK_BASE.post.toneNeutral, 1,
    'the flight composite runs Khronos PBR Neutral; the previews and the fallback route follow it');
});

test('the straight-to-canvas flight route tone-maps with PBR Neutral, not ACES Filmic', () => {
  const { harness, renderer } = fallbackHarness();
  harness._syncPostOptions(true);
  assert.equal(renderer.toneMapping, THREE.NeutralToneMapping,
    'the route leaves the constructor\'s curve alone: a context-loss or degraded-post frame keeps flight\'s Neutral curve');
  assert.equal(renderer.toneMappingExposure, FLIGHT_BASE_EXPOSURE,
    'with no player or sector exposure the route runs flight\'s base exposure');

  const authored = fallbackHarness();
  authored.harness._sectorPost = { exposure: 0.94 };
  authored.harness._syncPostOptions(true);
  assert.equal(authored.renderer.toneMapping, THREE.NeutralToneMapping,
    'the route leaves the constructor\'s curve alone');
  assert.equal(authored.renderer.toneMappingExposure, 0.94,
    'the route follows the sector\'s authored exposure exactly as the composite does');

  const off = fallbackHarness({ acesToneMapping: false });
  off.harness._syncPostOptions(true);
  assert.equal(off.renderer.toneMapping, THREE.NeutralToneMapping,
    'tone mapping is one curve for the whole session; a settings file cannot switch it');
});

test('a sector crossing keeps the straight-to-canvas route on PBR Neutral through the blend', () => {
  const { harness, renderer } = fallbackHarness();
  harness._applySectorPostTransitionOptions({ exposure: 0.97, acesToneMapping: true });
  assert.equal(renderer.toneMapping, THREE.NeutralToneMapping,
    'the mid-transition frames leave the constructor\'s Neutral curve alone, same as the settled sector');
  assert.equal(renderer.toneMappingExposure, 0.97);

  harness._applySectorPostTransitionOptions({ acesToneMapping: false });
  assert.equal(renderer.toneMapping, THREE.NeutralToneMapping,
    'tone mapping is one curve for the whole session; a settings file cannot switch it');
  assert.equal(renderer.toneMappingExposure, FLIGHT_BASE_EXPOSURE);
});

test('the hull pad draws through the shared renderer, on PBR Neutral at flight\'s exposure, so a hull reads the same as in flight', () => {
  const renderer = new SharedRenderer();
  presentUiStage({ render: { renderer }, state }); // the stage has presented: that publishes the surface
  const mount = createShipPreviewMount(element(), { authoredShips: false, authoredWarmup: false });
  try {
    const before = [renderer.toneMapping, renderer.toneMappingExposure, renderer.outputColorSpace];
    mount.show('ship_pelican', { rotating: false });
    assert.deepEqual(renderer.draws, [], 'the pad draws nothing itself');
    renderer.draws.length = 0;
    presentUiStage({ render: { renderer }, state });
    const [draw] = renderer.draws;
    assert.ok(draw, 'the UI stage drew the hull pad with the shared renderer');
    assert.deepEqual(draw.tone, [THREE.NeutralToneMapping, FLIGHT_BASE_EXPOSURE, THREE.SRGBColorSpace],
      'the shipworks, hangar and new-game hull runs the shared renderer\'s Neutral curve at flight\'s base exposure');
    assert.deepEqual([renderer.toneMapping, renderer.toneMappingExposure, renderer.outputColorSpace], before,
      'and hands the renderer back on the same curve');
  } finally { mount.dispose(); }
});

test('the Pip and Spanner crew canvas draws with PBR Neutral at flight\'s exposure', () => {
  const renderer = { setPixelRatio() {}, setClearColor() {}, setSize() {}, render() {},
    info: { programs: [] }, getContext: () => ({ isContextLost: () => false }), dispose() {}, forceContextLoss() {},
    toneMapping: THREE.NoToneMapping, toneMappingExposure: 0, outputColorSpace: '' };
  const canvas = { getContext() {}, clientWidth: 360, clientHeight: 216, addEventListener() {}, removeEventListener() {} };
  const view = createPipSpannerPreview({ canvas, doc: { defaultView: {} }, rendererFactory: () => renderer,
    leaseFactory: () => ({ load: () => new Promise(() => {}), release() {} }) });
  try {
    assert.ok(view, 'the crew preview mounted');
    assert.equal(renderer.toneMapping, THREE.NeutralToneMapping,
      'the armory crew uses flight\'s Neutral curve, not ACES Filmic');
    assert.equal(renderer.toneMappingExposure, FLIGHT_BASE_EXPOSURE);
    assert.equal(renderer.outputColorSpace, THREE.SRGBColorSpace);
  } finally { view.dispose(); }
});

test('no canvas that draws the world or a hull is left on ACES Filmic', () => {
  for (const file of ['src/render/renderer.js', 'src/ui/orrery/pipSpannerPreview.js']) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /ACESFilmicToneMapping/,
      `${file} must not select ACES Filmic: PBR Neutral is the one curve for the world and for hulls`);
    assert.match(source, /THREE\.NeutralToneMapping/, `${file} selects THREE.NeutralToneMapping`);
  }
  // The ship preview mount has no renderer of its own to give a curve (FX-7-MOUNT): it draws on the
  // game's one, whose curve is pinned above and below.
  const mountSource = readFileSync(new URL('../src/ui/shipPreviewMount.js', import.meta.url), 'utf8');
  assert.doesNotMatch(mountSource, /new THREE\.WebGLRenderer|\.toneMapping\s*=|toneMappingExposure\s*=|ACESFilmicToneMapping/,
    'the hull pad inherits the shared renderer\'s curve; it owns no renderer and overrides nothing');
  // The renderer's start-up value, before the first post-options sync: read by the first
  // straight-to-canvas frame and by the shader warm-up that keys programs on renderer.toneMapping.
  const rendererSource = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  assert.match(rendererSource, /\n {4}renderer\.toneMapping = THREE\.NeutralToneMapping;\r?\n {4}renderer\.setClearColor\(0x060912, 1\);/,
    'the renderer starts on PBR Neutral, so the first frame and the warm-up key match every later frame');
});

test('Works inherits the main composite exposure and tone curve', () => {
  const board = readFileSync(new URL('../src/ui/asteroid/asteroidRenderer3d.js', import.meta.url), 'utf8');
  assert.doesNotMatch(board, /\.toneMapping\s*=|\bexposure\s*:|\.setOptions\(|new SpaceRenderGraph/);
  const stage = readFileSync(new URL('../src/render/uiStage.js', import.meta.url), 'utf8');
  assert.match(stage, /graph\.renderSceneViewport\(board\.scene, board\.camera, rect, buffer\)/);
  assert.doesNotMatch(stage.slice(stage.indexOf('function presentWorksBoard'), stage.indexOf('export function presentUiStage')), /setOptions|toneMapping|exposure/);
});
