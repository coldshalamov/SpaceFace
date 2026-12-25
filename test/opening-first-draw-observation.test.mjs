import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
  beginOpeningFirstDrawObservation,
  captureOpeningAdmissionIdentity,
  captureOpeningAdmissionIdentitySteps,
} from '../src/render/residencyManager.js';
import {
  OPENING_SUBMISSION_PLAN_SCHEMA,
  captureOpeningResourceIdentitySets,
  createOpeningSubmissionReceipt,
  validateOpeningSubmissionReceipt,
} from '../src/render/openingSubmissionPlan.js';
import { render } from '../src/render/renderer.js';
import { createUnreadyDrawableGuard } from '../src/render/pipelineReadiness.js';
import { createResidencyManager, RESIDENCY_INLINE_UPLOAD_BYTES } from '../src/render/residencyManager.js';
import { ensureLoadSession, getLoadSession } from '../src/core/loadSession.js';
// Source-slice tests evaluate renderer code with `new Function`; the slice reads this global.
globalThis.getLoadSession = getLoadSession;

function fixture() {
  const scene = new THREE.Scene();
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  leaf.name = 'opening-hull';
  scene.add(leaf);
  const bindings = new WeakMap([[leaf.material, {
    programs: new Map([['opening', {}]]), currentProgram: { cacheKey: 'opening' },
  }]]);
  const renderer = {
    info: { programs: [{ cacheKey: 'opening' }, { cacheKey: 'retiring-cache' }],
      memory: { geometries: 4, textures: 5 }, render: { calls: 0 } },
    properties: { get: (material) => bindings.get(material) || {} },
    renderBufferDirect(_camera, _scene, _geometry, _material, object) {
      if (object.userData.guardSkipped) return undefined;
      object.userData.duringDraw?.();
      this.info.render.calls++;
      return undefined;
    },
  };
  const plan = {
    schema: OPENING_SUBMISSION_PLAN_SCHEMA, complete: true, scene,
    route: {}, compileSubjects: [leaf], textureRefs: [],
    firstPlayablePipelineSet: { complete: true },
    resourceIdentitySets: captureOpeningResourceIdentitySets([leaf]),
  };
  const receipt = createOpeningSubmissionReceipt(renderer, plan);
  const preSubmitValidation = validateOpeningSubmissionReceipt(receipt, renderer);
  assert.equal(preSubmitValidation.ok, true);
  const draw = (object = leaf) => renderer.renderBufferDirect(null, scene, object.geometry, object.material, object, null);
  const state = { mode: 'flight', render: {} };
  const owner = Object.assign(Object.create(render), { renderer, scene, state });
  // The renderer and its state share one LoadSession; the opening plan and receipt live on it.
  const session = ensureLoadSession(owner, state);
  session.picture.plan = plan;
  session.picture.receipt = receipt;
  session.picture.diagnosticsDeferred = true;
  return { renderer, scene, leaf, bindings, plan, receipt, preSubmitValidation, draw, owner };
}

function beginObservation(f, receipt = f.receipt, preSubmitValidation = f.preSubmitValidation) {
  const observer = beginOpeningFirstDrawObservation(f.renderer, { plan: f.plan, receipt, preSubmitValidation });
  getLoadSession(f.owner.state).picture.firstDrawIdentity = observer.geometryCensus;
  return observer;
}

function finishDiagnostics(f, observation, betweenSlices = () => {}) {
  const iterator = f.owner._finishOpeningFirstDrawDiagnosticsSteps(
    getLoadSession(f.owner.state).picture.firstDrawIdentity, f.plan, observation,
  );
  let step = iterator.next();
  betweenSlices();
  while (!step.done) step = iterator.next();
  return getLoadSession(f.owner.state).picture.validation;
}

test('refused opening submissions leave the first-draw scene census untouched', () => {
  const f = fixture();
  let censusVisits = 0;
  getLoadSession(f.owner).picture.diagnosticsDeferred = false;
  Object.assign(f.owner, {
    scene: {
      get children() { censusVisits++; return []; },
      traverse() { censusVisits++; },
    },
    _dynamicBuffers: { arm: () => null },
    _selectPostRoute: () => null,
    _renderPostRoute: () => assert.fail('pending admission must hold the draw'),
  });
  // LOAD-16: the refusal reads the pending-admissions gauge, not the deleted count helper.
  f.owner.state.render.pendingPipelineAdmissions = () => 1;

  for (let attempt = 1; attempt <= 3; attempt++) {
    assert.equal(f.owner.drawPreparedFrame(), false);
    assert.equal(getLoadSession(f.owner.state).picture.preSubmitValidation.refusedFrames, attempt);
  }
  assert.equal(censusVisits, 0);
  assert.equal(getLoadSession(f.owner.state).picture.firstDrawIdentity ?? undefined, undefined);
});

test('a persistently missing opening program gets a bounded repair behind the veil, then a real colour draw', t => {
  const f = fixture();
  const { picture } = getLoadSession(f.owner);
  picture.diagnosticsDeferred = false;
  f.bindings.delete(f.leaf.material);
  f.renderer.info.programs.length = 0;
  let now = 100, requested = 0;
  t.mock.method(performance, 'now', () => now);
  f.owner.state.render.compileObjectPipelines = () => { requested++; };
  Object.assign(f.owner, {
    cam: { obj: new THREE.PerspectiveCamera() },
    _dynamicBuffers: { arm: () => null },
    _renderPostRoute: () => { f.draw(); return true; },
    _rendererLifecycle: { setTimeout() {}, guard: fn => fn },
  });
  assert.equal(f.owner.drawPreparedFrame(), false);
  assert.ok(requested > 0, 'the first refusal actually requested the unbound subject');
  assert.equal(f.renderer.info.render.calls, 0);
  // LOAD-16: no clock releases this gate. Elapsed time alone (the old 15 s/2 s failsafe
  // resident draw) never submits the picture; only the completed repair does.
  now += 2000;
  assert.equal(f.owner.drawPreparedFrame(), false, 'time passing does not promote a missing program to ready');
  assert.equal(f.owner.state.render.worldSubmittedFrames ?? 0, 0);
  f.bindings.set(f.leaf.material, {
    programs: new Map([['opening', {}]]), currentProgram: { cacheKey: 'opening' },
  });
  f.renderer.info.programs.push({ cacheKey: 'opening' });
  assert.equal(f.owner.drawPreparedFrame(), true, 'the repaired binding draws for real');
  assert.equal(f.owner.state.render.worldSubmittedFrames, 1);
  assert.equal(picture.preSubmitValidation.ok, true, 'the completed repair certifies the draw');
});

// LOAD-16 blocker 1: a carried same-sector Again keeps the previous picture's first-draw
// stamps, so the diagnostics arm (openingFirstDraw) never fires again. The draw must still
// submit through the requirement gate and note its matching frame, verdicting ready.
test('a carried Again picture submits its matching frame to the requirement without re-arming diagnostics', () => {
  const f = fixture();
  const { picture } = getLoadSession(f.owner);
  picture.diagnosticsDeferred = false;
  picture.firstDrawSubmittedAt = 123;
  picture.firstVisibleGpuCounts = { delta: { geometries: 0, programs: 0 }, lateAdmissions: null };
  const requirement = getLoadSession(f.owner).beginRequirement({
    generation: null, arrival: null, contextEpoch: null, units: [{ id: 'leaf:carried' }],
  });
  assert.equal(requirement.completeUnit('leaf:carried', { contextEpoch: null }), true);
  // B6: attachment/GPU readiness requires an explicit receipt for this key
  // (here the all-null key, named explicitly).
  assert.equal(requirement.markAttached({ contextEpoch: null }), true);
  assert.equal(requirement.noteGpuReceipt({ contextEpoch: null }), true);
  assert.equal(requirement.verdict().kind, 'pending', 'prepared alone is not shown yet');
  Object.assign(f.owner, {
    cam: { obj: new THREE.PerspectiveCamera() },
    _dynamicBuffers: { arm: () => null },
    _renderPostRoute: () => { f.draw(); return true; },
    _rendererLifecycle: { setTimeout() {}, guard: fn => fn },
  });
  assert.equal(f.owner.drawPreparedFrame(), true, 'the carried resident picture draws');
  assert.equal(f.owner.state.render.worldSubmittedFrames, 1);
  assert.equal(requirement.verdict().kind, 'ready',
    'the matching submitted frame completes the reveal verdict for the carried picture');
  assert.equal(picture.firstDrawSubmittedAt, 123, 'the carried diagnostics stamp is not restamped');
});

// I4: a stale CONCRETE key must not ready on the carried draw — the frame the
// live route submits names the live (null) key, and the requirement refuses it.
// 3de964c655 ([FND:LOAD-18]): the draw gate now requires preparedForRun(live key),
// so a key mismatch refuses the draw fail-closed instead of submitting it.
test('a carried Again draw naming a stale concrete key does not verdict ready', () => {
  const f = fixture();
  const { picture } = getLoadSession(f.owner);
  picture.diagnosticsDeferred = false;
  picture.firstDrawSubmittedAt = 123;
  picture.firstVisibleGpuCounts = { delta: { geometries: 0, programs: 0 }, lateAdmissions: null };
  const requirement = getLoadSession(f.owner).beginRequirement({
    generation: 9, arrival: 'helios', contextEpoch: 3, units: [{ id: 'leaf:carried' }],
  });
  assert.equal(requirement.completeUnit('leaf:carried', { contextEpoch: 3 }), true);
  assert.equal(requirement.markAttached({ contextEpoch: 3 }), true);
  assert.equal(requirement.noteGpuReceipt({ contextEpoch: 3 }), true);
  assert.equal(requirement.snapshot().prepared, true);
  Object.assign(f.owner, {
    cam: { obj: new THREE.PerspectiveCamera() },
    _dynamicBuffers: { arm: () => null },
    _renderPostRoute: () => { f.draw(); return true; },
    _rendererLifecycle: { setTimeout() {}, guard: fn => fn },
  });
  assert.equal(f.owner.drawPreparedFrame(), false, 'a stale-key requirement refuses the carried draw fail-closed');
  assert.equal(f.owner.state.render.worldSubmittedFrames ?? 0, 0);
  assert.equal(requirement.verdict().kind, 'pending',
    'a frame submitted under a different key never satisfies this requirement');
});

// I4: the context-recovery submission branch notes the requirement frame
// identically to the ordinary branch, so the recovered picture completes the
// reveal verdict on this submission (no second frame owed).
test('a context-recovery submission notes its frame to the requirement', () => {
  const f = fixture();
  const { picture } = getLoadSession(f.owner);
  picture.diagnosticsDeferred = false;
  picture.firstDrawSubmittedAt = 123;
  picture.firstVisibleGpuCounts = { delta: { geometries: 0, programs: 0 }, lateAdmissions: null };
  const requirement = getLoadSession(f.owner).beginRequirement({
    generation: null, arrival: null, contextEpoch: null, units: [{ id: 'leaf:carried' }],
  });
  assert.equal(requirement.completeUnit('leaf:carried', { contextEpoch: null }), true);
  assert.equal(requirement.markAttached({ contextEpoch: null }), true);
  assert.equal(requirement.noteGpuReceipt({ contextEpoch: null }), true);
  const recovery = {
    awaitingWorldSubmit: 1, generation: 1, losses: 0, pending: false, simPaused: true,
  };
  f.owner.state.render.contextRecovery = recovery;
  Object.assign(f.owner, {
    cam: { obj: new THREE.PerspectiveCamera() },
    bus: { emit() {} },
    _dynamicBuffers: { arm: () => null },
    _contextRecovery: recovery,
    _renderPostRoute: () => { f.draw(); return true; },
    _rendererLifecycle: { setTimeout() {}, guard: fn => fn },
  });
  assert.equal(f.owner.drawPreparedFrame(), true, 'the recovered picture draws');
  assert.equal(f.owner.state.render.worldSubmittedFrames, 1);
  assert.equal(requirement.verdict().kind, 'ready',
    'the recovery submission itself satisfies the requirement');
});

test('an accepted world draw schedules the opening release directly on one browser task', () => {
  const f = fixture();
  const tasks = [];
  Object.assign(f.owner, {
    cam: { obj: new THREE.PerspectiveCamera() },
    _dynamicBuffers: { arm: () => null },
    _selectPostRoute: () => null,
    _renderPostRoute: () => { f.draw(); return true; },
    _rendererLifecycle: { setTimeout: (callback) => tasks.push(callback) },
  });

  assert.equal(f.owner.drawPreparedFrame(), true);
  assert.equal(f.owner.state.render.worldSubmittedFrames, 1);
  assert.equal(tasks.length, 1);
  assert.equal(getLoadSession(f.owner).paint.firstPlayableFrameAt ?? undefined, undefined);
  const previousWorld = f.owner.state.world;
  f.owner.state.world = {};
  tasks.shift()();
  assert.equal(getLoadSession(f.owner).paint.firstPlayableFrameAt ?? undefined, undefined, 'a replaced world cannot use the old draw');

  f.owner.state.world = previousWorld;
  getLoadSession(f.owner).paint.scheduledAtMs = performance.now() - 3_000;
  assert.equal(f.owner.drawPreparedFrame(), true);
  assert.equal(tasks.length, 1);
  tasks.shift()();
  assert.ok(Number.isFinite(getLoadSession(f.owner.state.render).paint.firstPlayableFrameAt));
});

test('geometry admitted behind the hold and geometry admitted on submission are distinct', () => {
  const f = fixture();
  const laterGeometry = new THREE.Mesh(new THREE.BoxGeometry(), f.leaf.material);
  laterGeometry.name = 'uploads-on-submit';
  f.scene.add(laterGeometry);
  const preSubmitValidation = validateOpeningSubmissionReceipt(f.receipt, f.renderer);
  f.leaf.geometry.addEventListener('dispose', () => {});
  f.renderer.info.memory.geometries++;
  const observer = beginObservation(f, f.receipt, preSubmitValidation);
  f.draw();
  laterGeometry.userData.duringDraw = () => {
    laterGeometry.geometry.addEventListener('dispose', () => {});
    f.renderer.info.memory.geometries++;
  };
  f.draw(laterGeometry);
  const validation = finishDiagnostics(f, observer.finish());

  assert.equal(observer.geometryCensus.objects.get(f.leaf).geometryDisposeListeners, 1);
  assert.equal(observer.geometryCensus.objects.get(laterGeometry).geometryDisposeListeners, 0);
  assert.equal(validation.reason, 'first-visible-geometry-delta');
  const firstDraw = getLoadSession(f.owner.state).picture.firstVisibleGpuCounts;
  assert.deepEqual(firstDraw.delta, { programs: 0, geometries: 1 });
  assert.deepEqual(firstDraw.lateAdmissions.lateAdmissions.map(row => row.object), ['uploads-on-submit']);
});

test('later contact VFX, cache retirement and geometry mutation cannot rewrite first-submit evidence', () => {
  const f = fixture();
  const original = f.renderer.renderBufferDirect;
  const observer = beginObservation(f);
  f.draw();
  const observation = observer.finish();
  assert.strictEqual(f.renderer.renderBufferDirect, original);
  const validation = finishDiagnostics(f, observation, () => {
    const later = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    later.name = 'SF_CombatContactMatter';
    f.scene.add(later);
    f.leaf.geometry = new THREE.SphereGeometry();
    f.renderer.info.programs.pop();
    f.renderer.info.memory.geometries--;
    f.renderer.info.memory.textures = 0;
  });
  assert.equal(validation.ok, true);
  assert.deepEqual(validation.firstVisibleGpuCounts, undefined);
  assert.deepEqual(getLoadSession(f.owner.state).picture.firstVisibleGpuCounts.delta, { programs: 0, geometries: 0 });
  assert.deepEqual(getLoadSession(f.owner.state).picture.firstVisibleGpuCounts.lateAdmissions.lateAdmissions, []);
  assert.strictEqual(observer.finish(), observation, 'finalization cannot sample a later frame again');
});

test('resource retirement inside first submit is not classified as an admission', () => {
  const f = fixture();
  const observer = beginObservation(f);
  f.leaf.userData.duringDraw = () => {
    f.renderer.info.programs.pop();
    f.renderer.info.memory.geometries--;
    f.renderer.info.memory.textures = 0;
  };
  f.draw();
  const observation = observer.finish();
  assert.equal(finishDiagnostics(f, observation).ok, true);
  assert.equal(getLoadSession(f.owner.state).picture.firstVisibleGpuCounts.geometryOnlyBrick, false);
  assert.deepEqual(getLoadSession(f.owner.state).picture.firstVisibleGpuCounts.delta, { programs: -1, geometries: -1 });
});

for (const sameObject of [false, true]) {
  test(`${sameObject ? 'same-object replacement' : 'unknown geometry'} submitted during first draw fails with zero net allocation growth`, () => {
    const f = fixture();
    const observer = beginObservation(f);
    const subject = sameObject ? f.leaf
      : new THREE.Mesh(new THREE.BoxGeometry(), f.leaf.material);
    if (sameObject) subject.geometry = new THREE.SphereGeometry();
    else f.scene.add(subject);
    const unknownId = `uuid:${subject.geometry.uuid}`;
    f.draw(subject);
    const observation = observer.finish();
    const validation = finishDiagnostics(f, observation);
    assert.equal(validation.ok, false);
    assert.ok(validation.uncapturedGeometryBufferIds.includes(unknownId));
    assert.equal(getLoadSession(f.owner.state).picture.firstVisibleGpuCounts.delta.geometries, 0);
    assert.ok(getLoadSession(f.owner.state).picture.firstVisibleGpuCounts.lateAdmissions.lateAdmissions
      .some((row) => row.geometryAdmitted));
  });
}

test('a new program linked inside the observed draw remains an actual first-draw failure', () => {
  const f = fixture();
  const observer = beginObservation(f);
  f.leaf.userData.duringDraw = () => {
    f.renderer.info.programs.push({ cacheKey: 'unprepared-first-draw' });
    f.bindings.get(f.leaf.material).programs.set('unprepared-first-draw', {});
  };
  f.draw();
  const observation = observer.finish();
  const validation = finishDiagnostics(f, observation);
  assert.equal(validation.ok, false);
  assert.deepEqual(validation.uncapturedProgramKeys, ['unprepared-first-draw']);
});

test('guard-skipped attempts are excluded and the prior wrapper is restored after an exception', () => {
  const f = fixture();
  const original = f.renderer.renderBufferDirect;
  const observer = beginObservation(f);
  const skipped = new THREE.Mesh(new THREE.BoxGeometry(), f.leaf.material);
  skipped.userData.guardSkipped = true;
  f.scene.add(skipped);
  f.draw(skipped);
  const observation = observer.finish();
  assert.equal(observation.draws.length, 0, 'undefined return alone must never count as a submitted draw');
  assert.equal(validateOpeningSubmissionReceipt(f.receipt, f.renderer, observer.geometryCensus, observation).ok, true);
  assert.strictEqual(f.renderer.renderBufferDirect, original);

  const throwing = function () { throw new Error('existing draw wrapper failed'); };
  f.renderer.renderBufferDirect = throwing;
  const failed = beginObservation(f);
  assert.throws(() => f.draw(), /existing draw wrapper failed/);
  assert.strictEqual(f.renderer.renderBufferDirect, throwing);
  failed.cancel();
});

test('observing the first submit keeps the settled bloom residency guard in the draw path', () => {
  const f = fixture();
  const raw = f.renderer.renderBufferDirect;
  f.bindings.get(f.leaf.material).currentProgram.program = {};
  const coldGeometry = new THREE.BufferGeometry().setAttribute('position',
    new THREE.BufferAttribute(new Float32Array(RESIDENCY_INLINE_UPLOAD_BYTES * 3 / 4), 3));
  const cold = new THREE.Mesh(coldGeometry, f.leaf.material);
  f.scene.add(cold);
  const residency = createResidencyManager({ requestRoots() {} });
  f.renderer.__sfResidencyManager = residency;
  const guard = createUnreadyDrawableGuard(f.renderer, { disarmOnSettle: true });
  for (let pass = 0; pass < 2; pass++) { guard.hide(f.scene); guard.restore(); }
  assert.equal(f.renderer.renderBufferDirect, raw, 'the menu settled on the raw Three draw');

  const observer = beginObservation(f);
  try {
    guard.hide(f.scene);
    try {
      f.draw(cold);
      f.draw();
    } finally {
      guard.restore();
    }
    assert.equal(residency.snapshot().refusedByReason.geometry, 1);
    assert.equal(f.renderer.info.render.calls, 1);
    assert.deepEqual(observer.finish().draws.map((row) => row.object), [f.leaf],
      'only a drawable with admitted geometry reaches Three and the submission receipt');
    assert.equal(f.renderer.renderBufferDirect, raw);
  } finally {
    observer.cancel();
    residency.dispose();
    coldGeometry.dispose();
    f.leaf.geometry.dispose();
    f.leaf.material.dispose();
  }
});

test('a recook between deferred slices still prevents the old plan from publishing a verdict', () => {
  const f = fixture();
  const observer = beginObservation(f); f.draw();
  const observation = observer.finish();
  const validation = finishDiagnostics(f, observation, () => {
    getLoadSession(f.owner.state).picture.plan = { ...f.plan };
  });
  assert.ok(validation == null, 'a replaced plan publishes no verdict (picture.validation stays unset)');
  assert.equal(getLoadSession(f.owner.state).picture.firstVisibleGpuCounts ?? undefined, undefined);
  assert.equal(getLoadSession(f.owner).picture.diagnosticsDeferred, false);
});

test('both existing census drivers freeze resource IDs when they visit an object', () => {
  for (const stepped of [false, true]) {
    const f = fixture();
    let census;
    if (stepped) {
      const iterator = captureOpeningAdmissionIdentitySteps(f.renderer, f.scene, f.plan);
      let step = iterator.next();
      while (!step.done) step = iterator.next();
      census = step.value;
    } else census = captureOpeningAdmissionIdentity(f.renderer, f.scene, f.plan);
    const original = `uuid:${f.leaf.geometry.uuid}`;
    f.leaf.geometry = new THREE.SphereGeometry();
    assert.deepEqual(census.resourceIdentitySets.geometryBufferIds, [original]);
    const validation = validateOpeningSubmissionReceipt(f.receipt, f.renderer, census);
    assert.equal(validation.ok, false, 'a retained Object3D cannot absorb its later unknown geometry into allowed IDs');
  }
});

function cameraSnapshot(lookAt) {
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1000);
  camera.position.set(0, 0, 0);
  camera.lookAt(lookAt);
  camera.updateMatrixWorld(true);
  const projection = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  return { frustum: new THREE.Frustum().setFromProjectionMatrix(projection), layers: camera.layers };
}

test('a resident leaf the live camera turned toward during the opening hold is captured, not a first-draw admission', () => {
  const f = fixture();
  // The plan froze its camera looking down -Z at cook time; the opening hold kept the picture
  // refused while the live camera turned to +X, where a resident beacon was already mounted.
  f.leaf.position.set(0, 0, -10);
  f.leaf.updateMatrixWorld(true);
  const beacon = new THREE.Mesh(new THREE.BoxGeometry(), f.leaf.material);
  beacon.name = 'beacon_PackagedBody';
  beacon.position.set(10, 0, 0);
  f.scene.add(beacon);
  beacon.updateMatrixWorld(true);
  f.plan.camera = cameraSnapshot(new THREE.Vector3(0, 0, -1));
  const receipt = createOpeningSubmissionReceipt(f.renderer, f.plan);
  getLoadSession(f.owner.state).picture.receipt = receipt;
  const beaconId = `uuid:${beacon.geometry.uuid}`;
  const liveCamera = cameraSnapshot(new THREE.Vector3(1, 0, 0));
  const preSubmitValidation = validateOpeningSubmissionReceipt(receipt, f.renderer, null, null,
    { camera: liveCamera });
  assert.ok(preSubmitValidation.currentResources.geometryBufferIds.includes(beaconId),
    'the pre-submit census walks the leaves the submitting camera can see');
  const observer = beginObservation(f, receipt, preSubmitValidation);
  f.draw(beacon);
  const validation = finishDiagnostics(f, observer.finish());
  assert.deepEqual(validation.uncapturedGeometryBufferIds, []);
  assert.equal(validation.reason, null);
});
