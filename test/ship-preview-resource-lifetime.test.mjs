import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createVisualFactory } from '../src/render/visualFactory.js';
import { SHIPS } from '../src/data/ships.js';
import { presentUiStage } from '../src/render/uiStage.js';
import * as THREE from 'three';
import { rememberStaticBatchGeometry, retainStaticBatchGeometryForObject,
  releaseStaticBatchGeometryForObject, clearStaticBatchGeometryCacheForTests } from '../src/render/staticBatchGeometryCache.js';

// CPU ownership fixture. The constructor, visual factory, caches and disposal events are real;
// the shared renderer and the browser surfaces are substitutes. These are not GPU/device observations.
// The preview owns no renderer (FX-7-MOUNT): it hands its scene to the UI stage, so the fixture reads
// the scene back off the stage's draw.
const state = { mode: 'menu', ui: {}, render: {} };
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
    this.properties = { get: () => ({}) };
    this.extensions = { has: () => false };
    this.info = { programs: [] };
  }
  render(scene) { this.draws.push({ scene }); }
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
  dispose() { this.disposals++; }
  forceContextLoss() { this.disposals += 100; }
}
function sharedRenderer() {
  const renderer = new SharedRenderer();
  presentUiStage({ render: { renderer }, state }); // the stage has presented: that publishes the surface
  return renderer;
}
function drawn(renderer) {
  renderer.draws.length = 0;
  presentUiStage({ render: { renderer }, state });
  return renderer.draws.at(-1)?.scene;
}

const previous = new Map(['window', 'document', 'requestAnimationFrame', 'cancelAnimationFrame']
  .map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
after(() => {
  for (const [key, descriptor] of previous) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  }
});
const { createShipPreviewMount } = await import('../src/ui/shipPreviewMount.js');
const { createStageHull } = await import('../src/ui/screens/stageHull.js');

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

function resources(root) {
  const geometries = new Set(), materials = new Set();
  root.traverse(node => {
    if (node.geometry) geometries.add(node.geometry);
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      if (material) materials.add(material);
    }
  });
  return { geometries, materials };
}
function mountPreview() {
  const renderer = sharedRenderer();
  const mount = createShipPreviewMount(element(), { authoredShips: false, authoredWarmup: false });
  return { mount, renderer };
}

test('real preview teardown releases its cached geometry lease without stealing a live scene borrower', () => {
  clearStaticBatchGeometryCacheForTests();
  const { mount, renderer } = mountPreview();
  mount.show('ship_pelican', { rotating: false });
  let root;
  drawn(renderer).traverse(object => { if (!root && object.userData?.kind === 'ship') root = object; });
  assert.ok(root, 'the stage draws a real preview with a mounted ship');
  const geometry = new THREE.BoxGeometry();
  let disposals = 0;
  geometry.addEventListener('dispose', () => disposals++);
  rememberStaticBatchGeometry('preview-fixture', geometry);
  const previewLeaf = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
  const sceneLeaf = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
  let residencyReleases = 0;
  previewLeaf.userData.releaseAuthoredAssetResidency = () => { residencyReleases++; };
  retainStaticBatchGeometryForObject(previewLeaf); retainStaticBatchGeometryForObject(sceneLeaf);
  root.add(previewLeaf);
  rememberStaticBatchGeometry('preview-evictor', new THREE.BoxGeometry(), 1);
  mount.dispose(); mount.dispose();
  assert.equal(residencyReleases, 1);
  assert.equal(releaseStaticBatchGeometryForObject(previewLeaf), false,
    'the preview released its own lease exactly once: nothing is left to release');
  assert.equal(disposals, 0, 'separate live scene still owns its lease');
  releaseStaticBatchGeometryForObject(sceneLeaf);
  assert.equal(disposals, 0, 'and the cache still owns its key');
  clearStaticBatchGeometryCacheForTests();
  assert.equal(disposals, 1, 'with no lease and no key left, the geometry is disposed once');
  previewLeaf.material.dispose(); sceneLeaf.material.dispose();
});

test('retirement preserves real factory geometry borrowed by another hull and releases only preview material clones', () => {
  const def = SHIPS.find(ship => ship.id === 'ship_pelican');
  const main = resources(createVisualFactory().build({ id: 2, type: 'ship', team: 0, factionId: 'faction_free',
    radius: def.collisionRadius || 14, data: { defId: def.id, fittings: [], weapons: [] } }));
  const { mount, renderer } = mountPreview();
  mount.show(def.id, { rotating: false });
  const preview = resources(drawn(renderer));
  const shared = [...preview.geometries].filter(g => g.userData.spacefaceSharedAsset);
  assert(shared.some(g => main.geometries.has(g)), 'a second real factory hull borrows the same cache geometry');
  let sharedDisposals = 0, mainMaterialDisposals = 0, cloneDisposals = 0;
  for (const geometry of shared) geometry.addEventListener('dispose', () => sharedDisposals++);
  for (const material of main.materials) material.addEventListener('dispose', () => mainMaterialDisposals++);
  const clones = [...preview.materials].filter(m => m.isMeshStandardMaterial || m.isMeshPhysicalMaterial);
  assert(clones.length > 0);
  for (const material of clones) {
    assert(!main.materials.has(material), 'preview tuning owns a clone rather than the factory material');
    material.addEventListener('dispose', () => cloneDisposals++);
  }
  try { mount.dispose(); mount.dispose(); }
  finally { assert.equal(renderer.disposals, 0, 'the shared renderer and its context belong to the game, not the preview'); }
  assert.equal(sharedDisposals, 0, 'preview retirement must not invalidate cache-owned GPU buffers');
  assert.equal(mainMaterialDisposals, 0);
  assert.equal(cloneDisposals, clones.length, 'each preview-owned material is released once');
});

test('cache eviction releases the evicted preview clones and leaves shared geometry and the current hull alive', () => {
  const { mount, renderer } = mountPreview();
  mount.show('ship_pelican', { rotating: false, fittings: [] });
  const first = resources(drawn(renderer));
  const clones = [...first.materials].filter(m => m.isMeshStandardMaterial || m.isMeshPhysicalMaterial);
  let sharedDisposals = 0, cloneDisposals = 0;
  for (const geometry of first.geometries) {
    if (geometry.userData.spacefaceSharedAsset) geometry.addEventListener('dispose', () => sharedDisposals++);
  }
  for (const material of clones) material.addEventListener('dispose', () => cloneDisposals++);
  try {
    for (let length = 1; length <= 16; length++) {
      mount.show('ship_pelican', { rotating: false, fittings: Array(length).fill(null) });
    }
    assert.equal(cloneDisposals, clones.length, 'the seventeenth cache entry retires the first');
    assert.equal(sharedDisposals, 0);
    assert.equal(globalThis.__SF_UI_STAGE__().previews, 1, 'eviction must not withdraw the displayed surface');
    assert.equal(mount.getDefId(), 'ship_pelican');
  } finally { mount.dispose(); }
  assert.equal(cloneDisposals, clones.length, 'later teardown does not dispose evicted clones again');
});

test('real stage release/restore callbacks keep one hull view per live stage and leave none behind', () => {
  const renderer = sharedRenderer();
  const stage = createStageHull(element('div'), { rootEl: element('section'), dock: false,
    mountFactory: (canvas, options) => createShipPreviewMount(canvas, { ...options, authoredShips: false, authoredWarmup: false }) });
  const ctx = { state: { settings: { video: { motionReduce: true } } } };
  const views = () => globalThis.__SF_UI_STAGE__().previews;
  for (let attempt = 0; attempt < 3; attempt++) {
    assert.equal(stage.hasMount(), true, 'a live stage has its hull mount');
    assert.equal(views(), 0, 'a mount that has shown nothing submits nothing');
    stage.show('ship_pelican');
    assert.equal(views(), 1, 'one live stage, one hull view');
    assert.ok(drawn(renderer), 'and the stage draws it');
    stage.activate(ctx);
    assert.equal(views(), 1);
    stage.deactivate();
    assert.equal(views(), 0, 'a hidden stage withdraws its hull');
    assert.equal(drawn(renderer), undefined);
    assert.equal(stage.release(), true); assert.equal(stage.release(), false);
    assert.equal(stage.hasMount(), false);
    assert.equal(views(), 0, 'a released stage leaves no view on the stage renderer');
    assert.equal(drawn(renderer), undefined);
    if (attempt < 2) {
      assert.equal(stage.restore(), true); assert.equal(stage.restore(), false);
      assert.equal(stage.hasMount(), true, 'a failed start hands back a stage with a fresh mount');
    }
  }
  stage.dispose(); stage.dispose();
  assert.equal(views(), 0);
  assert.equal(renderer.disposals, 0, 'no stage ever disposed the shared renderer');
});
