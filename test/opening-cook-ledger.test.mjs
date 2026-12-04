import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import * as THREE from 'three';

import { createAsteroidInstancePool, warmAsteroidInstanceKeys, warmAsteroidInstanceVariants } from '../src/render/asteroidInstancePool.js';
import {
  beginOpeningCookLedger,
  createPipelineAdmissionTracker,
  createSlicedYield,
  formatOpeningCookLedger,
  observePipelineAdmission,
  recordOpeningCookStep,
  waitForOpeningGpuResources,
} from '../src/render/pipelineReadiness.js';

const require = createRequire(import.meta.url);
const { parse: parseJs } = require(require.resolve('@babel/parser', {
  paths: [process.env.SPACEFACE_DEPS_ROOT || process.cwd()],
}));

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

test('field-stock specimens omit only the bare twins of exact mounted colored chunks', async () => {
  const source = await readFile(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const ast = parseJs(source, { sourceType: 'module' });
  const renderObject = ast.program.body.flatMap(node => node.declaration?.declarations ?? [])
    .find(node => node.id.name === 'render').init;
  const method = renderObject.properties.find(node => node.key?.name === '_runKeyedAsteroidSpecimenWarm');
  const warm = new Function('THREE', `return ({${source.slice(method.start, method.end)}})._runKeyedAsteroidSpecimenWarm`)(THREE);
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

test('a loading-deferred admission lane never flushes itself; only an explicit drain moves it', async () => {
  // The mechanism behind the 12 s + 6 s opening-cook timeouts: while loading defers auto-flush,
  // resumeAutoFlush() only re-polls the hold, so a compile an upgrade job awaits cannot settle
  // until someone captures and drains the lane.
  const batches = [];
  const tracker = createPipelineAdmissionTracker((subjects) => {
    batches.push(subjects.length);
    return Promise.resolve({ ok: true });
  }, {
    deferAutoFlush: () => true,
    scheduleResume: (callback) => setTimeout(callback, 1),
  });
  let settled = false;
  const compiled = tracker.compile({ id: 'ship_mule' }).then(() => { settled = true; });
  tracker.resumeAutoFlush();
  await wait(30);
  assert.equal(settled, false);
  assert.deepEqual(batches, []);
  assert.equal(tracker.queuedCount, 1);
  assert.equal(tracker.pendingCount, 1);
  assert.equal(tracker.settledCount, 0);

  const plan = tracker.capturePending();
  await tracker.waitForCaptured(plan);
  await compiled;
  assert.equal(settled, true);
  assert.deepEqual(batches, [1]);
  assert.equal(tracker.queuedCount, 0);
  assert.equal(tracker.pendingCount, 0);
  assert.equal(tracker.settledCount, 1);
});

test('one drain issues every queued admission as a single cohort', async () => {
  const batches = [];
  const tracker = createPipelineAdmissionTracker((subjects) => {
    batches.push(subjects.map((subject) => subject.id));
    return Promise.resolve();
  }, { deferAutoFlush: () => true });
  const compiles = ['a', 'b', 'c'].map((id) => tracker.compile({ id }));
  await tracker.waitForCaptured(tracker.capturePending());
  await Promise.all(compiles);
  assert.deepEqual(batches, [['a', 'b', 'c']]);
  assert.equal(tracker.settledCount, 3);
});

test('cook ledger rows carry wall ms, outcome, detail, and time since the cook began', async () => {
  const render = {};
  const ledger = beginOpeningCookLedger(render, 'opening');
  assert.equal(render.openingCookLedger, ledger);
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
  const line = formatOpeningCookLedger(render.openingCookLedger);
  assert.match(line, /^\[render\] opening ledger \d+ ms: live\.openingComposition \d+ms timeout \(pending=4,ids=323\/324\)/);
  assert.match(line, /lane samples 1$/);
  assert.doesNotMatch(line, /queued=3/);
});

test('the opening wait records how each gate ended', async () => {
  const state = {
    mode: 'loading',
    render: {
      prepareOpeningGpuResources: async () => ({ skipped: false }),
      prepareLiveSectorBeforeFlight: () => new Promise(() => {}),
    },
  };
  const info = console.info;
  const lines = [];
  console.info = (line) => { lines.push(line); };
  try {
    // presentBudgetMs: the live-sector gate's own ceiling is 120 s; shrink it so the timeout path runs in ms.
    assert.equal(await waitForOpeningGpuResources(state, 20, { presentBudgetMs: 20 }), false);
  } finally {
    console.info = info;
  }
  const steps = state.render.openingCookLedger.map((row) => `${row.step}:${row.outcome}`);
  assert.deepEqual(steps, [
    'begin:resolved',
    'wait.prepareOpeningGpuResources:resolved',
    'wait.prepareLiveSectorBeforeFlight:timeout',
  ]);
  // A cook that outlives the gate logs only when it really ends.
  assert.deepEqual(lines, []);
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

test('the live cook compiles its touch subjects as one cohort before drawing them', async () => {
  const renderer = await readFile(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const start = renderer.indexOf('state.render.cookLiveSceneGpu = async');
  const end = renderer.indexOf('state.render.prepareLiveSectorAfterJump = async', start);
  assert.ok(start >= 0 && end > start);
  const cook = renderer.slice(start, end);
  assert.match(cook,
    /beginScenePipelineReadinessBatch\(renderer\)[\s\S]*?await cohort\.drain\([\s\S]*?cohort\.close\(\);[\s\S]*?Promise\.allSettled\(issued\)[\s\S]*?cohort\.restoreEntryTarget\(\);[\s\S]*?touch\(subject\)/);
  assert.doesNotMatch(cook, /issued\.push\(await /, 'never await a compile inside the cohort issue loop');
});

test('the live-sector cook flushes the admission lane while it waits', async () => {
  const renderer = await readFile(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const start = renderer.indexOf('state.render.prepareLiveSectorBeforeFlight = async');
  const end = renderer.indexOf('state.render.cookLiveSceneGpu = async', start);
  assert.ok(start >= 0 && end > start);
  const cook = renderer.slice(start, end);
  assert.match(cook, /const flushPipelinesBehindShell = \(\) =>/);
  assert.match(cook, /if \(cookStale\(\) \|\| recook \|\| liveSectorPipelineFlush/);
  const reserveStart = cook.indexOf('startRunFlightReserveBehindShell();');
  const reserveAwait = cook.lastIndexOf('await (runFlightReservePromise || startRunFlightReserveBehindShell());');
  const openingWait = cook.indexOf('waitForOpeningCompositionSettled(state, {');
  const openingAwait = cook.indexOf('const opening = await openingPromise;');
  const broadCook = cook.indexOf('await state.render.cookLiveSceneGpu({');
  assert.ok(reserveStart > openingWait && reserveStart < openingAwait,
    'flight stock starts once opening-picture jobs are kicked, then overlaps their settle');
  // LOAD-1: the stock's own admissions then wait behind the opening picture's pending set
  // (bounded), so a first launch's player hull is not queued behind the wave's stock bodies.
  assert.match(cook, /_buildRunFlightReserve\(\s*cookStale,\s*flushPipelinesBehindShell,\s*\{ waitForOpening: true \}/,
    'LOAD-1: a first launch hands the opening picture the admission lane before stock');
  assert.ok(reserveAwait > broadCook,
    'the broad arena cook runs alongside the reserve instead of waiting for it');
  assert.ok(reserveAwait > openingAwait,
    'the veil still waits for the reserve promise started beside the arena cook');
  // Again takes the keep-GPU recook path: the sector is cooked but the run is new, so the run's
  // flight stock is rebuilt there too, behind the shell, before the rehearsal pass.
  const keepGpu = cook.slice(cook.indexOf('reattachResidentGpuMeshes(this);'), cook.indexOf("reason: 'session-recook-keep-gpu'"));
  assert.match(keepGpu, /const recookFlightReserve = observePipelineAdmission\(this\._buildRunFlightReserve\(recookStale,/);
  assert.ok(keepGpu.indexOf('const recookFlightReserve') < keepGpu.indexOf('this._drainPendingMeshBuilds();')
    && keepGpu.indexOf('await recookFlightReserve;') > keepGpu.indexOf('live.sessionRecookRehearsal'),
    'the same-sector recook overlaps stock with mesh rebuilds and the rehearsal, then waits for it');
  const payloadCensus = keepGpu.slice(keepGpu.indexOf('const censusStarted = recookNow();'),
    keepGpu.indexOf("recordOpeningCookStep(state.render, 'live.sessionRecookPayloadCensus'"));
  assert.doesNotMatch(payloadCensus, /await admissionPaceYield/,
    'the hidden restart census finishes synchronously instead of turning each cooperative yield into a frame of gate time');
  assert.match(payloadCensus, /if \(recookStale\(\)\) return \{ skipped: true, reason: 'sector-superseded' \}/);
  // Both waits share the openingLoadPolicy ceiling (COMPOSITION_SETTLE_MS=12000 — PR #444's
  // A/B kept the 12 s settle), still bounded by the cook's own remaining window.
  const settleWaits = cook.match(/timeoutMs: Math\.min\(loadPolicy\.compositionSettleMs, remainingMs\(\)\),\s*yieldToMain: yieldAndFlushLiveSectorGpu/g);
  assert.equal(settleWaits && settleWaits.length, 2, 'settle and upgrade-idle waits share the policy ceiling');
  // PR #218 moved the stale-material settle onto the sliced lane: its cap is a
  // deadlineMs argument and, in the loading shell, the yield is the createSlicedYield twin (it takes a frame
  // budget so stragglers share frames; the jump shell keeps the plain flush-per-item yield).
  assert.match(cook, /deadlineMs: Math\.min\(6000, remainingMs\(\)\)/);
  assert.match(cook, /\(state\.mode === 'loading' \|\| state\.render\?\.flightVeilHoldsSim === true\)\s*\?\s*createSlicedYield\(yieldAndFlushLiveSectorGpu, \{[\s\S]*?\}\)\s*:\s*yieldAndFlushLiveSectorGpu/);
});

test('settled Swarm composition advances the cook while the general upgrade queue drains', async () => {
  const renderer = await readFile(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const start = renderer.indexOf('const openingPromise = recook');
  const end = renderer.indexOf('if (!recook && this._sectorArchetypeBank', start);
  assert.ok(start >= 0 && end > start);
  const driveEarlyCook = new Function('fixture', `
    const { state, waitForOpeningCompositionSettled, waitForAuthoredUpgradeQueueIdle,
      observePipelineAdmission, startRunFlightReserveBehindShell, recordOpeningCookStep,
      survivalRunHoldsArena } = fixture;
    const recook = false, scene = {}, renderer = {}, liveStepStarted = 0;
    const cookStale = () => false, remainingMs = () => 12000;
    const yieldAndFlushLiveSectorGpu = async () => {};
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
      startRunFlightReserveBehindShell() {},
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

test('settled Swarm overlaps the ambient pipeline drain and records its real outcome', async () => {
  const renderer = await readFile(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const start = renderer.indexOf('const pendingPipelinesStarted = prepareNow();');
  const end = renderer.indexOf('liveStepStarted = prepareNow();', start);
  assert.ok(start >= 0 && end > start);
  const driveDrain = new Function('fixture', `
    const { state, recook, deferUpgradeIdle, cookStale, observePipelineAdmission,
      recordOpeningCookStep } = fixture;
    const cookSuperseded = Symbol();
    const prepareNow = () => 10, remainingMs = () => 7000;
    return (async () => { ${renderer.slice(start, end)} })();
  `);

  async function run({ overlap, failure = false, superseded = false }) {
    const { promise, resolve, reject } = Promise.withResolvers();
    const receipts = [];
    const observed = [];
    let stale = false;
    let timeoutMs;
    let advanced = false;
    const state = { render: { drainPendingPipelineAdmissions(options) {
      assert.equal(options.stale(), false);
      timeoutMs = options.timeoutMs;
      return promise;
    } } };
    const work = driveDrain({
      state,
      recook: false,
      deferUpgradeIdle: overlap,
      cookStale: () => stale,
      observePipelineAdmission(work) { observed.push(observePipelineAdmission(work)); },
      recordOpeningCookStep: (_render, step, started, outcome, detail) => receipts.push({ step, started, outcome, ...detail }),
    }).then(() => { advanced = true; });
    await new Promise(setImmediate);
    assert.equal(timeoutMs, 4000);
    assert.equal(advanced, overlap);
    assert.equal(observed.length, Number(overlap));
    assert.deepEqual(receipts, []);
    stale = superseded;
    if (failure) reject(new Error('ambient compile failed'));
    else resolve({ timedOut: true, capturedCount: 33, remainingCount: 32 });
    await work;
    await Promise.all(observed);
    return receipts;
  }

  for (const overlap of [true, false]) {
    assert.deepEqual(await run({ overlap }), [{
      step: 'live.pendingPipelines', started: 10, outcome: 'timeout',
      captured: 33, remaining: 32, overlapped: overlap || undefined, error: undefined,
    }]);
  }
  assert.deepEqual(await run({ overlap: true, failure: true }), [{
    step: 'live.pendingPipelines', started: 10, outcome: 'error',
    captured: undefined, remaining: undefined, overlapped: true, error: 'ambient compile failed',
  }]);
  assert.deepEqual(await run({ overlap: true, superseded: true }), []);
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

  async function runRockPoolsCase({ withLeafRoot = true, failAdmit = false } = {}) {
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
      render: { openingCookLedger: [] },
      run: { kind: 'survival', phase: 'active' },
    };
    const scene = { environment: {}, children: [], add() {}, remove() {}, traverse() {} };
    const renderer = {
      properties: { get: () => ({}) },
      getRenderTarget: () => null,
      setRenderTarget() {},
      compile() {},
      compileAsync: async () => {},
    };
    const env = new Proxy({
      state, scene, renderer, cam: { obj: {} }, THREE: {},
      POST_PROCESS_ROUTE: { BLOOM: 'bloom', GRAPH: 'graph' },
      captureLiveSectorCookStale: () => () => false,
      resolveWorldPresentationEntity: () => null,
      collectFirstFlightCookEntitiesSteps: () => (function* () { return []; })(),
      collectFirstFlightCookEntities: () => [],
      collectFirstFlightEffectRootsSteps: () => (function* () { return []; })(),
      collectFirstFlightEffectRoots: () => [],
      collectPreparedAuthoredCompileRoots: () => [],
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
      collectFirstFlightLayerDrawablesSteps: () => (function* () { return []; })(),
      collectFirstFlightLayerDrawables: () => [],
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
      collectCompileSubjectsPaced: async () => [],
      materialHasCompiledProgram: (material) => material === readyMat,
      uniqueAdmissionUnits: (subjects, { start = 0, end = subjects.length, seenMaterials = new Set() } = {}) => {
        const out = [];
        for (const subject of subjects.slice(start, end)) {
          if (!subject?.material || seenMaterials.has(subject.material)) continue;
          seenMaterials.add(subject.material);
          out.push(subject);
        }
        return { programSubjects: out, geometrySubjects: [] };
      },
      admitOpeningUnitsAcrossSlices: async ({ units, compileOne }) => {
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
      openingCompileIssueKey: () => 'k',
      beginScenePipelineReadinessBatch: () => ({ drain: async () => {}, close() {}, restoreEntryTarget() {} }),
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
      _compilePostRoute: async () => ({}),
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
      present: false,
      skipBuffers: true,
      holdLeftoverFx: true,
      warmFirstFlightFx: true,
      deadlineMs: 120000,
    });
    return { result, fieldStockWarmOptions, rockPoolsStep: recorded.find((entry) => entry.step === 'cook.rockPools') };
  }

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
