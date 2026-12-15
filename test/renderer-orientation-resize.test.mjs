import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { render, runWebGlContextRestoreRebuild, disposeObjectNode, disposeRendererOwnedResources } from '../src/render/renderer.js';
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

function harness() {
  const sizes = [], postSizes = [];
  let ratio = 1;
  const canvas = { width: 390, height: 664, style: {}, picture: 'last complete world' };
  const renderer = {
    domElement: canvas,
    properties: new Map(),
    info: { programs: [] },
    renderBufferDirect() {},
    getPixelRatio: () => ratio,
    setPixelRatio(value) { ratio = value; },
    getDrawingBufferSize(out) { return out.set(canvas.width, canvas.height); },
    getSize(out) { return out.set(canvas.width / ratio, canvas.height / ratio); },
    setDrawingBufferSize(w, h, nextRatio) {
      ratio = nextRatio;
      sizes.push([w, h]);
      canvas.width = w * ratio;
      canvas.height = h * ratio;
      canvas.picture = 'cleared by buffer resize';
    },
  };
  const owner = Object.assign(Object.create(render), {
    renderer,
    state: { mode: 'flight', settings: { video: {} }, render: {} },
    _drawBufferAspectClass: 'port',
    _rendererGeneration: 1,
    _rendererResourcesDisposed: false,
    _contextRecovery: { generation: 0 },
    _authoredPreparationEpoch: 0,
    cam: { onResize() {} },
    _renderGraph: { setSize(w, h) { postSizes.push([w, h]); }, setOptions() {}, render() { return true; } },
  });
  return { owner, renderer, canvas, sizes, postSizes };
}

test('window resizes preserve the complete flight picture until one replacement draw', () => {
  const previous = globalThis.window;
  const { owner, canvas, sizes } = harness();
  try {
    globalThis.window = { innerWidth: 420, innerHeight: 720, devicePixelRatio: 1 };
    owner._queueWindowResize();
    window.innerWidth = 488;
    window.innerHeight = 866;
    owner._queueWindowResize();
    assert.deepEqual(sizes, []);
    assert.equal(canvas.picture, 'last complete world');
    // Stop at the first presentation consumer, after the real resize and before scene traversal.
    const reachedRows = new Error('reached rows');
    owner._readPresentedPicture = () => 0;
    owner._bindPresentedRows = () => { throw reachedRows; };
    assert.throws(() => owner._preparePresentedFrame(0, 1 / 60), error => error === reachedRows);
    assert.deepEqual(sizes, [[488, 866]]);
    assert.deepEqual(owner._projectionViewport, { width: 488, height: 866 });
    assert.deepEqual(canvas.style, {}, 'the stylesheet must track the viewport during a stall');
    assert.equal(owner._windowResizePending, false);
    owner.state.mode = 'menu';
    window.innerWidth = 520;
    owner._queueWindowResize();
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
    owner.onResize();
    assert.equal(owner._windowResizePending, true);
    assert.equal(cameraUpdates, 0);
    assert.equal(canvas.picture, 'last complete world');
    window.innerWidth = 480;
    window.innerHeight = 768;
    owner.onResize();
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
    h.owner.onResize();
    assert.deepEqual(h.sizes, [[844, 390]], 'CPU-ready orientation commits in the actual resize call');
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
    owner.onResize();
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
    owner.onResize();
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
    owner._renderPostRoute('bloom', scene, new THREE.PerspectiveCamera());
    assert.deepEqual(sizes, [[900, 390]]);
    assert.deepEqual(postSizes, [[900, 390]]);
    assert.equal(owner._drawBufferAspectClass, 'land');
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
      owner.onResize();
      release();
      await new Promise(setImmediate);
      assert.equal(owner._orientationResizeReady, true, 'the real canonical scene collectors exclude cached geometry');
      assert.equal(cachedDecodes, 0);
      owner._renderPostRoute('bloom', scene, new THREE.PerspectiveCamera());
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
    h.owner.onResize();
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
    owner.onResize();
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
    owner.onResize();
    assert.deepEqual(sizes, [], 'the pending landscape projection must keep its incoming hull protected');
    release();
    await owner._orientationResizePending;
    owner._renderPostRoute('bloom', scene, camera);
    assert.deepEqual(sizes, [[844, 390]]);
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
    owner.onResize();
    assert.deepEqual(sizes, [], 'an unsupported projection adapter must retain authored refill protection');
    release();
    await owner._orientationResizePending;
    owner._renderPostRoute('bloom', scene, camera);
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
      owner.onResize();
      assert.deepEqual(sizes, [], 'a real unculled or shadow draw cannot upload empty bytes');
      release();
      await owner._orientationResizePending;
      owner._renderPostRoute('bloom', scene, camera);
      assert.deepEqual(sizes, [[844, 390]]);
    });
  });
}

for (const retire of ['disposed', 'replaced']) {
  test(`a ${retire} renderer cannot resize from an old refill completion`, async () => {
    await withPendingRefill(async ({ owner, sizes, release }) => {
      owner.onResize();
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
      owner.onResize();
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
      owner.onResize();
      const current = owner._orientationResizePending;
      assert.notEqual(current, pending);
      await current;
      owner._renderPostRoute('bloom', scene, new THREE.PerspectiveCamera());
      assert.deepEqual(sizes, [[844, 390]], 'the actual restored owner can resize and draw');
    });
  });
}

test('a retired refill cannot clear a newer renderer resize owner', async () => {
  await withPendingRefill(async ({ owner, release }) => {
    owner.onResize();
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
    owner.onResize();
    const pending = owner._orientationResizePending;
    window.innerWidth = 390; window.innerHeight = 664;
    owner.onResize();
    assert.equal(owner._orientationResizePending, pending);
    assert.equal(canvas.picture, 'last complete world');
    release();
    await pending;
    owner._renderPostRoute('bloom', scene, new THREE.PerspectiveCamera());
    assert.deepEqual(sizes, [], 'returning to the current size must not clear the buffer');
    assert.deepEqual([canvas.width, canvas.height], [390, 664]);
    assert.equal(owner._drawBufferAspectClass, 'port');
  });
});

test('a genuine refill failure releases its resize owner and allows a later real retry', async () => {
  const previousWarn = console.warn;
  const warnings = [];
  console.warn = (...args) => warnings.push(args);
  try {
    await withPendingRefill(async ({ owner, sizes, canvas, scene, release }) => {
      owner.onResize();
      release();
      await owner._orientationResizePending;
      assert.equal(owner._orientationResizePending, null);
      assert.equal(owner._orientationResizeRelease, null);
      assert.equal(owner._orientationResizeReady, false);
      assert.equal(canvas.picture, 'last complete world');
      assert.ok(warnings.some(args => args.some(value => String(value).includes('orientation resize refill failed'))));
      owner.onResize();
      await owner._orientationResizePending;
      owner._renderPostRoute('bloom', scene, new THREE.PerspectiveCamera());
      assert.deepEqual(sizes, [[844, 390]]);
    }, { failFirstRefill: true });
  } finally { console.warn = previousWarn; }
});

test('same-aspect sizing stays synchronous', () => {
  const previousWindow = globalThis.window;
  globalThis.window = { innerWidth: 400, innerHeight: 700, devicePixelRatio: 1 };
  try {
    const { owner, sizes } = harness();
    owner.onResize();
    assert.deepEqual(sizes, [[400, 700]]);
    assert.equal(owner._orientationResizePending, undefined);
  } finally { globalThis.window = previousWindow; }
});
