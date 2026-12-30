import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { WebGLPrograms } from 'three/src/renderers/webgl/WebGLPrograms.js';
import { spacefaceSelectedProgramDeferred } from '../vendor/three.module.js';

import { createUnreadyDrawableGuard, programWrapperDead, rebindUnreadyDrawableGuardContext } from '../src/render/pipelineReadiness.js';
import { createResidencyManager, RESIDENCY_INLINE_UPLOAD_BYTES, stampGeometryGpuResident, stampInstanceResidency } from '../src/render/residencyManager.js';
import { bumpPackageDetachSerial, packageDetachSerialNow } from '../src/render/textureBank.js';
import {
  createPackageDetachManifest,
  detachPackageGeometry,
  dropPackageDetachManifest,
  isPackageGeometryDetached,
} from '../src/render/packageCpuDetach.js';
import { revealSubjectForCompile } from '../src/render/compilePresentSlice.js';
import { render } from '../src/render/renderer.js';
import { touchSubjectOnExactTarget, retryPendingExactTouch, admitOpeningUnitsAcrossSlices } from '../src/render/residencyManager.js';

test('exact touch waits for the actual already-current pending program and restores its guard', async () => {
  let ready = false, uniforms = 0, submits = 0;
  const program = { program: {}, isReady: () => ready, getUniforms() { uniforms++; } };
  const material = new THREE.MeshStandardMaterial();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
  const scene = new THREE.Scene(); scene.add(mesh);
  const oldDefer = () => false;
  const renderer = { __sfUnreadyDrawGuardDepth: 0, __sfDeferSelectedProgram: oldDefer,
    getRenderTarget: () => null, setRenderTarget() {}, render() {
      submits++;
      if (!spacefaceSelectedProgramDeferred(this, { currentProgram: program }, program, mesh, material, false)) program.getUniforms();
    } };
  const touch = () => touchSubjectOnExactTarget(renderer, null, mesh, new THREE.PerspectiveCamera(), scene);
  const first = touch();
  assert.equal(first.reason, 'pending-exact-program'); assert.equal(uniforms, 0);
  assert.equal(renderer.__sfUnreadyDrawGuardDepth, 0); assert.equal(renderer.__sfDeferSelectedProgram, oldDefer);
  assert.equal(Object.hasOwn(renderer, '__sfExactTargetTouch'), false);
  setTimeout(() => { ready = true; }, 15);
  const settled = await retryPendingExactTouch(touch, { renderer, timeoutMs: 1000 });
  assert.equal(settled.skipped, false); assert.equal(uniforms, 1); assert.ok(submits >= 3);
  ready = false;
  const timedOut = await retryPendingExactTouch(touch, { renderer, timeoutMs: 0 });
  assert.equal(timedOut.readinessTimedOut, true); assert.equal(uniforms, 1);
  renderer.__sfExactProgramInvalid = () => true;
  assert.equal(touch().contextLost, true);
  delete renderer.__sfExactProgramInvalid;
  let active = true;
  setTimeout(() => { active = false; }, 5);
  const cancelled = await retryPendingExactTouch(touch, { renderer, timeoutMs: 1000, isActive: () => active });
  assert.equal(cancelled.cancelled, true); assert.equal(uniforms, 1);
  let clock = 0;
  await assert.rejects(admitOpeningUnitsAcrossSlices({ subjects: [mesh], renderer, strict: true,
    deadlineMs: 1, now: () => clock,
    beginReadinessBatch: () => ({
      async drain() {
        clock = 2;
        return { programs: 0 };
      },
      close() {},
    }),
    compileOne: async () => ({}), touchOne: touch,
  }), error => error.code === 'SF_PIPELINE_READINESS_TIMEOUT');
  assert.equal(uniforms, 1, 'strict admission rejects without drawing the pending wrapper');
  renderer.render = () => { throw new Error('draw failed'); };
  assert.throws(touch, /draw failed/);
  assert.equal(renderer.__sfUnreadyDrawGuardDepth, 0); assert.equal(renderer.__sfDeferSelectedProgram, oldDefer);
  assert.equal(Object.hasOwn(renderer, '__sfExactTargetTouch'), false);
  mesh.geometry.dispose(); material.dispose();
});

test('exact-touch readiness wait stops when its context is lost', async () => {
  const canvas = new EventTarget();
  const program = { isReady: () => false };
  const result = retryPendingExactTouch(() => ({ skipped: true, reason: 'pending-exact-program', pendingPrograms: [program] }),
    { renderer: { domElement: canvas }, timeoutMs: 1000 });
  setTimeout(() => canvas.dispatchEvent(new Event('webglcontextlost')), 5);
  assert.equal((await result).contextLost, true);
});

// Draw-time safety net: while a hide→render→restore presented pass is active, a
// stamped authored/shared material with no currentProgram must not link inside the
// frame — the draw is skipped and pipeline admission is queued for that mesh instead.
// Explicit zero-instance pools skip setup in every pass. Ready compiled and cold
// unstamped materials, and draws outside the pass, retain their existing path.

function rendererHarness() {
  const draws = [];
  const admissions = [];
  const programsByMaterial = new Map();
  const renderer = {
    info: { programs: [] },
    userData: {
      spacefaceQueuePipelineAdmission(subject) {
        admissions.push(subject);
        return Promise.resolve({ queued: true });
      },
    },
    properties: {
      get(material) {
        return { currentProgram: programsByMaterial.get(material) || null };
      },
    },
    renderBufferDirect(camera, scene, geometry, material, object) {
      draws.push(object);
      return 'drawn';
    },
  };
  return {
    renderer,
    draws,
    admissions,
    compile(material, program = { name: 'program', program: {} }) { programsByMaterial.set(material, program); },
  };
}

function canonStampedMaterial() {
  return { userData: { spacefaceProgramCanon: 1 } };
}

test('a recovered context accepts its linked color draw and refuses old handles', () => {
  const { renderer, compile, draws } = rendererHarness();
  let lost = false;
  const oldContext = { canvas: new EventTarget(), isContextLost: () => lost };
  let context = oldContext;
  renderer.getContext = () => context;
  const oldProgram = { program: {} };
  createUnreadyDrawableGuard(renderer);
  assert.equal(renderer.__sfExactProgramInvalid(oldProgram), false);
  lost = true;
  oldContext.canvas.dispatchEvent(new Event('webglcontextlost'));
  context = { canvas: new EventTarget(), isContextLost: () => false };
  rebindUnreadyDrawableGuardContext(renderer);

  const scene = new THREE.Scene();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  const newProgram = { program: {}, isReady: () => true };
  scene.add(mesh);
  compile(mesh.material, newProgram);
  assert.equal(renderer.__sfExactProgramInvalid(oldProgram), true);
  assert.equal(renderer.__sfExactProgramInvalid(newProgram), false);
  renderer.__sfPresentedPass = true;
  assert.equal(renderer.renderBufferDirect(null, scene, mesh.geometry, mesh.material, mesh, null), 'drawn');
  assert.deepEqual(draws, [mesh]);
  mesh.geometry.dispose(); mesh.material.dispose();
});

test('pending drawable roots gate nested draws without changing the visible light census', () => {
  const { renderer, compile } = rendererHarness();
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const root = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  const child = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  const spot = new THREE.SpotLight();
  const sun = new THREE.DirectionalLight();
  root.layers.enable(2);
  child.layers.enable(3);
  root.add(spot, child);
  child.add(sun);
  scene.add(root);
  renderer.userData.spacefacePendingPipelineSubjects = new Set([root]);
  const census = () => { let count = 0; scene.traverseVisible(o => { if (o.isLight && o.layers.test(camera.layers)) count++; }); return count; };
  const programs = new WebGLPrograms({ outputColorSpace: THREE.SRGBColorSpace }, null, null,
    { precision: 'highp', logarithmicDepthBuffer: false }, null, null);
  const key = () => {
    let numDirLights = 0, numSpotLights = 0;
    scene.traverseVisible(o => {
      if (!o.layers.test(camera.layers)) return;
      if (o.isDirectionalLight) numDirLights++;
      if (o.isSpotLight) numSpotLights++;
    });
    return programs.getProgramCacheKey({ shaderID: 'physical', isRawShaderMaterial: false,
      precision: 'highp', numDirLights, numSpotLights, customProgramCacheKey: '' });
  };
  const rootMask = root.layers.mask, childMask = child.layers.mask;
  const guard = createUnreadyDrawableGuard(renderer);
  assert.equal(census(), 2);
  const originalKey = key();
  guard.hide(scene);
  try {
    assert.equal(census(), 2, 'pending draws must not change the light program key');
    assert.equal(key(), originalKey, 'Three keys the pending pass to the same light counts');
    assert.equal(root.layers.test(camera.layers), false);
    assert.equal(child.layers.test(camera.layers), false);
  } finally { guard.restore(); }
  assert.equal(root.layers.mask, rootMask);
  assert.equal(child.layers.mask, childMask);
  renderer.userData.spacefacePendingPipelineSubjects.clear();
  compile(root.material); compile(child.material);
  guard.hide(scene);
  try {
    assert.equal(root.layers.mask, rootMask, 'the root draws again after admission or cancellation');
    assert.equal(child.layers.mask, childMask, 'the descendant draws again after admission or cancellation');
  } finally { guard.restore(); }
  assert.equal(census(), 2);
  root.geometry.dispose(); root.material.dispose(); child.geometry.dispose(); child.material.dispose();
});

test('a pending lightless branch hides and restores its root without visiting children', () => {
  const { renderer } = rendererHarness();
  const scene = new THREE.Scene();
  const root = new THREE.Group();
  const child = new THREE.Mesh();
  root.add(child);
  scene.add(root);
  root.hasLightsOrLod = () => false;
  child.traverseVisible = () => assert.fail('the cold root should stop traversal before its children');
  renderer.userData.spacefacePendingPipelineSubjects = new Set([root]);

  const guard = createUnreadyDrawableGuard(renderer);
  guard.hide(scene);
  try {
    assert.equal(root.visible, false);
    assert.equal(child.layers.mask, 1);
  } finally { guard.restore(); }
  assert.equal(root.visible, true);
  child.geometry.dispose();
  child.material.dispose();
});

test('readiness scan skips hidden subtrees that the scene pass cannot draw', async () => {
  const { renderer, admissions } = rendererHarness();
  const guard = createUnreadyDrawableGuard(renderer);
  const scene = new THREE.Scene();
  const hidden = new THREE.Group();
  hidden.visible = false;
  const hiddenLeaf = new THREE.Mesh();
  hiddenLeaf.material.userData.spacefaceProgramCanon = 1;
  hidden.add(hiddenLeaf);
  const visibleLeaf = new THREE.Mesh();
  visibleLeaf.material.userData.spacefaceProgramCanon = 1;
  scene.add(hidden, visibleLeaf);

  guard.hide(scene);
  try {
    assert.deepEqual(admissions, [visibleLeaf], 'only a drawable subtree needs readiness work');
    assert.equal(hiddenLeaf.visible, true, 'the hidden parent already excludes its descendants');
    assert.equal(visibleLeaf.layers.mask, 0, 'a cold visible leaf still waits for admission');
  } finally {
    guard.restore();
    hiddenLeaf.geometry.dispose();
    hiddenLeaf.material.dispose();
    visibleLeaf.geometry.dispose();
    visibleLeaf.material.dispose();
  }
  await Promise.resolve();
});

test('a cold authored draw stays visible and queues its exact mesh once', async () => {
  const { renderer, draws, admissions } = rendererHarness();
  const guard = createUnreadyDrawableGuard(renderer);
  const material = canonStampedMaterial();
  const mesh = { isMesh: true, material };
  const scene = { traverse() {} };

  guard.hide(scene);
  try {
    assert.equal(renderer.renderBufferDirect(null, scene, null, material, mesh, null), 'drawn');
    assert.equal(renderer.renderBufferDirect(null, scene, null, material, mesh, null), 'drawn');
  } finally {
    guard.restore();
  }
  assert.deepEqual(draws, [mesh, mesh]);
  assert.equal(renderer.__sfCompileRefusalCount, 2, 'both misses stay visible to diagnostics');
  assert.equal(admissions.length, 1, 'the admission stamp dedupes repeated draws of the same material');
  assert.equal(admissions[0], mesh, 'admission is queued for the mesh object, not its scene root');
  await Promise.resolve();
});

test('manifest misses are counted and queued for stamped and unstamped materials', async () => {
  const { renderer, draws, admissions, compile } = rendererHarness();
  const guard = createUnreadyDrawableGuard(renderer);
  const scene = { traverse() {} };
  const mesh = { isMesh: true };

  const sharedStamped = { userData: { spacefaceSharedMaterialRole: 'ship-hull' } };
  const canonStamped = canonStampedMaterial();
  // Plume, RCS and ribbon materials still join admission even without authored stamps.
  const unstamped = { userData: {} };
  const compiledStamped = canonStampedMaterial();
  compile(compiledStamped);

  guard.hide(scene);
  try {
    assert.equal(renderer.renderBufferDirect(null, scene, null, sharedStamped, mesh, null), 'drawn');
    assert.equal(renderer.renderBufferDirect(null, scene, null, canonStamped, mesh, null), 'drawn');
    assert.equal(renderer.renderBufferDirect(null, scene, null, unstamped, mesh, null), 'drawn');
    assert.equal(renderer.renderBufferDirect(null, scene, null, compiledStamped, mesh, null), 'drawn');
  } finally {
    guard.restore();
  }

  assert.equal(draws.length, 4);
  assert.equal(renderer.__sfCompileRefusalCount, 3);
  assert.equal(admissions.length, 3);
  assert.ok(admissions.every((subject) => subject === mesh));
  await Promise.resolve();
});

test('guard draws a cold stamped material once the presented pass ends', () => {
  const { renderer, draws, admissions } = rendererHarness();
  const guard = createUnreadyDrawableGuard(renderer);
  const material = canonStampedMaterial();
  const mesh = { isMesh: true, material };
  const scene = { traverse() {} };

  // Outside hide→restore the wrapper must be inert even though nothing compiled.
  assert.equal(renderer.renderBufferDirect(null, scene, null, material, mesh, null), 'drawn');

  guard.hide(scene);
  guard.restore();
  assert.equal(renderer.renderBufferDirect(null, scene, null, material, mesh, null), 'drawn');

  assert.equal(draws.length, 2);
  assert.equal(admissions.length, 0);
});

test('current pending wrapper missed by the scoped prescan stays visible and queues once', async () => {
  const { renderer, draws, admissions, compile } = rendererHarness();
  let finishAdmission;
  const admission = new Promise((resolve) => { finishAdmission = resolve; });
  renderer.userData.spacefaceQueuePipelineAdmission = (subject) => {
    admissions.push(subject);
    return admission;
  };
  const warm = { program: {}, isReady: () => true };
  let pendingReady = false;
  const pending = { program: {}, isReady: () => pendingReady };
  const material = new THREE.MeshBasicMaterial();
  material.userData.spacefaceProgramCanon = 1;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
  const scene = new THREE.Scene();
  scene.add(mesh);
  compile(material, warm);
  renderer.info.programs.push(warm);
  const guard = createUnreadyDrawableGuard(renderer);

  guard.hide(scene);
  try {
    assert.equal(renderer.renderBufferDirect(null, scene, mesh.geometry, material, mesh, null), 'drawn');
  } finally { guard.restore(); }

  // A live material rebind creates a new wrapper without mounting another root.
  // The pending-program prepass scans only its scoped cohort on this frame.
  compile(material, pending);
  renderer.info.programs.push(pending);
  guard.hide(scene);
  try {
    assert.equal(mesh.visible, true, 'this existing mesh was not hidden by the scoped prescan');
    assert.equal(renderer.renderBufferDirect(null, scene, mesh.geometry, material, mesh, null), 'drawn');
    assert.equal(renderer.renderBufferDirect(null, scene, mesh.geometry, material, mesh, null), 'drawn');
    assert.deepEqual(admissions, [mesh], 'both misses share one pending admission');
    assert.deepEqual(draws, [mesh, mesh, mesh]);
    assert.equal(renderer.__sfCompileRefusalCount, 2);
    pendingReady = true;
    finishAdmission({ queued: true });
    await admission;
    assert.equal(renderer.renderBufferDirect(null, scene, mesh.geometry, material, mesh, null), 'drawn');
    assert.deepEqual(draws, [mesh, mesh, mesh, mesh]);
    assert.equal(renderer.__sfCompileRefusalCount, 2, 'a linked wrapper no longer counts as a miss');
  } finally {
    guard.restore();
    finishAdmission({ queued: true });
    mesh.geometry.dispose(); material.dispose();
  }
});

test('dead and foreign-context current wrappers queue recovery without querying stale handles', () => {
  for (const staleKind of ['destroyed', 'foreign-context']) {
    const { renderer, draws, admissions, compile } = rendererHarness();
    let lost = false;
    const gl = {
      isContextLost: () => lost,
      isProgram() { assert.fail('liveness must not issue a native isProgram query'); },
    };
    renderer.getContext = () => gl;
    const abandoned = new Set();
    renderer.sfAbandonDeadProgram = (program) => { abandoned.add(program); return true; };
    let readinessReads = 0;
    const stale = {
      program: staleKind === 'destroyed' ? undefined : {},
      isReady() { readinessReads++; assert.fail('the stale current wrapper must never be queried'); },
    };
    if (staleKind === 'foreign-context') {
      assert.equal(programWrapperDead({ isContextLost: () => false }, stale), false,
        'the wrapper first belongs to its original GL context');
    }
    const material = canonStampedMaterial();
    compile(material, stale);
    const mesh = { isMesh: true, material };
    const scene = { traverse() {} };
    const guard = createUnreadyDrawableGuard(renderer);
    guard.hide(scene);
    try {
      lost = true;
      assert.equal(renderer.renderBufferDirect(null, scene, null, material, mesh, null), undefined);
      assert.equal(abandoned.size, 0, 'a lost context owns its own teardown and recovery');
      assert.deepEqual(admissions, []);
      lost = false;
      assert.equal(renderer.renderBufferDirect(null, scene, null, material, mesh, null), undefined);
      assert.equal(renderer.renderBufferDirect(null, scene, null, material, mesh, null), undefined);
      assert.equal(readinessReads, 0);
      assert.deepEqual([...abandoned], [stale]);
      assert.deepEqual(admissions, [mesh]);
      assert.equal(draws.length, 0);
      compile(material);
      assert.equal(renderer.renderBufferDirect(null, scene, null, material, mesh, null), 'drawn',
        'a fresh live wrapper can recover the draw');
    } finally { guard.restore(); }
  }
});

test('ready current wrappers keep warm draws free of native readiness and liveness queries', () => {
  const { renderer, draws, admissions, compile } = rendererHarness();
  renderer.getContext = () => ({
    isContextLost: () => false,
    isProgram() { assert.fail('warm draws must not issue a native liveness query'); },
    getProgramParameter() { assert.fail('the guard must not add a native readiness query'); },
  });
  const material = canonStampedMaterial();
  compile(material, { program: {}, isReady: () => true });
  const mesh = { isMesh: true, material };
  const scene = { traverse() {} };
  const guard = createUnreadyDrawableGuard(renderer);
  guard.hide(scene);
  try {
    for (let i = 0; i < 8; i++) {
      assert.equal(renderer.renderBufferDirect(null, scene, null, material, mesh, null), 'drawn');
    }
    assert.equal(draws.length, 8);
    assert.equal(admissions.length, 0);
  } finally { guard.restore(); }
});

test('a deferred native draw does not prove geometry residency, including material fallback', () => {
  const { renderer, compile } = rendererHarness();
  const material = canonStampedMaterial();
  const nextMaterial = canonStampedMaterial();
  compile(material, { program: {}, isReady: () => true });
  const mesh = { isMesh: true, material };
  const scene = { traverse() {} };
  const geometry = {};
  const attested = [];
  let drawSubmitted = false;
  renderer.renderBufferDirect = () => drawSubmitted ? 'drawn' : false;
  renderer.__sfResidencyManager = {
    admitGeometry: () => true,
    noteDrawn: (_mesh, _geometry, usedMaterial) => attested.push(usedMaterial),
  };
  const guard = createUnreadyDrawableGuard(renderer);
  guard.hide(scene);
  try {
    assert.equal(renderer.renderBufferDirect(null, scene, geometry, material, mesh, null), false);
    assert.equal(attested.length, 0);
    drawSubmitted = true;
    assert.equal(renderer.renderBufferDirect(null, scene, geometry, material, mesh, null), 'drawn');
    assert.equal(attested.length, 1);
    assert.strictEqual(attested[0], material);

    mesh.material = nextMaterial;
    drawSubmitted = false;
    assert.equal(renderer.renderBufferDirect(null, scene, geometry, nextMaterial, mesh, null), false);
    assert.equal(attested.length, 1);
  } finally { guard.restore(); }
});

test('color handback retains the correct geometry group and never feeds shadow or normal passes', () => {
  const { renderer, compile } = rendererHarness();
  const first = canonStampedMaterial();
  const second = canonStampedMaterial();
  const cold = canonStampedMaterial();
  for (const material of [first, second]) compile(material, { program: {}, isReady: () => true });
  const mesh = { isMesh: true };
  const scene = { traverse() {} };
  const geometry = {};
  const left = { materialIndex: 0 };
  const right = { materialIndex: 1 };
  const submitted = [];
  renderer.renderBufferDirect = (_camera, _scene, _geometry, material) => {
    submitted.push(material);
    return 'drawn';
  };
  const guard = createUnreadyDrawableGuard(renderer);
  guard.hide(scene);
  try {
    renderer.renderBufferDirect(null, scene, geometry, first, mesh, left);
    renderer.renderBufferDirect(null, scene, geometry, second, mesh, right);
    assert.equal(renderer.renderBufferDirect(null, scene, geometry, cold, mesh, left), 'drawn');
    assert.deepEqual(submitted, [first, second, first]);

    assert.equal(renderer.renderBufferDirect(null, null, geometry, cold, mesh, left), 'drawn');
    renderer.__sfGraphNormalPass = true;
    assert.equal(renderer.renderBufferDirect(null, scene, geometry, cold, mesh, left), 'drawn');
    renderer.__sfGraphNormalPass = false;
    scene.overrideMaterial = cold;
    assert.equal(renderer.renderBufferDirect(null, scene, geometry, cold, mesh, left), 'drawn');
    scene.overrideMaterial = null;
    assert.equal(renderer.renderBufferDirect(null, scene, {}, cold, mesh, left), 'drawn');
    assert.deepEqual(submitted, [first, second, first, cold, cold, cold, cold]);
  } finally { guard.restore(); }
});

test('color handback keeps a safe material visible during a cold texture refill', () => {
  const { renderer, compile } = rendererHarness();
  const previous = canonStampedMaterial();
  const replacement = canonStampedMaterial();
  const coldMap = new THREE.CompressedTexture([], 4, 4);
  const coldPreviousMap = new THREE.CompressedTexture([], 4, 4);
  coldMap.needsUpdate = true;
  coldPreviousMap.needsUpdate = true;
  replacement.map = coldMap;
  for (const material of [previous, replacement]) compile(material, { program: {}, isReady: () => true });
  const mesh = { isMesh: true };
  const scene = { traverse() {} };
  const geometry = {};
  const submitted = [];
  renderer.renderBufferDirect = (_camera, _scene, _geometry, material) => {
    submitted.push(material);
    return 'drawn';
  };
  const guard = createUnreadyDrawableGuard(renderer);
  guard.hide(scene);
  try {
    renderer.renderBufferDirect(null, scene, geometry, previous, mesh, null);
    assert.equal(renderer.renderBufferDirect(null, scene, geometry, replacement, mesh, null), 'drawn');
    assert.deepEqual(submitted, [previous, previous]);
    previous.map = coldPreviousMap;
    assert.equal(renderer.renderBufferDirect(null, scene, geometry, replacement, mesh, null), undefined);
    assert.equal(submitted.length, 2);
    coldMap.mipmaps = [{ width: 4, height: 4, data: new Uint8Array(16) }];
    assert.equal(renderer.renderBufferDirect(null, scene, geometry, replacement, mesh, null), 'drawn');
    assert.deepEqual(submitted, [previous, previous, replacement]);
  } finally {
    guard.restore();
    coldMap.dispose();
    coldPreviousMap.dispose();
  }
});

test('a timed-out texture keeps drawing until it recovers or gets a new upload', () => {
  const { renderer, compile } = rendererHarness();
  let now = 100;
  renderer.__sfDrawGuardNow = () => now;
  renderer.__sfResidencyManager = { admitGeometry: () => true, noteDrawn() {} };
  const map = new THREE.Texture();
  map.needsUpdate = true;
  const rock = new THREE.MeshStandardMaterial({ map });
  const trim = new THREE.MeshStandardMaterial();
  compile(rock);
  compile(trim);
  const scene = new THREE.Scene();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), [rock, trim]);
  const readProps = renderer.properties.get;
  let uploaded = false;
  renderer.properties.get = (object) => object === map && uploaded
    ? { __webglTexture: {}, __version: map.version }
    : readProps(object);
  let submittedMaterial = null;
  renderer.renderBufferDirect = (_camera, _scene, _geometry, material) => {
    submittedMaterial = material;
    return 'drawn';
  };
  const guard = createUnreadyDrawableGuard(renderer);
  renderer.__sfPresentedPass = true;
  const bodyGroup = { materialIndex: 0 };
  const trimGroup = { materialIndex: 1 };
  const draw = (material, group = bodyGroup) => renderer.renderBufferDirect(null, scene, mesh.geometry, material, mesh, group);
  try {
    assert.equal(draw(rock), undefined, 'the first draw waits for the map');
    now = 701;
    assert.equal(draw(rock), 'drawn', 'a failed map eventually releases the body');
    now = 717;
    assert.equal(draw(rock), 'drawn', 'the same failed map must not hide the body again');
    assert.equal(draw(trim, trimGroup), 'drawn');
    assert.equal(draw(rock), 'drawn', 'a healthy sibling cannot reset this material');

    map.needsUpdate = true;
    assert.equal(draw(rock), undefined, 'a new upload gets its own readiness period');
    uploaded = true;
    assert.equal(draw(rock), 'drawn');
    uploaded = false;
    assert.equal(draw(trim, trimGroup), 'drawn');
    now = 1320;
    assert.equal(draw(rock), undefined, 'a recovered map starts a fresh period on loss');
    assert.equal(draw(trim), 'drawn');
    now = 1921;
    assert.equal(draw(rock), 'drawn');
    assert.equal(submittedMaterial, trim, 'a safe prior material still draws after the deadline');
  } finally {
    guard.restore();
    mesh.geometry.dispose();
    rock.dispose();
    trim.dispose();
    map.dispose();
  }
});

test('a skinned draw checks its own pending Three program rather than a ready mesh sibling', () => {
  const { renderer, draws, admissions } = rendererHarness();
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.getRenderTarget = () => null;
  const material = new THREE.MeshStandardMaterial();
  material.userData.spacefaceProgramCanon = 1;
  const vendorCache = new WebGLPrograms(
    { outputColorSpace: renderer.outputColorSpace }, null, null,
    { precision: 'highp', logarithmicDepthBuffer: false }, null, null,
  );
  const key = skinning => vendorCache.getProgramCacheKey({
    shaderID: 'physical', isRawShaderMaterial: false, precision: 'highp',
    outputColorSpace: renderer.outputColorSpace, toneMapping: THREE.NoToneMapping,
    instancing: false, instancingColor: false, instancingMorph: false, skinning,
    customProgramCacheKey: material.customProgramCacheKey(),
  });
  const ready = { cacheKey: key(false), program: {}, isReady: () => true };
  let skinnedReady = false;
  const pending = { cacheKey: key(true), program: {}, isReady: () => skinnedReady };
  assert.notEqual(ready.cacheKey, pending.cacheKey);
  const rec = { currentProgram: ready, programs: new Map([[ready.cacheKey, ready], [pending.cacheKey, pending]]),
    instancing: false, instancingColor: false, instancingMorph: false, skinning: false,
    toneMapping: THREE.NoToneMapping, outputColorSpace: renderer.outputColorSpace, __version: material.version };
  renderer.properties.get = () => rec;
  // Exercise the real vendored selection-boundary seam after Three's actual cache-key choice.
  renderer.renderBufferDirect = (_camera, _scene, _geometry, drawMaterial, object) => {
    const selected = rec.programs.get(key(object.isSkinnedMesh === true));
    const changed = selected !== rec.currentProgram;
    rec.currentProgram = selected;
    rec.skinning = object.isSkinnedMesh === true;
    if (spacefaceSelectedProgramDeferred(renderer, rec, selected, object, drawMaterial, changed)) return undefined;
    draws.push(object);
    return 'drawn';
  };
  const mesh = new THREE.SkinnedMesh(new THREE.BoxGeometry(), material);
  const scene = new THREE.Scene(); scene.add(mesh);
  const guard = createUnreadyDrawableGuard(renderer);
  guard.hide(scene);
  try {
    assert.equal(renderer.renderBufferDirect(null, scene, mesh.geometry, material, mesh, null), undefined);
    assert.deepEqual(admissions, [mesh]); assert.deepEqual(draws, []);
    skinnedReady = true;
    assert.equal(renderer.renderBufferDirect(null, scene, mesh.geometry, material, mesh, null), 'drawn');
    assert.deepEqual(draws, [mesh]);
  } finally { guard.restore(); mesh.geometry.dispose(); material.dispose(); }
});

test('spacefaceSelectedProgramDeferred stamps admission and never re-decides a committed binding', () => {
  let deferCalls = 0; let deferVerdict = false;
  const renderer = { __sfUnreadyDrawGuardDepth: 1,
    __sfDeferSelectedProgram: () => { deferCalls++; return deferVerdict; } };
  const ready = { program: {}, isReady: () => true };
  const rec = { currentProgram: ready };
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  const draw = (program, changed) => spacefaceSelectedProgramDeferred(renderer, rec, program, mesh, mesh.material, changed);
  assert.equal(draw(ready, true), false);
  assert.equal(deferCalls, 1);
  assert.equal(rec.__sfAdmittedProgram, ready);
  assert.equal(rec.__sfDeferredProgram, null);
  deferVerdict = true; // even if the owner would now defer, the committed verdict stands
  assert.equal(draw(ready, false), false);
  assert.equal(draw(ready, false), false);
  assert.equal(deferCalls, 1, 'unchanged redraws of a committed binding skip the link decision');
  // A changed program decides again; a pending verdict stays protected.
  const pending = { program: {}, isReady: () => false };
  rec.currentProgram = pending;
  assert.equal(draw(pending, true), true);
  assert.equal(rec.__sfAdmittedProgram, null);
  assert.equal(rec.__sfDeferredProgram, pending);
  const pendingCalls = deferCalls;
  assert.equal(draw(pending, false), true);
  assert.equal(deferCalls, pendingCalls + 1, 'a newly pending program is re-decided until it links');
  deferVerdict = false;
  assert.equal(draw(pending, false), false);
  assert.equal(rec.__sfAdmittedProgram, pending);
  assert.equal(rec.__sfDeferredProgram, null);
  // A committed verdict never skips a still-unreflected flight link.
  const awaiting = { program: {}, sfAwaitingLink: true, isReady: () => true };
  rec.currentProgram = awaiting; rec.__sfAdmittedProgram = awaiting;
  let flightCalls = 0;
  renderer.sfDeferFlightLink = () => { flightCalls++; return true; };
  assert.equal(draw(awaiting, false), true);
  assert.equal(flightCalls, 1);
  mesh.geometry.dispose(); mesh.material.dispose();
});

test('the presented guard reuses the native admission verdict for a committed binding', () => {
  const { renderer, draws } = rendererHarness();
  const scene = new THREE.Scene();
  const material = new THREE.MeshStandardMaterial();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
  scene.add(mesh);
  let polls = 0;
  const program = { program: {}, isReady: () => { polls++; return true; } };
  const rec = { currentProgram: program };
  renderer.properties.get = () => rec;
  createUnreadyDrawableGuard(renderer);
  renderer.__sfPresentedPass = true;
  const draw = () => renderer.renderBufferDirect(null, scene, mesh.geometry, material, mesh, null);
  assert.equal(draw(), 'drawn');
  assert.equal(polls, 1, 'the first presented draw decides readiness once');
  // The native draw owner admits the binding through its own seam.
  renderer.__sfUnreadyDrawGuardDepth = 1;
  assert.equal(spacefaceSelectedProgramDeferred(renderer, rec, program, mesh, material, true), false);
  assert.equal(rec.__sfAdmittedProgram, program);
  const admittedPolls = polls;
  rec.__sfWarmVer = -1; // expire the guard warm cache: the next draw re-resolves the variant
  assert.equal(draw(), 'drawn');
  assert.equal(polls, admittedPolls, 'a committed binding does not re-decide its link in the guard');
  assert.deepEqual(draws, [mesh, mesh]);
  mesh.geometry.dispose(); material.dispose();
});

test('the scene walk reuses the native admission verdict but still hides an unadmitted pending program', () => {
  const { renderer } = rendererHarness();
  const scene = new THREE.Scene();
  const material = new THREE.MeshStandardMaterial();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
  scene.add(mesh);
  let polls = 0; let ready = false;
  const program = { program: {}, isReady: () => { polls++; return ready; } };
  const rec = { currentProgram: program };
  renderer.properties.get = () => rec;
  renderer.info.programs.push(program);
  const guard = createUnreadyDrawableGuard(renderer);
  guard.hide(scene);
  try {
    assert.equal(mesh.layers.mask, 0, 'an unadmitted pending program hides its drawable');
    assert.ok(polls > 0, 'the walk decided the pending link itself');
  } finally { guard.restore(); }
  assert.equal(mesh.layers.mask, 1);
  ready = true;
  rec.__sfAdmittedProgram = program;
  scene.add(new THREE.Group()); // a changed scene forces the walk to re-scan this pass
  const admittedPolls = polls;
  guard.hide(scene);
  try {
    assert.equal(mesh.layers.mask, 1, 'the committed native verdict keeps the drawable visible');
    // One poll is the program-set sweep latch; the walk itself must not re-decide.
    assert.equal(polls, admittedPolls + 1, 'the walk does not re-decide a committed binding');
  } finally { guard.restore(); mesh.geometry.dispose(); material.dispose(); }
});

test('graph readiness uses its scene color target before the graph binds it', () => {
  const { renderer, admissions } = rendererHarness();
  renderer.getRenderTarget = () => null;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const material = new THREE.MeshStandardMaterial();
  const geometry = new THREE.BoxGeometry();
  const mesh = new THREE.InstancedMesh(geometry, material, 2);
  const scene = new THREE.Scene();
  scene.add(mesh);
  const program = { program: {}, isReady: () => true };
  const record = { currentProgram: program, programs: new Map(), instancing: true,
    toneMapping: THREE.NoToneMapping, outputColorSpace: THREE.ColorManagement.workingColorSpace };
  renderer.properties.get = () => record;
  renderer.info.programs.push(program);
  const guard = createUnreadyDrawableGuard(renderer, { disarmOnSettle: true });
  const colorTarget = { isXRRenderTarget: false };

  guard.hide(scene, colorTarget);
  try {
    assert.equal(mesh.layers.mask, 1, 'the linked HDR deck remains in the graph scene pass');
    assert.equal(admissions.length, 0, 'the graph does not request an unused screen program');
  } finally { guard.restore(); }

  guard.hide(scene, null);
  try {
    assert.equal(mesh.layers.mask, 0, 'a native screen draw still requires its own variant');
    assert.equal(admissions.length, 1);
  } finally { guard.restore(); mesh.dispose(); geometry.dispose(); material.dispose(); }
});

test('transmission draw checks its pass-specific sibling without waiting unrelated variants', () => {
  const { renderer, draws, admissions } = rendererHarness();
  const screenColorSpace = THREE.SRGBColorSpace;
  const transmissionColorSpace = THREE.ColorManagement.workingColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = screenColorSpace;
  renderer.currentRenderTarget = null;
  renderer.getRenderTarget = () => renderer.currentRenderTarget;
  const material = new THREE.MeshStandardMaterial();
  material.userData.spacefaceProgramCanon = 1;

  const vendorCache = new WebGLPrograms(
    { outputColorSpace: screenColorSpace }, null, null,
    { precision: 'highp', logarithmicDepthBuffer: false }, null, null,
  );
  const makeCacheKey = (toneMapping, outputColorSpace) => vendorCache.getProgramCacheKey({
    shaderID: 'physical',
    isRawShaderMaterial: false,
    precision: 'highp',
    outputColorSpace,
    toneMapping,
    instancing: false,
    instancingColor: false,
    instancingMorph: false,
    customProgramCacheKey: material.customProgramCacheKey(),
  });
  const makeProgram = (toneMapping, outputColorSpace, ready) => {
    const cacheKey = makeCacheKey(toneMapping, outputColorSpace);
    return { cacheKey, program: {}, isReady: () => ready() };
  };

  const readyScreen = makeProgram(THREE.ACESFilmicToneMapping, screenColorSpace, () => true);
  let transmissionReady = false;
  let transmissionChecks = 0, unrelatedChecks = 0;
  const pendingTransmission = makeProgram(THREE.NoToneMapping, transmissionColorSpace, () => {
    transmissionChecks++;
    return transmissionReady;
  });
  const pendingUnrelated = makeProgram(THREE.ACESFilmicToneMapping, transmissionColorSpace, () => {
    unrelatedChecks++;
    return false;
  });
  const programs = new Map([
    [readyScreen.cacheKey, readyScreen],
    [pendingTransmission.cacheKey, pendingTransmission],
    [pendingUnrelated.cacheKey, pendingUnrelated],
  ]);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
  const scene = new THREE.Scene();
  scene.add(mesh);
  const rec = {
    currentProgram: readyScreen,
    programs,
    instancing: false,
    instancingColor: false,
    instancingMorph: false,
    // A compiled currentProgram may be captured before adapters mirror these material fields.
    // The vendor cache key still identifies the bound pass and must keep its ready root visible.
    __version: material.version,
  };
  renderer.properties.get = () => rec;
  const guard = createUnreadyDrawableGuard(renderer);

  guard.hide(scene);
  try {
    assert.equal(mesh.visible, true, 'the ready screen variant does not hide the shared material');
    renderer.currentRenderTarget = { isXRRenderTarget: false, texture: { colorSpace: screenColorSpace } };
    assert.equal(renderer.renderBufferDirect(null, scene, mesh.geometry, material, mesh, null), 'drawn');
    assert.equal(transmissionChecks, 1, 'the admission miss comes from the exact no-tone-map sibling');
    assert.equal(renderer.__sfCompileRefusalCount, 1);
    assert.deepEqual(admissions, [mesh]);
    assert.deepEqual(draws, [mesh]);

    transmissionReady = true;
    assert.equal(renderer.renderBufferDirect(null, scene, mesh.geometry, material, mesh, null), 'drawn',
      'the exact pass variant can draw while an unrelated sibling remains pending');
    assert.deepEqual(draws, [mesh, mesh]);
    assert.equal(transmissionChecks, 2);
    assert.equal(unrelatedChecks, 0);
    assert.equal(renderer.__sfCompileRefusalCount, 1);
  } finally {
    guard.restore();
    mesh.geometry.dispose();
    material.dispose();
  }
});

test('unarmed readiness cleanup does not retain hidden drawable roots', () => {
  const { renderer } = rendererHarness();
  const guard = createUnreadyDrawableGuard(renderer);
  const material = canonStampedMaterial();
  const mesh = { isMesh: true, material, visible: true };
  const scene = { traverse(visitor) { visitor(mesh); } };

  guard.hide(scene);
  assert.equal(mesh.visible, false);
  guard.restore();

  assert.equal(mesh.visible, true, 'readiness cleanup still restores visibility');
  assert.equal(renderer.__sfLastHiddenDrawables, null, 'unarmed passes release any prior set reference');
  assert.equal(renderer.__sfDrawHistogramArmed, undefined, 'the guard does not arm diagnostics itself');
});

test('armed readiness records are consumed by a histogram sample and disarm clears retained references', () => {
  const { renderer } = rendererHarness();
  renderer.__sfDrawHistogramArmed = true;
  renderer.info.render = { calls: 0 };
  renderer.info.reset = () => {};
  const guard = createUnreadyDrawableGuard(renderer);
  const scene = new THREE.Scene();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  mesh.material.userData.spacefaceProgramCanon = 1;
  scene.add(mesh);
  const camera = new THREE.PerspectiveCamera();
  const owner = {
    _drawHistogramWindow: 120,
    renderer,
    cam: { obj: camera },
    scene,
  };

  try {
    guard.hide(scene);
    assert.equal(mesh.layers.mask, 0);
    guard.restore();
    assert.equal(mesh.layers.mask, 1);
    assert.equal(renderer.__sfLastHiddenDrawables.has(mesh), true, 'the armed pass records only for its sampler');

    render._sampleDrawHistogram.call(owner);
    assert.equal(renderer.__sfLastHiddenDrawables.size, 0, 'each sample releases hidden-drawable references');
    assert.equal(owner._drawHistState.frames, 1);

    renderer.__sfLastHiddenDrawables.add(mesh);
    owner._drawHistState.stack.push(mesh);
    render._disarmDrawHistogram.call(owner);
    assert.equal(renderer.__sfDrawHistogramArmed, false);
    assert.equal(renderer.__sfLastHiddenDrawables, null);
    assert.equal(owner._drawHistogramWindow, 0);
    assert.equal(owner._drawHistState, null, 'disarm drops geometry and traversal scratch references');
  } finally {
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
});

test('draw guard installs once per renderer and composes with a pre-existing wrapper', () => {
  const { renderer, draws } = rendererHarness();
  const inner = renderer.renderBufferDirect;
  renderer.renderBufferDirect = function preexistingWrapper(camera, scene, geometry, material, object, group) {
    this.__preexistingSaw = (this.__preexistingSaw || 0) + 1;
    return inner.call(this, camera, scene, geometry, material, object, group);
  };

  createUnreadyDrawableGuard(renderer);
  const wrapped = renderer.renderBufferDirect;
  createUnreadyDrawableGuard(renderer);
  assert.equal(renderer.renderBufferDirect, wrapped, 'second guard does not re-wrap the draw path');

  const scene = { traverse() {} };
  renderer.renderBufferDirect(null, scene, null, { userData: {} }, { isMesh: true }, null);
  assert.equal(renderer.__preexistingSaw, 1, 'the earlier wrapper still sees the draw');
  assert.equal(draws.length, 1);
});

test('explicit zero-instance pools bypass residency, readiness and inner draw setup', () => {
  const cases = [
    { geometry: { isInstancedBufferGeometry: true, instanceCount: 0 }, object: { isMesh: true } },
    { geometry: { isInstancedBufferGeometry: true, instanceCount: 0, _maxInstanceCount: 0 }, object: { isMesh: true } },
    { geometry: { isInstancedBufferGeometry: true, instanceCount: 0, _maxInstanceCount: Infinity }, object: { isMesh: true } },
    { geometry: {}, object: { isMesh: true, isInstancedMesh: true, count: 0 } },
  ];
  for (const { geometry, object } of cases) {
    const { renderer, draws, admissions } = rendererHarness();
    let geometryReads = 0, textureChecks = 0;
    let programReads = 0;
    Object.defineProperty(geometry, 'userData', { get() { geometryReads++; return {}; } });
    const material = canonStampedMaterial();
    Object.defineProperty(material, 'map', { get() { textureChecks++; return null; } });
    renderer.properties.get = () => { programReads++; return {}; };
    const guard = createUnreadyDrawableGuard(renderer);
    const scene = { traverse() {} };
    guard.hide(scene);
    try {
      assert.equal(renderer.renderBufferDirect(null, scene, geometry, material, object, null), undefined);
    } finally { guard.restore(); }
    assert.equal(renderer.renderBufferDirect(null, scene, geometry, material, object, null), undefined);
    assert.equal(geometryReads, 0, 'empty pools do not inspect detached geometry');
    assert.equal(textureChecks, 2, 'only the material image-release sweep runs on each empty draw');
    assert.equal(programReads, 0, 'empty pools do not look up readiness variants');
    assert.equal(draws.length, 0, 'Three setup is never reached for an explicit zero count');
    assert.equal(admissions.length, 0, 'an empty pool does not request presented-draw admission');
  }
});

test('lean passes: a proven pool at zero count still takes the zero-count shortcut first', () => {
  const { renderer, draws } = rendererHarness();
  const material = canonStampedMaterial();
  const object = { isMesh: true, isInstancedMesh: true, count: 0, geometry: {}, material,
    __sfLeanProven: { geometry: null, entries: [] } };
  const guard = createUnreadyDrawableGuard(renderer);
  guard.hide({ traverse() {} });
  try {
    assert.equal(renderer.renderBufferDirect(null, { traverse() {} }, object.geometry, material, object, null), undefined);
  } finally { guard.restore(); }
  assert.equal(draws.length, 0);
  assert.ok(object.__sfLeanProven, 'an empty draw never consults (or drops) the proof');
});

test('a zero-instance pool immediately returns to ordinary readiness when activated', async () => {
  const { renderer, draws, admissions, compile } = rendererHarness();
  const guard = createUnreadyDrawableGuard(renderer);
  const geometry = { isInstancedBufferGeometry: true, instanceCount: 0 };
  const material = canonStampedMaterial();
  const mesh = { isMesh: true, geometry, material };
  const scene = { traverse() {} };
  guard.hide(scene);
  try {
    assert.equal(renderer.renderBufferDirect(null, scene, geometry, material, mesh, null), undefined);
    assert.equal(admissions.length, 0);
    geometry.instanceCount = 1;
    assert.equal(renderer.renderBufferDirect(null, scene, geometry, material, mesh, null), 'drawn');
    assert.deepEqual(admissions, [mesh], 'the newly active pool records the cold program for admission');
    assert.equal(renderer.__sfCompileRefusalCount, 1);
    compile(material);
    assert.equal(renderer.renderBufferDirect(null, scene, geometry, material, mesh, null), 'drawn');
    geometry.instanceCount = 0;
    assert.equal(renderer.renderBufferDirect(null, scene, geometry, material, mesh, null), undefined);
    assert.deepEqual(draws, [mesh, mesh], 'both positive draws survive and the dormant draw is skipped again');
    assert.equal(renderer.__sfCompileRefusalCount, 1);
  } finally { guard.restore(); }
  await Promise.resolve();
});

test('zero-count shortcut respects BatchedMesh and InstancedMesh dispatch precedence', () => {
  const { renderer, draws } = rendererHarness();
  createUnreadyDrawableGuard(renderer);
  const material = { userData: {} };
  const zeroGeometry = { isInstancedBufferGeometry: true, instanceCount: 0 };
  const objects = [
    { isMesh: true, isInstancedMesh: true, count: 2 },
    { isMesh: true, isBatchedMesh: true },
    { isMesh: true, isBatchedMesh: true, isInstancedMesh: true, count: 0 },
  ];
  for (const object of objects) {
    assert.equal(renderer.renderBufferDirect(null, null, zeroGeometry, material, object, null), 'drawn');
  }
  assert.deepEqual(draws, objects, 'neither independent mesh counts nor batch draw lists use geometry.instanceCount');
});

test('unknown, positive and invalid instance counts keep their existing draw path', () => {
  const { renderer, draws } = rendererHarness();
  createUnreadyDrawableGuard(renderer);
  const material = { userData: {} };
  let expectedDraws = 0;
  for (const count of [undefined, null, NaN, -1, 1, Infinity, '0']) {
    const geometry = { isInstancedBufferGeometry: true, instanceCount: count };
    assert.equal(renderer.renderBufferDirect(null, null, geometry, material, { isMesh: true }, null), 'drawn');
    assert.equal(renderer.renderBufferDirect(null, null, {}, material,
      { isMesh: true, isInstancedMesh: true, count }, null), 'drawn');
    expectedDraws += 2;
  }
  for (const max of [NaN, -1, null, '0']) {
    const geometry = { isInstancedBufferGeometry: true, instanceCount: 0, _maxInstanceCount: max };
    assert.equal(renderer.renderBufferDirect(null, null, geometry, material, { isMesh: true }, null), 'drawn');
    expectedDraws++;
  }
  assert.equal(draws.length, expectedDraws, 'the shortcut does not coerce or repair invalid counts');
});

test('real loading reveal still submits dormant instanced pools and restores their counts', () => {
  for (const instancedMesh of [false, true]) {
    const geometry = instancedMesh ? new THREE.BoxGeometry() : new THREE.InstancedBufferGeometry();
    if (!instancedMesh) {
      geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 0, 1], 3));
      geometry.instanceCount = 0;
    }
    const material = new THREE.MeshBasicMaterial();
    const mesh = instancedMesh ? new THREE.InstancedMesh(geometry, material, 1) : new THREE.Mesh(geometry, material);
    if (instancedMesh) mesh.count = 0;
    const { renderer, draws } = rendererHarness();
    createUnreadyDrawableGuard(renderer);
    try {
      assert.equal(renderer.renderBufferDirect(null, null, geometry, material, mesh, null), undefined);
      const restore = revealSubjectForCompile(mesh);
      try {
        assert.equal(instancedMesh ? mesh.count : geometry.instanceCount, 1);
        assert.equal(renderer.renderBufferDirect(null, null, geometry, material, mesh, null), 'drawn');
      } finally { restore(); }
      assert.equal(instancedMesh ? mesh.count : geometry.instanceCount, 0);
      assert.equal(renderer.renderBufferDirect(null, null, geometry, material, mesh, null), undefined);
      assert.deepEqual(draws, [mesh], 'the real nonzero loading touch crosses the same guard');
    } finally {
      if (instancedMesh) mesh.dispose();
      geometry.dispose(); material.dispose();
    }
  }
});

test('disarmOnSettle swaps the raw draw path once settled and re-wraps on mount or release', async () => {
  const { renderer, draws } = rendererHarness();
  const inner = renderer.renderBufferDirect;
  const guard = createUnreadyDrawableGuard(renderer, { disarmOnSettle: true });
  const wrapped = renderer.renderBufferDirect;
  assert.notEqual(wrapped, inner, 'install wraps the draw path');
  const scene = new THREE.Scene();
  const leaf = new THREE.Mesh();
  scene.add(leaf);

  guard.hide(scene);
  guard.restore();
  assert.equal(renderer.renderBufferDirect, wrapped, 'the mount pass keeps the guard armed');

  guard.hide(scene);
  assert.equal(renderer.renderBufferDirect, inner, 'the settled world actually draws through Three directly');
  guard.restore();
  assert.equal(renderer.renderBufferDirect, inner, 'a settled pass restores the raw draw path');
  assert.equal(renderer.renderBufferDirect(null, scene, null, leaf.material, leaf, null), 'drawn');

  const late = new THREE.Mesh();
  scene.add(late);
  guard.hide(scene);
  assert.equal(renderer.renderBufferDirect, wrapped, 'a mount re-wraps the draw path');
  guard.restore();

  guard.hide(scene);
  guard.restore();
  assert.equal(renderer.renderBufferDirect, inner, 'the drained mount settles back to raw');

  bumpPackageDetachSerial();
  guard.hide(scene);
  guard.restore();
  assert.equal(renderer.renderBufferDirect, inner, 'a benign serial bump still settles to raw');

  const geometry = new THREE.BoxGeometry();
  const manifest = createPackageDetachManifest(
    { contentHash: 'guard-disarm-test', resources: [geometry] },
    { redecode: async () => ({}), collectResources: () => [geometry] },
  );
  assert.ok(manifest, 'detach manifest created for the pending-payload arm check');
  assert.equal(detachPackageGeometry(geometry), true, 'a non-kept attribute releases');
  assert.equal(isPackageGeometryDetached(geometry), true);

  for (let i = 0; i < 2; i++) {
    guard.hide(scene);
    guard.restore();
    assert.equal(renderer.renderBufferDirect, wrapped,
      'a released payload pending on this renderer keeps the guard wrapped');
  }

  dropPackageDetachManifest('guard-disarm-test', manifest);
  guard.hide(scene);
  guard.restore();
  guard.hide(scene);
  guard.restore();
  assert.equal(renderer.renderBufferDirect, inner, 'the evicted manifest settles back to raw');
  geometry.dispose();
  await Promise.resolve();
});

test('removals and transient additions leave settled ships on the raw draw path', () => {
  const { renderer, compile, admissions } = rendererHarness();
  const raw = renderer.renderBufferDirect;
  const scene = new THREE.Scene();
  const guard = createUnreadyDrawableGuard(renderer, { disarmOnSettle: true });
  const ship = new THREE.Mesh(), debris = new THREE.Mesh();
  compile(ship.material);
  compile(debris.material);
  scene.add(ship, debris);
  guard.hide(scene); guard.restore();
  let walks = 0;
  const scan = scene.traverseVisible;
  scene.traverseVisible = function (visit) { walks++; scan.call(this, visit); };
  scene.remove(debris);
  const transient = new THREE.Mesh();
  scene.add(transient); scene.remove(transient);
  guard.hide(scene);
  assert.equal(renderer.renderBufferDirect, raw);
  assert.equal(walks, 0);
  assert.equal(admissions.length, 0);
  guard.restore();

  const cold = new THREE.Mesh();
  scene.attach(cold);
  guard.hide(scene);
  assert.equal(cold.layers.mask, 0);
  assert.equal(admissions.length, 1);
  assert.equal(admissions[0], cold);
  assert.equal(walks, 0, 'only the attached branch was scanned');
  guard.restore();
});

test('a stale compile cannot suppress or release the same fitted material on a restored device', async () => {
  const { renderer, compile } = rendererHarness();
  const completions = [];
  renderer.userData.spacefaceQueuePipelineAdmission = () => new Promise(resolve => completions.push(resolve));
  const scene = new THREE.Scene(), ship = new THREE.Mesh();
  scene.add(ship);
  const guard = createUnreadyDrawableGuard(renderer, { disarmOnSettle: true });
  guard.hide(scene); guard.restore();
  assert.equal(completions.length, 1);
  rebindUnreadyDrawableGuardContext(renderer);
  guard.hide(scene);
  assert.equal(ship.layers.mask, 0);
  guard.restore();
  assert.equal(completions.length, 2, 'new device starts its own admission without a new scene or mount');
  completions[0]();
  await Promise.resolve();
  assert.equal(renderer.__sfPipelineAdmissions.has(ship.material), true);
  compile(ship.material);
  completions[1]();
  await Promise.resolve();
  guard.hide(scene);
  assert.equal(renderer.__sfPipelineAdmissions.has(ship.material), false);
  assert.equal(renderer.renderBufferDirect(null, scene, ship.geometry, ship.material, ship, null), 'drawn');
  guard.restore();
});

test('without disarmOnSettle the guard keeps the wrapped draw path when settled', async () => {
  const { renderer } = rendererHarness();
  const guard = createUnreadyDrawableGuard(renderer);
  const wrapped = renderer.renderBufferDirect;
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh());

  for (let i = 0; i < 3; i++) {
    guard.hide(scene);
    guard.restore();
    assert.equal(renderer.renderBufferDirect, wrapped, 'the draw path stays wrapped');
  }
  await Promise.resolve();
});

test('the inline program recovery path stays silent while its GL context is lost', () => {
  const { renderer, draws, admissions } = rendererHarness();
  let lost = true;
  const gl = { isContextLost: () => lost };
  renderer.getContext = () => gl;
  const guard = createUnreadyDrawableGuard(renderer);
  const scene = { traverse() {} };
  const material = { userData: {} };
  const mesh = { isMesh: true };
  guard.hide(scene);
  try {
    assert.equal(renderer.renderBufferDirect(null, scene, null, material, mesh, null), undefined);
    assert.deepEqual(draws, []);
    assert.deepEqual(admissions, []);
    lost = false;
    rebindUnreadyDrawableGuardContext(renderer);
    assert.equal(renderer.renderBufferDirect(null, scene, null, material, mesh, null), 'drawn');
    assert.deepEqual(draws, [mesh]);
    assert.deepEqual(admissions, [mesh]);
    assert.equal(renderer.__sfCompileRefusalCount, 1);
  } finally {
    guard.restore();
  }
});

test('an authored material swap draws the new material and records the exact admission miss', () => {
  const { renderer, admissions, compile } = rendererHarness();
  const scene = { traverse() {} };
  const first = { userData: {} };
  const later = { userData: {} };
  const geometry = {};
  const mesh = { isMesh: true, parent: { userData: { authoredAssetState: 'authored' } } };
  const submitted = [];
  renderer.renderBufferDirect = (_camera, _scene, _geometry, material) => {
    submitted.push(material);
    return 'drawn';
  };
  compile(first);
  const guard = createUnreadyDrawableGuard(renderer);
  guard.hide(scene);
  try {
    assert.equal(renderer.renderBufferDirect(null, scene, geometry, first, mesh, null), 'drawn');
    assert.equal(renderer.renderBufferDirect(null, scene, geometry, later, mesh, null), 'drawn');
    assert.deepEqual(submitted, [first, later]);
    assert.deepEqual(admissions, [mesh]);
    assert.equal(renderer.__sfCompileRefusalCount, 1);
  } finally {
    guard.restore();
  }
});

test('the scene scan and pending admission keep an already-drawn mesh on its proven material', () => {
  const { renderer, admissions, compile } = rendererHarness();
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const geometry = new THREE.BoxGeometry();
  const oldMaterial = new THREE.MeshBasicMaterial();
  const newMaterial = new THREE.MeshBasicMaterial();
  const mesh = new THREE.Mesh(geometry, oldMaterial);
  const child = new THREE.Mesh(geometry, oldMaterial);
  mesh.add(child);
  mesh.hasLightsOrLod = () => false;
  scene.add(mesh);
  compile(oldMaterial, { program: {}, isReady: () => true });
  const pending = new Set();
  renderer.userData.spacefacePendingPipelineSubjects = pending;
  renderer.userData.spacefaceQueuePipelineAdmission = (subject) => {
    admissions.push(subject);
    pending.add(subject);
    return Promise.resolve();
  };
  const submitted = new Map();
  renderer.renderBufferDirect = (_camera, _scene, _geometry, material, object) => {
    submitted.set(object, material);
    return 'drawn';
  };
  const guard = createUnreadyDrawableGuard(renderer);
  function drawPass(target) {
    submitted.clear();
    guard.hide(scene, target);
    try {
      scene.traverseVisible((object) => {
        if (object.isMesh && object.layers.test(camera.layers)) {
          renderer.renderBufferDirect(camera, scene, object.geometry, object.material, object, null);
        }
      });
    } finally { guard.restore(); }
  }

  try {
    drawPass(null);
    assert.equal(submitted.get(mesh), oldMaterial);
    mesh.material = newMaterial;
    const colorTarget = new THREE.WebGLRenderTarget(1, 1);
    try {
      // A target change forces the scene scan to see the cold live material swap.
      drawPass(colorTarget);
      assert.equal(submitted.get(mesh), oldMaterial, 'the scene scan leaves the color handback reachable');
      assert.equal(submitted.get(child), oldMaterial);
      assert.deepEqual(admissions, [mesh]);

      drawPass(colorTarget);
      assert.equal(submitted.get(mesh), oldMaterial, 'the pending subject keeps drawing its proven material');
      assert.equal(submitted.get(child), oldMaterial, 'pending admission keeps the already-drawn child visible');
      assert.deepEqual(admissions, [mesh], 'only one admission is in flight for the swap');
      assert.equal(renderer.__sfCompileFallbacks, 2);
      assert.equal(renderer.__sfCompileRefusalCount | 0, 0);

      compile(newMaterial, { program: {}, isReady: () => true });
      pending.clear();
      drawPass(colorTarget);
      assert.equal(submitted.get(mesh), newMaterial, 'the replacement takes over when linked');
      assert.equal(submitted.get(child), oldMaterial);
    } finally { colorTarget.dispose(); }
  } finally {
    geometry.dispose();
    oldMaterial.dispose();
    newMaterial.dispose();
  }
});

test('residency draws a shown hull and reports a real refusal for its unready child', () => {
  const { renderer, compile, draws } = rendererHarness();
  const manager = createResidencyManager({ requestRoots: () => {} });
  renderer.__sfResidencyManager = manager;
  const guard = createUnreadyDrawableGuard(renderer);
  const scene = { traverse() {} };
  const material = canonStampedMaterial();
  compile(material);
  const largeGeometry = () => ({
    userData: {},
    attributes: { position: { array: new Float32Array(RESIDENCY_INLINE_UPLOAD_BYTES * 8 / 4) } },
  });
  const hull = {
    isMesh: true, material, geometry: largeGeometry(), userData: {}, parent: null, visible: true,
    __sfPresentedOnce: true,
  };
  const child = { isMesh: true, material, geometry: largeGeometry(), userData: {}, parent: hull, visible: true };
  guard.hide(scene);
  try {
    assert.equal(renderer.renderBufferDirect(null, scene, hull.geometry, material, hull, null), 'drawn');
    assert.equal(renderer.renderBufferDirect(null, scene, child.geometry, material, child, null), undefined);
    assert.deepEqual(draws, [hull]);
    assert.equal(hull.visible, true, 'holding a late child preserves its previously shown hull');
    assert.equal(child.visible, false);
    const snap = manager.snapshot();
    assert.equal(snap.presentedUnreadyAdmits, 1, 'the visible hull uploaded inline once');
    assert.equal(snap.heldDraws, 1, 'only the child entered a hold');
    assert.equal(snap.refusedDraws, 1);
    assert.equal(snap.refusedByReason.geometry, 1, 'the draw point records the geometry refusal');
    assert.deepEqual(snap.presentedRefusalEpisodes.map(({ held, addedAfterPresentation }) =>
      [held, addedAfterPresentation]), [[false, false], [true, true]]);
  } finally {
    guard.restore();
    manager.dispose();
  }
});

test('a shown pool records one inline capacity growth and still blocks detached geometry', () => {
  const { renderer, draws, compile } = rendererHarness();
  const material = canonStampedMaterial();
  compile(material, { program: {}, isReady: () => true });
  const geometry = new THREE.BoxGeometry();
  stampGeometryGpuResident(geometry);
  const mesh = new THREE.InstancedMesh(geometry, material, 4);
  mesh.count = 1;
  mesh.__sfPresentedOnce = true;
  stampInstanceResidency(mesh);
  const batches = [];
  const manager = createResidencyManager({
    requestRoots: (roots) => {
      batches.push(roots.slice());
      for (const root of roots) stampInstanceResidency(root);
    },
  });
  renderer.__sfResidencyManager = manager;
  const guard = createUnreadyDrawableGuard(renderer);
  const scene = { traverse() {} };
  const contentHash = 'guard-capacity-detach-test';
  let manifest = null;
  guard.hide(scene);
  try {
    assert.equal(renderer.renderBufferDirect(null, scene, geometry, material, mesh, null), 'drawn');
    // The pool activates by replacing its instance buffer (capacity growth, not count churn).
    mesh.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(16 * 16), 16);
    mesh.count = 3;
    assert.equal(renderer.renderBufferDirect(null, scene, geometry, material, mesh, null), 'drawn',
      'a visible pool keeps drawing while its replacement buffer uploads');
    assert.equal(renderer.renderBufferDirect(null, scene, geometry, material, mesh, null), 'drawn');
    const snap = manager.snapshot();
    assert.equal(snap.instancedCapacityDefects, 1, 'only the first draw pays the capacity miss');
    assert.equal(snap.instancedGrowthHolds, 0);
    assert.equal(snap.refusedDraws, 0);
    assert.equal(manager.drainUploads(), 0);
    assert.deepEqual(batches, []);

    manifest = createPackageDetachManifest({ contentHash, resources: [geometry] },
      { redecode: async () => ({}), collectResources: () => [geometry] });
    assert.ok(manifest);
    assert.equal(detachPackageGeometry(geometry), true);
    mesh.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(32 * 16), 16);
    assert.equal(renderer.renderBufferDirect(null, scene, geometry, material, mesh, null), undefined,
      'an inline capacity admit cannot submit released attributes without a native copy');
    assert.equal(manager.snapshot().refusedByReason.detach, 1);
    assert.equal(draws.length, 3, 'only draws with usable payloads reached the inner renderer');
  } finally {
    guard.restore();
    manager.dispose();
    if (manifest) dropPackageDetachManifest(contentHash, manifest);
    mesh.dispose();
    geometry.dispose();
  }
});

test('a guarded binding skips slot enumeration and hands a cold refit back only after upload', () => {
  const { renderer } = rendererHarness();
  const records = new Map();
  const submitted = [];
  const requested = [];
  renderer.properties = { get: key => records.get(key) };
  const maps = [];
  renderer.renderBufferDirect = (_camera, _scene, _geometry, material) => {
    maps.push(material.map);
    submitted.push(material);
  };
  renderer.__sfResidencyManager = { admitGeometry: () => true, noteDrawn() {},
    noteTextureFault(_object, material) { requested.push(material); } };
  const previous = new THREE.MeshBasicMaterial();
  const map = new THREE.Texture({ width: 1, height: 1 });
  map.needsUpdate = true;
  const next = new THREE.MeshBasicMaterial({ map });
  for (const material of [previous, next]) records.set(material, {
    currentProgram: { program: {}, isReady: () => true }, __version: material.version,
  });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), previous);
  mesh.userData.sfLeanProof = false;
  stampGeometryGpuResident(mesh.geometry);
  const scene = new THREE.Scene();
  let reads = 0;
  Object.defineProperty(previous, 'bumpMap', { get() { reads++; return null; } });
  createUnreadyDrawableGuard(renderer);
  renderer.__sfPresentedPass = true;
  const draw = () => renderer.renderBufferDirect(null, scene, mesh.geometry, mesh.material, mesh, null);
  draw();
  const first = reads;
  assert.ok(first > 0);
  for (let i = 0; i < 5; i++) draw();
  assert.equal(reads, first);
  assert.equal(renderer.__sfBindingScans, 1);
  mesh.material = next;
  draw();
  assert.equal(submitted.at(-1), previous);
  assert.deepEqual(requested, [next]);
  records.set(map, { __version: map.version, __webglTexture: {} });
  draw();
  assert.equal(submitted.at(-1), next);
  const scans = renderer.__sfBindingScans;
  draw();
  assert.equal(renderer.__sfBindingScans, scans);
  map.needsUpdate = true;
  draw();
  assert.equal(renderer.__sfBindingScans, scans + 1);
  assert.equal(requested.length, 2);
  assert.equal(mesh.__sfPresentedMaterial, next);
  records.get(map).__version = map.version;
  draw();
  const refit = new THREE.Texture({ width: 1, height: 1 });
  refit.needsUpdate = true;
  next.map = refit;
  const count = maps.length;
  draw();
  assert.equal(maps.length, count + 1);
  assert.equal(maps.at(-1), map, 'same-material refit draws the last uploaded map');
  assert.equal(next.map, refit, 'pending refit remains attached');
  records.set(refit, { __version: refit.version, __webglTexture: {} });
  draw();
  assert.equal(maps.at(-1), refit);

  const shader = new THREE.ShaderMaterial({ uniforms: { uMap: { value: null } } });
  records.set(shader, { currentProgram: { program: {}, isReady: () => true }, __version: shader.version });
  mesh.material = shader;
  draw();
  const beforeUniform = renderer.__sfBindingScans;
  draw();
  assert.equal(renderer.__sfBindingScans, beforeUniform);
  shader.uniforms.uMap.value = new THREE.Texture();
  draw();
  assert.equal(renderer.__sfBindingScans, beforeUniform + 1);
  assert.equal(requested.at(-1), shader);
});
