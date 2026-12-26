import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { stubCanvas } from './helpers/canvasStub.mjs';
import { createFlightCook } from '../src/render/flightCook.js';
import { bindResidencyDevice } from '../src/render/contextResourceLifecycle.js';
import { createResidencyPlanTable } from '../src/render/residency/planTable.js';
import { captureGpuResidencyPass } from '../src/render/residencyManager.js';

import { createAsteroidInstancePool, warmAsteroidInstanceKeys, warmAsteroidInstanceVariants } from '../src/render/instanceLayer/instanceLayer.js';
import { render as renderSystem } from '../src/render/renderer.js';
import { holdStaticBatchGeometry } from '../src/render/staticBatchGeometryCache.js';
import {
  beginOpeningCookLedger,
  createSlicedYield,
  formatOpeningCookLedger,
  observePipelineAdmission,
  precompileFlightTable,
  recordOpeningCookStep,
} from '../src/render/pipelineReadiness.js';
import { getLoadSession } from '../src/core/loadSession.js';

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
    'the proof settles before the recook hands its rehearsal to the first-picture owner');
  assert.equal(keepGpu.lastIndexOf('await recookManifestProof;'), joinAt,
    'the run joins its manifest proof once');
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
    let earlyPumpStale;
    const work = driveEarlyCook.call({ _meshes: new Map() }, {
      state,
      waitForOpeningCompositionSettled: async () => ({ settled, pending: settled ? 0 : 1 }),
      waitForAuthoredUpgradeQueueIdle: (_scene, { stale }) => {
        earlyPumpStale = stale;
        assert.equal(stale(), false, 'the early pump starts alongside composition');
        return queue;
      },
      observePipelineAdmission: (promise) => observed.push(promise),
      startLeanManifestProof() {},
      recordOpeningCookStep() {},
      survivalRunHoldsArena: () => survival,
    }).then((receipt) => { advanced = true; return receipt; });
    await new Promise(setImmediate);
    const advancedWhileQueuePending = advanced;
    assert.equal(earlyPumpStale(), survival && settled, 'only a successful Swarm handoff retires the early pump');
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

// The scene and dormant rock chunks now share one program table. Exercise the
// actual roster, uploads, binding selection and ledger with only the driver faked.
function openingCook(t, { rocks = false, failCompile = false } = {}) {
  if (rocks && !globalThis.document) {
    globalThis.document = { createElement: stubCanvas };
    t.after(() => { delete globalThis.document; });
  }
  const state = { mode: 'loading', run: { kind: 'survival', phase: 'active' },
    world: { currentSectorId: 'sector_helios_prime' }, entities: new Map(), entityList: [], render: {} };
  const scene = new THREE.Scene();
  const pool = rocks ? createAsteroidInstancePool(scene) : null;
  const target = new THREE.WebGLRenderTarget(2, 2);
  const gl = { isContextLost: () => false };
  const bindings = [];
  const touched = [];
  const program = { program: {}, isReady: () => true, getUniforms() {} };
  let output = null, disposed = 0, rested = 0;
  const renderer = {
    domElement: new EventTarget(), info: { programs: [] }, properties: new WeakMap(),
    extensions: { get: () => ({}) }, getContext: () => gl,
    getRenderTarget: () => output, setRenderTarget(value) { output = value; },
    initTexture() {}, initGeometryBuffers() {}, render() {},
    compile(view, camera, lights, selected) {
      assert.ok(output === target && lights === scene, 'compile on the flight target with scene lighting');
      view.traverse(draw => bindings.push(draw));
      if (failCompile) throw new Error('synthetic-pool-failure');
      selected.add(program);
      if (!renderer.info.programs.length) renderer.info.programs.push(program);
    },
  };
  renderer.compile.collectsPrograms = true;
  bindResidencyDevice(renderer, createResidencyPlanTable(), {
    state, rendererGeneration: 1, getTarget: () => target,
  });
  state.render.restLiveFlightEffectsAfterCook = () => rested++;
  const owner = {
    state, renderer, _renderGraph: { sceneTarget: target }, _meshes: new Map(),
    _rosterPrewarmRoots: [], _asteroidInstancePool: pool,
    _bakeEnv() {}, _beginCrucibleBoundedRosterWarm: () => null,
    _shadowDepthLight: () => null, _shadowDepthEnabled: () => false,
    _runBroodRemainSpecimenWarm(options) { assert.equal(options.reuseFieldStockPool, true); },
  };
  const flight = createFlightCook(owner, {
    state, renderer, scene, cam: { obj: new THREE.PerspectiveCamera() },
    captureLiveSectorCookStale: () => () => false,
    rendererGenerationIsActive: () => true,
    resolveWorldPresentationEntity: (_, id) => state.entities.get(id),
    createOpeningSpecimenCohort: () => ({ leaves: [], dispose() { disposed++; } }),
    mintTouchDrawableSession: () => ({}),
    warmOpeningShadowPipelines: () => ({}),
    touchExactTargetSubjects(draws) {
      assert.ok(output === null, 'the program table must release the flight target before exact touches');
      touched.push(...draws.map(draw => draw.name));
      return { drawnLeafIds: draws.map(draw => draw.uuid) };
    },
  });
  t.after(() => {
    pool?.dispose();
    target.dispose();
  });
  const ledger = beginOpeningCookLedger(state.render, 'swarm');
  return {
    scene, pool, renderer, program, bindings, touched, submit: flight.submit, pass: captureGpuResidencyPass(renderer),
    run: () => flight.cook({ warmFirstFlightFx: true, holdLeftoverFx: true, skipBuffers: true }),
    rows: () => ledger.filter(row => row.step === 'cook.programTable'),
    checkCleanup() {
      assert.ok(output === null, 'restore the previous target even when a link fails');
      assert.equal(disposed, 1);
      assert.equal(rested, 1);
    },
  };
}

test('the sector cook verifies its real leaves without holding the whole scene behind an unrelated effect', async t => {
  const f = openingCook(t);
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  f.scene.add(leaf);
  t.after(() => { leaf.geometry.dispose(); leaf.material.dispose(); });
  let ready = false, reflected = 0;
  const effect = { program: {}, isReady: () => ready, getUniforms() { reflected++; } };
  f.renderer.spacefaceProgramFactory = { declaredPrograms: () => [f.program, effect] };
  f.renderer.compileFlightPrograms = rows => { f.renderer.info.programs.push(...rows); return rows; };
  const owner = {};
  const table = precompileFlightTable(f.renderer, owner);
  const cook = f.run();
  let timer;
  try {
    const result = await Promise.race([cook, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('live cook stranded behind unrelated effect')), 1500);
    })]);
    assert.equal(result.skipped, false);
    assert.equal(f.pass.linked(f.pass.entry(leaf)), true);
    assert.equal(f.rows()[0].offTableProvisional, true);
    assert.deepEqual(f.bindings, [leaf]);
    assert.equal(reflected, 0);
    assert.equal(getLoadSession(owner).veil.hardGates.size, 1);
  } finally {
    ready = true;
    clearTimeout(timer);
    await Promise.allSettled([table, cook]);
  }
  assert.equal((await table).size, 2);
  assert.equal(reflected, 1);
  f.checkCleanup();
});

test('the cook binds each fresh material sharing a program and skips the resident binding', async t => {
  const f = openingCook(t);
  const leaves = ['pilot', 'twin', 'nav'].map(name => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    mesh.name = name;
    f.scene.add(mesh);
    t.after(() => { mesh.geometry.dispose(); mesh.material.dispose(); });
    return mesh;
  });
  f.pass.noteLinked(f.pass.entry(leaves[2]));
  const result = await f.run();
  assert.equal(result.skipped, false);
  assert.deepEqual(f.bindings.map(draw => draw.name).sort(), ['pilot', 'twin']);
  for (const leaf of leaves) assert.ok(f.pass.linked(f.pass.entry(leaf)), leaf.name);
  assert.deepEqual(f.rows().map(row => [row.outcome, row.bindings, row.issued, row.programs]),
    [['resolved', 2, 1, 1]]);
  await f.submit({
    complete: true, firstPlayablePipelineSet: { complete: true, openingProgramKeys: [{ key: 'basic' }] },
    drawLeaves: leaves.map(mesh => ({ id: mesh.uuid })), compileSubjects: leaves,
    programCompileSubjects: leaves.map(mesh => ({ programKey: 'basic', leafId: mesh.uuid })),
  });
  assert.deepEqual(f.touched, ['pilot', 'twin', 'nav'], 'a linked program does not count as a drawn hull');
  f.checkCleanup();
});

test('the cook credits dormant field stock in the same table and handles an empty scene', async t => {
  const empty = openingCook(t);
  await empty.run();
  assert.deepEqual(empty.rows().map(row => [row.bindings, row.issued]), [[0, 0]]);
  empty.checkCleanup();

  const f = openingCook(t, { rocks: true });
  const result = await f.run();
  const chunk = f.pool.variants[0].mesh;
  assert.equal(chunk.count, 0);
  assert.ok(f.bindings.includes(chunk), 'compile the mounted pool chunk before its first activation');
  assert.equal(result.skipped, false);
  assert.deepEqual(f.rows().map(row => [row.outcome, row.bindings, row.programs]),
    [['resolved', f.bindings.length, 1]]);
  f.checkCleanup();
});

test('a failed pool compile restores the flight target without crediting the sector', async t => {
  const f = openingCook(t, { rocks: true, failCompile: true });
  await assert.rejects(f.run(), /synthetic-pool-failure/);
  assert.ok(f.bindings.some(draw => draw.isInstancedMesh));
  assert.deepEqual(f.rows(), []);
  f.checkCleanup();
});
