// One tone curve wherever the world or a hull is drawn: Khronos PBR Neutral.
//
// Flight's composite (pipelineReadiness.js, LOOK_BASE.post.toneNeutral = 1) already runs it. These tests pin the
// other places a hull or the world reaches the canvas: the renderer's straight-to-canvas route
// (context loss, degraded post-processor) and the two preview canvases (the hull pad in the
// shipworks, hangar and new game; the Pip and Spanner crew in the armory). Before this they ran
// ACES Filmic, so the same paint rolled off and desaturated differently on the pad than in flight.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { after, test } from 'node:test';
import * as THREE from 'three';

import { LOOK_BASE } from '../src/data/lookMoods.js';
import { render } from '../src/render/renderer.js';
import { createPipSpannerPreview } from '../src/ui/orrery/pipSpannerPreview.js';

// Flight's base exposure: pipelineReadiness.js's composite default and the renderer's own fallback value.
// Sector profiles only trim it by a few percent either side.
const FLIGHT_BASE_EXPOSURE = 1;

// CPU fixture for the hull pad. createShipPreviewMount constructs THREE.WebGLRenderer itself, so
// swap that one export for a recorder; the mount, its scene and its lights are real.
const previewRenderers = [];
class RecordingRenderer {
  constructor({ canvas }) {
    this.domElement = canvas;
    this.debug = {};
    this.info = { programs: [] };
    this.properties = { get: () => ({}) };
    this.extensions = { has: () => false };
    // Three's own defaults, so the test proves the mount chose the curve rather than inherited it.
    this.outputColorSpace = THREE.SRGBColorSpace;
    this.toneMapping = THREE.NoToneMapping;
    this.toneMappingExposure = 0;
    this.retirements = 0;
    previewRenderers.push(this);
  }
  setPixelRatio() {}
  setSize() {}
  setClearColor() {}
  render() {}
  getContext() { return { isContextLost: () => this.retirements > 0 }; }
  dispose() {}
  forceContextLoss() { this.retirements++; }
}
const previousGlobals = new Map(['window', 'document', 'requestAnimationFrame', 'cancelAnimationFrame', '__toneCurveRenderer']
  .map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
after(() => {
  for (const [key, descriptor] of previousGlobals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  }
});
globalThis.__toneCurveRenderer = RecordingRenderer;
const previewUrl = new URL('../src/ui/shipPreviewMount.js', import.meta.url).href;
const hook = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'three' && context.parentURL === previewUrl) {
      return { url: 'fixture:tone-curve-three', shortCircuit: true };
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url === 'fixture:tone-curve-three') return { format: 'module', shortCircuit: true,
      source: `export * from ${JSON.stringify(import.meta.resolve('three'))}; export const WebGLRenderer = globalThis.__toneCurveRenderer;` };
    return next(url, context);
  },
});
let createShipPreviewMount;
try {
  ({ createShipPreviewMount } = await import(previewUrl));
} finally { hook.deregister(); }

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
    tagName: tag.toUpperCase(), width: 320, height: 200, clientWidth: 320, clientHeight: 200,
    style: {}, dataset: {}, children: [], classList: { toggle() {} },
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

test('the hull pad draws with PBR Neutral at flight\'s exposure, so a hull reads the same as in flight', () => {
  const mount = createShipPreviewMount(element(), { authoredShips: false, authoredWarmup: false });
  const renderer = previewRenderers.at(-1);
  try {
    assert.ok(renderer, 'the mount built its preview renderer');
    assert.equal(renderer.toneMapping, THREE.NeutralToneMapping,
      'the shipworks, hangar and new-game hull uses flight\'s Neutral curve, not ACES Filmic');
    assert.equal(renderer.toneMappingExposure, FLIGHT_BASE_EXPOSURE,
      'the hull pad runs flight\'s base exposure');
    assert.equal(renderer.outputColorSpace, THREE.SRGBColorSpace);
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
  for (const file of ['src/render/renderer.js', 'src/ui/shipPreviewMount.js', 'src/ui/orrery/pipSpannerPreview.js']) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /ACESFilmicToneMapping/,
      `${file} must not select ACES Filmic: PBR Neutral is the one curve for the world and for hulls`);
    assert.match(source, /THREE\.NeutralToneMapping/, `${file} selects THREE.NeutralToneMapping`);
  }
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
