import { presentedAlpha } from '../src/render/presentedFrameRecord.js';
import { beginWorldFrame, resetWorldFrame } from '../src/render/worldFrame.js';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import * as THREE from 'three';

import {
  compileScenePipelinesForRenderTarget,
  
  warmScenePipelinesForRenderTarget,
} from '../src/render/pipelineReadiness.js';
import { SpaceRenderGraph } from '../src/render/post/spaceRenderGraph.js';
import { render as renderSystem } from '../src/render/renderer.js';
import { getLoadSession } from '../src/core/loadSession.js';
import { createPresentationPublisher } from '../src/render/presentationPublisher.js';
import { createPresentationWorld } from '../src/render/presentationWorld.js';
import { deferred } from './helpers/deferred.mjs';

const bloomRenderTargets = (bloom) => bloom.contextLossResources()
  .filter((resource) => resource?.isWebGLRenderTarget);

test('pipeline warm-up compiles against the exact render target and restores renderer state', async () => {
  const previousTarget = { name: 'previous-target' };
  const hdrTarget = { name: 'flight-hdr-target' };
  const subject = { name: 'authored-material-subject' };
  const camera = { name: 'flight-camera' };
  const lightingScene = { name: 'flight-lighting-scene' };
  const targetChanges = [];
  const compileCalls = [];
  let activeTarget = previousTarget;
  const renderer = {
    getRenderTarget: () => activeTarget,
    setRenderTarget(target) {
      activeTarget = target;
      targetChanges.push(target);
    },
    async compileAsync(...args) {
      compileCalls.push({ args, target: activeTarget });
    },
    info: { programs: [{}, {}, {}] },
  };

  const result = await compileScenePipelinesForRenderTarget(
    renderer, hdrTarget, subject, camera, lightingScene,
  );

  assert.deepEqual(compileCalls, [{
    args: [subject, camera, lightingScene],
    target: hdrTarget,
  }]);
  assert.deepEqual(targetChanges, [hdrTarget, previousTarget]);
  assert.equal(activeTarget, previousTarget);
  assert.deepEqual(result, { skipped: false, programCount: 3 });
});

test('pipeline warm-up restores the previous target when compilation fails', async () => {
  const previousTarget = { name: 'previous-target' };
  const hdrTarget = { name: 'flight-hdr-target' };
  let activeTarget = previousTarget;
  const renderer = {
    getRenderTarget: () => activeTarget,
    setRenderTarget: (target) => { activeTarget = target; },
    compileAsync: async () => { throw new Error('driver compile failed'); },
  };

  await assert.rejects(
    compileScenePipelinesForRenderTarget(renderer, hdrTarget, {}, {}, {}),
    /driver compile failed/,
  );
  assert.equal(activeTarget, previousTarget);
});

test('pipeline warm-up reports unsupported renderers without mutating them', async () => {
  let setCalls = 0;
  const renderer = {
    getRenderTarget: () => null,
    setRenderTarget: () => { setCalls++; },
  };

  const result = await compileScenePipelinesForRenderTarget(renderer, {}, {}, {}, {});

  assert.deepEqual(result, { skipped: true, reason: 'compileAsync unavailable' });
  assert.equal(setCalls, 0);
});

test('pipeline warm-up cancels owned shader polling when the WebGL context is lost', async () => {
  const listeners = new Map();
  const material = {};
  const nativeProgram = {};
  let contextLost = false;
  let readinessChecks = 0;
  let noteFirstCheck;
  const firstCheck = new Promise((resolve) => { noteFirstCheck = resolve; });
  const program = {
    program: nativeProgram,
    isReady() {
      readinessChecks++;
      noteFirstCheck();
      return false;
    },
  };
  const canvas = {
    addEventListener(type, listener) { listeners.set(type, listener); },
    removeEventListener(type, listener) {
      if (listeners.get(type) === listener) listeners.delete(type);
    },
  };
  const renderer = {
    domElement: canvas,
    compile: () => new Set([material]),
    compileAsync: async () => { throw new Error('real WebGL renderers must use owned polling'); },
    properties: { get: () => ({ currentProgram: program }) },
    extensions: { get: () => ({}) },
    getContext: () => ({
      isContextLost: () => contextLost,
      isProgram: (candidate) => !contextLost && candidate === nativeProgram,
    }),
    getRenderTarget: () => null,
    setRenderTarget() {},
    info: { programs: [program] },
  };

  const pending = compileScenePipelinesForRenderTarget(renderer, null, {}, {}, {});
  assert.equal(readinessChecks, 0, 'starting a compile does not query the driver synchronously');
  await firstCheck;
  assert.equal(readinessChecks, 1, 'the owned readiness loop starts while the context is valid');
  contextLost = true;
  listeners.get('webglcontextlost')?.();

  assert.deepEqual(await pending, {
    skipped: true,
    reason: 'WebGL context lost during shader compilation',
    contextLost: true,
  });
  assert.equal(listeners.has('webglcontextlost'), false, 'loss retires the readiness listener and timer');
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(readinessChecks, 1, 'no stale program is queried after context loss');
});

test('loading warm-up renders the authored batch against the exact target and restores scene ownership', async () => {
  const previousTarget = { name: 'previous-target' };
  const hdrTarget = { name: 'flight-hdr-target' };
  const lightingScene = new THREE.Scene();
  const subject = new THREE.Group();
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  leaf.visible = true;
  leaf.frustumCulled = true;
  subject.add(leaf);
  const renders = [];
  let activeTarget = previousTarget;
  const renderer = {
    autoClear: true,
    getRenderTarget: () => activeTarget,
    setRenderTarget: (target) => { activeTarget = target; },
    render(scene, camera) {
      renders.push({ scene, camera, target: activeTarget, parent: subject.parent });
      assert.equal(leaf.visible, true);
      assert.equal(leaf.frustumCulled, false);
    },
    info: { programs: [{}, {}] },
  };
  const camera = new THREE.PerspectiveCamera();

  const result = await warmScenePipelinesForRenderTarget(
    renderer, hdrTarget, subject, camera, lightingScene,
  );

  assert.equal(renders.length, 1);
  assert.deepEqual(renders[0], {
    scene: lightingScene,
    camera,
    target: hdrTarget,
    parent: lightingScene,
  });
  assert.equal(subject.parent, null);
  assert.equal(leaf.visible, true);
  assert.equal(leaf.frustumCulled, true);
  assert.equal(activeTarget, previousTarget);
  assert.deepEqual(result, { skipped: false, programCount: 2, mode: 'forced-render' });
  leaf.geometry.dispose();
  leaf.material.dispose();
});

test('covered graph warm-up keeps native visibility and off-camera casters on the exact target', async () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshBasicMaterial();
  const visible = new THREE.Mesh(geometry, material);
  const offCamera = new THREE.Mesh(geometry, material);
  const hiddenParent = new THREE.Group();
  const hiddenChild = new THREE.Mesh(geometry, material);
  const masked = new THREE.Mesh(geometry, material);
  visible.position.z = offCamera.position.z = hiddenChild.position.z = masked.position.z = -5;
  offCamera.position.x = 20;
  offCamera.castShadow = true;
  masked.layers.set(1);
  hiddenParent.visible = false;
  hiddenParent.add(hiddenChild);
  scene.add(visible, offCamera, hiddenParent, masked);
  camera.updateMatrixWorld(true);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const exactTarget = {};
  const previousTarget = {};
  let activeTarget = previousTarget;
  let throwDuringDraw = false;
  const renderer = {
    getRenderTarget: () => activeTarget,
    setRenderTarget: target => { activeTarget = target; },
    render(world, view) {
      assert.equal(world, scene);
      assert.equal(view, camera);
      assert.equal(activeTarget, exactTarget);
      assert.equal(hiddenParent.visible, false);
      assert.equal(offCamera.frustumCulled, true);
      assert.equal(masked.layers.mask, 2);
      const color = [];
      const casters = [];
      world.traverseVisible(object => {
        if (!object.isMesh || !view.layers.test(object.layers)) return;
        if (!object.frustumCulled || frustum.intersectsObject(object)) color.push(object);
        if (object.castShadow) casters.push(object);
      });
      assert.deepEqual(color, [visible]);
      assert.deepEqual(casters, [offCamera]);
      if (throwDuringDraw) throw new Error('covered warm draw failed');
    },
  };
  const warm = () => warmScenePipelinesForRenderTarget(renderer, exactTarget, scene, camera, scene,
    { preserveDrawableEligibility: true });
  try {
    assert.equal((await warm()).mode, 'native-render');
    assert.equal(activeTarget, previousTarget);
    throwDuringDraw = true;
    await assert.rejects(warm(), /covered warm draw failed/);
    assert.equal(activeTarget, previousTarget);
    assert.equal(hiddenParent.visible, false);
    assert.equal(offCamera.frustumCulled, true);
    assert.equal(masked.layers.mask, 2);
  } finally {
    geometry.dispose();
    material.dispose();
  }
});

test('render graph exposes every off-scene target to context-loss cleanup', () => {
  const renderer = {
    isWebGLRenderer: true,
    capabilities: { isWebGL2: false },
  };
  const graph = new SpaceRenderGraph(renderer, { enabled: false });

  assert.equal(graph.contextLossResources().length, graph.diagnostics().renderTargetCount);
  assert.ok(graph.contextLossResources().every((target) => target?.isWebGLRenderTarget));
  graph.dispose();
});

test('render graph warms and draws AO from the scene depth attachment', async () => {
  const initializedTargets = [];
  const renders = [];
  const priorTarget = { name: 'prior target' };
  const gl = {};
  const compiled = [];
  let screenFirstUses = 0;
  const screen = { program: {}, isReady: () => true, getUniforms() { screenFirstUses++; } };
  const record = { currentProgram: null };
  let activeTarget = priorTarget;
  const renderer = {
    isWebGLRenderer: true,
    capabilities: { isWebGL2: false },
    getRenderTarget: () => activeTarget,
    setRenderTarget: (target) => { activeTarget = target; },
    initRenderTarget: (target) => { initializedTargets.push(target); },
    clear() {},
    render(scene, camera) { renders.push({ scene, camera, target: activeTarget, material: scene.children[0]?.material }); },
    getContext: () => gl,
    info: { programs: [screen] },
    properties: { get: () => record },
    compile(scene) {
      compiled.push([scene.children[0].material, activeTarget]);
      record.currentProgram = screen;
    },
  };
  const graph = new SpaceRenderGraph(renderer, { ao: true, bloom: true, bloomStrength: 0.5 });
  graph.setSize(64, 64);
  const camera = new THREE.PerspectiveCamera();
  const result = await graph.prepareResources({ camera });
  assert.equal(result.skipped, false);
  assert.ok(initializedTargets.includes(graph.aoTarget));
  assert.ok(initializedTargets.includes(graph.aoBlurTarget));
  assert.ok(initializedTargets.includes(graph.bloomTargets[0]));
  assert.ok(renders.some((entry) => entry.target === graph.aoTarget && entry.material === graph.aoMaterial));
  assert.ok(graph.openingProgramMaterials().includes(graph.aoMaterial));
  assert.ok(renders.some((entry) => entry.target === graph.bloomTargets[0]));
  assert.deepEqual(result, { skipped: false, targets: initializedTargets.length });
  assert.strictEqual(activeTarget, priorTarget);
  assert.deepEqual(compiled, [
    [graph.compositeMaterial, graph.distortionTarget],
    [graph.compositeMaterial, null],
    [graph.casMaterial, null],
  ]);
  assert.equal(screenFirstUses, 1, 'a shared program is linked once across the requested layouts');

  const world = new THREE.Scene();
  renders.length = 0;
  assert.equal(graph.render(world, camera), true);
  assert.deepEqual(renders.filter((entry) => entry.scene === world).map((entry) => entry.target), [graph.sceneTarget]);
  const ao = renders.find((entry) => entry.material === graph.aoMaterial);
  assert.equal(ao.target, graph.aoTarget);
  assert.equal(ao.material.uniforms.tDepth.value, graph.sceneTarget.depthTexture);
  assert.equal(graph.compositeMaterial.uniforms.tAo.value, graph.aoTarget.texture);
  graph.dispose();
});

test('render graph admits its composite resources with no AO or bloom pass and restores on init failure', async () => {
  const priorTarget = { name: 'prior target' };
  let activeTarget = priorTarget;
  const renderedTargets = [];
  const renderer = {
    isWebGLRenderer: true,
    capabilities: { isWebGL2: false },
    getRenderTarget: () => activeTarget,
    setRenderTarget: (target) => { activeTarget = target; },
    initRenderTarget() {},
    clear() {},
    render() { renderedTargets.push(activeTarget); },
  };
  const graph = new SpaceRenderGraph(renderer, { ao: false, bloom: false });
  graph._distortionLive = true;
  const result = await graph.prepareResources({ camera: new THREE.PerspectiveCamera() });
  // Native output resolves edges in the composite, without a second screen target.
  assert.deepEqual(result, { skipped: false, targets: 2 });
  assert.deepEqual(renderedTargets, [graph.distortionTarget]);
  assert.strictEqual(graph.compositeMaterial.uniforms.tDistortion.value, graph.blackBloomTexture,
    'the composite warmup destination is never sampled as an active distortion input');
  assert.equal(graph._distortionLive, true, 'warmup restores the prior distortion activity state');
  assert.strictEqual(activeTarget, priorTarget);
  graph.dispose();

  const failingRenderer = {
    ...renderer,
    initRenderTarget() { throw new Error('target allocation failed'); },
  };
  const failingGraph = new SpaceRenderGraph(failingRenderer, { ao: false, bloom: false });
  await assert.rejects(() => failingGraph.prepareResources(), /target allocation failed/);
  assert.strictEqual(activeTarget, priorTarget);
  failingGraph.dispose();
});

test('render graph owns one clamped scene scale and reallocates when only that scale changes', () => {
  const renderer = {
    isWebGLRenderer: true,
    capabilities: { isWebGL2: false },
  };
  const graph = new SpaceRenderGraph(renderer, {
    enabled: true,
    ao: false,
    bloom: false,
    renderScale: 0.75,
  });
  graph.setSize(800, 600);
  const firstTarget = graph.sceneTarget;
  assert.deepEqual(graph.diagnostics(), {
    ...graph.diagnostics(),
    drawingBufferWidth: 800,
    drawingBufferHeight: 600,
    sceneTargetWidth: 600,
    sceneTargetHeight: 450,
    effectiveSceneScale: 0.75,
  });

  graph.setOptions({ renderScale: 0.5 });
  assert.notStrictEqual(graph.sceneTarget, firstTarget,
    'a scale-only setting change reallocates even when external dimensions are unchanged');
  assert.equal(graph.diagnostics().sceneTargetWidth, 400);
  assert.equal(graph.diagnostics().sceneTargetHeight, 300);

  graph.setOptions({ renderScale: 2 });
  assert.equal(graph.diagnostics().renderScale, 1,
    'the graph declines supersampling above its 1x contract');
  assert.equal(graph.diagnostics().sceneTargetWidth, 800);
  assert.equal(graph.diagnostics().sceneTargetHeight, 600);
  graph.dispose();
});

test('AO and zero/off bloom skip their pass families without skipping presentation', () => {
  let activeTarget = null;
  const renders = [];
  const renderer = {
    isWebGLRenderer: true,
    capabilities: { isWebGL2: false },
    autoClear: true,
    getRenderTarget: () => activeTarget,
    setRenderTarget(target) { activeTarget = target; },
    clear() {},
    render(scene) { renders.push(scene); },
  };
  const graph = new SpaceRenderGraph(renderer, {
    ao: false,
    bloom: false,
    bloomStrength: 1,
  });
  graph.setSize(64, 64);
  const scene = new THREE.Scene();
  graph.render(scene, new THREE.PerspectiveCamera(), { time: 0 });

  assert.equal(renders.filter((candidate) => candidate === scene).length, 1, 'AO off renders the world once');
  assert.equal(renders.length, 2, 'the native scene resolves edges in its composite');
  assert.deepEqual(graph.diagnostics().passFamilies,
    {
      scene: 1, ao: 0, atmosphere: 0, bloom: 0,
      distortion: 0, composite: 1, photoGrade: 0, cas: 0,
    });

  renders.length = 0;
  graph.setOptions({ bloom: true, bloomStrength: 0 });
  assert.equal(graph.diagnostics().bloomLevels, 0,
    'zero effective strength must release the unused bloom pyramid');
  assert.equal(graph.diagnostics().renderTargetCount, 2,
    'zero-strength bloom retains only the scene and distortion targets at native size');
  graph.render(scene, new THREE.PerspectiveCamera(), { time: 0 });
  assert.equal(renders.length, 2, 'zero strength also skips every bloom pass (scene and composite)');
  assert.equal(graph.diagnostics().bloomPasses, 0);
  graph.setOptions({ bloomStrength: 0.5 });
  assert.equal(graph.diagnostics().bloomLevels, 1,
    'turning bloom strength back on recreates the small-raster bloom plan');
  graph.dispose();
});

test('opening publication settles the chase camera before classifying first-picture visibility', () => {
  const source = renderSystem._publishOpeningFirstPictureSteps.toString();
  const followAt = source.indexOf('this.cam.follow(getWorldFrame(),');
  const visibilityAt = source.indexOf('this.syncEntityViewsSteps(1)');
  assert.ok(followAt >= 0 && visibilityAt >= 0 && followAt < visibilityAt,
    'the exact census must not cull with the loading camera and then freeze a different chase-camera picture');
});

test('first paint holds the prepared view, then the camera leads visibility and draw pools', t => {
  t.after(resetWorldFrame);
  beginWorldFrame({ presentedS: 0, jumped: true });
  const player = { id: 1, type: 'ship', isPlayer: true, alive: true, pos: { x: 1, z: 2 }, data: {} };
  const state = {
    mode: 'flight', playerId: 1, tick: 1, simTime: 1, render: {}, camera: { zoom: 120 },
    world: { currentSectorId: 'helios' }, entities: new Map([[1, player]]), entityList: [player],
  };
  const load = getLoadSession(state);
  load.picture.prepared = true;
  const world = createPresentationWorld();
  const seen = [];
  const owner = Object.assign(Object.create(renderSystem), {
    state, _loadSession: load, _meshes: new Map(), _presentationWorld: world,
    _presentationPublisher: createPresentationPublisher(world, state),
    cam: { obj: new THREE.PerspectiveCamera(), follow(frame, alpha) { seen.push(['follow', frame.gameDt, alpha]); } },
    _maintainPresentedWorld() {}, _prepareWorldLighting() {}, _preparePresentedShadows() {},
    _updateCameraOccluders() {}, _reconcileFoundrySetWithRun() {}, _advanceFoundrySet() {},
    syncEntityViews(alpha) { seen.push(['pose', alpha]); },
    _syncAuthoredInstanceSubmission() { seen.push('hulls'); },
    _syncAsteroidInstanceSubmission() { seen.push('rocks'); },
  });
  assert.equal(owner.prepareFrame(0.5, 1 / 30), true);
  assert.deepEqual(seen, []);
  assert.equal(presentedAlpha(state), 1);
  load.paint.firstPlayableFrameAt = 10;
  beginWorldFrame({ presentedS: 1 / 30, wallDt: 1 / 30 });
  assert.equal(owner.prepareFrame(0.5, 1 / 30, null), true);
  assert.deepEqual(seen, [['follow', 1 / 30, 0.5], ['pose', 0.5], 'hulls', 'rocks']);
  assert.deepEqual(Object.keys(owner._presentedFaults ?? {}), []);
  owner._contextLost = true;
  const rock = { id: 2, type: 'asteroid', alive: true, pos: { x: 0, z: 3 }, occupantGeneration: 7 };
  state.entities.set(rock.id, rock);
  state.entityList.push(rock);
  world.allocateEntity(rock, rock.occupantGeneration);
  const publication = {};
  assert.equal(owner.prepareFrame(0.5, 1 / 30, publication), false);
  assert.ok('journalAppliedSequence' in publication, 'a lost context still consumes the worker publication');
  assert.equal(seen.length, 4);
  assert.ok(world.pendingMeshBindings.size, 'bindings stay queued while GPU resources are invalid');
  owner._contextLost = false;
  assert.equal(owner.prepareFrame(0.5, 1 / 30), true);
  assert.equal(world.pendingMeshBindings.size, 0, 'the restored picture consumes the pending bindings');
  assert.equal(seen.length, 8);
});

test('opening admission waits for visible LOD transitions without reading bounds of settled roots', async (t) => {
  const transition = deferred();
  const scene = new THREE.Scene();
  const root = new THREE.Group();
  root.userData.authoredAssetState = 'authored';
  root.userData.authoredUpgradePromise = Promise.resolve({ status: 'authored' });
  root.userData.wholeShipLodTransitionPromise = transition.promise;
  const settledRoot = new THREE.Group();
  settledRoot.userData.authoredAssetState = 'authored';
  settledRoot.userData.authoredUpgradePromise = Promise.resolve({ status: 'authored' });
  const settledBounds = t.mock.method(settledRoot, 'updateWorldMatrix');
  scene.add(root, settledRoot);

  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
  camera.position.set(0, 0, 10);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const entity = { id: 'lod-opening-root', type: 'ship', alive: true, radius: 1 };
  const settledEntity = { ...entity, id: 'settled-opening-root' };
  const owner = {
    state: { entities: new Map([[entity.id, entity], [settledEntity.id, settledEntity]]) },
    cam: { obj: camera },
    scene,
    _meshes: new Map([[entity.id, root], [settledEntity.id, settledRoot]]),
    renderer: {},
    _shadowDepthEnabled: () => false,
  };

  owner._openingFirstPictureUpgradePromisesSteps = renderSystem._openingFirstPictureUpgradePromisesSteps;
  const pending = renderSystem._openingFirstPictureUpgradePromises.call(owner);
  assert.deepEqual(pending, [transition.promise],
    'the retained settled base promise is ignored while the live LOD child replacement still blocks');
  assert.equal(settledBounds.mock.callCount(), 0, 'a settled root without an LOD transition cannot enter the wait set');
  assert.deepEqual(owner._openingFirstPicturePendingEvidence, [{
    kind: 'whole-ship-lod',
    entityId: entity.id,
    entityType: 'ship',
    rootUuid: root.uuid,
    rootName: null,
    authoredAssetState: 'authored',
  }], 'the failure receipt must identify the exact live root/promise that holds the opening gate');

  let completed = false;
  const wait = Promise.all(pending).then(() => { completed = true; });
  await Promise.resolve();
  assert.equal(completed, false, 'opening admission must not move past an unresolved LOD replacement');
  transition.resolve({ swapped: true });
  await wait;
  assert.equal(completed, true);
  scene.remove(root, settledRoot);
});

test('renderer wires startup to captured authored admissions, never the installed scene or moving fixpoint', async () => {
  const source = await readFile(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const readiness = await readFile(new URL('../src/render/pipelineReadiness.js', import.meta.url), 'utf8');
  assert.match(source, /captureOpeningPipelinePlan[\s\S]*?captureFlightTable\(\)/);
  assert.match(source, /captureOpeningGpuResidencyPlan.*gpuResidencyAdmissions\.capturePending/);
  assert.match(source,
    /drainOpeningGpuResidencyPlan\s*=\s*\(plan\)\s*=>\s*\(\s*plan\s*&&\s*plan\.skipped\s*===\s*true/);
  assert.doesNotMatch(readiness, /compileCurrentPipelines|waitForAuthoredGpuResidency/,
    'startup readiness no longer invokes the diagnostic full-scene compiler or moving residency wait');
  assert.match(source, /compileCurrentPipelines = flightPrograms/);
  // c3bf02118d moved opening GPU preparation into openingGpuResources.js; renderer now
  // hands it buildOpeningSubmissionPlanSteps and capture stays on state.render.
  const openingGpu = await readFile(new URL('../src/render/openingGpuResources.js', import.meta.url), 'utf8');
  assert.match(source, /createOpeningGpuPreparation\(this, \{[^}]*buildOpeningSubmissionPlanSteps/,
    'startup must build an exact first-picture leaf plan');
  assert.match(openingGpu, /plan = await run\('openingPlan', buildOpeningSubmissionPlanSteps\.call\(owner\)\)/,
    'opening GPU prep builds the exact plan when the load session has none');
  assert.match(source, /state\.render\.captureOpeningSubmissionPlan/, 'startup must capture the exact plan');
  // The extracted first-paint release and admission resumption are exercised directly in
  // opening-mesh-defer.test.mjs; character distance between source tokens is not that contract.
});

test('renderer entry points delegate route selection instead of branching on bloom controls', async () => {
  const source = await readFile(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const warmStart = source.indexOf('state.render.warmPostProcess =');
  const compileStart = source.indexOf('const flightPrograms =', warmStart);
  const openingStart = source.indexOf('state.render.prepareOpeningGpuResources =', compileStart);
  const openingEnd = source.indexOf('// Collision/socket/landing debug toggle', openingStart);
  const drawStart = source.indexOf('drawPreparedFrame()');
  const renderFrameStart = source.indexOf('renderFrame(', drawStart);
  assert.ok(warmStart >= 0 && compileStart > warmStart && openingStart > compileStart
    && openingEnd > openingStart);
  assert.ok(drawStart >= 0 && renderFrameStart > drawStart);

  const warmWire = source.slice(warmStart, compileStart);
  const compileWire = source.slice(compileStart, openingStart);
  const openingWire = source.slice(openingStart, openingEnd);
  const drawWire = source.slice(drawStart, renderFrameStart);
  assert.match(warmWire, /this\._warmPostProcess\(scene, cam\.obj\)/);
  assert.match(compileWire, /precompileFlightTable\(renderer, state.render\)/);
  assert.doesNotMatch(compileWire, /SF_AuthoredPipelineAdmissionBatch/);
  assert.match(openingWire, /buildOpeningSubmissionPlanSteps/, 'opening prep is delegated with the plan builder (c3bf02118d)');
  assert.doesNotMatch(openingWire, /_renderOpeningPostFrame\(/,
    'the loading path must not render a hidden discovery frame');
  assert.match(drawWire,
    /const postRoute = POST_PROCESS_ROUTE\.GRAPH[\s\S]*?this\._renderPostRoute\(postRoute,/);
  assert.doesNotMatch(`${warmWire}\n${compileWire}\n${openingWire}\n${drawWire}`,
    /video\.bloom|bloomStrength\s*[<=>]/,
    'bloom controls stay inside the selected post processor and never choose the route');
});

test('renderer routes authored pipeline/GPU residency blocking slices into perf admission work', async () => {
  const source = await readFile(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  assert.match(source,
    /recordAuthoredAdmissionBlockingSlice/,
    'renderer must own one shared blocking-slice observer for authored admission paths');
  assert.match(source,
    /prepareStartupGpuResidency\(renderer,\s*scene,\s*\{[^}]*?ignoreResidentStamps:\s*true,[^}]*?onBlockingSlice:\s*recordAuthoredAdmissionBlockingSlice/,
    'context-restore GPU residency must publish initTexture slices');
  assert.match(source,
    /const firstPicturePlan = getLoadSession\(state\)\.picture\.plan;[\s\S]*?firstPictureResidencySubjects = collectOpeningResidencySubjects\(firstPicturePlan\);[\s\S]*?if \(firstPictureResidencySubjects\.length > 0\) \{[\s\S]*?firstFrameResidency = await prepareStartupGpuResidency\(renderer,\s*firstPictureResidencySubjects,\s*\{[\s\S]*?includeEmpty:\s*true,[\s\S]*?onBlockingSlice:\s*recordAuthoredAdmissionBlockingSlice/,
    'first-picture residency must admit the exact opening-plan subjects, including zero-count pools, and publish initTexture slices');
  assert.match(source,
    /reason:\s*'exact opening admission and first-flight cook own residency'/,
    'an empty opening plan may skip this pass only because exact opening admission and first-flight cook own the remaining residency');
  assert.match(source,
    /createGpuResidencyAdmissionTracker\([\s\S]*?onBlockingSlice:\s*recordAuthoredAdmissionBlockingSlice/,
    'authored GPU residency tracker must publish initTexture slices');
  // c3bf02118d moved this residency block into openingGpuResources.js unchanged in intent.
  const openingGpuSource = await readFile(new URL('../src/render/openingGpuResources.js', import.meta.url), 'utf8');
  assert.match(openingGpuSource,
    /plan\.pooledResourceSubjects[\s\S]*?const openingResidencyLeaves = openingAdmissionSubjects\([\s\S]*?plan\.residencySubjects[\s\S]*?pools\.filter\([\s\S]*?spacefaceOpeningImmediateFirstUse === true\),[\s\S]*?const openingResidencySubjects = collectOpeningResidencySubjects\(\{[\s\S]*?residencySubjects:\s*openingResidencyLeaves,[\s\S]*?textureRefs:\s*plan\.textureRefs[\s\S]*?\}\);[\s\S]*?const residency = prepareStartupGpuResidency\(renderer,\s*openingResidencySubjects,\s*\{[\s\S]*?includeEmpty:\s*true,[\s\S]*?includeGeometry:\s*true,[\s\S]*?onBlockingSlice:\s*recordAuthoredAdmissionBlockingSlice/,
    'opening residency must include current-plan pools and texture refs before required uploads');
  // e4d04cba4e retired the picture seal (Swarm single loading path): the opening
  // residency guard is now assertOpeningActive in openingGpuResources.js.
  assert.match(openingGpuSource,
    /prepareStartupGpuResidency\(renderer,\s*openingResidencySubjects,\s*\{[\s\S]*?beforeSubmit:\s*assertOpeningActive,[\s\S]*?onBlockingSlice:\s*recordAuthoredAdmissionBlockingSlice/,
    'the opening residency active-guard must publish its blocking slices before submit');
  assert.match(source,
    /prepareStartupGeometryResidency\(renderer,\s*settled\.drawables,\s*\{[^}]*?onBlockingSlice:\s*recordAuthoredAdmissionBlockingSlice/,
    'the final scene geometry seal must publish its slices');
  const residency = await readFile(new URL('../src/render/sectorArrival.js', import.meta.url), 'utf8');
  assert.match(residency,
    /prepareStartupGpuResidency\(renderer,\s*unresidentPools,\s*\{[\s\S]*?onBlockingSlice:\s*recordAuthoredAdmissionBlockingSlice/,
    'live-sector pool residency must publish initTexture slices');
  assert.match(source,
    /recordAdmissionWork\(\s*durationMs\s*\)/,
    'positive finite slices must feed backlog admission attribution');
  assert.match(source,
    /renderWorkEnabled[\s\S]*?recordRenderWork\(\s*(?:slice\.)?kind\s*,\s*durationMs\s*\)/,
    'render-work attribution must stay behind the existing default-off contract');
});

test('owned readiness polling reads handle validity from COMPLETION_STATUS, never a synchronous isProgram (#169)', async () => {
  const material = {};
  let isProgramCalls = 0;
  let polls = 0;
  const program = {
    program: {},
    // three's WebGLProgram.isReady() caches getProgramParameter's null for a handle WebGL rejects.
    isReady() { polls += 1; return polls < 4 ? false : null; },
  };
  const canvas = { addEventListener() {}, removeEventListener() {} };
  const renderer = {
    domElement: canvas,
    compile: () => new Set([material]),
    compileAsync: async () => { throw new Error('real WebGL renderers must use owned polling'); },
    properties: { get: () => ({ currentProgram: program }) },
    extensions: { get: () => ({}) },
    getContext: () => ({
      isContextLost: () => false,
      isProgram: () => { isProgramCalls += 1; return true; },
    }),
    getRenderTarget: () => null,
    setRenderTarget() {},
    info: { programs: [program] },
  };

  const result = await compileScenePipelinesForRenderTarget(renderer, null, {}, {}, {});
  assert.equal(result.contextLost, true);
  assert.equal(result.reason, 'WebGL program invalidated during shader compilation');
  assert.equal(polls, 4, 'pending polls continue until the null answer, then stop');
  assert.equal(isProgramCalls, 0);
});
