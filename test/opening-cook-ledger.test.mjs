import { stageLoadSession } from '../src/core/loadSession.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import * as THREE from 'three';
import { collectAdmissionUnitsPaced, admitOpeningUnitsAcrossSlices } from '../src/render/residencyManager.js';

import { createAsteroidInstancePool, warmAsteroidInstanceKeys, warmAsteroidInstanceVariants } from '../src/render/instanceLayer/instanceLayer.js';
import { render as renderSystem } from '../src/render/renderer.js';
import { holdStaticBatchGeometry } from '../src/render/staticBatchGeometryCache.js';
import {
  beginOpeningCookLedger,
  createSlicedYield,
  formatOpeningCookLedger,
  observePipelineAdmission,
  recordOpeningCookStep,
  waitForOpeningGpuResources,
} from '../src/render/pipelineReadiness.js';
import { getLoadSession } from '../src/core/loadSession.js';

const require = createRequire(import.meta.url);
const { parse: parseJs } = require(require.resolve('@babel/parser', {
  paths: [process.env.SPACEFACE_DEPS_ROOT || process.cwd()],
}));

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

test('field-stock specimens omit only the bare twins of exact mounted colored chunks', async () => {
  const warm = renderSystem._runKeyedAsteroidSpecimenWarm;
  const scene = new THREE.Scene();
  const pool = createAsteroidInstancePool(scene);
  const geometry = new THREE.BoxGeometry();
  const materials = Array.from({ length: 5 }, () => new THREE.MeshStandardMaterial());
  const [common, keyed, missing, detached, uncolored] = materials.map(material => ({ geometry, material }));
  common.variant = 0;
  const bucketMesh = res => pool.keyed.get(`${res.geometry.uuid}|${res.material.uuid}`).mesh;
  warmAsteroidInstanceVariants(pool, [common]);
  warmAsteroidInstanceKeys(pool, [keyed, detached, uncolored]);
  scene.remove(bucketMesh(detached));
  bucketMesh(uncolored).instanceColor = null;
  const differentlyLit = { ...keyed, receiveShadow: false };
  const resources = [common, keyed, missing, detached, uncolored, differentlyLit];
  const calls = [];
  const owner = { scene, _meshes: new Map(), _asteroidInstancePool: pool, state: { mode: 'loading', render: {
    compileObjectPipelines(root) {
      calls.push(root.children.map(mesh => ({ material: materials.indexOf(mesh.material), instanced: mesh.isInstancedMesh === true,
        cast: mesh.castShadow, receive: mesh.receiveShadow, color: mesh.instanceColor ?? null })));
    },
  } } };
  try {
    await warm.call(owner, resources, { reuseFieldStockPool: true });
    await warm.call(owner, resources);
    const expected = resources.map(res => ({ material: materials.indexOf(res.material), instanced: false,
      cast: res.castShadow !== false, receive: res.receiveShadow !== false, color: null }));
    assert.deepEqual(calls[0].filter(mesh => !mesh.instanced), expected, 'every direct variant is still warmed');
    assert.deepEqual(calls[0].filter(mesh => mesh.instanced), expected.slice(2).map(mesh => ({ ...mesh, instanced: true })),
      'missing, detached, uncolored and differently lit variants keep the original bare twin');
    assert.deepEqual(calls[1].filter(mesh => mesh.instanced), expected.map(mesh => ({ ...mesh, instanced: true })),
      'other callers still warm every instanced twin');
  } finally {
    pool.dispose();
    geometry.dispose();
    materials.forEach(material => material.dispose());
  }
});

test('an opening specimen borrows merged geometry until its pending compile settles', async () => {
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshStandardMaterial();
  const release = holdStaticBatchGeometry(geometry);
  let disposed = 0;
  geometry.addEventListener('dispose', () => { disposed++; });
  let settle;
  const pendingCompile = new Promise(resolve => { settle = resolve; });
  const owner = {
    scene: new THREE.Scene(), _meshes: new Map(),
    state: { mode: 'loading', render: { compileObjectPipelines: () => pendingCompile } },
  };
  const warming = renderSystem._runKeyedAsteroidSpecimenWarm.call(owner, [{ geometry, material }]);
  release();
  assert.equal(disposed, 0);
  settle();
  await warming;
  assert.equal(disposed, 1);
  material.dispose();
});

test('cook ledger rows carry wall ms, outcome, detail, and time since the cook began', async () => {
  const render = {};
  const ledger = beginOpeningCookLedger(render, 'opening');
  assert.equal(getLoadSession(render).census.cookLedger, ledger);
  const started = performance.now();
  await wait(5);
  const row = recordOpeningCookStep(render, 'live.openingComposition', started, 'timeout', {
    pending: 4,
    ids: '323/324',
    ignored: undefined,
  });
  assert.equal(row.step, 'live.openingComposition');
  assert.equal(row.outcome, 'timeout');
  assert.ok(row.ms >= 4, `ms ${row.ms}`);
  assert.ok(row.t >= row.ms - 1);
  assert.equal(row.pending, 4);
  assert.equal('ignored' in row, false);
  recordOpeningCookStep(render, 'lane', NaN, 'sample', { queued: 3 });
  const line = formatOpeningCookLedger(getLoadSession(render).census.cookLedger);
  assert.match(line, /^\[render\] opening ledger \d+ ms: live\.openingComposition \d+ms timeout \(pending=4,ids=323\/324\)/);
  assert.match(line, /lane samples 1$/);
  assert.doesNotMatch(line, /queued=3/);
});

test('a sliced yield lets small items share a frame and always yields when forced', async () => {
  let clock = 0;
  let frames = 0;
  const sliced = createSlicedYield(async () => { frames += 1; }, { sliceMs: 8, now: () => clock });
  clock = 3;
  assert.equal(await sliced(), false);
  clock = 7;
  assert.equal(await sliced(), false);
  clock = 9;
  assert.equal(await sliced(), true);
  assert.equal(frames, 1);
  clock = 10;
  assert.equal(await sliced(), false, 'a new slice starts after the real yield');
  assert.equal(await sliced(true), true);
  assert.equal(frames, 2);
  assert.equal(sliced.yields, 2);
});

test('the live-sector cook yields to the browser while the context table links once', async () => {
  const renderer = await readFile(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const start = renderer.indexOf('state.render.prepareLiveSectorBeforeFlight = async');
  const end = renderer.indexOf('state.render.prepareOpeningGpuResources =', start);
  assert.ok(start >= 0 && end > start);
  const cook = renderer.slice(start, end);
  assert.doesNotMatch(cook, /flushPipelinesBehindShell|drainPendingPipelineAdmissions/);
  assert.match(cook, /yieldToMain: yieldLiveSectorGpu/);
  const openingWait = cook.indexOf('waitForOpeningCompositionSettled(state, {');
  assert.ok(openingWait >= 0);
  // There is no flight-stock reserve: the run's cast is the Plan the veil already waited on. The
  // only proof the cook still names is the lean manifest proof, started once per run.
  assert.equal(cook.includes('_buildRunFlightReserve'), false);
  assert.equal(cook.includes('runFlightReservePromise'), false);
  // Again takes the keep-GPU recook path: the sector is cooked but the run is new, so the lean
  // manifest proof is named there too, before the rehearsal pass.
  const keepGpu = cook.slice(cook.indexOf('reattachResidentGpuMeshes(this);'), cook.indexOf("reason: 'session-recook-keep-gpu'"));
  assert.match(keepGpu, /const recookManifestProof = observePipelineAdmission\(this\._settleLeanManifestProof\(recookStale\)/);
  const reserveAt = keepGpu.indexOf('const recookManifestProof');
  const drainAt = keepGpu.indexOf('this._drainMeshBuildQueue(64);');
  const yieldAt = keepGpu.indexOf('await yieldToBrowser();', drainAt);
  const joinAt = keepGpu.indexOf('await recookManifestProof;');
  const payloadsAt = keepGpu.indexOf("'live.sessionRecookPayloads'");
  const rehearsalAt = keepGpu.indexOf('live.sessionRecookRehearsal');
  assert.ok(reserveAt >= 0 && drainAt > reserveAt && yieldAt > drainAt,
    'the same-sector recook starts the proof, then drains mesh rebuilds in loading-sized cohorts with a browser yield');
  assert.equal(keepGpu.includes('this._drainPendingMeshBuilds();'), false,
    'the recook no longer drains with the per-frame runtime budget');
  assert.ok(joinAt > payloadsAt && joinAt < rehearsalAt,
    'the proof is joined once before the exact census so producer program keys cannot drift');
  assert.ok(keepGpu.lastIndexOf('await recookManifestProof;') > rehearsalAt,
    'the proof is awaited again after the rehearsal, before the admission mode is restored');
  assert.match(cook, /timeoutMs: loadPolicy\.compositionSettleMs/);
});

test('settled Swarm composition advances the cook while the general upgrade queue drains', async () => {
  const renderer = await readFile(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const start = renderer.indexOf('const openingPromise = waitForOpeningCompositionSettled');
  const end = renderer.indexOf('if (this._sectorArchetypeBank', start);
  assert.ok(start >= 0 && end > start);
  const driveEarlyCook = new Function('fixture', `
    const { state, waitForOpeningCompositionSettled, waitForAuthoredUpgradeQueueIdle,
      observePipelineAdmission, startLeanManifestProof, recordOpeningCookStep,
      survivalRunHoldsArena } = fixture;
    const scene = {}, renderer = {}, liveStepStarted = 0;
    const cookStale = () => false, remainingMs = () => 12000;
    const yieldLiveSectorGpu = async () => {};
    const loadPolicy = { compositionSettleMs: 12000 };
    return (async () => { ${renderer.slice(start, end)} return upgrades; })();
  `);

  async function run({ survival, settled }) {
    const { promise: queue, resolve: finishQueue } = Promise.withResolvers();
    const observed = [];
    const state = { render: {} };
    let advanced = false;
    const work = driveEarlyCook.call({ _meshes: new Map() }, {
      state,
      waitForOpeningCompositionSettled: async () => ({ settled, pending: settled ? 0 : 1 }),
      waitForAuthoredUpgradeQueueIdle: () => queue,
      observePipelineAdmission: (promise) => observed.push(promise),
      startLeanManifestProof() {},
      recordOpeningCookStep() {},
      survivalRunHoldsArena: () => survival,
    }).then((receipt) => { advanced = true; return receipt; });
    await new Promise(setImmediate);
    const advancedWhileQueuePending = advanced;
    finishQueue({ idle: true, pending: 0, inFlight: 0, compiling: false });
    const receipt = await work;
    assert.ok(observed.includes(queue), 'the owner still observes the queue pump');
    if (survival && settled) assert.deepEqual(receipt, { skipped: true, reason: 'survival-boundary-settle' });
    else assert.equal(receipt.idle, true);
    return advancedWhileQueuePending;
  }

  const settledSwarm = await run({ survival: true, settled: true });
  const pendingSwarm = await run({ survival: true, settled: false });
  const settledAdventure = await run({ survival: false, settled: true });
  assert.deepEqual({ settledSwarm, pendingSwarm, settledAdventure },
    { settledSwarm: true, pendingSwarm: false, settledAdventure: false });
});

test('Swarm records the actual program table size before its binding snapshot', async () => {
  // The GPU-residency pass moved out of renderer.js into openingGpuResources.js
  // (c3bf02118d, "Share opening and sector GPU captures..."); the recorded order is
  // unchanged there: finish the table, record its size, then capture the snapshot.
  const openingGpu = await readFile(new URL('../src/render/openingGpuResources.js', import.meta.url), 'utf8');
  assert.match(openingGpu, /const programs = await flightPrograms\(\);\s*recordOpeningCookStep\(state.render, 'opening\.programTable'[\s\S]*?programs: programs\.size/);
});

test('cookLiveSceneGpu records cook.rockPools across populated, empty, and failing pool passes', async () => {
  // SWARM-LAUNCH-1 regression: rockReadySkips / rockIssued* were block-scoped inside the
  // cook.rockPools try block and read outside both the try and if blocks at recordOpeningCookStep,
  // throwing ReferenceError: rockReadySkips is not defined on every Swarm round-1 launch.
  const rendererSource = await readFile(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const ast = parseJs(rendererSource, { sourceType: 'module' });
  let gpuNode = null;
  (function walk(node) {
    if (!node || typeof node !== 'object' || gpuNode) return;
    if (node.type === 'AssignmentExpression' && node.left?.property?.name === 'cookLiveSceneGpu') {
      gpuNode = node.right;
      return;
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(walk);
      else if (value && typeof value === 'object' && value.type) walk(value);
    }
  })(ast);
  assert.ok(gpuNode, 'cookLiveSceneGpu assignment must exist in src/render/renderer.js');
  const gpuCode = rendererSource.slice(gpuNode.start, gpuNode.end);

  async function runRockPoolsCase({ withLeafRoot = true, failAdmit = false, present = false } = {}) {
    const calls = [];
    const exemplars = ['pilot', 'twin', 'nav'].map(name => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
      mesh.name = name;
      return mesh;
    });
    const linked = new Set([exemplars[2].material]);
    const program = { isReady: () => true };
    const recorded = [];
    let fieldStockWarmOptions = null;
    const coldMat = { name: 'ColdRockMat' };
    const readyMat = { name: 'ReadyRockMat' };
    const leafRoot = { name: 'SF_AsteroidLeafWarm', visible: false, parent: null };
    const coldSubject = { name: 'RockCold', parent: leafRoot, material: coldMat };
    const readySubject = { name: 'RockReady', parent: leafRoot, material: readyMat };
    const state = {
      mode: 'loading',
      entities: new Map(),
      entityList: [],
      world: { currentSectorId: 'sector_helios_prime', asteroidField: { rocks: [] } },
      render: stageLoadSession({ 'census.cookLedger': [] }),
      run: { kind: 'survival', phase: 'active' },
    };
    const scene = { environment: {}, children: [], add() {}, remove() {}, traverse() {} };
    const renderer = {
      properties: { get: m => linked.has(m) ? { currentProgram: program } : {} },
      getRenderTarget: () => null,
      setRenderTarget() {},
      compile() {},
      compileAsync: async () => {},
    };
    const env = new Proxy({
      state, scene, renderer, cam: { obj: {} }, THREE: {},
      POST_PROCESS_ROUTE: { BLOOM: 'bloom', GRAPH: 'graph' }, getLoadSession,
      captureLiveSectorCookStale: () => () => false,
      resolveWorldPresentationEntity: () => null,
      collectFirstFlightCookEntitiesSteps: () => (function* () { return []; })(),
      collectFirstFlightCookEntities: () => [],
      collectFirstFlightEffectRoots: () => [],
      collectPreparedAuthoredCompileRoots: () => present ? exemplars : [],
      buildOpeningSubmissionPlanSteps: function* () { return null; },
      skipPreparedForSlice: () => null,
      collectAdmissionUnitsPaced,
      materialNeedsShadowVariant: () => false,
      programWrapperDead: () => false,
      rememberTouch: () => {},
      collectInstancePoolCompileRootsSteps: () => (function* () { return []; })(),
      collectInstancePoolCompileRoots: () => [],
      bindEnvironmentToStandardMaterialsSteps: () => (function* () {})(),
      bindEnvironmentToStandardMaterials: () => {},
      createSlicedYield: () => Object.assign(async () => false, { yields: 0 }),
      yieldToBrowser: async () => {},
      yieldBufferFrame: async () => {},
      syncVisiblePointLightBudget: () => {},
      armAdmissionShadows: () => () => {},
      restartCookStretchAfterFrame: () => {},
      paceEpochNow: () => -1,
      pacedFrameSpend: () => 0,
      PACED_FRAME_BUDGET_MS: 8,
      notePacedFrameSpend: () => {},
      openingLoadPolicy: () => ({ geometryBatchDrawables: 4, textureBatch: {} }),
      shouldAwaitOpeningGpuCook: () => true,
      survivalRunHoldsArena: () => true,
      isInitialAuthoredCompositionEntity: () => false,
      cookPoolCompileRoots: async () => [],
      buildAsteroidLeafWarmGroup: () => {
        if (!withLeafRoot) throw new Error('skip-leaf-root');
        return leafRoot;
      },
      revealSubjectForCompileSteps: () => (function* () { return { restore() {}, restoreSteps: null }; })(),
      revealSubjectForCompile: () => () => {},
      prepareStartupGpuResidency: async () => ({ textures: 0 }),
      recordOpeningCookStep: (_r, step, _s, outcome, extra) => { recorded.push({ step, outcome, extra }); },
      registerAsteroidBaseLeaf: () => {},
      asteroidPoolCensusKeys: () => [],
      asteroidFirstFlightCookKey: () => 'ast|0',
      reserveAsteroidInstanceCapacity: () => {},
      GOVERNOR_RESIDENCY_BYTE_CEILING: 1e9,
      warmAsteroidInstanceVariants: () => {},
      asteroidLeafResources: () => ({}),
      warmAsteroidInstanceKeys: () => {},
      asteroidPoolWarmResources: () => [],
      collectAsteroidInstancePoolRoots: () => [],
      collectInstancePoolCompileRootsAndSubjectsSteps: () => (function* () {
        return { roots: [], subjects: withLeafRoot ? [coldSubject, readySubject] : [] };
      })(),
      collectInstancePoolCompileRootsAndSubjects: () => ({
        roots: [],
        subjects: withLeafRoot ? [coldSubject, readySubject] : [],
      }),
      collectCompileSubjectsPaced: async root => exemplars.includes(root) ? [root] : [],
      materialHasCompiledProgram: material => material === readyMat || linked.has(material),
      admitOpeningUnitsAcrossSlices: async options => {
        if (options.programAtTouch) return admitOpeningUnitsAcrossSlices(options);
        const { units, compileOne } = options;
        if (failAdmit) throw new Error('synthetic-pool-failure');
        for (const subject of units.programSubjects) await compileOne(subject);
        return {
          subjects: units.programSubjects.length,
          issued: 1,
          issueDedupeSkips: 0,
          touched: 0,
          timing: { issueMs: 1, drainMs: 0, touchMs: 0 },
        };
      },
      openingCompileIssueKey: subject => subject.name === 'nav' ? 'nav' : 'shared',
      beginScenePipelineReadinessBatch: () => ({
        drain() { calls.push('drain'); return { programs: 0 }; },
        close() { calls.push('close'); },
        restoreEntryTarget() { calls.push('restore'); },
      }),
      materialList: (subject) => (subject && subject.material ? [subject.material] : []),
      stampSubjectEnvAsync: async () => {},
      driveCompileShadowDepthPipelines: async () => ({ skipped: true }),
      captureObjectHome: () => ({}),
      restoreObjectHome: () => {},
      stormWarn: () => {},
      laneWarn: () => {},
      noteLaneFault: () => {},
      closeCookStepsIter: () => {},
      runCookSyncTwin: (_l, fn) => fn(),
      paceCookStretch: async () => {},
      mintTouchDrawableSession: async () => ({}),
      touchExactTargetSubject: () => ({}),
      touchExactTargetSubjects: () => ({}),
      bufferYieldStats: { count: 0, ms: 0 },
      gpu: { software: false },
      compileScenePipelinesForRenderTarget: async () => {},
    }, {
      has: (target, key) => key in target || key in globalThis,
      get: (target, key) => (key === Symbol.unscopables ? undefined : (key in target ? target[key] : globalThis[key])),
    });
    const owner = {
      state, scene, renderer, cam: { obj: {} },
      _meshes: new Map(), _rosterPrewarmRoots: [], _asteroidInstancePool: {},
      _bakeEnv() {}, _selectPostRoute: () => 'bloom',
      _compilePostRoute: async (_route, subject) => {
        calls.push('link ' + subject.name);
        linked.add(subject.material);
        return {};
      },
      _touchPostRoute: (_route, subjects) => {
        for (const subject of [subjects].flat()) calls.push('draw ' + subject.name);
        return {};
      },
      _shadowDepthLight: () => null, _shadowDepthEnabled: () => false,
      _depthCollectLightSig: () => 'sig',
      _startDeferredWarmDecodes() {},
      _beginCrucibleBoundedRosterWarm: () => null,
      _finishCrucibleBoundedRosterWarm: async () => {},
      _runKeyedAsteroidSpecimenWarm: async (_resources, options) => { fieldStockWarmOptions = options; },
      _runBroodRemainSpecimenWarm: async () => {},
      _noteShadowMeshAdded() {}, _noteShadowMeshRemoved() {},
      _openingTouchCompile: async () => ({}),
    };
    const cookLiveSceneGpu = new Function('env', `with (env) { return (${gpuCode}); }`).call(owner, env);
    const result = await cookLiveSceneGpu({
      present,
      skipBuffers: true,
      holdLeftoverFx: true,
      warmFirstFlightFx: true,
      deadlineMs: 120000,
    });
    return { result, calls, fieldStockWarmOptions, rockPoolsStep: recorded.find((entry) => entry.step === 'cook.rockPools') };
  }

  const picture = await runRockPoolsCase({ present: true, withLeafRoot: false });
  assert.deepEqual(picture.calls, ['link pilot', 'link twin', 'drain', 'close', 'restore', 'draw pilot', 'draw twin', 'draw nav'],
    'bind both fresh materials even with identical shader keys, skip the resident one and restore the target before all three draws');
  assert.equal(picture.result.present.subjects, 3);
  const populated = await runRockPoolsCase({ withLeafRoot: true, failAdmit: false });
  assert.equal(populated.result.skipped, false);
  assert.equal(populated.fieldStockWarmOptions?.reuseFieldStockPool, true, 'the field-stock cook opts into its own mounted chunks');
  assert.equal(populated.rockPoolsStep?.outcome, 'resolved');
  assert.equal(populated.rockPoolsStep?.extra.readySkips, 1);
  assert.equal(populated.rockPoolsStep?.extra.issuedCold, 1);
  assert.equal(populated.rockPoolsStep?.extra.issuedWarmVariant, 0);
  assert.equal(populated.rockPoolsStep?.extra.issuedRoots, 'SF_AsteroidLeafWarm:1');

  const empty = await runRockPoolsCase({ withLeafRoot: false, failAdmit: false });
  assert.equal(empty.rockPoolsStep?.outcome, 'skipped');
  assert.equal(empty.rockPoolsStep?.extra.readySkips, 0);
  assert.equal(empty.rockPoolsStep?.extra.issuedRoots, undefined);

  const failed = await runRockPoolsCase({ withLeafRoot: true, failAdmit: true });
  assert.equal(failed.rockPoolsStep?.outcome, 'error');
  assert.equal(failed.rockPoolsStep?.extra.readySkips, 0);
});
