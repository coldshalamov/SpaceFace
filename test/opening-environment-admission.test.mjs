import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createGpuParticlePool } from '../src/render/vfx/gpuParticlePool.js';

import { applyFirstPlayablePaintRelease, render, retireEnvironmentVariantAdmission } from '../src/render/renderer.js';
import {
  presentUiStage, releaseUiStage, resumeUiStageAfterContextRestore, retireUiStageForContextLoss,
  setUiStagePartLoaderForTest,
} from '../src/render/uiStage.js';
import { SWARM_CABINET_ATTRACT_TAPE } from '../src/ui/swarmCabinetAttractTape.js';

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

function makeOpeningLightOwner(t) {
  const overlay = { style: { display: 'flex' }, dataset: { loadingStage: 'boot-menu' } };
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    getElementById: (id) => id === 'boot-overlay' ? overlay : null,
  } });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'document', descriptor);
    else delete globalThis.document;
  });
  t.mock.method(globalThis, 'setInterval', () => 1);

  let contextLost = false;
  const context = { isContextLost: () => contextLost };
  const texture = new THREE.Texture();
  const bake = t.mock.fn(() => ({ texture }));
  const owner = {
    renderer: { getContext: () => context },
    scene: new THREE.Scene(),
    state: { mode: 'loading', render: {} },
    _foundryEnvTexture: new THREE.Texture(),
    _foundryEnvPending: true,
    _pmremGenerator: { fromScene: bake },
    _pmremContextSeq: 0,
    _bakeEnv: render._bakeEnv,
    _drainFoundryEnvPending: render._drainFoundryEnvPending,
    _queueEnvironmentVariantAdmission: t.mock.fn(),
  };
  return {
    owner, overlay, texture, bake,
    setContextLost(value) { contextLost = value; owner._contextLost = value; },
  };
}

test('the real world environment commits under the Continue veil before first picture', (t) => {
  const { owner, overlay, texture, bake } = makeOpeningLightOwner(t);
  owner._bakeEnv({ force: true });
  assert.equal(bake.mock.callCount(), 0, 'required world work still yields to the cold start');

  overlay.dataset.loadingStage = 'gpu-resources';
  owner._drainFoundryEnvPending();
  assert.equal(overlay.style.display, 'flex');
  assert.strictEqual(owner.scene.environment, texture, 'bind the exact map to the real world scene while veiled');
  assert.strictEqual(owner.state.render.envMap, texture);
  assert.strictEqual(owner._queueEnvironmentVariantAdmission.mock.calls[0].arguments[0], texture);

  owner.state.mode = 'flight';
  applyFirstPlayablePaintRelease(owner);
  assert.equal(owner.state.render.foundryEnvAtReveal.source, 'foundry');
  assert.equal(owner.state.render.foundryEnvAtReveal.pending, false);
  assert.equal(bake.mock.callCount(), 1);
});


test('prefiltered space light uploads once per GL epoch, with no capture or in-flight work', (t) => {
  const { owner, overlay, bake } = makeOpeningLightOwner(t);
  overlay.dataset.loadingStage = 'gpu-resources';
  const pixels = new Uint32Array(1536 * 2048);
  const source = new THREE.DataTexture(pixels, 1536, 2048, THREE.RGBFormat, THREE.UnsignedInt5999Type);
  source.mapping = THREE.CubeUVReflectionMapping;
  source.userData.sfFoundryIbl = true;
  owner._foundryEnvTexture = source;
  const receipts = owner.renderer.properties = new WeakMap();
  const upload = owner.renderer.initTexture = t.mock.fn(map => {
    receipts.set(map, { __webglTexture: {}, __version: map.version });
  });
  const releaseScratch = owner._pmremGenerator.dispose = t.mock.fn();
  const sky = owner.scene.background = new THREE.Texture();
  owner._drainFoundryEnvPending();
  const first = owner._envMap;
  assert.notEqual(first, source);
  assert.equal(first.image.data, pixels);
  assert.equal(owner._envMapTarget.texture, first);
  assert.equal(owner.scene.environment, first);
  assert.equal(owner.scene.background, sky);
  assert.equal(owner._foundryEnvPending, false);
  assert.equal(upload.mock.calls[0].arguments[0], first);
  assert.equal(owner._bakeEnv(), true);
  assert.equal(upload.mock.callCount(), 1);
  assert.equal(releaseScratch.mock.callCount(), 1);
  assert.equal(owner._pmremGenerator, null);
  assert.equal(owner._queueEnvironmentVariantAdmission.mock.callCount(), 1);

  owner._envMap = owner._envMapTarget = owner.scene.environment = null;
  owner.state.contextRestoreSeq = 1;
  assert.equal(owner._bakeEnv({
    previousEnvMap: first, force: true, restoringContext: true, disposePrevious: false,
  }), true);
  assert.equal(owner._pmremGenerator, null);
  assert.equal(bake.mock.callCount(), 0);
  assert.equal(upload.mock.callCount(), 2);
  assert.notEqual(owner._envMap.source, first.source);
  assert.equal(owner._envMap.image.data, pixels);
  assert.equal(owner._envMap, owner.state.render.envMap);
  assert.equal(owner.scene.environment, owner._envMap);
  assert.equal(owner.scene.background, sky);
  assert.equal(owner._envRebindQueue[0].disposeTarget, null);
  owner._envMapTarget.dispose();
});

test('ordinary reflection bakes release the dedicated source and retain the same-source scratch', (t) => {
  const { owner, overlay, texture, bake } = makeOpeningLightOwner(t);
  overlay.dataset.loadingStage = 'gpu-resources';
  const source = owner._foundryEnvTexture;
  const scratch = owner._pmremGenerator;
  const onSourceDispose = t.mock.fn();
  source.addEventListener('dispose', onSourceDispose);
  assert.equal(owner._bakeEnv({ force: true }), true);
  assert.equal(onSourceDispose.mock.callCount(), 1);
  assert.equal(owner._pmremGenerator, scratch);
  assert.equal(owner.scene.environment, texture);
  assert.equal(owner._bakeEnv(), true);
  assert.equal(bake.mock.callCount(), 1, 'retained same-source picture does not rebake');
  assert.equal(onSourceDispose.mock.callCount(), 1);
});

test('an armed environment drain survives a real startup deferral and context loss', (t) => {
  const { owner, overlay, texture, bake, setContextLost } = makeOpeningLightOwner(t);
  owner._drainFoundryEnvPending();
  assert.equal(owner._foundryEnvPending, true, 'the initial picture still owns a real deferral');
  assert.equal(bake.mock.callCount(), 0);

  overlay.dataset.loadingStage = 'gpu-resources';
  setContextLost(true);
  owner._drainFoundryEnvPending();
  assert.equal(owner._foundryEnvPending, true, 'an unavailable context does not consume the bake');
  assert.equal(bake.mock.callCount(), 0);

  setContextLost(false);
  owner._drainFoundryEnvPending();
  assert.equal(owner._foundryEnvPending, false);
  assert.strictEqual(owner.scene.environment, texture);
  assert.equal(bake.mock.callCount(), 1);
});

test('replay stages demand world lighting before their first draw', { timeout: 5000 }, async (t) => {
  const tape = SWARM_CABINET_ATTRACT_TAPE;
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => tape }));
  setUiStagePartLoaderForTest(async () => null);
  t.after(() => {
    releaseUiStage('test-finish');
    setUiStagePartLoaderForTest(null);
  });
  let target = null;
  const clear = new THREE.Color();
  const firstDraw = deferred();
  const renderer = {
    domElement: { isConnected: false }, autoClear: true, shadowMap: { enabled: false },
    render(scene) { this.lastScene = scene; firstDraw.resolve(scene); },
    compile() {},
    getSize(out) { return out.set(1280, 720); },
    getRenderTarget() { return target; }, setRenderTarget(value) { target = value; },
    getClearColor(out) { return out.copy(clear); }, getClearAlpha() { return 1; },
    setClearColor(value) { clear.set(value); },
  };
  const state = { mode: 'menu', ui: { stageRequest: null }, render: {} };
  const _bakeEnv = t.mock.fn(() => { state.render.envMap = new THREE.Texture(); });
  const present = () => presentUiStage({ render: { renderer, _bakeEnv }, state });
  // Since da4cb4dd20 the stage set is drawn once it is whole (painted plate until the
  // async build settles), so pump presents across microtask turns until the first draw.
  const presentUntilDrawn = async () => {
    renderer.lastScene = undefined;
    for (let i = 0; i < 50 && !renderer.lastScene; i++) {
      assert.equal(present(), true);
      await new Promise(setImmediate);
    }
    assert.ok(renderer.lastScene, 'the stage drew');
  };

  const overlay = { style: { display: 'flex' } };
  const documentDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    querySelector: () => null,
    getElementById: (id) => id === 'boot-overlay' ? overlay : null,
  } });
  try {
    state.ui.stageRequest = { scene: 'replay-theater' };
    assert.equal(present(), false, 'the loading screen retains the picture over an early attract request');
    assert.equal(_bakeEnv.mock.callCount(), 0);
  } finally {
    if (documentDescriptor) Object.defineProperty(globalThis, 'document', documentDescriptor);
    else delete globalThis.document;
  }

  for (const [index, scene] of ['replay-theater'].entries()) {
    state.render.envMap = null;
    state.ui.stageRequest = { scene };
    await presentUntilDrawn();
    assert.equal(_bakeEnv.mock.callCount(), index + 1);
    assert.ok(state.render.envMap?.isTexture);
    assert.strictEqual(renderer.lastScene.environment, state.render.envMap);
    assert.equal(present(), true);
    assert.equal(_bakeEnv.mock.callCount(), index + 1, 'the stage reuses the current world environment');
  }

  assert.equal(retireUiStageForContextLoss(renderer), 1);
  state.render.envMap = null;
  assert.equal(present(), false);
  assert.equal(_bakeEnv.mock.callCount(), 1);
  const restored = new THREE.Texture();
  state.render.envMap = restored;
  assert.equal(resumeUiStageAfterContextRestore(renderer), true);
  await presentUntilDrawn();
  assert.strictEqual(renderer.lastScene.environment, restored);
  assert.equal(_bakeEnv.mock.callCount(), 1, 'the restored world map satisfies the rebuilt stage');
  releaseUiStage('test-end');
  await Promise.resolve();
});

function makeOwner({ firstPresent, compile, touch }) {
  const env = { uuid: 'pmrem-new' };
  const scene = new THREE.Scene();
  scene.environment = env;
  const pool = createGpuParticlePool(scene, { fragments: true });
  test.after(() => pool.dispose());
  const fragments = pool.families.metal.mesh;
  const lifecycle = {
    active: true,
    isActive() { return this.active; },
    async wait() { return true; },
  };
  const owner = {
    renderer: {},
    scene,
    cam: { obj: {} },
    state: { mode: 'flight', ui: {}, render: {} },
    _envMap: env,
    _rendererLifecycle: lifecycle,
    _firstPresentGpuAdmission: firstPresent,
    _environmentAdmissionKey: render._environmentAdmissionKey,
    _queueEnvironmentVariantAdmission: render._queueEnvironmentVariantAdmission,
    _touchPostRoute(_route, subject, camera, targetScene) { return touch(subject, camera, targetScene); },
    _selectPostRoute() { return 'bloom'; },
    _compilePostRoute(route, subject, camera, targetScene) {
      return compile({ route, subject, camera, targetScene });
    },
  };
  return { owner, env, fragments, scene, lifecycle };
}

test('PMREM-key admission holds world submission until exact live effect touch settles', async () => {
  const firstPresent = Promise.resolve();
  const compileGate = deferred();
  const touchGate = deferred();
  const seen = [];
  const { owner, env, fragments, scene } = makeOwner({
    firstPresent,
    compile: (call) => { seen.push({ phase: 'compile', ...call, env: scene.environment }); return compileGate.promise; },
    touch: (subject, camera, targetScene) => {
      seen.push({ phase: 'touch', subject, camera, targetScene, env: scene.environment });
      return touchGate.promise;
    },
  });

  // The earlier first-present pass already resolved without this committed key. A new
  // environment-specific admission must still gate the actual draw decision.
  owner._environmentVariantAdmission = Promise.resolve('old env-less admission');
  const admission = render._queueEnvironmentVariantAdmission.call(owner, env);
  assert.equal(render.drawPreparedFrame.call(owner), false, 'world draw is held during variant admission');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(seen.length, 1);
  assert.equal(seen[0].phase, 'compile');
  assert.equal(seen[0].env, env);
  assert.equal(seen[0].subject, fragments);

  compileGate.resolve();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(seen[1].phase, 'touch');
  assert.equal(render.drawPreparedFrame.call(owner), false, 'draw remains held through exact target touch');
  touchGate.resolve();
  await admission;
  assert.equal(owner._environmentVariantAdmissionPending, false);
  assert.equal(owner._environmentVariantAdmissionEnv, env);
  assert.throws(
    () => render.drawPreparedFrame.call(owner),
    /arm/,
    'after admission settles the real draw path is released',
  );
  const replacement = { uuid: 'same-program-key', mapping: env.mapping, image: env.image };
  owner._envMap = replacement;
  scene.environment = replacement;
  assert.equal(render._queueEnvironmentVariantAdmission.call(owner, replacement), null,
    'a texture replacement with the already-admitted shader key needs no extra gate');
});

test('superseded or disposed environment admission cannot publish readiness', async () => {
  const firstPresent = deferred();
  const compileGate = deferred();
  const newTouch = deferred();
  const oldEnv = { uuid: 'old', mapping: 1, image: { height: 64 } };
  const newEnv = { uuid: 'new', mapping: 306, image: { height: 2048 } };
  const calls = [];
  const { owner, scene, lifecycle } = makeOwner({
    firstPresent: firstPresent.promise,
    compile: ({ targetScene }) => {
      calls.push(targetScene.environment);
      return compileGate.promise;
    },
    touch: (_subject, _camera, targetScene) => targetScene.environment === newEnv
      ? newTouch.promise
      : assert.fail('superseded environment must not touch'),
  });
  owner._envMap = oldEnv;
  scene.environment = oldEnv;
  const oldAdmission = render._queueEnvironmentVariantAdmission.call(owner, oldEnv);
  owner._envMap = newEnv;
  scene.environment = newEnv;
  const newAdmission = render._queueEnvironmentVariantAdmission.call(owner, newEnv);
  firstPresent.resolve();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls, [newEnv], 'the superseded env-less key is not admitted or reused');
  compileGate.resolve();
  await new Promise((resolve) => setImmediate(resolve));
  await oldAdmission;
  assert.equal(owner._environmentVariantAdmissionPending, true,
    'the stale environment pass cannot release the current draw gate');
  newTouch.resolve();
  await newAdmission;
  assert.equal(owner._environmentVariantAdmissionPending, false);
  assert.equal(owner._environmentVariantAdmissionEnv, newEnv);

  const disposed = makeOwner({ firstPresent: Promise.resolve(), compile: () => assert.fail('inactive owner must not compile'), touch: () => assert.fail('inactive owner must not touch') });
  disposed.lifecycle.active = false;
  const cancelled = render._queueEnvironmentVariantAdmission.call(disposed.owner, disposed.env);
  await cancelled;
  assert.notEqual(disposed.owner._environmentVariantAdmissionPending, true);
});

test('a pending environment admission releases its draw gate if the map disappears', async () => {
  const firstPresent = deferred();
  const { owner, env, scene } = makeOwner({
    firstPresent: firstPresent.promise,
    compile: () => assert.fail('an abandoned environment must not compile'),
    touch: () => assert.fail('an abandoned environment must not touch'),
  });
  const admission = render._queueEnvironmentVariantAdmission.call(owner, env);
  owner._envMap = null;
  scene.environment = null;

  firstPresent.resolve();
  assert.equal(await admission, false);
  assert.equal(owner._environmentVariantAdmissionPending, false, 'the absent map cannot own a draw gate');
  assert.throws(() => render.drawPreparedFrame.call(owner), /arm/);
});

test('context-loss retirement releases the old admission before a replacement bake', async () => {
  const firstPresent = deferred();
  const restoredTouch = deferred();
  const { owner, env, scene } = makeOwner({
    firstPresent: firstPresent.promise,
    compile: () => Promise.resolve(),
    touch: (_subject, _camera, targetScene) => targetScene.environment === restoredEnv
      ? restoredTouch.promise
      : assert.fail('the lost environment must not touch'),
  });
  const oldAdmission = render._queueEnvironmentVariantAdmission.call(owner, env);
  owner._envMap = null;
  scene.environment = null;
  retireEnvironmentVariantAdmission(owner);
  assert.equal(owner._environmentVariantAdmissionPending, false);
  assert.equal(owner._environmentVariantAdmission, null);

  const restoredEnv = { ...env, uuid: 'pmrem-restored' };
  owner.state.contextRestoreSeq = 1;
  owner._envMap = restoredEnv;
  scene.environment = restoredEnv;
  const restoredAdmission = render._queueEnvironmentVariantAdmission.call(owner, restoredEnv);
  firstPresent.resolve();
  assert.equal(await oldAdmission, false);
  assert.equal(owner._environmentVariantAdmission, restoredAdmission);
  assert.equal(render.drawPreparedFrame.call(owner), false);
  restoredTouch.resolve();
  assert.equal(await restoredAdmission, true);
  assert.equal(owner._environmentVariantAdmissionEnv, restoredEnv);
  assert.throws(() => render.drawPreparedFrame.call(owner), /arm/);
});

test('failed admission releases its gate without publishing readiness; a new context key can retry', async () => {
  const env = { uuid: 'env-a', mapping: 306, image: { height: 2048 } };
  let compileCalls = 0;
  let touches = 0;
  const ownerBits = makeOwner({
    firstPresent: Promise.resolve(),
    compile: () => {
      compileCalls += 1;
      return compileCalls === 1 ? Promise.reject(new Error('transient compile failure')) : Promise.resolve();
    },
    touch: () => { touches += 1; return Promise.resolve(); },
  });
  ownerBits.owner._envMap = env;
  ownerBits.scene.environment = env;
  const first = render._queueEnvironmentVariantAdmission.call(ownerBits.owner, env);
  assert.equal(await first, false);
  assert.equal(ownerBits.owner._environmentVariantAdmissionEnvKey ?? null, null,
    'failed compile does not publish the shader key as ready');
  assert.equal(ownerBits.owner._environmentVariantAdmissionPending, false,
    'a settled optional-environment failure releases the draw gate');
  assert.throws(() => render.drawPreparedFrame.call(ownerBits.owner), /arm/,
    'the failure path releases the actual draw decision');

  ownerBits.owner.state.contextRestoreSeq = 1;
  const restored = render._queueEnvironmentVariantAdmission.call(ownerBits.owner, env);
  assert.equal(await restored, true);
  assert.equal(compileCalls, 2);
  assert.equal(touches, 1);
  assert.match(ownerBits.owner._environmentVariantAdmissionEnvKey, /^1:/);
  assert.equal(ownerBits.owner._environmentVariantAdmissionPending, false);
});
