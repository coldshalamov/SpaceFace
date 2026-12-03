// The berth loads, compiles and uploads during the approach (D67). Its draw belongs to the
// docked picture. The first station frame can adopt the prepared stage without repeating
// admission, while flight submits nothing for the hidden berth.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import * as THREE from 'three';
import { EnergyBoltPool } from '../src/render/weapons/energyBoltPool.js';
import { createWebGlDisposeListenerProvenance, stashStaleWebGlDisposeProvenance } from '../src/render/contextResourceLifecycle.js';

import {
  presentUiStage,
  releaseUiStage,
  releaseUiStagePrewarm,
  retireUiStageForContextLoss,
  resumeUiStageAfterContextRestore,
  setUiStagePartLoaderForTest,
  tickUiStagePrewarm,
  uiStageReport,
  uiStageResident,
} from '../src/render/uiStage.js';
import { runRenderUpdatePhase } from '../src/core/renderUpdatePhase.js';
import { stationScreen } from '../src/ui/station/stationScreen.js';

function stubRenderer(log) {
  let target = null;
  const clear = new THREE.Color(0, 0, 0);
  return {
    log,
    domElement: { isConnected: false },
    autoClear: true,
    shadowMap: { enabled: false },
    info: { programs: [] },
    render(scene) { log.push({ op: 'render', scene: scene.name || 'scene' }); },
    async compileAsync(scene) {
      log.push({ op: 'compile', scene: scene.name || 'scene' });
      // Three's own wait resolves on a later turn; keep that shape so ordering is real.
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
    initTexture(texture) { log.push({ op: 'initTexture', name: texture.name }); },
    getSize(v) { return v.set(1280, 720); },
    getRenderTarget() { return target; },
    setRenderTarget(next) { target = next; },
    getClearColor(out) { return out.copy(clear); },
    getClearAlpha() { return 1; },
    setClearColor(color) { clear.set(color); },
  };
}

function stubPartLoader(log) {
  return async (url, options = {}) => {
    log.push({ op: 'load', url, slot: options.slot || null });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const texture = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    texture.name = `map:${url}`;
    const material = new THREE.MeshStandardMaterial({ map: texture });
    return {
      primitives: [{
        name: `${url}#0`,
        geometry: new THREE.BoxGeometry(1, 1, 1),
        material,
        matrix: new THREE.Matrix4(),
      }],
    };
  };
}

function flightState(log) {
  return {
    mode: 'flight',
    simTime: 0,
    ui: { dockInRange: true, docked: false, screenStack: [] },
    player: { activeShipIndex: 0, ownedShips: [{ defId: 'ship_kestrel' }] },
    settings: { video: { motionReduce: true } },
    render: {
      firstPlayableFrameAt: 1,
      // The renderer's present-sliced residency lane, as `state.render.prepareAuthoredGpuResidency`
      // publishes it: the prewarm must ride it instead of bursting initTexture on a timer.
      prepareAuthoredGpuResidency(subject) {
        const roots = Array.isArray(subject) ? subject : [subject];
        log.push({ op: 'residency', roots: roots.map((root) => root.name) });
        return Promise.resolve({ skipped: false, textures: roots.length });
      },
    },
  };
}

function ops(log, op) { return log.filter((entry) => entry.op === op); }

async function settle(predicate, label, tries = 400) {
  for (let i = 0; i < tries; i++) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
  throw new Error(`timed out waiting for ${label}: ${JSON.stringify(uiStageReport())}`);
}

function reset() {
  releaseUiStage('test-reset');
  releaseUiStagePrewarm('test-reset');
  setUiStagePartLoaderForTest(null);
}

test('prewarm disposal removes only old-context listeners from stage and shadow resources', async (t) => {
  reset(); t.after(reset);
  const log = [];
  setUiStagePartLoaderForTest(stubPartLoader(log));
  const renderer = stubRenderer(log);
  let stageScene;
  renderer.compileAsync = async (scene) => { stageScene = scene; };
  const state = flightState(log);
  assert.equal(tickUiStagePrewarm({ render: { renderer }, state }), true);
  await settle(() => uiStageReport().prewarm?.warmupPending === true, 'prewarm to prepare');
  const sky = stageScene.children.find(node => node.userData?.uiStageOwned && node.geometry?.type === 'SphereGeometry');
  const light = stageScene.children.find(node => node.isDirectionalLight && node.shadow);
  assert.ok(sky && light);
  const shadowTarget = new THREE.WebGLRenderTarget(16, 16);
  shadowTarget.depthTexture = new THREE.DepthTexture(16, 16);
  light.shadow.map = shadowTarget;
  const counts = { old: 0, current: 0, foreign: 0 };
  const old = () => counts.old++, current = () => counts.current++, foreign = () => counts.foreign++;
  const provenance = createWebGlDisposeListenerProvenance();
  for (const [resource, kind] of [[sky.geometry, 'geometries'], [sky.material, 'materials'],
    [shadowTarget, 'renderTargets'], [shadowTarget.depthTexture, 'textures']]) {
    resource.addEventListener('dispose', old);
    resource.addEventListener('dispose', current);
    resource.addEventListener('dispose', foreign);
    provenance[kind].add(old);
  }
  stashStaleWebGlDisposeProvenance(provenance);
  releaseUiStagePrewarm('test-post-restore');
  assert.deepEqual(counts, { old: 0, current: 4, foreign: 4 });
  assert.equal(uiStageReport().prewarm, null);
});

test('a title that finishes preparing under New Game defers its warm draw until Back', async (t) => {
  reset(); t.after(reset);
  const log = [];
  setUiStagePartLoaderForTest(stubPartLoader(log));
  const renderer = stubRenderer(log);
  let finishCompile;
  const compiling = new Promise(resolve => { finishCompile = resolve; });
  renderer.compileAsync = async scene => {
    log.push({ op: 'compile', scene: scene.name || 'scene' });
    await compiling;
  };
  const state = flightState(log);
  state.mode = 'menu';
  state.ui.stageRequest = { scene: 'title-field', hullDefId: 'ship_kestrel' };
  const render = { renderer };
  presentUiStage({ render, state });
  await settle(() => ops(log, 'compile').length === 1, 'title compile to start');

  // The player opens New Game while the title's async preparation is still linking.
  state.ui.stageRequest = null;
  state.ui.screenStack = ['mainMenu', 'newGame'];
  const drawsBefore = ops(log, 'render').length;
  finishCompile();
  await settle(() => uiStageReport().phase === 'live', 'covered title preparation');
  assert.equal(ops(log, 'render').length, drawsBefore,
    'a covered title must not submit its potentially blocking first-use draw');
  assert.equal(uiStageReport().marks.warmup, 0);

  state.ui.screenStack = ['mainMenu'];
  state.ui.stageRequest = { scene: 'title-field', hullDefId: 'ship_kestrel' };
  presentUiStage({ render, state });
  assert.equal(ops(log, 'compile').length, 1, 'Back reuses the prepared authored stage');
  assert.equal(ops(log, 'render').length, drawsBefore + 1, 'Back warms once; the covering plate skips later presents');
  assert.equal(uiStageReport().prepared.warm, true);
  presentUiStage({ render, state });
  assert.equal(ops(log, 'render').length, drawsBefore + 1, 'covered title-field does not draw every frame');
});

test('nothing steps the title-field plate aside — not even a stale screen id', async (t) => {
  // The motion ask that once shared the title scene and kept the plate off retired with its
  // screen (DEAD-PATHS-1). The plate logic no longer reads the screen stack at all: the
  // authored still is always the picture over title-field, so it never draws after its warm
  // frame — even if a stale 'motionAsk' id (a screen that cannot register) reaches the stack.
  reset(); t.after(reset);
  const log = [];
  setUiStagePartLoaderForTest(stubPartLoader(log));
  const renderer = stubRenderer(log);
  const state = flightState(log);
  state.mode = 'menu';
  state.ui.dockInRange = false;
  state.ui.screenStack = ['motionAsk'];
  state.ui.stageRequest = { scene: 'title-field', hullDefId: 'ship_kestrel' };
  const render = { renderer };
  presentUiStage({ render, state });
  await settle(() => uiStageReport().hullDrawn === true, 'covered title-field hull');
  presentUiStage({ render, state });
  const afterWarm = ops(log, 'render').length;
  assert.equal(afterWarm, 1, 'the warm frame is the only draw a covered title-field ever submits');
  presentUiStage({ render, state });
  assert.equal(ops(log, 'render').length, afterWarm, 'a covered title-field does not draw every frame');
  presentUiStage({ render, state });
  assert.equal(ops(log, 'render').length, afterWarm, 'the plate still covers behind a stale screen id');
});

test('releasing a stage during prop admission does not start its hull load afterward', async (t) => {
  t.after(reset);
  const calls = [];
  const pending = [];
  setUiStagePartLoaderForTest((url, options) => {
    calls.push({ url, slot: options.slot });
    return new Promise((resolve) => pending.push(resolve));
  });
  const renderer = stubRenderer([]);
  const state = flightState([]);
  state.mode = 'menu';
  state.ui.stageRequest = { scene: 'berth', hullDefId: 'ship_kestrel' };
  presentUiStage({ render: { renderer }, state });
  await settle(() => calls.length === 3, 'the berth prop requests');

  releaseUiStage('test-release-during-props');
  for (const resolve of pending) resolve(null);
  for (let i = 0; i < 6; i++) await Promise.resolve();

  assert.equal(calls.length, 3, 'no hull request starts after the stage owner is released');
  assert.ok(calls.every((call) => call.slot === 'place'));
  assert.equal(uiStageResident(), false);
});

test('the berth is compiled and uploaded during the approach and adopted live on frame one', async (t) => {
  t.after(reset);
  const log = [];
  setUiStagePartLoaderForTest(stubPartLoader(log));
  const renderer = stubRenderer(log);
  const render = { renderer };
  const state = flightState(log);

  // Approach: the dock is in range, the game is in flight, nothing is docked.
  assert.equal(tickUiStagePrewarm({ render, state }), true, 'an in-range dock starts the prewarm');
  assert.equal(uiStageResident(), false, 'a prewarm is never a resident stage (flight would release it)');
  let report = uiStageReport();
  assert.equal(report.prewarm && report.prewarm.scene, 'berth');
  assert.equal(report.scene, null);

  await settle(() => uiStageReport().prewarm?.warmupPending === true, 'the prewarm to finish preparing');
  report = uiStageReport();
  assert.equal(report.prewarm.phase, 'live', 'props and hull are admitted whole before any dock');
  assert.equal(report.prewarm.prepared.lane, 'residency', 'uploads rode the renderer\'s present-sliced lane');
  assert.equal(ops(log, 'load').length, 4, 'three berth props and the hull were loaded on approach');
  assert.equal(ops(log, 'compile').length, 1, 'the stage compiled as one lit scene on approach');
  assert.equal(ops(log, 'residency').length, 1, 'one residency pass carried every admitted root');
  assert.equal(ops(log, 'initTexture').length, 0, 'no timer-burst uploads while flying');
  assert.equal(ops(log, 'render').length, 0, 'preparation submits no stage draw');

  // The dock. The station screen requests the berth for the ship the player flies.
  const marks = { compile: ops(log, 'compile').length, load: ops(log, 'load').length, render: ops(log, 'render').length };
  const statuses = [];
  state.ui.docked = true;
  state.ui.stageRequest = { scene: 'berth', hullDefId: 'ship_kestrel', onStatus: (status) => statuses.push(status) };
  assert.equal(presentUiStage({ render, state, frameDt: 1 / 60 }), true);

  report = uiStageReport();
  assert.equal(report.adopted, true, 'the docked request adopted the approach\'s stage');
  assert.equal(report.prewarm, null, 'the prewarm slot is handed over, not copied');
  assert.equal(uiStageResident(), true);
  assert.equal(report.hullDrawn, true, 'the hull is on the first docked frame');
  assert.deepEqual(statuses, ['live'], 'the screen is live on its first frame, never "loading"');
  assert.equal(ops(log, 'compile').length, marks.compile, 'no compile after dock:docked');
  assert.equal(ops(log, 'load').length, marks.load, 'no decode after dock:docked');
  assert.equal(ops(log, 'render').length, marks.render + 1, 'the first docked frame warms and presents in one draw');
  assert.ok(report.marks.warmup >= report.marks.adopted, 'the docked stage owns warm-up');
  assert.equal(renderer.shadowMap.enabled, false, 'stage draws return the renderer to its original shadow state');
  assert.equal(renderer.getRenderTarget(), null);
});

test('a docked request the prewarm cannot satisfy releases it and builds as before', async (t) => {
  t.after(reset);
  const log = [];
  setUiStagePartLoaderForTest(stubPartLoader(log));
  const renderer = stubRenderer(log);
  const render = { renderer };
  const state = flightState(log);

  tickUiStagePrewarm({ render, state });
  await settle(() => uiStageReport().prewarm?.warmupPending === true, 'the prewarm to finish preparing');

  const statuses = [];
  state.ui.docked = true;
  // Shipworks borrows the bay for a hull the player does not fly.
  state.ui.stageRequest = { scene: 'berth', hullFile: 'wholeships/other_hull.glb', onStatus: (status) => statuses.push(status) };
  assert.equal(presentUiStage({ render, state, frameDt: 1 / 60 }), true);
  const report = uiStageReport();
  assert.equal(report.adopted, false);
  assert.equal(report.prewarm, null, 'a mismatched prewarm is released, not kept beside the stage');
  assert.equal(report.hullFile, 'wholeships/other_hull.glb');
  assert.deepEqual(statuses, ['loading'], 'the fresh build is honest about not being ready');
  await settle(() => uiStageReport().phase === 'live', 'the fresh berth to build');
  assert.equal(ops(log, 'load').filter((entry) => entry.url.endsWith('other_hull.glb')).length, 1);
});

test('a painted Helios berth skips approach work and a Ceres berth prepares after range clears', async (t) => {
  t.after(reset);
  const log = [];
  setUiStagePartLoaderForTest(stubPartLoader(log));
  const render = { renderer: stubRenderer(log) };
  const state = flightState(log);

  state.ui.dockInRangeStationId = 'station_helios';
  state.ui.dockedStationId = 'station_helios';
  assert.equal(stationScreen.stage({ state }), null);
  assert.equal(tickUiStagePrewarm({ render, state }), false);
  assert.equal(uiStageReport().prewarm, null);
  assert.deepEqual(log, []);

  state.ui.dockInRange = false;
  state.ui.dockInRangeStationId = null;
  assert.equal(tickUiStagePrewarm({ render, state }), false);

  state.ui.dockInRange = true;
  state.ui.dockInRangeStationId = 'station_ceres';
  state.ui.dockedStationId = 'station_ceres';
  state.onboarding = { active: true };
  state.missions = { active: [{ status: 'active' }] };
  assert.deepEqual(stationScreen.stage({ state }), { scene: 'berth' });
  assert.equal(tickUiStagePrewarm({ render, state }), true);
  await settle(() => uiStageReport().prewarm?.warmupPending === true, 'the Ceres berth to finish preparing');
  assert.equal(ops(log, 'load').length, 4);
  assert.equal(ops(log, 'compile').length, 1);
  assert.equal(ops(log, 'residency').length, 1);
  assert.equal(ops(log, 'render').length, 0);
});

test('the opening Ceres Jobs door skips bay admission, and a covered berth stops drawing', async (t) => {
  t.after(reset);
  const log = [];
  const statuses = [];
  setUiStagePartLoaderForTest(stubPartLoader(log));
  const render = { renderer: stubRenderer(log) };
  const state = flightState(log);
  state.ui.dockInRangeStationId = 'station_ceres';
  state.onboarding = { active: true };
  state.missions = { active: [{ storyTag: 'campaign47a:sample' }] };
  assert.equal(tickUiStagePrewarm({ render, state }), false);

  state.ui.docked = true;
  state.ui.dockedStationId = 'station_ceres';
  state.ui.stageRequest = {
    scene: 'berth', berthCovered: true, onStatus: status => statuses.push(status),
  };
  assert.equal(presentUiStage({ render, state }), false);
  assert.deepEqual(log, []);
  assert.equal(statuses.at(-1), 'plate');

  state.ui.stageRequest.berthCovered = false;
  presentUiStage({ render, state });
  await settle(() => uiStageReport().phase === 'live', 'the Concourse bay to finish preparing');
  assert.equal(presentUiStage({ render, state }), true);
  assert.equal(uiStageReport().hullDrawn, true);
  const draws = ops(log, 'render').length;

  state.ui.stageRequest.berthCovered = true;
  for (let i = 0; i < 120; i++) assert.equal(presentUiStage({ render, state }), false);
  assert.equal(ops(log, 'render').length, draws);
  assert.equal(uiStageResident(), false, 'a covered stage can retire after its usual idle grace');
  assert.equal(statuses.at(-1), 'plate');

  state.ui.stageRequest.berthCovered = false;
  presentUiStage({ render, state });
  assert.equal(statuses.at(-1), 'loading', 'the plate stays visible while the Concourse rebuilds');
  assert.equal(uiStageReport().hullDrawn, false);
  await settle(() => uiStageReport().phase === 'live', 'the reopened Concourse bay');
  assert.equal(presentUiStage({ render, state }), true);
  assert.equal(uiStageReport().hullDrawn, true);
  assert.equal(statuses.at(-1), 'live');
});

test('the prewarm follows the approach: it starts in range, survives a brief drift out, and never outlives flight', async (t) => {
  t.after(reset);
  const log = [];
  setUiStagePartLoaderForTest(stubPartLoader(log));
  const renderer = stubRenderer(log);
  const render = { renderer };
  const state = flightState(log);

  state.ui.dockInRange = false;
  assert.equal(tickUiStagePrewarm({ render, state }), false, 'no dock near, no prewarm');
  assert.equal(uiStageReport().prewarm, null);

  state.ui.dockInRange = true;
  assert.equal(tickUiStagePrewarm({ render, state }), true);
  assert.equal(tickUiStagePrewarm({ render, state }), false, 'a live prewarm is kept, not rebuilt');
  await settle(() => uiStageReport().prewarm?.warmupPending === true, 'the prewarm to finish preparing');

  state.ui.dockInRange = false;
  for (let i = 0; i < 60; i++) tickUiStagePrewarm({ render, state });
  assert.ok(uiStageReport().prewarm, 'a one-second drift out of the gate keeps the warm stage');
  for (let i = 0; i < 700; i++) tickUiStagePrewarm({ render, state });
  assert.equal(uiStageReport().prewarm, null, 'an abandoned approach releases the stage after its grace');

  state.ui.dockInRange = true;
  assert.equal(tickUiStagePrewarm({ render, state }), true, 'coming back rebuilds from the caches');
  state.mode = 'loading';
  assert.equal(tickUiStagePrewarm({ render, state }), false);
  assert.equal(uiStageReport().prewarm, null, 'leaving flight (new game, sector load) drops the prewarm');
});

test('context loss abandons a pending berth prewarm without post-restore disposal', async (t) => {
  t.after(reset);
  let resolveLoad;
  const delayedLoad = new Promise(resolve => { resolveLoad = resolve; });
  const log = [];
  let disposeCalls = 0;
  const originalDispose = THREE.BufferGeometry.prototype.dispose;
  t.mock.method(THREE.BufferGeometry.prototype, 'dispose', function (...args) {
    disposeCalls++;
    return originalDispose.apply(this, args);
  });
  setUiStagePartLoaderForTest(async (url, options = {}) => {
    log.push({ op: 'load', url, slot: options.slot || null });
    return delayedLoad;
  });
  const renderer = stubRenderer(log);
  const render = { renderer };
  const state = flightState(log);

  assert.equal(tickUiStagePrewarm({ render, state }), true);
  await settle(() => ops(log, 'load').length > 0, 'prewarm package loads to start');
  const disposalsBeforeLoss = disposeCalls;

  assert.equal(retireUiStageForContextLoss(renderer), 1, 'the pending prewarm is retired by its owner');
  assert.equal(uiStageReport().prewarm, null);
  assert.equal(disposeCalls, disposalsBeforeLoss,
    'context loss abandons old-context stage geometry instead of dispatching dispose callbacks');
  assert.equal(tickUiStagePrewarm({ render, state }), false,
    'the flight frame cannot recreate prewarm work while restore is pending');

  resolveLoad({ primitives: [{
    name: 'late-prop', geometry: new THREE.BoxGeometry(1, 1, 1),
    material: new THREE.MeshStandardMaterial(), matrix: new THREE.Matrix4(),
  }] });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(ops(log, 'load').some(entry => entry.slot === 'hull'), false,
    'retired pending props do not start the hull leg after their await settles');
  assert.equal(uiStageReport().prewarm, null);

  resumeUiStageAfterContextRestore(renderer);
  assert.equal(tickUiStagePrewarm({ render, state }), true,
    'the owner accepts new prewarm work after complete context recovery');
});

test('loss of a replaced renderer does not suspend or retire the replacement renderer stage', async (t) => {
  t.after(reset);
  let resolveLoad;
  const delayedLoad = new Promise(resolve => { resolveLoad = resolve; });
  const log = [];
  setUiStagePartLoaderForTest(async (url, options = {}) => {
    log.push({ op: 'load', url, slot: options.slot || null });
    return options.slot === 'place' ? delayedLoad : null;
  });
  const oldRenderer = stubRenderer(log);
  const newRenderer = stubRenderer(log);
  const oldRender = { renderer: oldRenderer };
  const newRender = { renderer: newRenderer };
  const state = flightState(log);

  assert.equal(tickUiStagePrewarm({ render: oldRender, state }), true);
  await settle(() => ops(log, 'load').length > 0, 'old renderer prewarm load to start');
  assert.equal(retireUiStageForContextLoss(oldRenderer), 1);

  assert.equal(tickUiStagePrewarm({ render: newRender, state }), true,
    'replacement renderer can start its own prewarm while the old context remains lost');
  await settle(() => ops(log, 'load').filter(entry => entry.slot === 'place').length >= 2,
    'replacement renderer props load to start');

  assert.equal(retireUiStageForContextLoss(oldRenderer), 0,
    'a late old-renderer loss cannot retire replacement-owned stage data');
  assert.ok(uiStageReport().prewarm, 'replacement stage remains cached');
  assert.equal(tickUiStagePrewarm({ render: oldRender, state }), false,
    'the old renderer remains suspended until its own successful restore');
  assert.ok(uiStageReport().prewarm, 'an old-renderer flight frame leaves replacement cache intact');

  resolveLoad({ primitives: [{
    name: 'replacement-prop', geometry: new THREE.BoxGeometry(1, 1, 1),
    material: new THREE.MeshStandardMaterial(), matrix: new THREE.Matrix4(),
  }] });
  await settle(() => ops(log, 'load').filter(entry => entry.slot === 'hull').length >= 1,
    'only the active replacement owner advances to its hull load');
  assert.ok(uiStageReport().prewarm, 'replacement stage survives completion of old async work');
  resumeUiStageAfterContextRestore(oldRenderer);
});

test('late live-stage completion releases its CPU owners without old-context dispose events', async (t) => {
  t.after(reset);
  // The game's asset fetch resolves a local file URL under Node's test runner.
  const tape = await readFile(new URL('../src/sim/titleAttractTapeData.json', import.meta.url), 'utf8');
  t.mock.method(globalThis, 'fetch', async () => new Response(tape));
  let lost = false;
  const pending = [];
  const poolDisposals = [];
  const gpuDisposeEvents = [];
  const originalPoolDispose = EnergyBoltPool.prototype.dispose;
  const originalGeometryDispose = THREE.BufferGeometry.prototype.dispose;
  const originalMaterialDispose = THREE.Material.prototype.dispose;
  t.mock.method(EnergyBoltPool.prototype, 'dispose', function (options) {
    poolDisposals.push(options);
    return originalPoolDispose.call(this, options);
  });
  t.mock.method(THREE.BufferGeometry.prototype, 'dispose', function (...args) {
    if (lost) gpuDisposeEvents.push(new Error('geometry dispose').stack);
    return originalGeometryDispose.apply(this, args);
  });
  t.mock.method(THREE.Material.prototype, 'dispose', function (...args) {
    if (lost) gpuDisposeEvents.push(new Error('material dispose').stack);
    return originalMaterialDispose.apply(this, args);
  });
  setUiStagePartLoaderForTest(async () => {
    if (lost) return null;
    return new Promise(resolve => pending.push(resolve));
  });
  const log = [];
  const renderer = stubRenderer(log);
  const state = flightState(log);
  state.mode = 'menu';
  state.ui.stageRequest = { scene: 'title-attract' };

  assert.equal(presentUiStage({ render: { renderer }, state }), true);
  await settle(() => pending.length > 0, 'the live title hull decode to begin');
  lost = true;
  assert.equal(retireUiStageForContextLoss(renderer), 1);
  resumeUiStageAfterContextRestore(renderer);
  // The replay admits its unique hull/place files in bounded batches. Resolving only the
  // first batch would strand the build forever; drain each batch as it is posted so the
  // late-completion path itself is what reaches the CPU disposer.
  for (let round = 0; round < 12 && poolDisposals.length === 0; round++) {
    for (const resolve of pending.splice(0)) resolve(null);
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  await settle(() => poolDisposals.length === 1, 'late title content CPU disposal');
  assert.equal(poolDisposals[0]?.disposeGpu, false,
    'late live owners still run their disposer with GPU teardown disabled');
  assert.equal(gpuDisposeEvents.length, 0, `no old-context resource dispatches dispose after restore boundary: ${gpuDisposeEvents.slice(0, 2).join('\n---\n')}`);
});

test('the first station frame presents the prepared berth without a second draw during active flight', async (t) => {
  t.after(reset);
  t.mock.method(console, 'error', () => {});
  const log = [];
  setUiStagePartLoaderForTest(stubPartLoader(log));
  const renderer = stubRenderer(log);
  const calls = [];
  const render = {
    renderer,
    prepareFrame() { calls.push('prepare'); return true; },
    drawPreparedFrame() { calls.push('draw'); },
  };
  renderer.render = () => { calls.push('stage'); log.push({ op: 'render' }); };
  const state = flightState(log);
  const frame = (frameRenderer = render) => runRenderUpdatePhase({
    state, render: frameRenderer, vfx: { update() { calls.push('vfx'); } }, alpha: 1, frameDt: 1 / 60,
  });

  frame(); // the approach frame starts the prewarm
  assert.ok(uiStageReport().prewarm, 'the flight branch started the prewarm');
  assert.deepEqual(calls, ['prepare', 'vfx', 'draw'], 'starting the prewarm draws nothing');
  await settle(() => uiStageReport().prewarm?.warmupPending === true, 'the prewarm to finish preparing');

  calls.length = 0;
  frame();
  assert.deepEqual(calls, ['prepare', 'vfx', 'draw']);
  assert.equal(uiStageReport().prewarm.warmupPending, true);

  calls.length = 0;
  frame({ renderer, renderFrame() { calls.push('draw'); } });
  assert.deepEqual(calls, ['draw', 'vfx'], 'the compatibility flight path does not draw a berth either');

  const admissionCount = log.length;
  state.ui.docked = true;
  const statuses = [];
  state.ui.stageRequest = { scene: 'berth', hullDefId: 'ship_kestrel', onStatus: (status) => statuses.push(status) };
  calls.length = 0;
  assert.equal(frame(), false, 'docked presentation does not acknowledge a world frame');
  assert.deepEqual(calls, ['stage'], 'the first docked frame warms and presents together');
  assert.ok(log.slice(admissionCount).every(({ op }) => op === 'render'), 'no extra loading, compile or upload at dock');
  assert.deepEqual(statuses, ['live']);
  assert.equal(uiStageReport().adopted, true);
  assert.equal(uiStageReport().hullDrawn, true);

  calls.length = 0;
  frame();
  assert.deepEqual(calls, ['stage'], 'later docked frames only draw the visible stage');
});
