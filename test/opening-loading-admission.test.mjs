import { stageOpeningMeshes } from '../src/render/openingAdmission.js';
import { syncRepresentativeCombatActors } from '../src/render/representativeCombatActors.js';
import { createLoadSession, dropLoadSession, loadReport, stageLoadSession } from '../src/core/loadSession.js';
import { createBus } from '../src/core/eventBus.js';
import { installGameStartRecovery } from '../src/core/gameStartRecovery.js';
import { installSimCommandSink, laneSetMode } from '../src/core/simLaneSharedCommands.js';
import { applySimCommandEnvelope, createSimCommandRing, pushLaneCommand } from '../src/sim/runtime/simCommandChannel.js';
import { createLoadingPresenter } from '../src/ui/loadingPresenter.js';
import { pumpUiFrame } from '../src/ui/uiFrameClock.js';
import { PREROLL_SMOOTH_FRAMES } from '../src/ui/veilPreroll.js';
import { fakeDom, findAll, textLines } from './helpers/fake-dom.mjs';
import { makeGpuQueuePacer } from '../src/render/gpuQueuePace.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { prepareAuthoredVisualPipelines, isInitialAuthoredCompositionEntity, resumeAuthoredUpgradeQueueForLoadingHulls,
  enqueueBoundaryUpgrade, resumeAuthoredUpgradeQueueAfterOpening, describeAuthoredUpgradeQueue,
  bindAuthoredPartsRuntime } from '../src/render/partsLibrary.js';
import { openingLoadPolicy } from '../src/render/openingLoadPolicy.js';
import {
  applyFirstPlayablePaintRelease, releaseDeferredPipelineAdmissionsAfterVeil, freezeOpeningGraphPublication,
  releaseOpeningGraphPublication, releaseOpeningMeshDefer, reattachResidentGpuMeshes, runWebGlContextRestoreRebuild,
  enqueueMissingMeshBuildsSteps, preparePipelineSubjectResidency, render as renderSystem,
} from '../src/render/renderer.js';
import { openingPreparedLeafKey, openingAdmissionSubjects } from '../src/render/runtime/openingAdmissionPlanning.js';
import { admitOpeningUnitsAcrossSlices, touchSubjectOnExactTarget } from '../src/render/residencyManager.js';
import { revealSubjectForCompile, revealSubjectWithAncestors } from '../src/render/compilePresentSlice.js';
import { createGasSystem } from '../src/render/combat/gas/gasVolumeField.js';
import { ExplosionRupture } from '../src/render/combat/explosionRupture.js';
import {
  checkOpeningGpuResult, createOpeningLoadingAdmission, prepareMobileOpeningFirstPicture, waitForOpeningFirstPicture,
  waitForOpeningFirstPictureWithSingleOwnerRetry, OPENING_GPU_ABORT_REASONS, openingGpuAbortReason,
  holdOpeningPresentationUntilPaint, openingLoadingModeResetAction, publishRequirementReadiness,
  admitRequiredOpeningShipMeshes,
  openingFirstPictureIsReady, beginOpeningCookLedger, recordOpeningCookStep,
} from '../src/render/pipelineReadiness.js';
import { createFlightCook } from '../src/render/flightCook.js';
import { ensureLoadSession, getLoadSession } from '../src/core/loadSession.js';
import { createRunTransitionGuard } from '../src/core/runTransitionGuard.js';
import { resolveWorkerIntent } from '../src/runtime/simWorkerChannel.js';
import { newGameDoor } from '../src/core/newGameBoot.js';
import { runNewGameStartTransition } from '../src/core/newGameStartTransition.js';
// Source-slice tests evaluate renderer code with `new Function`; the slice reads this global.
globalThis.getLoadSession = getLoadSession;
import { replaceLoadSession } from '../src/core/loadSession.js';
globalThis.replaceLoadSession = replaceLoadSession;
globalThis.invalidateActivityFrame = (owner) => {
  owner._activityFrame = null;
  owner._activityFrameTick = null;
  if (owner.state && owner.state.render) owner.state.render.activityFrame = null;
};

// Budget assertions below test the wiring, not this host's device class — pin the scale so
// a contended/small dev host cannot read a multiplied ceiling as a contract change.

const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

function loadingOwnerFixture(eventBus) {
  const player = { id: 1, type: 'ship', alive: true, isPlayer: true,
    pos: { x: 1205, z: -378 }, data: { defId: 'ship_kestrel' } };
  const spindle = { id: 373, type: 'payload', alive: true,
    pos: { x: -46, z: 278 }, data: { scenarioActorId: 'evidence_spindle_47a',
      assetRef: 'asset.slice.47a_spindle', packagedPropFile: 'pods/pod_47a_evidence_spindle.glb',
      packagedPropSlot: 'pod' } };
  const pelican = { id: 534, type: 'ship', alive: true,
    pos: { x: 1152, z: -411 }, data: { defId: 'ship_pelican' } };
  const distant = { ...spindle, id: 900, pos: { x: -10000, z: 0 } };
  const state = { mode: 'loading', playerId: 1, simTime: 131,
    entityList: [player, spindle, pelican, distant],
    entities: new Map([[1, player], [373, spindle], [534, pelican], [900, distant]]),
    camera: { zoom: 144, liveZoom: 528, fov: 50, aspect: 1.88, tilt: 60 },
    world: { currentSectorId: 'sector_helios_prime', enterSerial: 1 },
    render: { admissionRunGeneration: 1, renderer: {} }, contextRestoreSeq: 0 };
  const built = [];
  const scene = new THREE.Scene();
  const owner = { state, scene, _meshes: new Map(), _meshBuildQueuedIds: new Set(), _meshBuildQueue: [],
    _startOpeningMeshDrain: renderSystem._startOpeningMeshDrain,
    // Back retires the prepared hull carriers through the production owner.
    _releaseHullRoster: renderSystem._releaseHullRoster,
    async _admitAdventureFlightStock() {},
    *_publishOpeningFirstPictureSteps() { return true; },
    *_openingFirstPictureUpgradePromisesSteps() { return []; },
    _bakeEnv() {},
    _meshBuildQueueHead: 0, _sessionLiveSectorCookedId: 'sector_helios_prime',
    _frameMembrane: { toLocal(pos, out) { out.x = pos.x; out.z = pos.z; return out; } },
    *_drainMeshBuildQueueSteps(budget, { openingQueue }) {
      assert.equal(budget, Infinity);
      for (const id of openingQueue) {
        const entity = state.entities.get(id);
        const mesh = new THREE.Group(); mesh.userData.authoredAssetState = 'authored';
        entity.mesh = mesh; this._meshes.set(id, mesh); built.push(id);
        yield;
      }
    },
  };
  const source = readFileSync(process.env.ENTRY_SOURCE_RENDERER || new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  ensureLoadSession(owner, state);
  bindAuthoredPartsRuntime(state.render.renderer, scene, () => state);
  const start = source.indexOf('state.render.beginOpeningLoadingAdmission = () => {');
  const nextOwner = source.indexOf('openingCohort = createOpeningAdmissionCohort();', start);
  const end = source.lastIndexOf('\n', nextOwner);
  assert.ok(start > 0 && end > start, 'the real opening admission owner exists');
  new Function('state', 'cam', 'THREE', 'openingSubmissionCamera', '_meshLocalXZ',
    'rendererGenerationIsActive', 'releaseOpeningGraphPublication', 'createOpeningLoadingAdmission',
    'stageOpeningMeshes', 'enqueueMissingMeshBuildsSteps', 'observePipelineAdmission', 'yieldToBrowser',
    'entityVisualCullRadius', 'isInitialAuthoredCompositionEntity', 'resumeAuthoredUpgradeQueueForLoadingHulls', 'scene',
    'syncRepresentativeCombatActors', 'resumeAuthoredUpgradeQueueAfterOpening', source.slice(start, end))
    .call(owner, state, { obj: { updateMatrixWorld() {} } }, THREE,
      () => ({ frustum: { intersectsSphere: () => false } }), {}, () => true, releaseOpeningGraphPublication,
      createOpeningLoadingAdmission, stageOpeningMeshes, enqueueMissingMeshBuildsSteps, promise => promise,
      () => Promise.resolve(), () => 1, isInitialAuthoredCompositionEntity, resumeAuthoredUpgradeQueueForLoadingHulls, scene,
      syncRepresentativeCombatActors, resumeAuthoredUpgradeQueueAfterOpening);
  let loadingListener;
  // Include any listener installed immediately before mode:changed so the
  // declined-retry reproducer also exercises the former retry slot.
  const listenerStart = source.indexOf("\n", source.indexOf("}, 'swarm:arenaEntered'));"));
  const listenerEnd = source.indexOf("onBus('jump:arrive'", listenerStart);
  const clearPaintStart = source.indexOf('function clearFirstPlayablePaintSchedule(owner) {');
  const clearPaintEnd = source.indexOf('\nexport function scheduleFirstPlayablePaintRelease(', clearPaintStart);
  assert.ok(clearPaintStart > 0 && clearPaintEnd > clearPaintStart);
  new Function('onBus', 'state', 'vf', 'serviceFaultEpoch', 'mintResidentReattachSweep',
    'openingLoadingModeResetAction', 'queueMicrotask',
    'resumeAuthoredUpgradeQueueForLoadingHulls', 'releaseOpeningGraphPublication',
    `${source.slice(clearPaintStart, clearPaintEnd)}\n${source.slice(listenerStart, listenerEnd)}`)
    .call(owner, (event, listener) => {
      eventBus?.on(event, listener);
      if (event === 'mode:changed') loadingListener = listener;
    }, state,
      { clearReadyPackagedBodies() {} }, () => 'fixture', () => {},
      openingLoadingModeResetAction, queueMicrotask, () => {}, releaseOpeningGraphPublication);
  const backStart = source.indexOf("onBus('game:exitToMenu'");
  const backEnd = source.indexOf("onBus('save:restoring'", backStart);
  const back = new Function('onBus', 'state', 'dropLoadSession', 'return ' + source.slice(backStart, backEnd))
    .call(owner, (_, callback) => callback, state, dropLoadSession);
  return { state, owner, player, spindle, pelican, distant, built, loadingListener, back };
}

async function replayRoute({ prepared = false } = {}) {
  const bus = createBus();
  const { state } = loadingOwnerFixture(bus);
  const previous = getLoadSession(state);
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const section = (start, end) => {
    const i = main.indexOf(start), j = main.indexOf(end, i + 1);
    assert.ok(i >= 0 && j > i, start);
    return main.slice(i, j);
  };
  const enter = new Function('laneSetMode', 'createTimeEffects',
    section('function enterLoadingMode(', 'function enterFlightMode(') + '\nreturn enterLoadingMode;')(
    laneSetMode, createTimeEffects);
  const modes = [], launches = [], preparedTokens = [], accepted = [];
  bus.on('mode:changed', payload => modes.push(payload));
  const guard = createRunTransitionGuard();
  const transitions = [];
  const deps = {
    bus, state, runTransitionGuard: guard, helpers: {}, registry: { get: () => null },
    resolveWorkerIntent, newGameDoor,
    simulation: { accept(intent) { accepted.push(intent.seed); } },
    simLaneRuntime: { runner: {} }, loadingPresenter: {}, bootMark() {},
    SWARM_RULESET: 'swarm', observeSimLaneReady: ({ onReady }) => onReady(),
    async startNewGame(state, helpers, bus, registry, guard, transition, opts, launch) {
      transitions.push(transition);
      launches.push(launch);
      if (launches.length === 1) {
        if (prepared) launch.onOpeningRoomFailure(() => ({ seed: 42 }));
        return;
      }
      enter(state, bus, launch.replayToken);
    },
  };
  const install = new Function(...Object.keys(deps),
    'let retryPreparedOpeningRoom = null, swarmLaunchCheckpoint = null;\n' +
    section('function resolveRunIntent(', 'const pageSimHost =') +
    section("    bus.on('game:new', (opts)", "    bus.on('game:exitToMenu'") +
    'return ({' + section('retryPreparedRun:', 'flightCheckpoint:') + '}).retryPreparedRun;');
  let retryPrepared;
  installGameStartRecovery(bus, {
    retryPreparedRun(token) { preparedTokens.push(token); return retryPrepared(token); },
  });
  retryPrepared = install(...Object.values(deps));
  bus.emit('game:new', { seed: 42 });
  await flush(); // Let main's finally release the launch before reclaiming the same intent.
  const failedGeneration = state.render.admissionRunGeneration;
  assert.equal(failedGeneration, transitions[0].generation);
  const key = { generation: failedGeneration, arrival: state.world.currentSectorId, contextEpoch: 0 };
  const requirement = previous.beginRequirement({ ...key, units: [{ id: 'mesh' }] });
  requirement.completeUnit('mesh', { contextEpoch: 0 });
  state.mode = 'menu';
  function reopen() {
    requirement.fail('submission', new Error('upload failed'));
    requirement.retry({ ...key, generation: state.render.admissionRunGeneration });
    return requirement.snapshot().replayToken;
  }
  function retry() {
    bus.emit('game:startFailed', { error: 'upload failed' });
    const replayToken = reopen();
    bus.emit('game:retryStart', { replayToken });
    return replayToken;
  }
  async function check(carried) {
    await flush();
    assert.equal(transitions[1].generation, failedGeneration + 1);
    assert.equal(modes.length, 1);
    assert.equal(modes[0].successorGeneration, transitions[1].generation);
    if (modes[0].replaySerial == null && !carried) assert.equal(modes[0].replayToken, undefined);
    if (carried) assert.equal(requirement.snapshot().key.generation, failedGeneration);
    const next = getLoadSession(state);
    assert.notEqual(next, previous);
    assert.equal(next.requirement, carried ? requirement : null);
    assert.equal(next.requirement?.progress().completedUnits ?? 0, carried ? 1 : 0);
    assert.equal(requirement.snapshot().transfers, carried ? 1 : 0);
  }
  function supersede() {
    const newer = guard.claimNewGame({ seed: 99 });
    state.render.admissionRunGeneration = newer.generation;
    assert.equal(guard.isCurrent(transitions[1]), false);
  }
  return { bus, state, modes, launches, preparedTokens, retry, reopen, check, supersede, previous, requirement,
    unrelated() {
      bus.emit('game:new', { seed: 43 });
      assert.deepEqual(accepted, [42, 43]);
    } };
}

test('declined Retry cannot authorize the next unrelated loading replacement (T1)', async () => {
  const route = await replayRoute();
  route.bus.emit('game:retryStart', { replayToken: route.reopen() }); // no recovery failure
  assert.equal(route.launches.length, 1);
  route.unrelated();
  await route.check(false);
});

test('accepted intent replay rebinds retained work across a real launch claim (T2)', async () => {
  const route = await replayRoute();
  const token = route.retry();
  assert.equal(route.modes.length, 1);
  assert.equal(route.modes[0].replayToken, token);
  await route.check(true);
});

test('prepared-room recovery rebinds with the exact token after a real claim (T3)', async () => {
  const route = await replayRoute({ prepared: true });
  const token = route.retry();
  assert.equal(route.preparedTokens[0], token);
  assert.equal(route.launches[1].preparedOpeningRoom.seed, 42);
  assert.equal(route.modes[0].replayToken, token);
  await route.check(true);
});

test('tokenless loading cannot borrow an already reopened requirement (T5)', async () => {
  const route = await replayRoute();
  route.reopen();
  route.unrelated();
  await route.check(false);
});

test('superseding a retry before the deferred reset skips replacement (T7)', async () => {
  const route = await replayRoute();
  const token = route.retry();
  assert.equal(route.modes[0].replayToken, token);
  route.supersede();
  await flush();
  assert.equal(getLoadSession(route.state), route.previous);
  assert.equal(route.requirement.snapshot().transfers, 0);
});

test('worker loading echoes require the current serial and successor generation (T6)', async () => {
  for (const stale of [null, 'serial', 'generation']) {
    const route = await replayRoute();
    const ring = createSimCommandRing();
    const uninstall = installSimCommandSink(command => pushLaneCommand(ring, command));
    let token;
    try { token = route.retry(); } finally { uninstall(); }
    assert.equal(route.modes.length, 0);
    if (stale === 'serial') assert.notEqual(route.reopen().serial, token.serial);
    if (stale === 'generation') route.supersede();
    for (const env of structuredClone(ring.drain())) {
      if (env.t === 'mode') applySimCommandEnvelope(env, route);
    }
    assert.equal(route.modes.length, 1);
    assert.equal(route.modes[0].replaySerial, token.serial);
    assert.equal(route.modes[0].replayToken, undefined);
    await route.check(!stale);
  }
});

test('busy loading slices share film pacing and idle driver polls yield a bounded task', async () => {
  const source = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const start = source.indexOf('const yieldLiveSectorGpuSlice =');
  const end = source.indexOf('const yieldLiveSectorGpu =', start);
  assert.ok(start > 0 && end > start);
  const code = source.slice(start, end);
  const evaluate = (code, owner, deps) =>
    new Function(...Object.keys(deps), code + '\nreturn yieldLiveSectorGpuSlice;').call(owner, ...Object.values(deps));
  for (const [working, mode, losesContext] of [
    [false, 'loading', false],
    [true, 'loading', false],
    [true, 'flight', false],
    [false, 'loading', true],
  ]) {
    const calls = [];
    const state = { mode };
    const yieldLive = evaluate(code, {
      _drainHiddenFreezeQueue: () => calls.push('freeze'),
      _drainHiddenUnfreezeQueue: () => calls.push('unfreeze'),
      _drainFoundryEnvPending: () => calls.push('foundry-env'),
    }, {
      state,
      renderer: { getContext: () => ({ flush: () => calls.push('flush'), isContextLost: () => losesContext }) },
      postTaskAtBackgroundPriorityBounded: callback => { calls.push('background'); queueMicrotask(callback); },
      yieldToBrowser: async () => calls.push('film'),
      yieldToNextPresent: async () => calls.push('present'),
    });
    const pending = yieldLive(working);
    if (losesContext) await assert.rejects(pending, /webgl-context-lost-during-live-sector-cook/);
    else await pending;
    const expected = ['flush', mode === 'flight' ? 'present' : working ? 'film' : 'background'];
    if (!losesContext) expected.push('freeze', 'unfreeze', 'foundry-env');
    assert.deepEqual(calls, expected);
  }
});

import { idlePacedFrames, PACED_FRAME_BUDGET_MS } from '../src/core/pacedSlice.js';

function backgroundOnly(t) {
  const tasks = [];
  const { setTimeout, clearTimeout } = globalThis;
  // With no display ticks the paced queue wakes on an idle timer instead
  // of posting a scheduler task. Drive both, leaving retry deadlines alone.
  const host = {
    scheduler: { postTask(callback) { tasks.push(callback); } },
    setTimeout(callback, delay, ...args) {
      if (delay !== 0 && delay !== PACED_FRAME_BUDGET_MS) return setTimeout(callback, delay, ...args);
      const task = () => callback(...args);
      tasks.push(task);
      return task;
    },
    clearTimeout(handle) {
      const index = tasks.indexOf(handle);
      if (index >= 0) tasks.splice(index, 1);
      else clearTimeout(handle);
    },
    requestAnimationFrame() { throw new Error('the covered load requested a display callback'); },
  };
  for (const [key, value] of Object.entries(host)) {
    const prior = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (prior) Object.defineProperty(globalThis, key, prior);
      else delete globalThis[key];
    });
  }
  idlePacedFrames();
  t.after(idlePacedFrames);
  return {
    tasks,
    async drain() {
      for (let i = 0; tasks.length; i++) {
        assert.ok(i < 100, 'drain must sleep when it runs out of available slots or mesh work');
        tasks.shift()();
        await flush();
      }
    },
  };
}

test('serial submissions share a bounded task turn without a compositor callback', async t => {
  const { tasks, drain } = backgroundOnly(t);
  const calls = [];
  const gl = { flush: () => calls.push('flush') };
  const renderer = { getContext: () => gl };
  const a = makeGpuQueuePacer(renderer).submit(() => calls.push('a'));
  const b = makeGpuQueuePacer(renderer).submit(() => calls.push('b'));
  await flush();
  assert.deepEqual(calls, ['a']);
  assert.equal(tasks.length, 1);
  await drain();
  await Promise.all([a, b]);
  assert.deepEqual(calls, ['a', 'flush', 'b', 'flush']);
});

function queueBoundary(owner, id, type, run) {
  const boundary = new THREE.Group();
  owner.scene.add(boundary);
  return enqueueBoundaryUpgrade(owner.scene, {
    boundary, entity: { id, type, alive: true, pos: { x: -5000, z: 0 }, mesh: boundary },
    options: { admissionVisible: true }, assetUrls: ['assets/arena.glb'], run,
  });
}

test('Swarm wakes on new arena work and reuses freed slots without a loading frame', async t => {
  const { tasks, drain } = backgroundOnly(t);
  const { state, owner, built } = loadingOwnerFixture();
  state.run = { kind: 'survival', phase: 'wave' };
  await state.render.beginOpeningLoadingAdmission();
  await drain();
  assert.deepEqual(new Set(built), new Set([1, 373, 534]));
  state.render.liveSectorGpuAdmission = true;
  await renderSystem.prepareOpeningFirstPicture.call(owner);
  assert.equal(getLoadSession(state).picture.prepared, true, 'the arena census is provisional');
  const gate = deferred();
  let started = 0;
  const jobs = Array.from({ length: 8 }, (_, i) => queueBoundary(owner, 111 + i, 'fx', () => {
    started++;
    return gate.promise;
  }));
  assert.equal(tasks.length, 1, 'the load coalesces the burst');
  await drain();
  assert.ok(started > 0 && started < jobs.length, 'the pipeline cap still applies');
  gate.resolve();
  await flush();
  await drain();
  assert.equal(started, jobs.length);
  await Promise.all(jobs);
  assert.equal(describeAuthoredUpgradeQueue(owner.scene).pending, 0);
  assert.equal(getLoadSession(state).veil.openingSubmitted, false);
});

test('Continue rekeys a resident, reconciles and admits hulls without presenting or pulling in ambient FX', async t => {
  const { drain } = backgroundOnly(t);
  const { state, owner, distant, built } = loadingOwnerFixture();
  state.run = { kind: 'adventure' };
  const load = replaceLoadSession(owner, state, { kind: 'restore', keepGpu: true });
  const kept = new THREE.Group();
  owner._meshes.set(997, kept);
  state.sessionEntityIdRemap = new Map([['997', distant.id]]);
  let reconciled = 0;
  Object.assign(owner, {
    _residentReattachStepped: true,
    _reconcileMeshesSteps: renderSystem._reconcileMeshesSteps,
    _bindPresentationMesh(entity, mesh) { entity.mesh = mesh; entity.view = { root: mesh }; },
    _publishAssetResidencyDiagnostics() { reconciled++; },
  });
  const build = owner._drainMeshBuildQueueSteps;
  owner._drainMeshBuildQueueSteps = function* (budget, options) {
    if (options?.openingQueue) yield* build.call(this, budget, options);
  };
  await state.render.beginOpeningLoadingAdmission();
  await drain();
  assert.ok(built.includes(state.playerId));
  reattachResidentGpuMeshes(owner);
  releaseOpeningMeshDefer(owner, 'loading');
  const started = [];
  queueBoundary(owner, 101, 'fx', () => started.push('ambient'));
  const ship = queueBoundary(owner, 102, 'ship', () => started.push('ship'));
  freezeOpeningGraphPublication(owner);
  await drain();
  assert.equal(reconciled, 0);
  assert.deepEqual(started, []);
  // Exercise suspension between steps without relying on machine speed.
  let clock = 100;
  t.mock.method(performance, 'now', () => clock += 5);
  releaseOpeningGraphPublication(owner);
  await drain();
  assert.equal(distant.mesh, kept);
  assert.equal(owner._meshes.has(997), false);
  assert.equal(reconciled, 1);
  assert.deepEqual(started, ['ship']);
  await ship;
  assert.equal(describeAuthoredUpgradeQueue(owner.scene).pending, 1);
  await renderSystem.prepareOpeningFirstPicture.call(owner);
  assert.equal(load.picture.prepared, true);
  assert.equal(load.holds.deferMeshStreaming, true);
  assert.equal(load.veil.openingSubmitted, false);
});

test('a faulted residency pass during loading is asked again instead of stranding the load', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const { drain } = backgroundOnly(t);
  const warn = t.mock.method(console, 'warn', () => {});
  const { state, owner } = loadingOwnerFixture();
  state.run = { kind: 'adventure' };
  let passes = 0;
  Object.defineProperty(owner, '_sectorHandoffStreamHoldS', {
    get() { if (passes++ === 0) throw new Error('transient residency fault'); return 0; },
    set() {}, configurable: true,
  });
  let reconciled = 0;
  Object.assign(owner, {
    _reconcileMeshesSteps: renderSystem._reconcileMeshesSteps,
    _bindPresentationMesh(entity, mesh) { entity.mesh = mesh; entity.view = { root: mesh }; },
    _publishAssetResidencyDiagnostics() { reconciled++; },
  });
  await state.render.beginOpeningLoadingAdmission();
  await drain();
  releaseOpeningMeshDefer(owner, 'loading');
  await drain();
  assert.ok(passes >= 1, 'the residency pass ran and faulted');
  assert.equal(reconciled, 0);
  t.mock.timers.tick(1100);
  await drain();
  assert.ok(passes >= 2, 'the parked pass was asked again after its deadline');
  assert.ok(warn.mock.callCount() >= 1);
});

test('context recovery wakes the current paused load without a display callback', async t => {
  const { drain } = backgroundOnly(t);
  const { state, owner } = loadingOwnerFixture();
  state.run = { kind: 'adventure' };
  owner.renderer = state.render.renderer;
  owner._contextRecovery = { losses: 1, generation: 0 };
  const rebuild = deferred();
  await state.render.beginOpeningLoadingAdmission();
  state.contextRestoreSeq += 1; // the native restore handler bumps this before it rebuilds
  const restored = runWebGlContextRestoreRebuild(owner, owner._contextRecovery, () => rebuild.promise);
  let started = 0;
  queueBoundary(owner, 111, 'ship', () => started++);
  await drain();
  assert.equal(started, 0);
  rebuild.resolve({});
  assert.equal((await restored).ok, true);
  await drain();
  assert.equal(started, 1);
});

test('the sealed Swarm picture can still admit a body after the arena cook lets go', async t => {
  const { drain } = backgroundOnly(t);
  const { state, owner } = loadingOwnerFixture();
  state.run = { kind: 'survival', phase: 'wave' };
  await state.render.beginOpeningLoadingAdmission();
  await drain();
  state.render.liveSectorGpuAdmission = true;
  await renderSystem.prepareOpeningFirstPicture.call(owner);
  assert.equal(getLoadSession(state).picture.prepared, true);
  state.render.liveSectorGpuAdmission = false; // the cook's own finally
  let started = 0;
  queueBoundary(owner, 111, 'ship', () => started++);
  await drain();
  assert.equal(started, 1);
});

test('once the exact cook releases the hulls-only hold, an off-camera payload it awaits still starts', async t => {
  const { drain } = backgroundOnly(t);
  const { state, owner } = loadingOwnerFixture();
  state.run = { kind: 'adventure' };
  await state.render.beginOpeningLoadingAdmission();
  await drain();
  let started = 0;
  queueBoundary(owner, 373, 'payload', () => started++);
  await drain();
  assert.equal(started, 0, 'still held while only hulls may load');
  resumeAuthoredUpgradeQueueAfterOpening(owner.scene);
  await drain();
  assert.equal(started, 1);
});

test('Back retires queued opening work before a background task can start it', async t => {
  const { drain } = backgroundOnly(t);
  const { state, owner, back } = loadingOwnerFixture();
  state.run = { kind: 'survival', phase: 'wave' };
  state.render.liveSectorGpuAdmission = true;
  await state.render.beginOpeningLoadingAdmission();
  const load = getLoadSession(state);
  let started = false;
  const job = queueBoundary(owner, 111, 'fx', () => { started = true; });
  back();
  await drain();
  assert.equal(load.aborted, true);
  assert.equal(started, false);
  assert.equal((await job).status, 'cancelled-before-load');
  assert.equal(getLoadSession(state).veil.openingSubmitted, false);
});

test('loading cohort schedules valid runway actors outside the camera before the authored gate', async () => {
  const { state, owner, spindle, pelican, distant, built } = loadingOwnerFixture();
  assert.equal(isInitialAuthoredCompositionEntity(spindle, state), true,
    'the reproduced payload lies in the legitimate startup runway');
  await state.render.beginOpeningLoadingAdmission();
  assert.equal(getLoadSession(owner).opening.loadingAdmission.owns(spindle), true,
    'the off-table evidence spindle owns a real required admission');
  assert.equal(getLoadSession(owner).opening.loadingAdmission.owns(pelican), true,
    'restored opening traffic receives its missing build too');
  assert.equal(getLoadSession(owner).opening.loadingAdmission.owns(distant), false,
    'the startup runway does not widen to the whole scenario catalog');
  assert.deepEqual(new Set(built), new Set([1, 373, 534]));
});

test('replayed loading acknowledgement cannot revoke a ready picture after live state returns to flight', async () => {
  const { state, owner, loadingListener } = loadingOwnerFixture();
  await state.render.beginOpeningLoadingAdmission();
  getLoadSession(state).picture.ready = true;
  getLoadSession(state).picture.owner = {
    world: state.world, generation: state.render.admissionRunGeneration,
    serial: state.world.enterSerial, sector: state.world.currentSectorId,
    renderer: state.render.renderer, context: state.contextRestoreSeq,
  };

  loadingListener({ mode: 'loading' }); // simLaneMain is replaying the event-time mode
  state.mode = 'flight'; // the reply's live/end mode is restored after dispatch
  await flush();

  assert.equal(getLoadSession(state).picture.ready, true);
  assert.ok(getLoadSession(state).picture.owner);
  assert.ok(getLoadSession(owner).opening.loadingAdmission,
    'the stale loading event must not retire the current opening cohort');
});

test('delayed loading acknowledgement preserves the cohort and accepted receipt it owns', async () => {
  const { state, owner, loadingListener } = loadingOwnerFixture();
  await state.render.beginOpeningLoadingAdmission();
  const cohort = getLoadSession(owner).opening.loadingAdmission;
  const ready = getLoadSession(owner).opening.loadingMeshesReady;
  getLoadSession(state).picture.ready = true;
  getLoadSession(state).picture.owner = {
    world: state.world, generation: state.render.admissionRunGeneration,
    serial: state.world.enterSerial, sector: state.world.currentSectorId,
    renderer: state.render.renderer, context: state.contextRestoreSeq,
  };
  loadingListener({ mode: 'loading' });
  await flush();
  assert.equal(getLoadSession(owner).opening.loadingAdmission, cohort,
    'the worker MODE acknowledgement must not retire the finite restore cohort');
  assert.equal(getLoadSession(owner).opening.loadingMeshesReady, ready);
  assert.equal(getLoadSession(state).picture.ready, true,
    'a still-current exact receipt remains published');
  state.render.admissionRunGeneration++;
  loadingListener({ mode: 'loading' });
  await flush();
  assert.equal(getLoadSession(owner).opening.loadingAdmission, null, 'a new generation still resets the old owner');
  assert.equal(getLoadSession(owner).opening.loadingMeshesReady, null);
  assert.equal(getLoadSession(state).picture.ready, false);
});

test('another restore with the same player id still retires the prior cohort', async () => {
  const { state, owner, player, loadingListener } = loadingOwnerFixture();
  await state.render.beginOpeningLoadingAdmission();
  const replacement = { ...player };
  state.entities.set(player.id, replacement);
  state.entityList[0] = replacement;
  loadingListener({ mode: 'loading' });
  await flush();
  assert.equal(getLoadSession(owner).opening.loadingAdmission, null,
    'an id reused by a different entity reference is a new restore owner');
  assert.equal(getLoadSession(owner).opening.loadingMeshesReady, null);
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
  const extras = [dormant, fallback, warm].concat(retired, detached);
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
  const subjects = [...meshes, otherPool];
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

function fixture(overrides = {}, seed = null) {
  const calls = [];
  const state = { mode: 'loading', world: { currentSectorId: 'helios', enterSerial: 1 },
    render: { admissionRunGeneration: 1,
      beginOpeningLoadingAdmission: async () => { calls.push('begin'); },
      prepareOpeningFirstPicture: async () => { calls.push('seal'); return true; },
      captureOpeningSubmissionPlan: () => {
        calls.push('capture');
        return { complete: true, firstPlayablePipelineSet: { complete: true }, drawLeaves: [], compileSubjects: [] };
      },
      drainOpeningSubmissionPlan: async (plan, options) => {
        assert.equal(options.strict, true); assert.equal(options.isActive(), true);
        calls.push('submission');
        // The real flightCook settles every leaf it touches plus the shadow
        // warm on this requirement; the fixture stands in for that producer.
        const epoch = options.originatingRequirement?.snapshot?.()?.key?.contextEpoch ?? null;
        for (const leaf of plan.drawLeaves || []) {
          options.originatingRequirement?.completeUnit(`leaf:${leaf.id}`, { contextEpoch: epoch });
        }
        options.originatingRequirement?.completeUnit('shadow', { contextEpoch: epoch });
        return { ok: true };
      },
      prepareOpeningGpuResources: async (options) => {
        assert.equal(options.required, true); assert.equal(options.isActive(), true);
        calls.push('resources'); return { skipped: false };
      }, ...overrides,
    } };
  // Per-load fields are staged on the render's LoadSession, never on a literal.
  if (seed) seed(getLoadSession(state));
  return { state, calls };
}

test('a strict sector receipt admits the current picture once and still drains the pending warm work', async () => {
  const { state, calls } = fixture();
  const render = state.render;
  const capture = render.captureOpeningSubmissionPlan;
  render.captureOpeningSubmissionPlan = () => (getLoadSession(render).picture.plan = capture());
  render.prepareLiveSectorBeforeFlight = async ({ isActive }) => ({
    exactFirstPicture: true,
    ...await prepareMobileOpeningFirstPicture(render, { state, strict: true, isActive }),
  });
  render.drainPendingPipelineAdmissions = async () => {
    assert.notEqual(getLoadSession(render).picture.ready, true, 'the picture is not ready while the warm work drains');
    calls.push('warm');
    return { remainingCount: 0 };
  };

  assert.equal(await waitForOpeningFirstPicture(state), true);
  assert.deepEqual(calls, ['begin', 'seal', 'capture', 'submission', 'resources', 'warm']);
  assert.equal(getLoadSession(render).census.requiredPackageAdmission.ready, true);
  assert.equal(getLoadSession(render).picture.ready, true);
});

// B4 (outermost-only publication): the nested strict helper inside the sector
// cook must NOT certify `prepared` while the outer wait still owes its
// post-opening pipelines. Publication happens only at the outer authority.
test('a nested strict sector helper cannot publish prepared before the outer post-opening settle', async () => {
  const { state, calls } = fixture();
  const render = state.render;
  const capture = render.captureOpeningSubmissionPlan;
  render.captureOpeningSubmissionPlan = () => (getLoadSession(render).picture.plan = capture());
  render.prepareLiveSectorBeforeFlight = async ({ isActive }) => ({
    exactFirstPicture: true,
    ...await prepareMobileOpeningFirstPicture(render, { state, strict: true, isActive }),
  });
  let finishPostOpening;
  render.preparePostOpeningPipelines = () => new Promise((resolve) => { finishPostOpening = resolve; });

  const opening = waitForOpeningFirstPicture(state);
  // Let the nested strict drain finish; the outer wait then blocks on the
  // still-pending post-opening pipelines.
  for (let i = 0; i < 50 && !calls.includes('resources'); i++) await new Promise((r) => setImmediate(r));
  assert.ok(calls.includes('resources'), 'the nested strict work ran');
  for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));
  const requirement = getLoadSession(render).requirement;
  assert.equal(requirement.snapshot().prepared, false,
    'nested strict completion must not certify prepared while outer gates remain');
  finishPostOpening({ ok: true });
  assert.equal(await opening, true);
  assert.equal(requirement.snapshot().prepared, true, 'the outer authority publishes after every gate settles');
});

// B2 (replaceable membership through the production wait): attempt one
// captures leaves a+b and dies at post-opening; the recapture names a+c.
// The departed unit must leave, the new unit must join, and the picture must
// be able to prepare — frozen attempt-one membership would strand it.
test('a recapture replaces frozen membership: departed leaves leave, new leaves join (B2)', async () => {
  const { state } = fixture();
  const render = state.render;
  let leaves = [{ id: 'a' }, { id: 'b' }];
  render.captureOpeningSubmissionPlan = () => {
    const plan = { complete: true, firstPlayablePipelineSet: { complete: true },
      drawLeaves: leaves, compileSubjects: [] };
    getLoadSession(render).picture.plan = plan;
    return plan;
  };
  render.drainOpeningSubmissionPlan = async (plan) => {
    const requirement = getLoadSession(render).requirement;
    for (const leaf of plan.drawLeaves) requirement?.completeUnit(`leaf:${leaf.id}`, { contextEpoch: null });
    requirement?.completeUnit('shadow', { contextEpoch: null });
    return { ok: true };
  };
  let failPostOpening = true;
  render.preparePostOpeningPipelines = async () => {
    if (failPostOpening) throw new Error('post-opening refused');
    return { ok: true };
  };

  await assert.rejects(waitForOpeningFirstPicture(state), /post-opening refused/);
  const requirement = getLoadSession(render).requirement;
  assert.equal(requirement.snapshot().requiredUnits, 4, 'attempt one froze a+b+shadow+sector');

  leaves = [{ id: 'a' }, { id: 'c' }];
  failPostOpening = false;
  assert.equal(await waitForOpeningFirstPicture(state), true);
  const view = requirement.snapshot();
  assert.equal(view.requiredUnits, 4, 'attempt two replaced b with c (a+c+shadow+sector)');
  assert.equal(view.completedUnits, 4);
  assert.equal(view.prepared, true, 'the recaptured picture prepares — no departed unit strands it');
});

// B3 (exact-attempt failure binding through the production wrapper): a
// replacement requirement installed mid-attempt must not receive the old
// attempt's terminal failure; without a replacement, the attempt's own
// requirement verdicts retry with the real code.
test('the retry wrapper binds terminal failure to the exact attempt requirement (B3)', async () => {
  const replaced = fixture();
  const replacedRender = replaced.state.render;
  let replacement = null;
  replacedRender.prepareLiveSectorBeforeFlight = async () => {
    replacement = getLoadSession(replacedRender).beginRequirement({
      generation: 99, arrival: 'elsewhere', contextEpoch: 9, units: [{ id: 'leaf:replacement' }],
    });
    throw Object.assign(new Error('boom'), { code: 'BOOM_CODE' });
  };
  await assert.rejects(
    waitForOpeningFirstPictureWithSingleOwnerRetry(replaced.state, { isTransitionCurrent: () => true }), /boom/);
  assert.ok(replacement);
  assert.equal(replacement.verdict().kind, 'pending', 'the replacement never receives the old attempt\'s failure');
  assert.equal(replacement.snapshot().failure, null);

  const plain = fixture();
  plain.state.render.prepareLiveSectorBeforeFlight = async () => {
    throw Object.assign(new Error('boom'), { code: 'BOOM_CODE' });
  };
  await assert.rejects(
    waitForOpeningFirstPictureWithSingleOwnerRetry(plain.state, { isTransitionCurrent: () => true }), /boom/);
  const attempt = getLoadSession(plain.state.render).requirement;
  assert.equal(attempt.verdict().kind, 'retry');
  assert.equal(attempt.snapshot().failure.code, 'BOOM_CODE');
});

// B3 (joined attempts): two wrapper callers join ONE run; the failure binds
// to the run's stored requirement exactly once, and no second cook runs.
test('joined wrapper attempts share one run and bind failure to its requirement (B3)', async () => {
  const { state } = fixture();
  const render = state.render;
  let sectorCalls = 0;
  let releaseSector;
  const gate = new Promise((resolve) => { releaseSector = resolve; });
  render.prepareLiveSectorBeforeFlight = async () => {
    sectorCalls += 1;
    await gate;
    throw Object.assign(new Error('joined boom'), { code: 'JOINED_BOOM' });
  };
  const first = waitForOpeningFirstPictureWithSingleOwnerRetry(state, { isTransitionCurrent: () => true });
  const second = waitForOpeningFirstPictureWithSingleOwnerRetry(state, { isTransitionCurrent: () => true });
  releaseSector();
  await assert.rejects(first, /joined boom/);
  await assert.rejects(second, /joined boom/);
  assert.equal(sectorCalls, 1, 'both callers joined the same sector cook');
  const requirement = getLoadSession(render).requirement;
  assert.equal(requirement.verdict().kind, 'retry');
  assert.equal(requirement.snapshot().failure.code, 'JOINED_BOOM');
});

// B3 (mobile freeze ownership): a matching replacement installed while the
// helper awaits capture is NOT this route's failure target — only a
// requirement the route itself created may be re-bound at freeze.
test('mobile freeze does not adopt a replacement requirement it did not create (B3)', async () => {
  const { state } = fixture();
  const render = state.render;
  let replacement = null;
  render.captureOpeningSubmissionPlan = () => {
    replacement = getLoadSession(render).beginRequirement({
      generation: 1, arrival: 'helios', contextEpoch: null, units: [{ id: 'leaf:replacement' }],
    });
    return { complete: true, firstPlayablePipelineSet: { complete: true }, drawLeaves: [] };
  };
  let drained = false;
  render.drainOpeningSubmissionPlan = async () => {
    drained = true;
    throw Object.assign(new Error('drain boom'), { code: 'DRAIN_BOOM' });
  };
  await assert.rejects(
    prepareMobileOpeningFirstPicture(render, { state, strict: true }),
    /superseded/);
  assert.equal(drained, false, 'the stale helper stops before draining into the replacement');
  assert.ok(replacement);
  assert.equal(replacement.snapshot().failure, null,
    'the replacement never receives the old helper\'s failure');
  assert.equal(replacement.verdict().kind, 'pending');
  assert.equal(replacement.snapshot().requiredUnits, 1,
    'the stale helper never recaptured/freezed the replacement\'s membership');
});

// B3 (Astra #5): a MISMATCHED replacement (different key) installed while
// the stale helper awaits must survive untouched — ownership is established
// BEFORE the creation branch, so the stale helper never creates over it.
// The drain here is the REAL flightCook.submit, and a strict submit with
// no originating owner refuses before any work.
test('mismatched mobile replacement survives; real flightCook refuses ownerless strict submit (B3)', async () => {
  const { state } = fixture();
  const render = state.render;
  const session = getLoadSession(render);
  const flightCook = createFlightCook({ _envMap: null }, {
    state: { mode: 'loading', contextRestoreSeq: 0, render },
    renderer: {}, scene: new THREE.Scene(), cam: {},
    captureLiveSectorCookStale: () => () => false,
    rendererGenerationIsActive: () => true,
    resolveWorldPresentationEntity: (_state, id) => ({ id, type: 'ship' }),
    touchExactTargetSubjects: async () => ({ drawnLeafIds: [] }),
    mintTouchDrawableSession: () => null,
    warmOpeningShadowPipelines: async () => ({ ok: true }),
    createOpeningSpecimenCohort: () => ({ leaves: [], dispose: () => {} }),
    captureGpuPass: () => null,
  });
  let replacement = null;
  let drainCalls = 0;
  render.captureOpeningSubmissionPlan = () => {
    replacement = session.beginRequirement({
      generation: 99, arrival: 'elsewhere', contextEpoch: 9, units: [{ id: 'leaf:replacement' }],
    });
    return { complete: true, firstPlayablePipelineSet: { complete: true }, drawLeaves: [] };
  };
  render.drainOpeningSubmissionPlan = (plan, options) => {
    drainCalls += 1;
    return flightCook.submit(plan, options);
  };
  await assert.rejects(
    prepareMobileOpeningFirstPicture(render, { state, strict: true }),
    (error) => error?.code === 'OPENING_EXACT_OWNER_INACTIVE');
  assert.equal(drainCalls, 0, 'the stale helper stops before the real drain');
  assert.ok(replacement);
  assert.equal(replacement.snapshot().cancelled, null,
    'the mismatched replacement was NOT cancelled/superseded by stale-helper creation');
  assert.equal(replacement.verdict().kind, 'pending');
  assert.equal(replacement.snapshot().requiredUnits, 1,
    'the stale helper never recaptured the replacement membership');
  // Real submit, strict, no originating owner: refused before any work.
  await assert.rejects(
    flightCook.submit({
      complete: true,
      firstPlayablePipelineSet: { complete: true, openingProgramKeys: [] },
      programCompileSubjects: [], drawLeaves: [], compileSubjects: [],
    }, { strict: true }),
    (error) => error?.code === 'OPENING_EXACT_OWNER_INACTIVE');
});

// B4 (Astra #5): standalone sector with NO pre-existing requirement — the
// helper creates the requirement, and that ONE owner travels out on the
// result so the renderer exit publishes it. Ownerless publication fails.
test('standalone strict helper publishes its own created requirement (B4)', async () => {
  const { state } = fixture();
  const render = state.render;
  const capture = render.captureOpeningSubmissionPlan;
  render.captureOpeningSubmissionPlan = () => (getLoadSession(render).picture.plan = capture());
  const admitted = await prepareMobileOpeningFirstPicture(render, { state, strict: true });
  assert.ok(admitted.publicationRequirement, 'the helper-created owner travels out');
  assert.equal(admitted.publicationRequirement, getLoadSession(render).requirement);
  assert.equal(admitted.publicationRequirement.snapshot().prepared, true,
    'standalone publication landed — never success-covered without an owner');
  await assert.rejects(
    publishRequirementReadiness(render, 0, null),
    (error) => error?.code === 'OPENING_EXACT_OWNER_INACTIVE');
});

// B3 (Astra #6): REAL session rebind — the same requirement object is
// rebound onto a replacement session mid-helper (the Retry-transfer
// shape). Object identity alone must not pass: the stale helper stops
// and never freezes/mutates the rebound requirement.
test('same-object session rebind fails the helper stale check (B3)', async () => {
  const { state } = fixture();
  const render = state.render;
  const session = getLoadSession(render);
  const requirement = session.beginRequirement({
    generation: 1, arrival: 'helios', contextEpoch: null, units: [{ id: 'leaf:entry' }],
  });
  // Production Retry topology: reopen with the live launch identity, then
  // the replay's REAL session replacement carries the requirement onto
  // the INSTALLED next session (token + generation + arrival bound).
  requirement.fail('submission', new Error('entry failure'));
  requirement.retry({ generation: 1, arrival: 'helios', contextEpoch: null });
  let drainCalls = 0;
  render.drainOpeningSubmissionPlan = async () => {
    drainCalls += 1;
    return { ok: true };
  };
  render.captureOpeningSubmissionPlan = () => {
    replaceLoadSession(state.render, state, {
      reason: 'mode-loading', generation: 1, carryArrival: 'helios',
      carryToken: requirement.snapshot().replayToken,
    });
    return { complete: true, firstPlayablePipelineSet: { complete: true }, drawLeaves: [] };
  };
  await assert.rejects(
    prepareMobileOpeningFirstPicture(render, { state, strict: true }),
    (error) => error?.code === 'OPENING_EXACT_OWNER_INACTIVE');
  assert.equal(drainCalls, 0, 'the stale helper never reaches the drain');
  assert.equal(requirement.snapshot().ownerSession, getLoadSession(render),
    'the requirement belongs to the INSTALLED live session (production carry topology)');
  assert.equal(requirement.snapshot().frozen, false,
    'the stale helper never recaptured/froze the rebound requirement');
  assert.equal(requirement.verdict().kind, 'pending',
    'the rebound successor received no stale verdict');
  assert.equal(requirement.snapshot().cancelled, null);
});

// B4 (Astra #6): standalone strict admission WITH a populated ship cohort
// — the helper runs the ship admission producer itself, and the deferred
// renderer-exit publication lands on the helper's owner.
test('standalone helper admits a populated ship cohort before publication (B4)', async () => {
  const { state } = fixture();
  const render = state.render;
  const session = getLoadSession(render);
  const root = { userData: {}, traverse(fn) { fn({ isMesh: true, geometry: {}, material: {} }); } };
  const ship = { id: 42, type: 'ship', alive: true, occupantGeneration: 1 };
  const cohort = {
    entities: () => [ship], usesResidentShip: () => true, retainResidentShip: () => {},
  };
  session.opening.loadingAdmission = cohort;
  const capture = render.captureOpeningSubmissionPlan;
  render.captureOpeningSubmissionPlan = () => (session.picture.plan = capture());
  render.prepareRequiredOpeningShipMeshes = ({ isActive }) => admitRequiredOpeningShipMeshes(cohort, {
    render, isActive, rootFor: () => root, isBound: () => true, admit: async () => true,
  });
  const admitted = await prepareMobileOpeningFirstPicture(render, {
    state, strict: true, deferPublication: true,
  });
  assert.ok(admitted.publicationRequirement, 'the helper owner travels out');
  assert.equal(admitted.publicationRequirement.snapshot().prepared, false,
    'deferred: nothing publishes before the renderer exit');
  // The deferred renderer exit, composed exactly as production does it.
  const published = await publishRequirementReadiness(
    render, state.contextRestoreSeq ?? null, admitted.publicationRequirement);
  assert.equal(published, true, 'renderer-exit publication lands');
  assert.equal(admitted.publicationRequirement.snapshot().prepared, true,
    'the populated standalone picture prepares — ships admitted by the producer');
});

// B3/B4 (Astra #8): a successor session must NOT join the previous
// session's still-active outer wait after a Retry transfer — it starts
// its own admission instead of inheriting the abandoned promise.
test('successor session does not join the previous session outer wait (B3/B4)', async () => {
  const { state } = fixture();
  const render = state.render;
  const capture = render.captureOpeningSubmissionPlan;
  render.captureOpeningSubmissionPlan = () => (getLoadSession(render).picture.plan = capture());
  let sectorCalls = 0;
  let releaseSector;
  const gate = new Promise((resolve) => { releaseSector = resolve; });
  render.prepareLiveSectorBeforeFlight = async () => {
    sectorCalls += 1;
    await gate;
    return { exactFirstPicture: true };
  };
  const first = waitForOpeningFirstPicture(state);
  const firstRequirement = getLoadSession(render).requirement;
  assert.ok(firstRequirement, 'the first wait created its requirement synchronously');
  // Let the first wait reach (and park inside) its sector cook.
  for (let i = 0; i < 50 && sectorCalls < 1; i++) await new Promise((r) => setImmediate(r));
  assert.equal(sectorCalls, 1, 'the first wait is parked in its sector cook');
  // Retry transfer: reopen under the same launch identity, then the real
  // replacement carries it onto the installed successor session.
  firstRequirement.fail('submission', new Error('first failure'));
  firstRequirement.retry({ generation: 1, arrival: 'helios', contextEpoch: state.contextRestoreSeq ?? null });
  replaceLoadSession(state.render, state, {
    reason: 'mode-loading', generation: 1, carryArrival: 'helios',
    carryToken: firstRequirement.snapshot().replayToken,
  });
  assert.equal(firstRequirement.snapshot().ownerSession, getLoadSession(render),
    'the requirement was carried onto the successor session');
  const second = waitForOpeningFirstPicture(state);
  assert.notEqual(second, first, 'the successor does not join the abandoned wait');
  releaseSector();
  await assert.rejects(first);
  assert.equal(await second, true, 'the successor runs its own admission to completion');
  assert.ok(sectorCalls >= 2, 'the successor cook ran independently');
});

// B3/B5 (sector-retry recook): an exact-owner-inactive sector rejection is
// retryable, so the wrapper recaptures — and the rejected sector promise
// must be retired first, or attempt two re-awaits the same rejection
// without ever recooking.
test('a retryable rejected sector cook is retired before recapture recooks (B3)', async () => {
  const { state } = fixture();
  const render = state.render;
  const capture = render.captureOpeningSubmissionPlan;
  render.captureOpeningSubmissionPlan = () => (getLoadSession(render).picture.plan = capture());
  let sectorCalls = 0;
  render.prepareLiveSectorBeforeFlight = async ({ isActive }) => {
    sectorCalls += 1;
    if (sectorCalls === 1) {
      throw Object.assign(new Error('owner went inactive'), { code: 'OPENING_EXACT_OWNER_INACTIVE' });
    }
    return {
      exactFirstPicture: true,
      ...await prepareMobileOpeningFirstPicture(render, { state, strict: true, isActive }),
    };
  };
  const ready = await waitForOpeningFirstPictureWithSingleOwnerRetry(state, { isTransitionCurrent: () => true });
  assert.equal(ready, true);
  assert.equal(sectorCalls, 2, 'recapture recooked instead of reusing the rejected sector promise');
});

test('the outer gate runs its strict path for lenient, unrecognized or stale sector receipts', async () => {
  for (const reason of ['lenient', 'unrecognized', 'plan', 'context']) {
    const { state, calls } = fixture();
    const render = state.render;
    const capture = render.captureOpeningSubmissionPlan;
    const drain = render.drainOpeningSubmissionPlan;
    render.captureOpeningSubmissionPlan = () => (getLoadSession(render).picture.plan = capture());
    render.drainOpeningSubmissionPlan = (plan, options) => {
      if (options) return drain(plan, options);
      calls.push('lenient');
      return { ok: true };
    };
    const strict = reason !== 'lenient';
    const cooked = await prepareMobileOpeningFirstPicture(render, { state, strict });
    if (reason === 'unrecognized') cooked.exactOpeningReceipt = { ...cooked.exactOpeningReceipt };
    if (reason === 'plan') getLoadSession(render).picture.plan = { ...getLoadSession(render).picture.plan };
    if (reason === 'context') state.contextRestoreSeq = 1;
    getLoadSession(render).promises.openingLiveSector = Promise.resolve({ exactFirstPicture: true, ...cooked });

    assert.equal(await waitForOpeningFirstPicture(state), true, reason);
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
  const first = waitForOpeningFirstPicture(state);
  const second = waitForOpeningFirstPicture(state);
  assert.equal(first, second);
  await flush();
  assert.notEqual(getLoadSession(state).picture.ready, true, 'acceptance waits for the resources');
  assert.deepEqual(calls, ['begin', 'seal', 'capture', 'submission']);
  resources.resolve({ skipped: false });
  assert.equal(await first, true);
  assert.equal(getLoadSession(state.render).census.requiredPackageAdmission.status, 'accepted');
  assert.equal(getLoadSession(state).picture.ready, true);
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
  const first = waitForOpeningFirstPicture(state);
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
  assert.notEqual(getLoadSession(state).picture.ready, true);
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
    { name: 'real GPU failure', current: true, failure: Object.assign(new Error('texture allocation failed'),
      { code: 'GPU_ALLOCATION_FAILED' }), expectedAttempts: 1, resolves: false },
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
      assert.equal(await waitForOpeningFirstPictureWithSingleOwnerRetry(state,  options), true,
        scenario.name);
      assert.equal(getLoadSession(state).picture.ready, true, scenario.name);
    } else {
      await assert.rejects(
        waitForOpeningFirstPictureWithSingleOwnerRetry(state,  options),
        scenario.failure,
        scenario.name,
      );
      assert.notEqual(getLoadSession(state).picture.ready, true, scenario.name);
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
    const opening = waitForOpeningFirstPictureWithSingleOwnerRetry(state,  { isTransitionCurrent: () => true });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(getLoadSession(state).promises.openingLiveSector, null, 'settled failed cook is released');
    state.contextRestoreSeq = 1;
    assert.equal(sectorAttempts, 1, 'native context restore alone cannot retry the cook');
    contextRecovery.generation += 1;
    contextRecovery.pending = false;
    state.render.contextLost = false;
    assert.equal(await opening, true);
    assert.equal(sectorAttempts, 2);
    assert.equal(calls.filter(call => call === 'begin').length, 2);
    assert.equal(getLoadSession(state).picture.ready, true);
  });
}

test('a lost opening cook stays failed if loading is canceled, the context stays lost, or it is lost again', async () => {
  for (const scenario of ['canceled', 'new-loss', 'retry-loss']) {
    const contextRecovery = { losses: 0, generation: 0, pending: false };
    const contextLoss = new Error('webgl-context-lost-during-live-sector-cook');
    let sectorAttempts = 0;
    let current = true;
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
    const rejection = assert.rejects(waitForOpeningFirstPictureWithSingleOwnerRetry(state,  {
      isTransitionCurrent: () => current,
    }), error => error === contextLoss);
    await new Promise(resolve => setImmediate(resolve));

    if (scenario === 'canceled') current = false;
    if (scenario === 'new-loss') contextRecovery.losses += 1;
    if (scenario === 'retry-loss') {
      contextRecovery.generation = 1;
      contextRecovery.pending = false;
      state.render.contextLost = false;
      state.contextRestoreSeq = 1;
    }
    await rejection;
    assert.equal(sectorAttempts, scenario === 'retry-loss' ? 2 : 1, scenario);
    assert.notEqual(getLoadSession(state).picture.ready, true, scenario);
  }
});

test('a late rejected owner cannot clear a newer first-picture run or sector cook', async () => {
  const oldCook = deferred();
  const newCook = deferred();
  let cookCalls = 0;
  const { state } = fixture({
    prepareLiveSectorBeforeFlight: () => (++cookCalls === 1 ? oldCook.promise : newCook.promise),
  });

  const oldRun = waitForOpeningFirstPicture(state);
  await flush();
  const oldOwnerCook = getLoadSession(state).promises.openingLiveSector;
  assert.ok(oldOwnerCook);

  state.render.admissionRunGeneration += 1;
  getLoadSession(state).promises.openingLiveSector = newCook.promise;
  const newRun = waitForOpeningFirstPicture(state);
  assert.notEqual(newRun, oldRun);
  await flush();
  assert.equal(getLoadSession(state).promises.openingLiveSector, newCook.promise);

  oldCook.reject(Object.assign(new Error('old residency owner retired'), {
    name: 'AbortError', code: 'GPU_RESIDENCY_OWNER_INACTIVE',
  }));
  await assert.rejects(oldRun, (error) => error.code === 'GPU_RESIDENCY_OWNER_INACTIVE');
  assert.equal(getLoadSession(state).promises.openingLiveSector, newCook.promise,
    'retiring the old run must preserve the newer owner’s sector cook');
  assert.equal(waitForOpeningFirstPicture(state), newRun,
    'the old rejection must not evict the newer cached first-picture run');

  newCook.resolve({ skipped: false, opening: { settled: true } });
  assert.equal(await newRun, true);
});

test('launch joins the current-sector cook before sealing the exact picture', async () => {
  const cook = deferred();
  const { state, calls } = fixture({}, (session) => { session.promises.openingLiveSector = cook.promise; });
  const first = waitForOpeningFirstPicture(state);
  assert.equal(waitForOpeningFirstPicture(state), first);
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

  const first = waitForOpeningFirstPicture(state);
  assert.equal(waitForOpeningFirstPicture(state), first);
  assert.equal(await first, true);
  assert.equal(prior.length, 1);
  assert.equal(getLoadSession(render).census.cookLedger[0].kind, 'opening-recook');
  assert.equal(getLoadSession(render).census.cookLedger[0].admissionRunGeneration, 2);
  assert.deepEqual(getLoadSession(render).census.cookLedger.map(row => row.step), [
    'begin', 'exact.mesh-staging', 'live.sessionRecookPayloads', 'exact.current-sector',
    'exact.seal', 'exact.capture', 'exact.submission', 'exact.residency',
  ]);
});

test('a failed or cancelled current-sector cook never authorizes the exact picture', async () => {
  for (const result of [false, { partial: true }, { reason: 'sector-superseded' },
    { cook: { reason: 'sector-superseded' } }, { opening: { settled: false } }]) {
    const { state, calls } = fixture({}, (session) => { session.promises.openingLiveSector = Promise.resolve(result); });
    await assert.rejects(waitForOpeningFirstPicture(state), /current-sector preparation did not complete/);
    assert.deepEqual(calls, ['begin']);
    assert.notEqual(getLoadSession(state).picture.ready, true);
  }
});

test('a failed current-sector composition preserves its bounded admission receipt', async () => {
  const { state, calls } = fixture({}, (session) => { session.promises.openingLiveSector = Promise.resolve({
    skipped: false,
    opening: {
      settled: false,
      reason: 'unstartable',
      pending: 7,
      ids: ['player', 'wing', 'actor-3', 'actor-4', 'actor-5', 'actor-6', 'actor-7'],
      statuses: ['player:loading', 'wing:no-hook', 'actor-3:loading'],
    },
  }); });

  await assert.rejects(waitForOpeningFirstPicture(state), (error) => {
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
  assert.notEqual(getLoadSession(state).picture.ready, true);
});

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

function livePictureBarrier(owner) {
  const source = readFileSync(process.env.ENTRY_SOURCE_RENDERER || new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const start = source.indexOf('if (ownsFirstPictureBarrier) {');
  const end = source.indexOf('// PQ-210.00 — a roster-prewarm exemplar', start);
  assert.ok(start > 0 && end > start);
  return new Function('state', 'cookStale', 'cookSuperseded', 'survivalRunHoldsArena', 'releaseOpeningGraphPublication',
    `return (async () => { let firstPictureError = null; const ownsFirstPictureBarrier = true;
      ${source.slice(start, end)} return firstPictureError; })();`)
    .call(owner, owner.state, () => false, {}, () => false, releaseOpeningGraphPublication);
}

test('the real live-sector handover gives required batch preparation the whole picture window with no clock', async (t) => {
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
  assert.equal(getLoadSession(owner).picture.prepared, true);
});

test('final live-sector handover replaces only stale composition samples with a fresh owner verdict', async () => {
  const source = readFileSync(process.env.ENTRY_SOURCE_RENDERER || new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const start = source.indexOf('let finalOpening = opening;');
  const end = source.indexOf('\n      } finally {', start);
  const reserveStart = source.indexOf('let leanManifestProof = null;');
  const reserveEnd = source.indexOf('if (!recook && this._simHelpers)', reserveStart);
  const paceStart = source.indexOf('const yieldLiveSectorGpuSlice =');
  const paceEnd = source.indexOf('const yieldCookWork =', paceStart);
  assert.ok(paceStart > 0 && paceEnd > paceStart);
  assert.ok(start > 0 && end > start);
  assert.ok(reserveStart > 0 && reserveEnd > reserveStart);
  for (const fresh of [{ settled: true, pending: 0 },
    { settled: false, pending: 1, reason: 'unstartable' },
    { settled: false, pending: 1, reason: 'timeout' }]) {
    const initial = { settled: false, pending: 3, reason: 'timeout' };
    const state = { mode: 'loading', render: stageLoadSession({
      'census.cookLedger': [{ step: 'live.openingComposition', outcome: 'timeout' }],
    }) };
    const owner = { _meshes: new Map(), prepareOpeningFirstPicture: async () => true,
      _parkBoundedWarmRoots: () => ({ roots: 0, nodes: 0 }) }, rows = [];
    const env = { state, opening: initial, recook: false, sectorId: 'helios',
      resumed: null, upgrades: null, pending: null, cook: null, leftover: null,
      renderer: {}, scene: {}, cookSuperseded: {}, cookStale: () => false,
      prepareNow: () => 0, checkOpeningGpuResult,
      postTaskAtBackgroundPriorityBounded: queueMicrotask,
      waitForOpeningCompositionSettled: async (_state, options) => {
        await options.yieldToMain();
        assert.equal(options.timeoutMs, openingLoadPolicy({ shouldAwaitGpuCook: true, mode: 'loading' }).compositionSettleMs);
        assert.equal(options.meshes, owner._meshes); return fresh;
      }, recordOpeningCookStep: (...row) => rows.push(row),
      loadPolicy: openingLoadPolicy({ shouldAwaitGpuCook: true, mode: 'loading' }),
      survivalRunHoldsArena: () => false, legOptions: {}, SWARM_RULESET: 'swarm',
      observePipelineAdmission: (value) => value,
      prepareStartupGpuResidency: async () => ({ skipped: false }), residencyPolicy: () => ({}),
      createSlicedYield: fn => fn, yieldToBrowser: async () => {}, pacedFrameSpend: () => 0,
      PACED_FRAME_BUDGET_MS: 8, notePacedFrameSpend() {}, recordAuthoredAdmissionBlockingSlice() {},
    };
    const result = await new Function('env', `with (env) { return (async () => {
      ${source.slice(paceStart, paceEnd)}
      ${source.slice(reserveStart, reserveEnd)}
      ${source.slice(start, end)}
    })(); }`).call(owner, env);
    assert.equal(result.opening, fresh);
    assert.equal(state.render.openingCompositionSettle, fresh);
    assert.equal(initial.settled, false, 'the earlier diagnostic sample remains truthful');
    assert.equal(getLoadSession(state.render).census.cookLedger[0].outcome, 'timeout');
    assert.equal(rows[0][1], 'live.openingCompositionFinal');
    assert.equal(owner._sessionLiveSectorCookedId, fresh.settled ? 'helios' : undefined);
  }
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
    await waitForOpeningFirstPicture(state);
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
    await assert.rejects(waitForOpeningFirstPicture(state), /incomplete|loading-budget|did not complete|ship.glb missing/);
    assert.notEqual(getLoadSession(state.render).census.requiredPackageAdmission?.status, 'accepted');
    assert.notEqual(getLoadSession(state).picture.ready, true);
  }
});

test('strict picture failure retains its capture diagnostic for teardown', async () => {
  const detail = { reason: 'incomplete-plan', blockingReasons: [{ role: 'player', reason: 'no-leaves' }] };
  const { state } = fixture({ captureOpeningSubmissionPlan: () => {
    state.render.openingPlanCaptureFailure = detail;
    return { complete: false };
  } });
  await assert.rejects(waitForOpeningFirstPicture(state), /opening submission plan is incomplete/);
  assert.equal(state.render.openingFirstPicturePlanFailure, detail);
});

test('an Again recaptures a drifting plan once; a plan still incomplete after the recapture verdicts retry, never a synthetic ready', async () => {
  // A restart in a populated room (an Again after real flight) stepped its plan census across
  // presents and saw a root change, so the first capture came back incomplete. The retry
  // recaptures once; the second capture is clean and the run enters flight.
  let captures = 0;
  const drifted = fixture({ captureOpeningSubmissionPlan: () => {
    captures += 1;
    if (captures === 1) return { complete: false };
    return { complete: true, firstPlayablePipelineSet: { complete: true }, drawLeaves: [], compileSubjects: [] };
  } });
  const options = { isActive: () => true, isTransitionCurrent: () => true };
  assert.equal(await waitForOpeningFirstPictureWithSingleOwnerRetry(drifted.state,  options), true);
  assert.equal(captures, 2);
  assert.equal(getLoadSession(drifted.state).picture.ready, true);

  // The strict receipt stays invalid: the wrapper recaptures once, gives up, and the
  // requirement verdicts `retry` with the plan's real failure code (LOAD-16). No synthetic
  // ready marks the resident picture ready.
  let broken = 0;
  const detail = { reason: 'incomplete-plan', emptyBlockingRootCount: 2, firstPlayableReason: 'missing-root' };
  const stuck = fixture({ captureOpeningSubmissionPlan: () => {
    broken += 1;
    stuck.state.render.openingPlanCaptureFailure = detail;
    return { complete: false };
  } });
  await assert.rejects(waitForOpeningFirstPictureWithSingleOwnerRetry(stuck.state, options), /incomplete/);
  assert.equal(broken, 2, 'one recapture, not a loop');
  assert.equal(openingFirstPictureIsReady(stuck.state), false);
  assert.equal(stuck.state.render.openingFirstPicturePlanFailure, detail);
  const stuckVerdict = getLoadSession(stuck.state).requirement?.verdict();
  assert.equal(stuckVerdict?.kind, 'retry', 'the wrapper verdicts the requirement when it gives up');
  assert.equal(stuckVerdict?.failure?.code, 'OPENING_PLAN_INCOMPLETE', 'the real failure code reaches the pane surface');

  // A stale transition never retries.
  let stale = 0;
  const gone = fixture({ captureOpeningSubmissionPlan: () => { stale += 1; return { complete: false }; } });
  await assert.rejects(waitForOpeningFirstPictureWithSingleOwnerRetry(gone.state, 
    { isActive: () => true, isTransitionCurrent: () => false }), /incomplete/);
  assert.equal(stale, 1);
});

test('publication refuses a picture whose submission left a unit pending, after one recapture', async () => {
  let submissions = 0;
  const { state } = fixture({
    drainOpeningSubmissionPlan: async () => { submissions += 1; return { ok: true }; },
  });
  const options = { isActive: () => true, isTransitionCurrent: () => true };
  await assert.rejects(
    waitForOpeningFirstPictureWithSingleOwnerRetry(state, options),
    error => error.code === 'OPENING_PLAN_INCOMPLETE' && /shadow/.test(error.message));
  assert.equal(submissions, 2, 'one recapture under the same requirement, then give up');
  assert.equal(getLoadSession(state).picture.ready, false);
});

test('only device loss and failed allocations can abort the current opening graphics gate', async () => {
  assert.deepEqual(Object.values(OPENING_GPU_ABORT_REASONS), ['device-lost', 'allocation-failed']);
  const open = state => waitForOpeningFirstPictureWithSingleOwnerRetry(state, { isTransitionCurrent: () => true });
  for (const [stage, result, reason] of [
    ['prepareLiveSectorBeforeFlight', { contextLost: true }, 'device-lost'],
    ['prepareOpeningGpuResources', { geometryResidency: { contextLost: true } }, 'device-lost'],
    ['prepareOpeningGpuResources', { error: Object.assign(new Error('allocation refused'), { code: 'GPU_OUT_OF_MEMORY' }) }, 'allocation-failed'],
    ['drainOpeningSubmissionPlan', Object.assign(new Error('driver error'), { code: 0x0505 }), 'allocation-failed'],
    ['prepareRequiredOpeningShipMeshes', Object.assign(new Error('device gone'), { code: 'GPU_CONTEXT_LOST' }), 'device-lost'],
  ]) {
    const { state } = fixture({ [stage]: async () => {
      if (result instanceof Error) throw result;
      return result;
    } });
    await assert.rejects(open(state), error => openingGpuAbortReason(error) === reason, stage);
    assert.equal(openingFirstPictureIsReady(state), false);
  }
  // Passing the game's own picture budget is not a failed allocation and ends no launch.
  assert.equal(openingGpuAbortReason({ code: 'SF_TEXTURE_BUDGET' }), null);
  for (const [stage, result] of [
    ['beginOpeningLoadingAdmission', new Error('stale inventory')],
    ['prepareRequiredOpeningShipMeshes', new Error('opening ship roster is unavailable')],
    ['prepareLiveSectorBeforeFlight', { opening: { settled: false, reason: 'pending' } }],
    ['prepareOpeningFirstPicture', false],
    ['drainOpeningSubmissionPlan', new Error('missing program key')],
    ['prepareOpeningGpuResources', { skipped: true, reason: 'loading-budget' }],
    ['prepareOpeningGpuResources', { partial: true }],
    ['preparePostOpeningPipelines', new Error('stale shader binding')],
    ['drainPendingPipelineAdmissions', new Error('pending upload retired')],
  ]) {
    const { state } = fixture({ [stage]: async () => {
      if (result instanceof Error) throw result;
      return result;
    } });
    // LOAD-16: a non-abort required failure is no longer papered over with a synthetic
    // resident-ready picture. The wrapper propagates it and verdicts the requirement retry.
    await assert.rejects(open(state), stage);
    assert.equal(openingFirstPictureIsReady(state), false, stage);
    assert.equal(getLoadSession(state).requirement?.verdict().kind, 'retry', stage);
  }
});

test('a superseded world cannot use a recoverable opening error to release its replacement', async () => {
  const { state } = fixture({ prepareOpeningGpuResources: async () => {
    state.world = { ...state.world };
    throw new Error('retired upload');
  } });
  await assert.rejects(waitForOpeningFirstPictureWithSingleOwnerRetry(state, { isTransitionCurrent: () => true }), /retired upload/);
  assert.equal(getLoadSession(state).picture.ready, false);
});

test('a stalled cook relinquishes its submissions and verdicts retry instead of revealing a resident picture', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const cook = deferred();
  let owns;
  const { state, calls } = fixture({ prepareLiveSectorBeforeFlight: ({ isActive }) => {
    owns = isActive;
    return cook.promise;
  } });
  const opening = waitForOpeningFirstPictureWithSingleOwnerRetry(state, { isTransitionCurrent: () => true });
  const rejected = assert.rejects(opening, /stopped progressing/);
  await flush();
  assert.equal(owns(), true);
  now = 45000;
  t.mock.timers.tick(now);
  await rejected;
  assert.equal(owns(), false, 'the stalled attempt relinquishes its submission owner');
  assert.equal(openingFirstPictureIsReady(state), false, 'no synthetic ready covers a stalled cook');
  const verdict = getLoadSession(state).requirement?.verdict();
  assert.equal(verdict?.kind, 'retry', 'the stall verdicts retry at its stage');
  assert.equal(verdict?.failure?.code, 'LOAD_STALLED');
  cook.resolve({ opening: { settled: true } });
  await flush();
  assert.deepEqual(calls, ['begin'], 'the late cook did not publish over the failed attempt');
});

test('world, generation and context replacement discard stale completions', async () => {
  for (const replace of [
    (state) => { state.world = { ...state.world }; },
    (state) => { state.render.admissionRunGeneration++; },
    (state) => { state.contextRestoreSeq = 1; },
  ]) {
    const seal = deferred();
    const { state, calls } = fixture({ prepareOpeningFirstPicture: () => seal.promise });
    const old = waitForOpeningFirstPicture(state);
    const rejected = assert.rejects(old, /superseded/);
    await flush(); replace(state); seal.resolve(true); await rejected;
    assert.equal(calls.includes('submission'), false);
    assert.notEqual(getLoadSession(state).picture.ready, true);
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
  effects.set('bullet-time', { scale: .35 });
  effects.set('runtime:pause', { scale: 0 });
  holdOpeningPresentationUntilPaint(state, effects);
  assert.equal(state.render.releaseOpeningPresentationHold(), false);
  assert.equal(effects.describeRequests()['runtime:first-picture'].scale, 0);
  state.render.worldSubmittedFrames = 1;
  applyFirstPlayablePaintRelease({ state });
  assert.equal(effects.describeRequests()['runtime:first-picture'], undefined);
  assert.equal(state.timeScale, 0);
  effects.clear('runtime:pause'); assert.equal(state.timeScale, .35);
});

async function prepareDeferredPicture() {
  const { state } = fixture();
  const scene = new THREE.Scene();
  const pooled = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  scene.add(pooled);
  const owner = { state, _renderGraph: {}, _shadowDepthEnabled: () => false, _shadowDepthLight: () => null };
  const session = ensureLoadSession(owner, state);
  const cook = createFlightCook(owner, {
    state, renderer: {}, scene, cam: { obj: new THREE.PerspectiveCamera() },
    captureLiveSectorCookStale: () => () => false, rendererGenerationIsActive: () => true,
    captureGpuPass: () => null, warmOpeningShadowPipelines: async () => ({ ok: true }),
  });
  const calls = [];
  state.render.resumeDeferredPipelineAdmissions = options => calls.push(options);
  state.render.captureOpeningSubmissionPlan = () => ({
    complete: true, firstPlayablePipelineSet: { complete: true, openingProgramKeys: [] },
    programCompileSubjects: [], drawLeaves: [], compileSubjects: [], pooledResourceSubjects: [pooled],
  });
  state.render.drainOpeningSubmissionPlan = cook.submit;
  const pending = waitForOpeningFirstPicture(state);
  assert.equal(session.preparedForRun(1, 'helios', null), false);
  assert.equal(await pending, true);
  assert.equal(session.preparedForRun(1, 'helios', null), true);
  assert.equal(cook.speculative.pendingFor(session), 1);
  return { state, owner, session, cook, calls, requirement: session.currentRequirement() };
}

test('accepted submission replaces the veil deadline without releasing the paint or simulation hold', async () => {
  const { state, owner, session, cook, calls, requirement } = await prepareDeferredPicture();
  const effects = createTimeEffects(state);
  holdOpeningPresentationUntilPaint(state, effects);
  state.mode = 'flight';
  session.veil.holdsSim = true;
  session.holds.deferMeshStreaming = true;
  const key = requirement.snapshot().key;
  assert.equal(requirement.noteSubmittedFrame({ ...key, generation: 2 }), false);
  assert.equal(releaseDeferredPipelineAdmissionsAfterVeil(owner), false);
  assert.deepEqual(calls, []);
  assert.equal(cook.speculative.pendingFor(session), 1);
  state.render.worldSubmittedFrames = 1;
  requirement.noteSubmittedFrame({ ...key, frame: 1 });
  requirement.noteSubmittedFrame({ ...key, frame: 2 });
  assert.equal(cook.speculative.pendingFor(session), 0);
  assert.equal(cook.speculative.snapshot().draining, true);
  assert.deepEqual(calls, [{ force: true }]);
  assert.equal(state.mode, 'flight');
  assert.equal(session.veil.holdsSim, true);
  assert.equal(effects.describeRequests()['runtime:first-picture'].scale, 0);
  assert.equal(session.holds.deferMeshStreaming, true);
  assert.equal(Number.isFinite(session.paint.firstPlayableFrameAt), false);
  applyFirstPlayablePaintRelease(owner);
  assert.equal(session.holds.deferMeshStreaming, false);
  assert.equal(effects.describeRequests()['runtime:first-picture'], undefined);
  assert.equal(session.opening.loadingAdmission, null);
});

test('a retired picture drops queued dressing before any drain', async () => {
  for (const retire of [r => r.cancel('back'), r => r.invalidateReceipts(2), r => r.cancelDeferredRelease()]) {
    const { requirement, cook, calls, session } = await prepareDeferredPicture();
    retire(requirement);
    assert.equal(cook.speculative.pendingFor(session), 0);
    assert.equal(cook.speculative.snapshot().draining, false);
    assert.deepEqual(calls, []);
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

test('one New Game first-picture request carries its receipt into flight only after physics agrees', async () => {
  const guard = createRunTransitionGuard();
  const token = guard.begin('new-game');
  const picture = deferred();
  const physics = deferred();
  let pictureCalls = 0;
  let flights = 0;
  const stages = [];
  const transition = runNewGameStartTransition({
    guard,
    token,
    prepareRun() {},
    waitForLibrary: () => true,
    waitForVisuals: () => true,
    // Production New Game supplies only this one owner call; there is no second GPU callback.
    waitForWarmup: () => { pictureCalls += 1; return picture.promise; },
    waitForPhysics: () => physics.promise,
    reportProgress: (stage) => stages.push(stage.id),
    enterFlight: () => { flights += 1; },
  });
  await flush();
  assert.equal(pictureCalls, 1, 'the first-picture owner is requested once');
  assert.equal(flights, 0, 'a slow picture alone cannot release input');
  picture.resolve(true);
  await flush();
  assert.equal(pictureCalls, 1, 'the GPU stage reuses the carried receipt, not a second request');
  assert.ok(stages.includes('gpu-resources'), 'the carried receipt still publishes the GPU stage');
  assert.equal(flights, 0, 'the picture cannot release input while physics is still pending');
  physics.resolve(true);
  assert.deepEqual(await transition, { stale: false, enteredFlight: true });
  assert.equal(flights, 1);
  assert.equal(pictureCalls, 1);
});

test('New Game, Continue and a late subscriber join one first-picture request per generation', async () => {
  const cook = deferred();
  let cookCalls = 0;
  const { state } = fixture({
    prepareLiveSectorBeforeFlight: () => { cookCalls += 1; return cook.promise; },
  });
  const options = { isActive: () => true, isTransitionCurrent: () => true };
  const first = waitForOpeningFirstPicture(state, options);
  const second = waitForOpeningFirstPicture(state, options);
  assert.equal(second, first, 'a same-generation caller joins the identical request');
  await flush();
  assert.equal(cookCalls, 1, 'the sector cook starts once for the generation');
  cook.resolve({ skipped: false, opening: { settled: true } });
  assert.equal(await first, true);
  const late = waitForOpeningFirstPicture(state, options);
  assert.equal(late, first, 'a UI subscriber attaching after success still joins the same request');
  assert.equal(await late, true);
  assert.equal(cookCalls, 1);
});

test('a late completion from a replaced generation cannot release the current picture', async () => {
  const oldCook = deferred();
  const newCook = deferred();
  let cookCalls = 0;
  const { state } = fixture({
    prepareLiveSectorBeforeFlight: () => (++cookCalls === 1 ? oldCook.promise : newCook.promise),
  });
  const options = { isActive: () => true, isTransitionCurrent: () => true };
  const oldRun = waitForOpeningFirstPicture(state, options);
  await flush();
  assert.equal(cookCalls, 1);
  state.render.admissionRunGeneration += 1;
  replaceLoadSession(state.render, state, { reason: 'replaced-save' });
  const newRun = waitForOpeningFirstPicture(state, options);
  assert.notEqual(newRun, oldRun, 'a replaced generation never joins the stale request');
  await flush();
  assert.equal(cookCalls, 2);
  oldCook.resolve({ skipped: false, opening: { settled: true } });
  await assert.rejects(oldRun, (error) => error.name === 'AbortError');
  assert.equal(waitForOpeningFirstPicture(state, options), newRun,
    'the stale rejection must not evict the current generation request');
  assert.notEqual(getLoadSession(state).picture.ready, true);
  newCook.resolve({ skipped: false, opening: { settled: true } });
  assert.equal(await newRun, true);
  assert.equal(getLoadSession(state).picture.ready, true);
});

test('a rejected first-picture request frees the session slot for a Retry', async () => {
  const failure = new Error('required ship.glb missing');
  let attempts = 0;
  const { state } = fixture({
    prepareOpeningGpuResources: async () => {
      attempts += 1;
      if (attempts === 1) throw failure;
      return { skipped: false };
    },
  });
  const options = { isActive: () => true, isTransitionCurrent: () => true };
  const first = waitForOpeningFirstPicture(state, options);
  await assert.rejects(first, (error) => error === failure);
  const retry = waitForOpeningFirstPicture(state, options);
  assert.notEqual(retry, first);
  assert.equal(await retry, true);
  assert.equal(attempts, 2);
});

// LOAD-16: the loading screen lifts on the active session's first-picture requirement. These drive
// the live presenter; the only stand-in is the requirement object the session owner will publish.
function fakeRequirement(fields = {}) {
  const listeners = new Set();
  const requirement = {
    key: { generation: 4, arrival: 'helios', contextEpoch: 0 },
    stage: 'openingGpuResidency', label: 'Hanging the floodlights',
    completed: 0, total: 0, verdict: 'pending', failure: null,
    listeners, cancelled: [],
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    // Idempotent like the real requirement: a second cancel records nothing.
    cancel(reason) {
      if (requirement._cancelled) return;
      requirement._cancelled = true;
      requirement.cancelled.push(reason);
    },
    publish(next) { Object.assign(requirement, next); for (const fn of [...listeners]) fn(requirement.snapshot()); },
    // The ONE presenter surface (LOAD-16 contract): snapshot(), exactly as loadSession publishes.
    snapshot() {
      return {
        kind: requirement.verdict, verdict: requirement.verdict, stage: requirement.stage,
        label: requirement.label, completedUnits: requirement.completed,
        requiredUnits: requirement.total, failure: requirement.failure,
      };
    },
    ...fields,
  };
  return requirement;
}

function launchVeil(t, { requirement = null, render: renderFields = {} } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const document = fakeDom();
  const createElement = document.createElement;
  document.createElement = (tag) => {
    const node = createElement(tag);
    node.removeChild = (child) => {
      node.children = node.children.filter((item) => item !== child);
      child.parentNode = null;
      return child;
    };
    // The failure pane finds its own body by class to add the Back button.
    node.querySelector = (selector) => (selector.startsWith('.')
      ? findAll(node, (item) => item !== node && item.classList.contains(selector.slice(1)))[0] || null : null);
    return node;
  };
  let clock = 0;
  document.defaultView = { requestAnimationFrame() { throw new Error('loading must use the host clock'); },
    performance: { now: () => clock } };
  const overlay = document.createElement('div');
  overlay.id = 'boot-overlay';
  overlay.style.display = 'none';
  overlay.classList.add('hidden');
  document.head.appendChild(overlay);
  const detail = document.createElement('span');
  const screen = { armory: null };
  document.querySelector = (selector) => (selector === '[data-loading-detail]' ? detail
    : selector.includes('[data-screen="crucibleDraft"]') ? screen.armory : null);
  const previousDocument = globalThis.document;
  const previousNow = performance.now;
  globalThis.document = document;
  performance.now = () => clock;
  const info = { render: { frame: 10 } };
  const state = { mode: 'loading', world: { currentSectorId: 'helios' }, contextRestoreSeq: 0, render: stageLoadSession({
    renderer: { info }, admissionRunGeneration: 4, worldSubmittedFrames: 0, 'paint.tracked': true, ...renderFields,
  }) };
  if (requirement) getLoadSession(state.render).requirement = requirement;
  const bus = createBus();
  const events = [];
  for (const name of ['game:startFailed', 'game:exitToMenu', 'ui:pushScreen', 'toast']) {
    bus.on(name, (payload) => events.push({ name, payload }));
  }
  const presenter = createLoadingPresenter({ document, bus, state });
  t.after(() => {
    presenter.destroy();
    performance.now = previousNow;
    if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument;
  });
  bus.emit('game:loadingProgress', { id: 'gpu-resources', progress: 0.9 });
  return {
    bus, detail, events, overlay, presenter, screen, state,
    covered: () => !overlay.classList.contains('hidden'),
    named: (name) => events.filter((event) => event.name === name).map((event) => event.payload),
    pump(frames) { for (let i = 0; i < frames; i++) { clock += 16; pumpUiFrame(clock); } },
    enterFlight() { state.mode = 'flight'; bus.emit('mode:changed', { mode: 'flight', previousMode: 'loading' }); },
    submitPicture() { info.render.frame += 1; getLoadSession(state.render).paint.firstPlayableFrameAt = clock; },
  };
}

test('pending required work holds the veil past every old drain cap, and ready lifts it after the pre-roll', (t) => {
  const requirement = fakeRequirement();
  const veil = launchVeil(t, { requirement });
  const reported = loadReport.timedOutStages.length;
  veil.enterFlight();
  veil.submitPicture();
  veil.pump(400);
  assert.equal(veil.covered(), true,
    'rule: no elapsed time promotes pending work to ready (6.4 s is past the old 500 ms and 3 s caps)');
  assert.equal(loadReport.timedOutStages.length, reported, 'the presenter no longer runs a drain cap to expire');
  requirement.publish({ verdict: 'ready' });
  assert.equal(veil.covered(), true, 'ready still settles the pre-roll under cover');
  veil.pump(PREROLL_SMOOTH_FRAMES + 1);
  assert.equal(veil.covered(), false);
  assert.equal(requirement.listeners.size, 0, 'a finished launch stops listening');
  assert.deepEqual(requirement.cancelled, [], 'reveal detaches the listener but preserves deferred work until submission');
});

test('a ready requirement still waits for the first submitted picture', (t) => {
  const veil = launchVeil(t, { requirement: fakeRequirement({ verdict: 'ready' }) });
  veil.enterFlight();
  veil.pump(60);
  assert.equal(veil.covered(), true, 'prepared work with no submitted frame is still a covered screen');
  veil.submitPicture();
  veil.pump(PREROLL_SMOOTH_FRAMES + 1);
  assert.equal(veil.covered(), false);
});

test('settled admission gauges do not lift a launch that has no requirement', (t) => {
  const veil = launchVeil(t, { render: { pendingPipelineAdmissions: () => 0, pendingHardAdmissions: () => 0 } });
  veil.enterFlight();
  veil.submitPicture();
  veil.pump(400);
  assert.equal(veil.covered(), true, 'rule: an absent requirement is pending, never ready');
});

test('a requirement without subscribe is polled', (t) => {
  const requirement = fakeRequirement({ subscribe: undefined, cancel: undefined });
  const veil = launchVeil(t, { requirement });
  veil.enterFlight();
  veil.submitPicture();
  veil.pump(10);
  assert.equal(veil.covered(), true);
  requirement.verdict = 'ready';
  veil.pump(PREROLL_SMOOTH_FRAMES + 1);
  assert.equal(veil.covered(), false);
});

const stoppedAt = (veil) => veil.overlay.querySelector('.sf-launch-failed').getAttribute('data-startup-stage-label');

test('retry ends the load on the Try again and Back pane, and keeps the stage name for tools', (t) => {
  const requirement = fakeRequirement();
  const veil = launchVeil(t, { requirement });
  requirement.publish({ verdict: 'retry', failure: { code: 'GPU_UPLOAD_FAILED', stage: 'openingGpuResidency', message: 'texture refused' } });
  const failures = veil.named('game:startFailed');
  assert.equal(failures.length, 1, 'the failure goes through the event that arms Retry');
  assert.equal(failures[0].code, 'GPU_UPLOAD_FAILED');
  assert.equal(failures[0].error, 'texture refused');
  assert.equal(veil.covered(), true);
  assert.equal(veil.overlay.dataset.startupFailure, 'GPU_UPLOAD_FAILED');
  const words = textLines(veil.overlay).join(' | ');
  assert.equal(stoppedAt(veil), 'Hanging the floodlights');
  assert.match(words, /Try again/);
  assert.match(words, /Back to menu/);
  // B5: the failed requirement is retained for the player's Retry/Back choice,
  // never cancelled under them.
  assert.deepEqual(requirement.cancelled, [], 'the failed requirement survives until Retry or Back');
  requirement.publish({ verdict: 'ready' });
  veil.pump(60);
  assert.equal(veil.covered(), true, 'a late ready cannot lift a failed launch');
  assert.equal(veil.named('game:startFailed').length, 1);
});

test('a Continue failure keeps the requirement code and stage through its own fail door', (t) => {
  const requirement = fakeRequirement();
  let fail = null;
  const veil = launchVeil(t, { requirement,
    render: { continueAdmission: { admission: 4, submittedFrame: 0, fail: () => fail() } } });
  fail = () => veil.bus.emit('game:startFailed', { transitionGeneration: 4, code: 'RESTORED_FRAME_UNAVAILABLE',
    stage: 'first-picture', error: 'The restored flight could not show its committed frame.' });
  requirement.publish({ verdict: 'retry', failure: { code: 'HULL_MISSING', message: 'kestrel.glb' } });
  assert.equal(veil.named('game:startFailed').length, 1, 'one door, one failure');
  assert.equal(veil.overlay.dataset.startupFailure, 'HULL_MISSING');
  assert.equal(stoppedAt(veil), 'Hanging the floodlights');
});

test('back leaves for the menu and says which stage stopped', (t) => {
  const requirement = fakeRequirement();
  const veil = launchVeil(t, { requirement });
  requirement.publish({ verdict: 'back' });
  assert.equal(veil.named('game:exitToMenu').length, 1);
  assert.equal(veil.named('game:exitToMenu')[0].stage, 'Hanging the floodlights');
  assert.deepEqual(veil.named('ui:pushScreen').map(({ id }) => id), ['mainMenu']);
  assert.match(veil.named('toast')[0].text, /Hanging the floodlights/);
  assert.equal(veil.covered(), false, 'the menu is not left under the loading screen');
  assert.equal(veil.named('game:startFailed').length, 0);
  assert.deepEqual(requirement.cancelled, ['back']);
});

test('a ready verdict from another run generation never lifts this launch', (t) => {
  const requirement = fakeRequirement({ verdict: 'ready', key: { generation: 3, arrival: 'helios', contextEpoch: 0 } });
  const veil = launchVeil(t, { requirement });
  veil.enterFlight();
  veil.submitPicture();
  veil.pump(60);
  assert.equal(veil.covered(), true);
  assert.equal(requirement.listeners.size, 0, 'a stale requirement is never joined');
});

for (const [name, key] of [
  ['context epoch', { generation: 4, arrival: 'helios', contextEpoch: 99 }],
  ['arrival', { generation: 4, arrival: 'another-sector', contextEpoch: 0 }],
]) test(`a ready verdict from a stale ${name} never lifts this launch`, (t) => {
  const requirement = fakeRequirement({ verdict: 'ready', key });
  const veil = launchVeil(t, { requirement });
  veil.enterFlight();
  veil.submitPicture();
  veil.pump(60);
  assert.equal(veil.covered(), true, `stale key ${JSON.stringify(key)} cannot answer for this launch`);
  assert.equal(requirement.listeners.size, 0, 'a stale requirement is never joined');
});

test('replacing the session drops the old requirement and its late verdict', (t) => {
  const old = fakeRequirement();
  const veil = launchVeil(t, { requirement: old });
  const oldListeners = [...old.listeners];
  assert.equal(oldListeners.length, 1);
  veil.state.render.admissionRunGeneration = 5;
  const next = replaceLoadSession(null, veil.state, { generation: 5 });
  assert.deepEqual(old.cancelled, ['session-replaced']);
  const current = next.requirement = fakeRequirement({ key: { generation: 5, arrival: 'helios', contextEpoch: 0 } });
  veil.enterFlight();
  veil.submitPicture();
  old.verdict = 'ready';
  for (const fn of oldListeners) fn(old);
  veil.pump(60);
  assert.equal(veil.covered(), true, 'the superseded requirement cannot answer for the new launch');
  current.publish({ verdict: 'ready' });
  veil.pump(PREROLL_SMOOTH_FRAMES + 1);
  assert.equal(veil.covered(), false);
});

test('the opening armory uncovers the room without giving up the launch requirement', async (t) => {
  const requirement = fakeRequirement();
  const veil = launchVeil(t);
  veil.bus.emit('game:new', { crucibleLaunch: true });
  // The press supersedes the previous launch. Its own requirement arrives afterwards.
  getLoadSession(veil.state.render).requirement = requirement;
  veil.pump(1);
  assert.equal(requirement.listeners.size, 1);
  veil.state.run = { kind: 'survival', ruleset: 'swarm', phase: 'draft', wave: 0 };
  veil.screen.armory = { getClientRects: () => [{}] };
  const review = veil.presenter.reviewOpeningArmory({ wave: 0, isCurrent: () => true });
  assert.equal(veil.covered(), false, 'the armory is on screen');
  assert.deepEqual(requirement.cancelled, [], 'the launch still needs its picture');
  assert.equal(requirement.listeners.size, 0);
  veil.screen.armory = null;
  veil.bus.emit('run:draftResolved', { wave: 0, reason: 'skipped' });
  assert.equal(await review, true);
  assert.equal(veil.covered(), true);
  assert.equal(requirement.listeners.size, 1, 'the re-cover joins the same requirement');
});

test('the session\'s own requirement drives the count, the lift and the failure pane', async (t) => {
  // Unskipped (LOAD-16 integration): LoadSession.beginRequirement is the real surface, so
  // this drives the live presenter with the session's own requirement object.
  const spec = { generation: 4, arrival: 'helios', contextEpoch: 0, stage: 'openingGpuResidency',
    units: [{ id: 'ship:1', unstampedOk: true }, { id: 'leaf:a' }] };
  await t.test('ready', (t) => {
    const veil = launchVeil(t);
    const requirement = getLoadSession(veil.state.render).beginRequirement(spec);
    veil.pump(1);
    assert.equal(veil.detail.textContent, 'Loading ships — 0 of 2');
    requirement.completeUnit('ship:1');
    veil.pump(1);
    assert.equal(veil.detail.textContent, 'Loading ships — 1 of 2');
    requirement.completeUnit('leaf:a', { contextEpoch: 0 });
    requirement.markAttached({ contextEpoch: 0 });
    requirement.noteGpuReceipt({ contextEpoch: 0 });
    veil.enterFlight();
    veil.pump(60);
    assert.equal(veil.covered(), true, 'prepared is not shown yet');
    veil.submitPicture();
    requirement.noteSubmittedFrame({ generation: 4, arrival: 'helios', contextEpoch: 0 });
    veil.pump(PREROLL_SMOOTH_FRAMES + 1);
    assert.equal(veil.covered(), false);
  });
  await t.test('failed', (t) => {
    const veil = launchVeil(t);
    const requirement = getLoadSession(veil.state.render).beginRequirement(spec);
    veil.pump(1);
    requirement.fail('texture-upload', new Error('texture refused'));
    veil.pump(1);
    assert.equal(veil.named('game:startFailed').length, 1);
    assert.equal(veil.named('game:startFailed')[0].error, 'texture refused');
    assert.equal(stoppedAt(veil), 'Loading pictures');
  });
});

test('the detail line counts unique required units and never counts backwards', (t) => {
  const requirement = fakeRequirement({ completed: 10, total: 40 });
  const veil = launchVeil(t, { requirement });
  assert.equal(veil.detail.textContent, 'Hanging the floodlights — 10 of 40');
  requirement.publish({ completed: 24 });
  assert.equal(veil.detail.textContent, 'Hanging the floodlights — 24 of 40');
  requirement.publish({ completed: 8 });
  assert.equal(veil.detail.textContent, 'Hanging the floodlights', 'a lower count drops the number');
  requirement.publish({ completed: 40 });
  assert.equal(veil.detail.textContent, 'Hanging the floodlights', 'a finished count is words, not 40 of 40');
  assert.equal(veil.covered(), true);
});
