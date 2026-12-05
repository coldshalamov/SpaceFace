import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { prepareAuthoredVisualPipelines, isInitialAuthoredCompositionEntity, isOpeningFlightGateEntity, resumeAuthoredUpgradeQueueForLoadingHulls } from '../src/render/partsLibrary.js';
import { openingLoadPolicy } from '../src/render/openingLoadPolicy.js';
import { applyFirstPlayablePaintRelease, releaseOpeningGraphPublication, enqueueMissingMeshBuildsSteps, preparePipelineSubjectResidency, isEntityAuthoredUpgradeRelevant, render as renderSystem } from '../src/render/renderer.js';
import { openingPreparedLeafKey, openingAdmissionSubjects } from '../src/render/runtime/openingAdmissionPlanning.js';
import { admitOpeningUnitsAcrossSlices, touchSubjectOnExactTarget } from '../src/render/openingGpuAdmission.js';
import { collectFirstFlightLayerDrawables } from '../src/render/latePipelineAdmission.js';
import { revealSubjectForCompile, revealSubjectWithAncestors } from '../src/render/compilePresentSlice.js';
import { createGasSystem } from '../src/render/combat/gas/gasVolumeField.js';
import { ExplosionRupture } from '../src/render/combat/explosionRupture.js';
import { SelectionSigil } from '../src/render/selectionSigil.js';
import {
  createOpeningLoadingAdmission, prepareMobileOpeningFirstPicture, waitForOpeningFirstPicture,
  waitForOpeningFirstPictureWithSingleOwnerRetry,
  holdOpeningPresentationUntilPaint, openingLoadingModeResetAction,
  openingFirstPictureIsReady, beginOpeningCookLedger, recordOpeningCookStep,
} from '../src/render/pipelineReadiness.js';
import { __setStartupBudgetScaleForTests } from '../src/render/startupPacing.js';

// Budget assertions below test the wiring, not this host's device class — pin the scale so
// a contended/small dev host cannot read a multiplied ceiling as a contract change.
__setStartupBudgetScaleForTests(1);

const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

function loadingOwnerFixture() {
  const player = { id: 1, type: 'ship', alive: true, isPlayer: true,
    pos: { x: 1205, z: -378 }, data: { defId: 'ship_kestrel' } };
  const spindle = { id: 373, type: 'payload', alive: true,
    pos: { x: -46, z: 278 }, data: { scenarioActorId: 'evidence_spindle_47a',
      assetRef: 'asset.slice.47a_spindle', packagedPropFile: 'pods/pod_47a_evidence_spindle.glb',
      packagedPropSlot: 'pod' } };
  const pelican = { id: 534, type: 'ship', alive: true,
    pos: { x: 1152, z: -411 }, data: { defId: 'ship_pelican' } };
  const hub = { id: 2, type: 'station', alive: true,
    pos: { x: 1705, z: -378 }, data: { stationId: 'station_helios', sectorId: 'sector_helios_prime' } };
  const distant = { ...spindle, id: 900, pos: { x: -10000, z: 0 } };
  const state = { mode: 'loading', playerId: 1, simTime: 131,
    entityList: [player, hub, spindle, pelican, distant],
    entities: new Map([[1, player], [2, hub], [373, spindle], [534, pelican], [900, distant]]),
    camera: { zoom: 144, liveZoom: 528, fov: 50, aspect: 1.88, tilt: 60 },
    world: { currentSectorId: 'sector_helios_prime', enterSerial: 1 },
    render: { admissionRunGeneration: 1, renderer: {} }, contextRestoreSeq: 0 };
  const built = [];
  const scene = new THREE.Scene();
  const owner = { state, _meshes: new Map(), _meshBuildQueuedIds: new Set(), _meshBuildQueue: [],
    _meshBuildQueueHead: 0, _sessionLiveSectorCookedId: 'sector_helios_prime',
    _frameMembrane: { toLocal(pos, out) { out.x = pos.x; out.z = pos.z; return out; } },
    *_drainMeshBuildQueueSteps() {
      const id = this._meshBuildQueue[this._meshBuildQueueHead++];
      this._meshBuildQueuedIds.delete(id);
      const entity = state.entities.get(id);
      const mesh = new THREE.Group(); mesh.userData.authoredAssetState = 'authored';
      entity.mesh = mesh; this._meshes.set(id, mesh); built.push(id);
    },
  };
  const source = readFileSync(process.env.ENTRY_SOURCE_RENDERER || new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const start = source.indexOf('state.render.beginOpeningLoadingAdmission = () => {');
  const nextOwner = source.indexOf('openingCohort = createOpeningAdmissionCohort();', start);
  const end = source.lastIndexOf('\n', nextOwner);
  assert.ok(start > 0 && end > start, 'the real opening admission owner exists');
  new Function('state', 'cam', 'THREE', 'openingSubmissionCamera', '_meshLocalXZ',
    'rendererGenerationIsActive', 'releaseOpeningGraphPublication', 'createOpeningLoadingAdmission',
    'enqueueMissingMeshBuildsSteps', 'observePipelineAdmission', 'yieldToBrowser',
    'entityVisualCullRadius', 'isInitialAuthoredCompositionEntity', 'isOpeningFlightGateEntity', 'resumeAuthoredUpgradeQueueForLoadingHulls', 'scene', source.slice(start, end))
    .call(owner, state, { obj: { updateMatrixWorld() {} } }, THREE,
      () => ({ frustum: { intersectsSphere: () => false } }), {}, () => true, () => {},
      createOpeningLoadingAdmission, enqueueMissingMeshBuildsSteps, promise => promise,
      () => Promise.resolve(), () => 1, isInitialAuthoredCompositionEntity, isOpeningFlightGateEntity, resumeAuthoredUpgradeQueueForLoadingHulls, scene);
  let loadingListener;
  const listenerStart = source.indexOf("onBus('mode:changed', ({ mode } = {}) => {");
  const listenerEnd = source.indexOf("onBus('jump:arrive'", listenerStart);
  const clearPaintStart = source.indexOf('function clearFirstPlayablePaintSchedule(owner) {');
  const clearPaintEnd = source.indexOf('\nexport function scheduleFirstPlayablePaintRelease(', clearPaintStart);
  assert.ok(clearPaintStart > 0 && clearPaintEnd > clearPaintStart);
  new Function('onBus', 'state', 'vf', 'serviceFaultEpoch', 'mintResidentReattachSweep',
    'openingLoadingModeResetAction', 'queueMicrotask',
    'resumeAuthoredUpgradeQueueForLoadingHulls', 'releaseOpeningGraphPublication',
    `${source.slice(clearPaintStart, clearPaintEnd)}\n${source.slice(listenerStart, listenerEnd)}`)
    .call(owner, (_event, listener) => { loadingListener = listener; }, state,
      { clearReadyPackagedBodies() {} }, () => 'fixture', () => {},
      openingLoadingModeResetAction, queueMicrotask, () => {}, releaseOpeningGraphPublication);
  return { state, owner, player, hub, spindle, pelican, distant, built, loadingListener };
}

test('loading cohort schedules valid runway actors outside the camera before the authored gate', async () => {
  const { state, owner, spindle, pelican, hub, distant, built } = loadingOwnerFixture();
  assert.equal(isInitialAuthoredCompositionEntity(spindle, state), true,
    'the reproduced payload lies in the legitimate startup runway');
  await state.render.beginOpeningLoadingAdmission();
  assert.equal(owner._openingLoadingAdmission.owns(spindle), true,
    'the off-table evidence spindle owns a real required admission');
  assert.equal(owner._openingLoadingAdmission.owns(pelican), true,
    'restored opening traffic receives its missing build too');
  assert.equal(owner._openingLoadingAdmission.owns(hub), true,
    'the flight-gated starting hub enters the same opening admission even off camera');
  assert.equal(isEntityAuthoredUpgradeRelevant(hub, state), true,
    'the same gate starts the hub authored upgrade during loading');
  assert.equal(owner._openingLoadingAdmission.owns(distant), false,
    'the startup runway does not widen to the whole scenario catalog');
  assert.deepEqual(new Set(built), new Set([1, 2, 373, 534]));
});

test('replayed loading acknowledgement cannot revoke a ready picture after live state returns to flight', async () => {
  const { state, owner, loadingListener } = loadingOwnerFixture();
  await state.render.beginOpeningLoadingAdmission();
  state.render.openingFirstPictureReady = true;
  state.render.openingFirstPictureOwner = {
    world: state.world, generation: state.render.admissionRunGeneration,
    serial: state.world.enterSerial, sector: state.world.currentSectorId,
    renderer: state.render.renderer, context: state.contextRestoreSeq,
  };

  loadingListener({ mode: 'loading' }); // simLaneMain is replaying the event-time mode
  state.mode = 'flight'; // the reply's live/end mode is restored after dispatch
  await flush();

  assert.equal(state.render.openingFirstPictureReady, true);
  assert.ok(state.render.openingFirstPictureOwner);
  assert.ok(owner._openingLoadingAdmission,
    'the stale loading event must not retire the current opening cohort');
});

test('delayed loading acknowledgement preserves the cohort and accepted receipt it owns', async () => {
  const { state, owner, loadingListener } = loadingOwnerFixture();
  await state.render.beginOpeningLoadingAdmission();
  const cohort = owner._openingLoadingAdmission;
  const ready = owner._openingLoadingMeshesReady;
  state.render.openingFirstPictureReady = true;
  state.render.openingFirstPictureOwner = {
    world: state.world, generation: state.render.admissionRunGeneration,
    serial: state.world.enterSerial, sector: state.world.currentSectorId,
    renderer: state.render.renderer, context: state.contextRestoreSeq,
  };
  loadingListener({ mode: 'loading' });
  await flush();
  assert.equal(owner._openingLoadingAdmission, cohort,
    'the worker MODE acknowledgement must not retire the finite restore cohort');
  assert.equal(owner._openingLoadingMeshesReady, ready);
  assert.equal(state.render.openingFirstPictureReady, true,
    'a still-current exact receipt remains published');
  state.render.admissionRunGeneration++;
  loadingListener({ mode: 'loading' });
  await flush();
  assert.equal(owner._openingLoadingAdmission, null, 'a new generation still resets the old owner');
  assert.equal(owner._openingLoadingMeshesReady, null);
  assert.equal(state.render.openingFirstPictureReady, false);
});

test('another restore with the same player id still retires the prior cohort', async () => {
  const { state, owner, player, loadingListener } = loadingOwnerFixture();
  await state.render.beginOpeningLoadingAdmission();
  const replacement = { ...player };
  state.entities.set(player.id, replacement);
  state.entityList[0] = replacement;
  loadingListener({ mode: 'loading' });
  await flush();
  assert.equal(owner._openingLoadingAdmission, null,
    'an id reused by a different entity reference is a new restore owner');
  assert.equal(owner._openingLoadingMeshesReady, null);
});

function strictTouchFixture(scene, drawn, reveal = revealSubjectWithAncestors) {
  const camera = new THREE.PerspectiveCamera();
  const renderer = { autoClear: true, getRenderTarget: () => null, setRenderTarget() {},
    render() {
      scene.traverseVisible((object) => {
        if (!object.isMesh) return;
        assert.ok(object.geometry, `the native geometry read must be safe for ${object.name}`);
        drawn.push(object.name);
      });
    },
  };
  return (subjects) => admitOpeningUnitsAcrossSlices({
    subjects, strict: true,
    beginReadinessBatch: () => ({ drain: async () => ({ contextLost: false }), close() {} }),
    compileOne: async () => ({ compiled: true }),
    touchOne(subject) {
      const restore = reveal(subject);
      try { return touchSubjectOnExactTarget(renderer, null, subject, camera, scene); }
      finally { restore(); }
    },
  });
}

test('strict extra-pool admission excludes hidden fallbacks and retired warms while drawing dormant real pools', async () => {
  const scene = new THREE.Scene();
  const pool = new THREE.Group(); pool.visible = false; scene.add(pool);
  const dormant = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 2);
  dormant.name = 'dormant-live-pool'; dormant.count = 0; pool.add(dormant);
  const fallback = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  fallback.name = 'never-drawn-fallback'; fallback.visible = false;
  fallback.userData.authoredReadableFallbackLayer = true; pool.add(fallback);
  const warmRoot = new THREE.Group(); warmRoot.userData.rosterPrewarm = 'bounded'; scene.add(warmRoot);
  const warm = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()); warmRoot.add(warm);
  const retired = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  retired.geometry = null; scene.add(retired);
  const detached = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const extras = collectFirstFlightLayerDrawables([pool, warmRoot]).concat(retired, detached);
  assert.ok(extras.includes(fallback), 'the broad layer census includes the never-drawn fallback');
  const fallbackDraws = [];
  const fallbackTouch = await strictTouchFixture(scene, fallbackDraws, revealSubjectForCompile)([fallback]);
  assert.equal(fallbackTouch.results[0].touched.excluded, true, 'the hidden fallback owes no color submission');
  assert.deepEqual(fallbackDraws, []);
  const admitted = openingAdmissionSubjects([], extras, scene);
  assert.deepEqual(admitted, [dormant]);
  const drawn = [];
  await strictTouchFixture(scene, drawn)(admitted);
  assert.deepEqual(drawn, ['dormant-live-pool'], 'the hidden emitter ancestor is revealed for a real draw');
  assert.equal(pool.visible, false);
  assert.equal(dormant.count, 0, 'warm count and graph visibility are restored');
});

test('filtering optional pooled extras cannot forgive a required leaf that loses its geometry', async () => {
  const scene = new THREE.Scene();
  const required = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  required.name = 'required-visible-hull'; scene.add(required); required.geometry = null;
  const subjects = openingAdmissionSubjects([required], [required], scene);
  assert.deepEqual(subjects, [required], 'required identity is retained even when invalid');
  await assert.rejects(strictTouchFixture(scene, [])(subjects), /null-geometry/);
});

const immediateFirstUseOwners = {
  gas: scene => createGasSystem(scene),
  rupture: scene => new ExplosionRupture(scene),
  sigil: scene => new SelectionSigil(scene),
};

test('mobile opening admits live immediate-first-use owners without the dormant effect catalog', t => {
  const scene = new THREE.Scene();
  const owners = Object.values(immediateFirstUseOwners).map(create => create(scene));
  t.after(() => owners.forEach(owner => owner.dispose()));
  const meshes = owners.map(owner => owner.mesh);
  const hull = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  scene.add(hull);
  const otherPool = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 4);
  otherPool.count = 0; otherPool.visible = false; scene.add(otherPool);
  const subjects = collectFirstFlightLayerDrawables([...meshes, otherPool]);
  const mobile = { mobileFirstPicture: true };
  const ids = objects => objects.map(object => object.uuid);
  assert.deepEqual(ids(openingAdmissionSubjects([hull], subjects, scene, mobile)), ids([hull, ...meshes]));
  assert.deepEqual(ids(openingAdmissionSubjects([hull], subjects, scene)), ids([hull, ...meshes, otherPool]),
    'desktop/arena cohort semantics remain unchanged');
  for (const mesh of meshes) assert.equal(mesh.visible, false, 'selection never emits or reveals an owner');
  assert.equal(owners[0].mesh.count, 0);
  assert.equal(owners[1].mesh.geometry.instanceCount, 0);
  for (const mesh of meshes) mesh.removeFromParent();
  assert.deepEqual(ids(openingAdmissionSubjects([hull], subjects, scene, mobile)), ids([hull]),
    'detached owners cannot become opening draws');
});

function immediateFirstUseOpeningFixture(t, kind) {
  const scene = new THREE.Scene();
  const owner = immediateFirstUseOwners[kind](scene);
  t.after(() => owner.dispose());
  const mesh = owner.mesh;
  const camera = new THREE.PerspectiveCamera();
  const hdrTarget = { name: 'gameplay-bloom-scene-target' };
  const priorTarget = { name: 'prior-target' };
  let target = priorTarget;
  let active = true;
  let cancelDuringDrain = false;
  let rejectCompile = false;
  let rejectTouch = false;
  let ready = false;
  let closed = false;
  const bindings = new Map();
  const events = [];
  const material = mesh.material;
  const uniforms = Object.entries(material.uniforms).map(([key, uniform]) => [key, uniform.value]);
  const renderer = {
    autoClear: true,
    getRenderTarget: () => target,
    setRenderTarget: value => { target = value; },
    properties: { get: value => bindings.get(value) || {} },
    render(drawScene, drawCamera) {
      assert.equal(target, hdrTarget, 'the real pool is touched on the exact gameplay HDR target');
      assert.equal(drawScene, scene);
      assert.equal(drawCamera, camera);
      drawScene.traverseVisible(object => {
        if (!object.isMesh) return;
        assert.equal(object, mesh);
        assert.equal(object.material, material, 'compile and touch use the current live material');
        assert.equal(renderer.properties.get(material).currentProgram?.isReady(), true,
          'the binding must finish its readiness drain before drawing');
        for (const [key, value] of uniforms) assert.equal(material.uniforms[key].value, value);
        if (object.isInstancedMesh) assert.ok(object.count > 0, 'the gas warm draw has a live instance');
        if (object.geometry.isInstancedBufferGeometry) {
          assert.ok(object.geometry.instanceCount > 0, 'the rupture warm draw has a live instance');
        }
        assert.ok(object.geometry.drawRange.count > 0, 'the warm draw has vertices');
        if (rejectTouch) throw new Error('warm draw rejected');
        events.push('draw');
      });
    },
  };
  const revealed = run => {
    const restore = revealSubjectWithAncestors(mesh);
    try { return run(); } finally { restore(); }
  };
  const admit = () => admitOpeningUnitsAcrossSlices({
    subjects: openingAdmissionSubjects([], [mesh], scene, { mobileFirstPicture: true }),
    strict: true,
    isActive: () => active,
    beginReadinessBatch: () => ({
      submit: async (work, owner) => owner.isActive()
        ? work() : { skipped: true, reason: 'owner-inactive' },
      async drain() {
        events.push('drain'); ready = true;
        if (cancelDuringDrain) active = false;
        return { contextLost: false };
      },
      close() { closed = true; },
    }),
    compileOne(subject) {
      assert.equal(subject, mesh);
      return revealed(() => {
        events.push('compile');
        if (rejectCompile) throw new Error('first-use compile failed');
        bindings.set(material, { currentProgram: { isReady: () => ready } });
        return { compiled: true };
      });
    },
    touchOne: () => revealed(() => touchSubjectOnExactTarget(renderer, hdrTarget, mesh, camera, scene)),
  });
  const assertEmpty = () => {
    assert.equal(mesh.visible, false);
    if (mesh.isInstancedMesh) assert.equal(mesh.count, 0);
    if (mesh.geometry.isInstancedBufferGeometry) assert.equal(mesh.geometry.instanceCount, 0);
    if (kind === 'gas') assert.equal(owner.liveCount, 0, 'warming never emits gas');
    if (kind === 'rupture') assert.equal(owner.activeCount, 0, 'warming never schedules a rupture');
    if (kind === 'sigil') assert.equal(owner._id, null, 'warming never selects a target');
    for (const [key, value] of uniforms) assert.equal(material.uniforms[key].value, value);
    assert.equal(renderer.getRenderTarget(), priorTarget);
  };
  return { owner, renderer, admit, events, priorTarget, bindings, assertEmpty,
    cancel: () => { active = false; }, rejectCompile: () => { rejectCompile = true; },
    rejectTouch: () => { rejectTouch = true; },
    cancelDuringDrain: () => { cancelDuringDrain = true; },
    isClosed: () => closed };
}

test('live first-use owners drain before exact-target draw and restore their empty state', async t => {
  for (const kind of Object.keys(immediateFirstUseOwners)) {
    const f = immediateFirstUseOpeningFixture(t, kind);
    const result = await f.admit();
    assert.equal(result.materials, 1, kind);
    assert.equal(result.geometries, 1, kind);
    assert.deepEqual(f.events, ['compile', 'drain', 'draw'], kind);
    assert.equal(f.isClosed(), true);
    f.assertEmpty();
  }
});

test('stale or rejected first-use admission restores dormant state without authorizing a draw', async t => {
  for (const kind of Object.keys(immediateFirstUseOwners)) for (const failure of ['stale', 'late-stale', 'compile', 'touch']) {
    const f = immediateFirstUseOpeningFixture(t, kind);
    if (failure === 'stale') f.cancel();
    else if (failure === 'late-stale') f.cancelDuringDrain();
    else if (failure === 'compile') f.rejectCompile();
    else f.rejectTouch();
    await assert.rejects(f.admit(), failure === 'compile' ? /first-use compile failed/
      : failure === 'touch' ? /warm draw rejected/ : /owner-inactive/);
    assert.equal(f.events.includes('draw'), false);
    assert.equal(f.bindings.size, ['late-stale', 'touch'].includes(failure) ? 1 : 0,
      'cancelled compiles may finish, but cannot authorize a warm draw');
    assert.equal(f.isClosed(), true);
    f.assertEmpty();
  }
});

function fixture(overrides = {}) {
  const calls = [];
  const state = { mode: 'loading', world: { currentSectorId: 'helios', enterSerial: 1 },
    render: { admissionRunGeneration: 1,
      beginOpeningLoadingAdmission: async () => { calls.push('begin'); },
      prepareOpeningFirstPicture: async () => { calls.push('seal'); return true; },
      captureOpeningSubmissionPlan: () => {
        calls.push('capture'); return { complete: true, firstPlayablePipelineSet: { complete: true } };
      },
      drainOpeningSubmissionPlan: async (_plan, options) => {
        assert.equal(options.strict, true); assert.equal(options.isActive(), true);
        calls.push('submission'); return { ok: true };
      },
      prepareOpeningGpuResources: async (options) => {
        assert.equal(options.required, true); assert.equal(options.isActive(), true);
        calls.push('resources'); return { skipped: false };
      }, ...overrides,
    } };
  return { state, calls };
}

test('a strict sector receipt admits the current picture once and still drains the pending warm work', async () => {
  const { state, calls } = fixture();
  const render = state.render;
  const capture = render.captureOpeningSubmissionPlan;
  render.captureOpeningSubmissionPlan = () => (render.openingSubmissionPlan = capture());
  render.prepareLiveSectorBeforeFlight = async ({ isActive }) => ({
    exactFirstPicture: true,
    ...await prepareMobileOpeningFirstPicture(render, { state, strict: true, isActive }),
  });
  render.drainPendingPipelineAdmissions = async () => {
    assert.equal(render.openingFirstPictureReady, undefined);
    calls.push('warm');
    return { remainingCount: 0 };
  };

  assert.equal(await waitForOpeningFirstPicture(state, 1000), true);
  assert.deepEqual(calls, ['begin', 'seal', 'capture', 'submission', 'resources', 'warm']);
  assert.equal(render.requiredPackageAdmission.ready, true);
  assert.equal(render.openingFirstPictureReady, true);
});

test('the outer gate runs its strict path for lenient, unrecognized or stale sector receipts', async () => {
  for (const reason of ['lenient', 'unrecognized', 'plan', 'context']) {
    const { state, calls } = fixture();
    const render = state.render;
    const capture = render.captureOpeningSubmissionPlan;
    const drain = render.drainOpeningSubmissionPlan;
    render.captureOpeningSubmissionPlan = () => (render.openingSubmissionPlan = capture());
    render.drainOpeningSubmissionPlan = (plan, options) => {
      if (options) return drain(plan, options);
      calls.push('lenient');
      return { ok: true };
    };
    const strict = reason !== 'lenient';
    const cooked = await prepareMobileOpeningFirstPicture(render, { state, strict });
    if (reason === 'unrecognized') cooked.exactOpeningReceipt = { ...cooked.exactOpeningReceipt };
    if (reason === 'plan') render.openingSubmissionPlan = { ...render.openingSubmissionPlan };
    if (reason === 'context') state.contextRestoreSeq = 1;
    render.openingLiveSectorReady = Promise.resolve({ exactFirstPicture: true, ...cooked });

    assert.equal(await waitForOpeningFirstPicture(state, 1000), true, reason);
    assert.deepEqual(calls, [
      'seal', 'capture', strict ? 'submission' : 'lenient', 'resources',
      'begin', 'seal', 'capture', 'submission', 'resources',
    ], reason);
  }
});

test('loading snapshots references and admits an authored subject while another is still preparing', async () => {
  const a = { id: 1 }, b = { id: 2 };
  const entities = [a, b];
  const cohort = createOpeningLoadingAdmission({ entities, isRequired: () => true });
  entities.push({ id: 3 });
  assert.equal(cohort.owns({ id: 1 }), false, 'a reused id is another owner');
  assert.equal(cohort.owns(entities[2]), false, 'later spawns cannot extend launch');
  const remaining = deferred();
  cohort.track(remaining.promise);
  const order = [];
  const root = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  await cohort.track(prepareAuthoredVisualPipelines(root, {
    prepareAuthoredPipelines: async () => { order.push('compile:a'); return { compiled: true }; },
    prepareAuthoredGpuResidency: async () => { order.push('upload:a'); return { uploaded: true }; },
    isResidencyOwnerActive: () => true,
  }));
  let ready = false;
  const drain = cohort.drain().then(() => { ready = true; });
  await flush();
  assert.deepEqual(order, ['compile:a', 'upload:a']);
  assert.equal(ready, false, 'the completed subject overlaps the remaining required subject');
  remaining.resolve(); await drain;
});

test('a required GPU rejection survives a boundary catching its own error', async () => {
  const cohort = createOpeningLoadingAdmission();
  const failure = new Error('ship_kestrel texture missing');
  await cohort.track(Promise.reject(failure)).catch(() => {});
  await assert.rejects(cohort.drain(), /ship_kestrel texture missing/);
});

test('New Game and Continue callers join one exact sequence and acceptance follows resources', async () => {
  const resources = deferred();
  const { state, calls } = fixture({ prepareOpeningGpuResources: () => resources.promise });
  const first = waitForOpeningFirstPicture(state, 1000);
  const second = waitForOpeningFirstPicture(state, 1000);
  assert.equal(first, second);
  await flush();
  assert.equal(state.render.openingFirstPictureReady, undefined);
  assert.deepEqual(calls, ['begin', 'seal', 'capture', 'submission']);
  resources.resolve({ skipped: false });
  assert.equal(await first, true);
  assert.equal(state.render.requiredPackageAdmission.status, 'accepted');
  assert.equal(state.render.openingFirstPictureReady, true);
  assert.equal(openingFirstPictureIsReady(state), true);
});

test('first-picture cancellation reports the exact captured and current residency owner bits', async () => {
  const resources = deferred();
  let isActive;
  const { state } = fixture({
    prepareOpeningGpuResources: (options) => {
      isActive = options.isActive;
      return resources.promise;
    },
  });
  const first = waitForOpeningFirstPicture(state, 1000);
  await flush();
  assert.equal(typeof isActive?.ownerSnapshot, 'function');

  state.mode = 'flight';
  assert.deepEqual(isActive.ownerSnapshot(), {
    localActive: true,
    expectedMode: 'loading',
    currentMode: 'flight',
    renderMatches: true,
    worldMatches: true,
    expectedEnterSerial: 1,
    currentEnterSerial: 1,
    expectedSector: 'helios',
    currentSector: 'helios',
    expectedAdmissionGeneration: 1,
    currentAdmissionGeneration: 1,
    rendererMatches: true,
    expectedContextRestoreSeq: null,
    currentContextRestoreSeq: null,
    transitionActive: true,
  });
  resources.resolve({ skipped: false });
  await assert.rejects(first, (error) => error.name === 'AbortError');
  assert.notEqual(state.render.openingFirstPictureReady, true);
});

test('subject-bound residency keeps the first-picture owner diagnostic across its active wrapper', () => {
  const subject = { name: 'opening subject' };
  const snapshot = { currentMode: 'menu' };
  const isActive = () => false;
  isActive.ownerSnapshot = () => snapshot;
  let captured;
  preparePipelineSubjectResidency({
    pendingFor: () => null,
    prepare: (_subject, options) => { captured = options; return Promise.resolve(false); },
  }, subject, { isActive });

  assert.equal(captured.isActive(subject), false);
  assert.deepEqual(captured.isActive.ownerSnapshot(), snapshot);
});

test('the opening cohort drops only a tagged upload retired with its exact required entity', async () => {
  const original = { id: 'wasp', alive: true, type: 'ship' };
  const replacement = { id: 'wasp', alive: true, type: 'ship' };
  const entities = new Map([[original.id, original]]);
  const cohort = createOpeningLoadingAdmission({
    entities: [original],
    isRequired: (entity) => entity.alive !== false && entities.get(entity.id) === entity,
    isActive: () => true,
  });
  const retired = deferred();
  const completion = cohort.track(retired.promise, {
    isStillRequired: () => original.alive !== false
      && entities.get(original.id) === original
      && original.type === 'ship',
  });
  const drain = cohort.drain();

  entities.set(original.id, replacement);
  retired.reject(Object.assign(new Error('old pool owner retired before upload'), {
    name: 'AbortError', code: 'GPU_RESIDENCY_OWNER_INACTIVE',
  }));
  await assert.rejects(completion, (error) => error.code === 'GPU_RESIDENCY_OWNER_INACTIVE');
  assert.deepEqual(await drain, { requiredCount: 1 },
    'a same-id replacement retires the captured owner without poisoning the current launch');
});

test('a tagged inactive owner still fails while its captured entity remains required', async () => {
  const entity = { id: 'live-wasp', alive: true, type: 'ship' };
  const cohort = createOpeningLoadingAdmission({
    entities: [entity], isRequired: (candidate) => candidate === entity && candidate.alive !== false,
    isActive: () => true,
  });
  const retired = deferred();
  cohort.track(retired.promise, {
    isStillRequired: () => entity.alive !== false && entity.type === 'ship',
  });
  const drain = cohort.drain();
  retired.reject(Object.assign(new Error('required owner retired before upload'), {
    name: 'AbortError', code: 'GPU_RESIDENCY_OWNER_INACTIVE',
  }));
  await assert.rejects(drain, (error) => error.code === 'GPU_RESIDENCY_OWNER_INACTIVE');
});

test('a non-owner GPU failure remains fatal even after its entity retires', async () => {
  const entity = { id: 'failed-wasp', alive: true, type: 'ship' };
  const cohort = createOpeningLoadingAdmission({
    entities: [entity], isRequired: () => true, isActive: () => true,
  });
  const failed = deferred();
  cohort.track(failed.promise, { isStillRequired: () => false });
  const drain = cohort.drain();
  failed.reject(new Error('required texture upload failed'));
  await assert.rejects(drain, /required texture upload failed/);
});

test('only a current loading transition retries a typed owner-inactive first-picture gate once', async () => {
  const ownerFailure = Object.assign(new Error('owner superseded before upload'), {
    name: 'AbortError', code: 'GPU_RESIDENCY_OWNER_INACTIVE',
  });
  for (const scenario of [
    { name: 'current owner', current: true, failure: ownerFailure, expectedAttempts: 2, resolves: true },
    { name: 'stale transition', current: false, failure: ownerFailure, expectedAttempts: 1, resolves: false },
    { name: 'real GPU failure', current: true, failure: new Error('texture upload failed'), expectedAttempts: 1, resolves: false },
  ]) {
    let sectorAttempts = 0;
    const { state, calls } = fixture({
      prepareLiveSectorBeforeFlight: () => {
        sectorAttempts += 1;
        return sectorAttempts === 1
          ? Promise.reject(scenario.failure)
          : { skipped: false, opening: { settled: true } };
      },
    });
    const options = { isActive: () => true, isTransitionCurrent: () => scenario.current };
    if (scenario.resolves) {
      assert.equal(await waitForOpeningFirstPictureWithSingleOwnerRetry(state, 1000, options), true,
        scenario.name);
      assert.equal(state.render.openingFirstPictureReady, true, scenario.name);
    } else {
      await assert.rejects(
        waitForOpeningFirstPictureWithSingleOwnerRetry(state, 1000, options),
        scenario.failure,
        scenario.name,
      );
      assert.notEqual(state.render.openingFirstPictureReady, true, scenario.name);
    }
    assert.equal(sectorAttempts, scenario.expectedAttempts, scenario.name);
    if (scenario.resolves) {
      assert.equal(calls.filter((call) => call === 'begin').length, 2,
        'only the opening admission gate reruns; run preparation is outside this helper');
    }
  }
});

for (const kind of ['legacy', 'structured', 'superseded']) {
  test(`a ${kind} live-sector context loss retries only after rebuilding the same loading world`, async () => {
    const contextRecovery = { losses: 0, generation: 0, pending: false };
    const contextLoss = kind === 'legacy' ? new Error('webgl-context-lost-during-live-sector-cook')
      : Object.assign(new Error('The WebGL graphics context was lost'), { code: 'GPU_CONTEXT_LOST' });
    let sectorAttempts = 0;
    const { state, calls } = fixture({
      contextRecovery, contextLost: false,
      async prepareLiveSectorBeforeFlight() {
        sectorAttempts += 1;
        if (sectorAttempts === 1) {
          contextRecovery.losses += 1;
          contextRecovery.pending = true;
          state.render.contextLost = true;
          if (kind === 'superseded') return { skipped: true, reason: 'sector-superseded' };
          throw contextLoss;
        }
        assert.equal(state.contextRestoreSeq, 1);
        assert.equal(contextRecovery.generation, 1);
        return { opening: { settled: true } };
      },
    });
    const opening = waitForOpeningFirstPictureWithSingleOwnerRetry(state, 1000, { isTransitionCurrent: () => true });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(state.render.openingLiveSectorReady, null, 'settled failed cook is released');
    state.contextRestoreSeq = 1;
    assert.equal(sectorAttempts, 1, 'native context restore alone cannot retry the cook');
    contextRecovery.generation += 1;
    contextRecovery.pending = false;
    state.render.contextLost = false;
    assert.equal(await opening, true);
    assert.equal(sectorAttempts, 2);
    assert.equal(calls.filter(call => call === 'begin').length, 2);
    assert.equal(state.render.openingFirstPictureReady, true);
  });
}

test('a lost opening cook stays failed if loading is canceled, the context stays lost, or it is lost again', async () => {
  for (const scenario of ['canceled', 'deadline', 'new-loss', 'retry-loss']) {
    const contextRecovery = { losses: 0, generation: 0, pending: false };
    const contextLoss = new Error('webgl-context-lost-during-live-sector-cook');
    let sectorAttempts = 0;
    let current = true;
    let now = 0;
    const { state } = fixture({
      contextRecovery, contextLost: false,
      async prepareLiveSectorBeforeFlight() {
        sectorAttempts += 1;
        contextRecovery.losses += 1;
        contextRecovery.pending = true;
        state.render.contextLost = true;
        throw contextLoss;
      },
    });
    const rejection = assert.rejects(waitForOpeningFirstPictureWithSingleOwnerRetry(state, 1000, {
      ...(scenario === 'deadline' ? { now: () => now } : {}),
      presentBudgetMs: 1000, isTransitionCurrent: () => current,
    }), error => error === contextLoss);
    await new Promise(resolve => setImmediate(resolve));

    if (scenario === 'canceled') current = false;
    if (scenario === 'deadline') now = 2000;
    if (scenario === 'new-loss') contextRecovery.losses += 1;
    if (scenario === 'retry-loss') {
      contextRecovery.generation = 1;
      contextRecovery.pending = false;
      state.render.contextLost = false;
      state.contextRestoreSeq = 1;
    }
    await rejection;
    assert.equal(sectorAttempts, scenario === 'retry-loss' ? 2 : 1, scenario);
    assert.notEqual(state.render.openingFirstPictureReady, true, scenario);
  }
});

test('a late rejected owner cannot clear a newer first-picture run or sector cook', async () => {
  const oldCook = deferred();
  const newCook = deferred();
  let cookCalls = 0;
  const { state } = fixture({
    prepareLiveSectorBeforeFlight: () => (++cookCalls === 1 ? oldCook.promise : newCook.promise),
  });

  const oldRun = waitForOpeningFirstPicture(state, 1000);
  await flush();
  const oldOwnerCook = state.render.openingLiveSectorReady;
  assert.ok(oldOwnerCook);

  state.render.admissionRunGeneration += 1;
  state.render.openingLiveSectorReady = newCook.promise;
  const newRun = waitForOpeningFirstPicture(state, 1000);
  assert.notEqual(newRun, oldRun);
  await flush();
  assert.equal(state.render.openingLiveSectorReady, newCook.promise);

  oldCook.reject(Object.assign(new Error('old residency owner retired'), {
    name: 'AbortError', code: 'GPU_RESIDENCY_OWNER_INACTIVE',
  }));
  await assert.rejects(oldRun, (error) => error.code === 'GPU_RESIDENCY_OWNER_INACTIVE');
  assert.equal(state.render.openingLiveSectorReady, newCook.promise,
    'retiring the old run must preserve the newer owner’s sector cook');
  assert.equal(waitForOpeningFirstPicture(state, 1000), newRun,
    'the old rejection must not evict the newer cached first-picture run');

  newCook.resolve({ skipped: false, opening: { settled: true } });
  assert.equal(await newRun, true);
});

test('typed owner retry cannot start after the original readiness deadline expires', async () => {
  let now = 0;
  let sectorAttempts = 0;
  const ownerFailure = Object.assign(new Error('owner superseded at the deadline'), {
    name: 'AbortError', code: 'GPU_RESIDENCY_OWNER_INACTIVE',
  });
  const { state } = fixture({
    prepareLiveSectorBeforeFlight: () => {
      sectorAttempts += 1;
      now = 2000;
      return Promise.reject(ownerFailure);
    },
  });

  await assert.rejects(waitForOpeningFirstPictureWithSingleOwnerRetry(state, 1000, {
    isActive: () => true,
    isTransitionCurrent: () => true,
    now: () => now,
    presentBudgetMs: 1000,
  }), ownerFailure);
  assert.equal(sectorAttempts, 1);
});

test('launch joins the current-sector cook before sealing the exact picture', async () => {
  const cook = deferred();
  const { state, calls } = fixture({ openingLiveSectorReady: cook.promise });
  const first = waitForOpeningFirstPicture(state, 1000);
  assert.equal(waitForOpeningFirstPicture(state, 1000), first);
  await flush();
  assert.deepEqual(calls, ['begin'], 'no exact plan is sealed while imminent-sector work is pending');
  cook.resolve({ skipped: false, opening: { settled: true } });
  assert.equal(await first, true);
  assert.deepEqual(calls, ['begin', 'seal', 'capture', 'submission', 'resources']);
});

test('a resident restart records the sector and exact picture in its own cook ledger', async () => {
  const { state } = fixture({ sessionLiveSectorCookedId: 'helios' });
  const render = state.render;
  const prior = beginOpeningCookLedger(render, 'opening', 1);
  render.admissionRunGeneration = 2;
  render.prepareLiveSectorBeforeFlight = async () => {
    recordOpeningCookStep(render, 'live.sessionRecookPayloads', performance.now(), 'resolved');
    return { skipped: true, reason: 'session-recook-keep-gpu' };
  };

  const first = waitForOpeningFirstPicture(state, 1000);
  assert.equal(waitForOpeningFirstPicture(state, 1000), first);
  assert.equal(await first, true);
  assert.equal(prior.length, 1);
  assert.equal(render.openingCookLedger[0].kind, 'opening-recook');
  assert.equal(render.openingCookLedger[0].admissionRunGeneration, 2);
  assert.deepEqual(render.openingCookLedger.map(row => row.step), [
    'begin', 'exact.mesh-staging', 'live.sessionRecookPayloads', 'exact.current-sector',
    'exact.seal', 'exact.capture', 'exact.submission', 'exact.residency',
  ]);
});

test('a failed or cancelled current-sector cook never authorizes the exact picture', async () => {
  for (const result of [false, { partial: true }, { reason: 'sector-superseded' },
    { cook: { reason: 'sector-superseded' } }, { opening: { settled: false } }]) {
    const { state, calls } = fixture({ openingLiveSectorReady: Promise.resolve(result) });
    await assert.rejects(waitForOpeningFirstPicture(state, 1000), /current-sector preparation did not complete/);
    assert.deepEqual(calls, ['begin']);
    assert.notEqual(state.render.openingFirstPictureReady, true);
  }
});

test('a failed current-sector composition preserves its bounded admission receipt', async () => {
  const { state, calls } = fixture({ openingLiveSectorReady: Promise.resolve({
    skipped: false,
    opening: {
      settled: false,
      reason: 'unstartable',
      pending: 7,
      ids: ['player', 'wing', 'actor-3', 'actor-4', 'actor-5', 'actor-6', 'actor-7'],
      statuses: ['player:loading', 'wing:no-hook', 'actor-3:loading'],
    },
  }) });

  await assert.rejects(waitForOpeningFirstPicture(state, 1000), (error) => {
    assert.match(error.message, /reason=unstartable pending=7/);
    assert.match(error.message, /ids=player\/wing\/actor-3\/actor-4\/actor-5\/actor-6/);
    assert.deepEqual(error.diagnostic, {
      reason: 'unstartable',
      pending: 7,
      ids: ['player', 'wing', 'actor-3', 'actor-4', 'actor-5', 'actor-6'],
      statuses: ['player:loading', 'wing:no-hook', 'actor-3:loading'],
    });
    assert.deepEqual(state.render.openingCurrentSectorFailure, error.diagnostic);
    return true;
  });
  assert.deepEqual(calls, ['begin']);
  assert.notEqual(state.render.openingFirstPictureReady, true);
});

test('the current-sector wait remains bounded and cannot submit after its deadline', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const cook = deferred();
  const { state, calls } = fixture({ openingLiveSectorReady: cook.promise });
  const first = waitForOpeningFirstPicture(state, 20, { presentBudgetMs: 20 });
  const rejected = assert.rejects(first, /timed out at current-sector/);
  await flush(); t.mock.timers.tick(20); await rejected;
  cook.resolve({ skipped: false }); await flush();
  assert.deepEqual(calls, ['begin']);
  assert.notEqual(state.render.openingFirstPictureReady, true);
  assert.equal(state.render.openingFirstPicturePhase.stage, 'current-sector');
  assert.equal(state.render.openingFirstPicturePhase.outcome, 'timeout');
  assert.ok(state.render.openingCookLedger.some(row => row.step === 'exact.current-sector' && row.outcome === 'timeout'));
});

test('sector preparation keeps its existing bounded envelope and cannot consume the exact-picture window', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const cook = deferred(), seal = deferred();
  const { state, calls } = fixture({ prepareLiveSectorBeforeFlight: () => cook.promise,
    prepareOpeningFirstPicture: () => seal.promise });
  const ready = waitForOpeningFirstPicture(state, 20);
  const rejected = assert.rejects(ready, /timed out at seal/);
  await flush();
  assert.equal(state.render.openingFirstPicturePhase.budgetMs, 120000,
    'the sector owner retains its established ordinary-route ceiling');
  t.mock.timers.tick(30); await flush();
  assert.equal(state.render.openingFirstPicturePhase.outcome, 'pending');
  cook.resolve({ skipped: false }); await flush();
  assert.equal(state.render.openingFirstPicturePhase.stage, 'seal');
  assert.equal(state.render.openingFirstPicturePhase.budgetMs, 20, 'the exact window starts after the sector settles');
  t.mock.timers.tick(20); await rejected;
  seal.resolve(true); await flush();
  assert.deepEqual(calls, ['begin'], 'a late seal cannot capture or submit');
});

function livePictureBarrier(owner) {
  const source = readFileSync(process.env.ENTRY_SOURCE_RENDERER || new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const start = source.indexOf('if (ownsFirstPictureBarrier) {');
  const end = source.indexOf('// PQ-210.00 — a roster-prewarm exemplar', start);
  assert.ok(start > 0 && end > start);
  return new Function('state', 'remainingMs', 'cookStale', 'cookSuperseded', 'survivalRunHoldsArena',
    'openingGateBudgetMs', 'releaseOpeningGraphPublication',
    `return (async () => { let firstPictureError = null; const ownsFirstPictureBarrier = true;
      ${source.slice(start, end)} return firstPictureError; })();`)
    .call(owner, owner.state, () => 400, () => false, {}, () => false, () => 20000, releaseOpeningGraphPublication);
}

function pendingPictureOwner() {
  const work = deferred(); let pending = true;
  const state = { mode: 'loading', world: { enterSerial: 1 }, render: { admissionRunGeneration: 1 } };
  const owner = Object.assign(Object.create(renderSystem), { state, scene: new THREE.Scene(),
    *_publishOpeningFirstPictureSteps() { return true; },
    *_openingFirstPictureUpgradePromisesSteps() { return pending ? [work.promise] : []; },
    _bakeEnv() {},
  });
  return { owner, complete() { pending = false; work.resolve(); } };
}

test('the real live-sector handover gives required batch preparation its existing picture window', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let now = 0; t.mock.method(performance, 'now', () => now);
  const { owner, complete } = pendingPictureOwner();
  let settled = false;
  const barrier = livePictureBarrier(owner).then(result => { settled = true; return result; });
  await flush(); await flush();
  now = 400; t.mock.timers.tick(400); await flush();
  assert.equal(settled, false, 'the exhausted broad-cook residual must not expire required picture work');
  now = 1000; complete();
  assert.equal(await barrier, null);
  assert.equal(owner._openingFirstPicturePrepared, true);
});

test('the real picture window still expires and its pool-census owner propagates the failure', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let now = 0; t.mock.method(performance, 'now', () => now);
  const { owner } = pendingPictureOwner();
  const barrier = livePictureBarrier(owner);
  await flush(); await flush();
  now = 20000; t.mock.timers.tick(20000);
  const error = await barrier;
  assert.match(error, /opening first-picture preparation timed out/);
  assert.notEqual(owner._openingFirstPicturePrepared, true);
  const source = readFileSync(process.env.ENTRY_SOURCE_RENDERER || new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const start = source.indexOf("recordOpeningCookStep(state.render, 'live.firstFramePoolCensus'");
  const end = source.indexOf('\n      }\n      // Final ambient seal:', start);
  assert.ok(start > 0 && end > start);
  const finish = new Function('state', 'recordOpeningCookStep', 'censusStarted', 'firstPictureError',
    'firstFrameResidency', 'firstPictureResidencySubjects', source.slice(start, end));
  assert.throws(() => finish(owner.state, () => {}, 0, error, { skipped: false }, []), /preparation timed out/);
});

test('final live-sector handover replaces only stale composition samples with a fresh owner verdict', async () => {
  const source = readFileSync(process.env.ENTRY_SOURCE_RENDERER || new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const start = source.indexOf('let finalOpening = opening;');
  const end = source.indexOf('\n      } finally {', start);
  const reserveStart = source.indexOf('let runFlightReservePromise = null;');
  const reserveEnd = source.indexOf('\n      flushPipelinesBehindShell();', reserveStart);
  assert.ok(start > 0 && end > start);
  assert.ok(reserveStart > 0 && reserveEnd > reserveStart);
  for (const fresh of [{ settled: true, pending: 0 },
    { settled: false, pending: 1, reason: 'unstartable' },
    { settled: false, pending: 1, reason: 'timeout' }]) {
    const initial = { settled: false, pending: 3, reason: 'timeout' };
    const state = { render: { openingCookLedger: [{ step: 'live.openingComposition', outcome: 'timeout' }] } };
    const owner = { _meshes: new Map(), prepareOpeningFirstPicture: async () => true,
      _parkBoundedWarmRoots: () => ({ roots: 0, nodes: 0 }) }, rows = [];
    const env = { state, opening: initial, recook: false, sectorId: 'helios',
      resumed: null, upgrades: null, pending: null, cook: null, leftover: null,
      renderer: {}, scene: {}, cookSuperseded: {}, cookStale: () => false,
      remainingMs: () => 400, prepareNow: () => 0, yieldAndFlushLiveSectorGpu: async () => {},
      waitForOpeningCompositionSettled: async (_state, options) => {
        assert.equal(options.timeoutMs, openingLoadPolicy({ shouldAwaitGpuCook: true, mode: 'loading' }).compositionSettleMs);
        assert.equal(options.meshes, owner._meshes); return fresh;
      }, recordOpeningCookStep: (...row) => rows.push(row),
      loadPolicy: openingLoadPolicy({ shouldAwaitGpuCook: true, mode: 'loading' }),
      survivalRunHoldsArena: () => false, legOptions: {}, openingGateBudgetMs: () => 20000,
      prepareStartupGpuResidency: async () => ({ skipped: false }), residencyPolicy: () => ({}),
      createSlicedYield: fn => fn, yieldToBrowser: async () => {}, pacedFrameSpend: () => 0,
      PACED_FRAME_BUDGET_MS: 8, notePacedFrameSpend() {}, recordAuthoredAdmissionBlockingSlice() {},
    };
    const result = await new Function('env', `with (env) { return (async () => {
      ${source.slice(reserveStart, reserveEnd)}
      ${source.slice(start, end)}
    })(); }`).call(owner, env);
    assert.equal(result.opening, fresh);
    assert.equal(state.render.openingCompositionSettle, fresh);
    assert.equal(initial.settled, false, 'the earlier diagnostic sample remains truthful');
    assert.equal(state.render.openingCookLedger[0].outcome, 'timeout');
    assert.equal(rows[0][1], 'live.openingCompositionFinal');
    assert.equal(owner._sessionLiveSectorCookedId, fresh.settled ? 'helios' : undefined);
  }
});

test('an exact-picture timeout names the active resource phase and retains earlier timings', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const residency = deferred();
  const { state } = fixture({ prepareOpeningGpuResources: () => residency.promise });
  const ready = waitForOpeningFirstPicture(state, 20);
  const rejected = assert.rejects(ready, /timed out at residency/);
  await flush(); t.mock.timers.tick(20); await rejected;
  assert.deepEqual(state.render.openingCookLedger.filter(row => row.step.startsWith('exact.'))
    .map(row => [row.step, row.outcome]), [
    ['exact.mesh-staging', 'resolved'], ['exact.seal', 'resolved'], ['exact.capture', 'resolved'],
    ['exact.submission', 'resolved'], ['exact.residency', 'timeout'],
  ]);
  residency.resolve({ skipped: false }); await flush();
  assert.notEqual(state.render.openingFirstPictureReady, true);
});

test('a completed picture cannot authorize a different context, sector, run or renderer', async () => {
  for (const replace of [
    (state) => { state.contextRestoreSeq = 1; },
    (state) => { state.render.contextLost = true; },
    (state) => { state.render.contextRecovery = { pending: true }; },
    (state) => { state.world.enterSerial++; },
    (state) => { state.world.currentSectorId = 'another-sector'; },
    (state) => { state.world = { ...state.world }; },
    (state) => { state.render.admissionRunGeneration++; },
    (state) => { state.render.renderer = {}; },
  ]) {
    const { state } = fixture();
    await waitForOpeningFirstPicture(state, 1000);
    assert.equal(openingFirstPictureIsReady(state), true);
    replace(state);
    assert.equal(openingFirstPictureIsReady(state), false);
  }
});

test('incomplete plans, partial residency and failed resources cannot accept flight', async () => {
  for (const override of [
    { captureOpeningSubmissionPlan: () => ({ complete: false }) },
    { prepareOpeningGpuResources: async () => ({ skipped: true, reason: 'loading-budget' }) },
    { prepareOpeningGpuResources: async () => ({ skipped: false, partial: true }) },
    { prepareOpeningGpuResources: async () => { throw new Error('required ship.glb missing'); } },
  ]) {
    const { state } = fixture(override);
    await assert.rejects(waitForOpeningFirstPicture(state, 1000), /incomplete|loading-budget|did not complete|ship.glb missing/);
    assert.notEqual(state.render.requiredPackageAdmission?.status, 'accepted');
    assert.notEqual(state.render.openingFirstPictureReady, true);
  }
});

test('strict picture failure retains its capture diagnostic for teardown', async () => {
  const detail = { reason: 'incomplete-plan', blockingReasons: [{ role: 'player', reason: 'no-leaves' }] };
  const { state } = fixture({ captureOpeningSubmissionPlan: () => {
    state.render.openingPlanCaptureFailure = detail;
    return { complete: false };
  } });
  await assert.rejects(waitForOpeningFirstPicture(state, 1000), /opening submission plan is incomplete/);
  assert.equal(state.render.openingFirstPicturePlanFailure, detail);
});

test('an Again whose plan census drifts once is recaptured inside the same transition; a truly incomplete plan still fails with its reason', async () => {
  // A restart in a populated room (an Again after real flight) stepped its plan census across
  // presents and saw a root change, so the first capture came back incomplete. The retry
  // recaptures once; the second capture is clean and the run enters flight.
  let captures = 0;
  const drifted = fixture({ captureOpeningSubmissionPlan: () => {
    captures += 1;
    if (captures === 1) return { complete: false };
    return { complete: true, firstPlayablePipelineSet: { complete: true } };
  } });
  const options = { isActive: () => true, isTransitionCurrent: () => true };
  assert.equal(await waitForOpeningFirstPictureWithSingleOwnerRetry(drifted.state, 1000, options), true);
  assert.equal(captures, 2);
  assert.equal(drifted.state.render.openingFirstPictureReady, true);

  // A plan that stays incomplete fails after the one retry and names the capture's own reason,
  // so a restart failure is never a bare "incomplete" again.
  let broken = 0;
  const detail = { reason: 'incomplete-plan', emptyBlockingRootCount: 2, firstPlayableReason: 'missing-root' };
  const stuck = fixture({ captureOpeningSubmissionPlan: () => {
    broken += 1;
    stuck.state.render.openingPlanCaptureFailure = detail;
    return { complete: false };
  } });
  await assert.rejects(waitForOpeningFirstPictureWithSingleOwnerRetry(stuck.state, 1000, options),
    /opening submission plan is incomplete \(incomplete-plan emptyRoots=2 firstPlayable=missing-root\)/);
  assert.equal(broken, 2, 'one retry, not a loop');
  assert.notEqual(stuck.state.render.openingFirstPictureReady, true);

  // A stale transition never retries.
  let stale = 0;
  const gone = fixture({ captureOpeningSubmissionPlan: () => { stale += 1; return { complete: false }; } });
  await assert.rejects(waitForOpeningFirstPictureWithSingleOwnerRetry(gone.state, 1000,
    { isActive: () => true, isTransitionCurrent: () => false }), /incomplete/);
  assert.equal(stale, 1);
});

test('a bounded readiness deadline stops late submission without authorizing flight', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const seal = deferred();
  const { state, calls } = fixture({ prepareOpeningFirstPicture: () => seal.promise });
  const ready = waitForOpeningFirstPicture(state, 20);
  const rejected = assert.rejects(ready, /timed out/);
  await flush(); t.mock.timers.tick(20); await rejected;
  seal.resolve(true); await flush();
  assert.equal(calls.includes('submission'), false);
  assert.notEqual(state.render.openingFirstPictureReady, true);
});

test('world, generation and context replacement discard stale completions', async () => {
  for (const replace of [
    (state) => { state.world = { ...state.world }; },
    (state) => { state.render.admissionRunGeneration++; },
    (state) => { state.contextRestoreSeq = 1; },
  ]) {
    const seal = deferred();
    const { state, calls } = fixture({ prepareOpeningFirstPicture: () => seal.promise });
    const old = waitForOpeningFirstPicture(state, 1000);
    const rejected = assert.rejects(old, /superseded/);
    await flush(); replace(state); seal.resolve(true); await rejected;
    assert.equal(calls.includes('submission'), false);
    assert.notEqual(state.render.openingFirstPictureReady, true);
  }
});

test('the exact delta key invalidates material, texture, geometry and context changes', () => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map: new THREE.Texture() }));
  let key = openingPreparedLeafKey(mesh, 'context:1');
  assert.equal(openingPreparedLeafKey(mesh, 'context:1'), key);
  for (const mutate of [
    () => { mesh.material.needsUpdate = true; },
    () => { mesh.material.map.needsUpdate = true; },
    () => { mesh.geometry.attributes.position.needsUpdate = true; },
    () => { mesh.geometry.setAttribute('position', mesh.geometry.attributes.position.clone()); },
    () => { mesh.geometry = new THREE.BoxGeometry(); },
  ]) {
    mutate(); const next = openingPreparedLeafKey(mesh, 'context:1');
    assert.notEqual(next, key); key = next;
  }
  mesh.material.map.isCompressedTexture = true;
  const compressedKey = openingPreparedLeafKey(mesh, 'context:1');
  mesh.material.map.needsUpdate = true;
  assert.equal(openingPreparedLeafKey(mesh, 'context:1'), compressedKey,
    'compressed texture upload generations do not invalidate immutable texels');
  assert.notEqual(openingPreparedLeafKey(mesh, 'context:2'), key);
});

test('actual paint releases only the main hold and preserves pause or worker slow time', () => {
  const state = { mode: 'flight', timeScale: 1, world: {}, render: { admissionRunGeneration: 1, worldSubmittedFrames: 0 } };
  const effects = createTimeEffects(state);
  let now = 0;
  effects.set('bullet-time', { scale: .35 });
  effects.set('runtime:pause', { scale: 0 });
  let scheduled;
  holdOpeningPresentationUntilPaint(state, effects, assert.fail, {
    now: () => now,
    schedule: (callback) => { scheduled = callback; return 1; }, cancel() { scheduled = null; },
  });
  assert.equal(state.render.releaseOpeningPresentationHold(), false);
  assert.equal(effects.describeRequests()['runtime:first-picture'].scale, 0);
  state.render.worldSubmittedFrames = 1;
  applyFirstPlayablePaintRelease({ state });
  assert.equal(effects.describeRequests()['runtime:first-picture'], undefined);
  assert.equal(state.timeScale, 0);
  effects.clear('runtime:pause'); assert.equal(state.timeScale, .35);
  assert.equal(scheduled, null);
});

test('a completed exact first picture preserves the existing optional handoff hold', async () => {
  const { state } = fixture();
  await waitForOpeningFirstPicture(state, 1000);
  state.mode = 'flight';
  const resumeCalls = [];
  state.render.resumeDeferredPipelineAdmissions = (...options) => { resumeCalls.push(options); };
  const owner = { state, _openingLoadingAdmission: {}, _openingPreparedLeaves: new WeakMap() };
  applyFirstPlayablePaintRelease(owner);
  assert.deepEqual(resumeCalls, [[]], 'the existing hold is consulted without a force override');
  assert.notEqual(owner._postOpeningPipelineAdmissionReleased, true);
  assert.equal(owner._openingLoadingAdmission, null);
});

test('an old paint cannot release a replacement launch, and a missing picture fails recoverably', () => {
  const state = { mode: 'flight', timeScale: 1, world: {}, render: { admissionRunGeneration: 1, worldSubmittedFrames: 0 } };
  const effects = createTimeEffects(state);
  const timers = [];
  let now = 0;
  const options = {
    timeoutMs: 20,
    now: () => now,
    schedule: (callback) => { timers.push(callback); return timers.length; }, cancel() {},
  };
  holdOpeningPresentationUntilPaint(state, effects, assert.fail, options);
  const oldRelease = state.render.releaseOpeningPresentationHold;
  state.render.admissionRunGeneration++;
  let failure;
  holdOpeningPresentationUntilPaint(state, effects, (error) => { failure = error; }, options);
  state.render.worldSubmittedFrames++;
  assert.equal(oldRelease(), false); assert.equal(state.timeScale, 0);
  now = 20;
  timers[1]();
  assert.match(failure.message, /Retry Launch/);
  assert.equal(state.timeScale, 1);
});

test('the first-picture deadline counts foreground time across hidden and resume transitions', () => {
  const state = { mode: 'flight', timeScale: 1, world: {}, render: { admissionRunGeneration: 1, worldSubmittedFrames: 0 } };
  const effects = createTimeEffects(state);
  const timers = [];
  const listeners = new Set();
  const visibilityTarget = {
    visibilityState: 'visible',
    addEventListener(_event, listener) { listeners.add(listener); },
    removeEventListener(_event, listener) { listeners.delete(listener); },
  };
  let lifecycleUnsubscribed = 0;
  const lifecyclePort = { subscribe() { return () => { lifecycleUnsubscribed++; }; } };
  let now = 0;
  let failure;
  const options = {
    timeoutMs: 10,
    now: () => now,
    visibilityTarget,
    lifecyclePort,
    schedule: (callback) => { timers.push(callback); return timers.length; },
    cancel() {},
  };
  const dispatchVisibility = () => { for (const listener of [...listeners]) listener(); };
  const runLatestTimer = () => timers.at(-1)();
  holdOpeningPresentationUntilPaint(state, effects, (error) => { failure = error; }, options);

  now = 5;
  visibilityTarget.visibilityState = 'hidden';
  dispatchVisibility();
  now = 100;
  timers[0]();
  runLatestTimer();
  assert.equal(failure, undefined, 'background time cannot fail the launch');

  visibilityTarget.visibilityState = 'visible';
  dispatchVisibility();
  now = 104;
  runLatestTimer();
  assert.equal(failure, undefined, 'only four resumed foreground milliseconds have elapsed');
  now = 105;
  runLatestTimer();
  assert.match(failure.message, /Retry Launch/);
  assert.equal(listeners.size, 0);
  assert.equal(lifecycleUnsubscribed, 1);
});

test('pending context recovery defers first-picture failure to the graphics recovery owner', () => {
  const state = {
    mode: 'flight',
    timeScale: 1,
    world: {},
    render: {
      admissionRunGeneration: 1,
      worldSubmittedFrames: 0,
      contextLost: true,
      contextRecovery: { pending: true, generation: 0 },
    },
  };
  const effects = createTimeEffects(state);
  const timers = [];
  let now = 0;
  let failure;
  const options = {
    timeoutMs: 10,
    now: () => now,
    schedule: (callback) => { timers.push(callback); return timers.length; },
    cancel() {},
  };
  const runLatestTimer = () => timers.at(-1)();
  holdOpeningPresentationUntilPaint(state, effects, (error) => { failure = error; }, options);

  now = 100;
  runLatestTimer();
  assert.equal(failure, undefined, 'context recovery remains the active failure authority');

  state.render.contextLost = false;
  state.render.contextRecovery.pending = false;
  state.render.contextRecovery.generation = 1;
  runLatestTimer();
  assert.equal(failure, undefined, 'the healthy foreground budget starts after recovery');
  now = 110;
  runLatestTimer();
  assert.match(failure.message, /Retry Launch/);
});

test('a queued stale first-picture deadline retires abandoned generation, world, or renderer ownership', () => {
  for (const mutate of [
    (state) => { state.render.admissionRunGeneration++; },
    (state) => { state.world = {}; },
    (state) => { state.render = { admissionRunGeneration: 2, worldSubmittedFrames: 0 }; },
  ]) {
    const state = { mode: 'flight', timeScale: 1, world: {}, render: { admissionRunGeneration: 1, worldSubmittedFrames: 0 } };
    const oldRender = state.render;
    const effects = createTimeEffects(state);
    const timers = [];
    const listeners = new Set();
    let lifecycleUnsubscribed = 0;
    let failures = 0;
    const visibilityTarget = {
      visibilityState: 'visible',
      addEventListener(_event, listener) { listeners.add(listener); },
      removeEventListener(_event, listener) { listeners.delete(listener); },
    };
    const lifecyclePort = { subscribe() { return () => { lifecycleUnsubscribed++; }; } };
    const cancel = holdOpeningPresentationUntilPaint(state, effects, () => { failures++; }, {
      timeoutMs: 20,
      visibilityTarget,
      lifecyclePort,
      schedule: (callback) => { timers.push(callback); return timers.length; },
      cancel() {},
    });
    mutate(state);
    timers[0]();
    cancel();
    assert.equal(failures, 0);
    assert.equal(effects.describeRequests()['runtime:first-picture'], undefined);
    assert.equal(listeners.size, 0);
    assert.equal(lifecycleUnsubscribed, 1);
    assert.equal(oldRender.releaseOpeningPresentationHold, null);
    assert.equal(oldRender.cancelOpeningPresentationHold, null);
  }
});

test('stale visibility and lifecycle callbacks retire their abandoned first-picture hold', () => {
  for (const dispatchStale of ['visibility', 'lifecycle']) {
    const state = { mode: 'flight', timeScale: 1, world: {}, render: { admissionRunGeneration: 1, worldSubmittedFrames: 0 } };
    const effects = createTimeEffects(state);
    const listeners = new Set();
    let lifecycleListener;
    let lifecycleUnsubscribed = 0;
    const visibilityTarget = {
      visibilityState: 'visible',
      addEventListener(_event, listener) { listeners.add(listener); },
      removeEventListener(_event, listener) { listeners.delete(listener); },
    };
    const lifecyclePort = {
      subscribe(listener) {
        lifecycleListener = listener;
        return () => { lifecycleUnsubscribed++; };
      },
    };
    holdOpeningPresentationUntilPaint(state, effects, assert.fail, {
      visibilityTarget,
      lifecyclePort,
      schedule: () => 1,
      cancel() {},
    });
    state.world = {};
    if (dispatchStale === 'visibility') {
      for (const listener of [...listeners]) listener();
    } else {
      lifecycleListener({ state: 'foreground-visible' });
    }
    assert.equal(effects.describeRequests()['runtime:first-picture'], undefined);
    assert.equal(listeners.size, 0);
    assert.equal(lifecycleUnsubscribed, 1);
  }
});

test('explicit cancellation retires its stale generation/world without clearing a replacement hold', () => {
  for (const replace of [
    (state) => { state.render.admissionRunGeneration++; },
    (state) => { state.world = {}; },
    (state) => { state.render = { admissionRunGeneration: 2, worldSubmittedFrames: 0 }; },
  ]) {
    const state = { mode: 'flight', timeScale: 1, world: {}, render: { admissionRunGeneration: 1 } };
    const effects = createTimeEffects(state);
    const options = { schedule: () => 1, cancel() {} };
    const oldRender = state.render;
    const cancelOld = holdOpeningPresentationUntilPaint(state, effects, assert.fail, options);
    replace(state); cancelOld();
    assert.equal(effects.describeRequests()['runtime:first-picture'], undefined);
    assert.equal(oldRender.releaseOpeningPresentationHold, null);
    holdOpeningPresentationUntilPaint(state, effects, assert.fail, options);
    cancelOld();
    assert.equal(effects.describeRequests()['runtime:first-picture'].scale, 0);
    state.render.cancelOpeningPresentationHold();
  }
});

test('the first-picture deadline does not expire while the armory intentionally freezes world submission', () => {
  const state = { mode: 'flight', timeScale: 1, world: {}, ui: { screenStack: ['crucibleDraft'] },
    render: { admissionRunGeneration: 1, worldSubmittedFrames: 0 } };
  const effects = createTimeEffects(state), timers = [];
  let now = 0, failure;
  holdOpeningPresentationUntilPaint(state, effects, error => { failure = error; }, {
    timeoutMs: 10, now: () => now, visibilityTarget: null, lifecyclePort: null,
    schedule(callback) { timers.push(callback); return timers.length; }, cancel() {},
  });
  try {
    now = 60000; timers.at(-1)();
    assert.equal(failure, undefined, 'browsing and fitting cannot fail an intentionally withheld world picture');
    assert.equal(state.timeScale, 0, 'the real first-picture hold still protects the spawn');
    state.ui.screenStack = []; timers.at(-1)();
    assert.equal(state.render.releaseOpeningPresentationHold(), false, 'closing the armory is not a world paint');
    now += 9; timers.at(-1)();
    assert.equal(failure, undefined, 'the unchanged rendering allowance begins when submission is possible');
    state.render.worldSubmittedFrames++;
    assert.equal(state.render.releaseOpeningPresentationHold(), true);
    assert.equal(state.timeScale, 1);
  } finally { state.render.cancelOpeningPresentationHold?.(); }
});

test('the first-picture deadline resumes bounded after an intervening menu freeze', () => {
  const state = { mode: 'flight', timeScale: 1, world: {}, ui: { screenStack: [] },
    render: { admissionRunGeneration: 1, worldSubmittedFrames: 0 } };
  const effects = createTimeEffects(state), timers = [];
  let now = 0, failure;
  holdOpeningPresentationUntilPaint(state, effects, error => { failure = error; }, {
    timeoutMs: 10, now: () => now, visibilityTarget: null, lifecyclePort: null,
    schedule(callback) { timers.push(callback); return timers.length; }, cancel() {},
  });
  try {
    now = 4; state.ui.screenStack.push('pause');
    now = 20; timers.at(-1)();
    assert.equal(failure, undefined, 'a freeze between timer deliveries cannot consume the remaining window');
    now = 200; state.ui.screenStack = []; timers.at(-1)();
    now = 209; timers.at(-1)();
    assert.equal(failure, undefined);
    now = 210; timers.at(-1)();
    assert.match(failure?.message || '', /first world picture.*Retry Launch/);
    assert.equal(state.timeScale, 1, 'a real missing world picture still fails recoverably');
  } finally { state.render.cancelOpeningPresentationHold?.(); }
});
