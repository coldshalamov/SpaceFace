import { stageLoadSession } from '../src/core/loadSession.js';
import assert from 'node:assert/strict';
import test from 'node:test';

import * as THREE from 'three';

import { AUTHORED_ASYNC_DEADLINE_MS, createAsyncAdmission } from '../src/render/asyncAdmission.js';
import { AUTHORED_UPGRADE_STEADY_LIMIT } from '../src/render/authoredUpgradePolicy.js';
import {
  cancelAuthoredUpgradeQueue,
  describeAuthoredUpgradeQueue,
  enqueueBoundaryUpgrade,
  prepareAuthoredVisualPipelines,
  holdAuthoredUpgradeQueueForFirstFlight,
  residencyOptionsForBoundary,
  resumeAuthoredUpgradeQueueAfterOpening,
  waitForOpeningGraphPublicationRelease,
} from '../src/render/partsLibrary.js';
import {
  POST_PROCESS_ROUTE, isRetiredPackagePoolResidencyOwner, render as renderSystem,
  runWebGlContextRestoreRebuild, scheduleFirstPlayablePaintRelease,
} from '../src/render/renderer.js';
import { captureContextRecoverySubmission, commitContextRecoverySubmission } from '../src/render/contextResourceLifecycle.js';
import { PRESENTATION_TIER } from '../src/world/activityClassification.js';
import {
  observePipelineAdmission,
} from '../src/render/pipelineReadiness.js';
import { getLoadSession } from '../src/core/loadSession.js';
import { deferred } from './helpers/deferred.mjs';
// Source-slice tests evaluate renderer code with `new Function`; the slice reads this global.
globalThis.getLoadSession = getLoadSession;

const never = () => new Promise(() => {});
const flushMicrotasks = async (times = 6) => {
  for (let i = 0; i < times; i++) await Promise.resolve();
};

function fakeDisplayPump() {
  const clock = {
    now: 0,
    timers: [],
    frames: [],
  };
  const realSetTimeout = globalThis.setTimeout;
  const realClearTimeout = globalThis.clearTimeout;
  const realRaf = globalThis.requestAnimationFrame;
  const realNow = performance.now.bind(performance);
  globalThis.setTimeout = (fn, ms, ...args) => {
    const timer = { fn, ms: Number(ms) || 0, args, cleared: false };
    clock.timers.push(timer);
    return timer;
  };
  globalThis.clearTimeout = (timer) => { if (timer) timer.cleared = true; };
  globalThis.requestAnimationFrame = (fn) => {
    clock.frames.push(fn);
    return clock.frames.length;
  };
  performance.now = () => clock.now;
  return {
    clock,
    flushFrame() {
      for (const fn of clock.frames.splice(0)) fn();
    },
    fireTimer(ms) {
      for (const timer of clock.timers.splice(0)) {
        if (!timer.cleared && timer.ms === ms) timer.fn(...timer.args);
        else clock.timers.push(timer);
      }
    },
    pending() { return clock.timers.filter((timer) => !timer.cleared).length; },
    restore() {
      globalThis.setTimeout = realSetTimeout;
      globalThis.clearTimeout = realClearTimeout;
      globalThis.requestAnimationFrame = realRaf;
      performance.now = realNow;
    },
  };
}

function stationJob(scene, id, run, options = {}) {
  const boundary = new THREE.Group();
  scene.add(boundary);
  return {
    boundary,
    entity: { id, type: 'station', alive: true, data: {} },
    key: `entity:station:${id}`,
    assetUrls: [],
    estimatedBytes: 0,
    run,
    options,
  };
}

test('a wedged station admission releases its occupied slot at the stall bound', { timeout: 10_000 }, async () => {
  const pump = fakeDisplayPump();
  try {
    const scene = new THREE.Group();
    const starts = [];
    let resolveHang;
    let resolveSecond;
    const first = stationJob(scene, 'station_a', () => {
      starts.push(1);
      return new Promise((resolve) => { resolveHang = resolve; });
    });
    const second = stationJob(scene, 'station_b', () => {
      starts.push(2);
      return new Promise((resolve) => { resolveSecond = resolve; });
    });
    const firstCompletion = enqueueBoundaryUpgrade(scene, first);
    // Let the wedged station age longer than the healthy jobs occupying the
    // other slots, so a single stall expiry is enough to admit the queued job.
    pump.flushFrame();
    await flushMicrotasks();
    pump.clock.now += 10_000;
    const fillers = Array.from({ length: AUTHORED_UPGRADE_STEADY_LIMIT - 1 }, (_, i) => {
      const work = deferred();
      const job = stationJob(scene, `station_filler_${i}`, () => work.promise);
      return { work, completion: enqueueBoundaryUpgrade(scene, job) };
    });
    const secondCompletion = enqueueBoundaryUpgrade(scene, second);
    for (const filler of fillers) pump.flushFrame();
    await flushMicrotasks();
    assert.deepEqual(starts, [1]);
    let describe = describeAuthoredUpgradeQueue(scene);
    assert.equal(describe.inFlight, AUTHORED_UPGRADE_STEADY_LIMIT);
    assert.equal(describe.pending, 1);

    pump.clock.now += 5000;
    pump.fireTimer(5000);
    await flushMicrotasks();
    assert.ok(
      pump.clock.timers.some((timer) => !timer.cleared && timer.ms === AUTHORED_ASYNC_DEADLINE_MS),
      'an early wake poll must not drop the still-pending admission deadline timer',
    );
    assert.deepEqual(starts, [1], 'a job inside its stall bound keeps its slot');

    pump.clock.now = AUTHORED_ASYNC_DEADLINE_MS;
    pump.fireTimer(5000);
    const firstResult = await firstCompletion;
    assert.equal(firstResult.status, 'aborted-stalled');
    assert.equal(firstResult.error, null,
      'the hog-wake abort carries no admission error — it is a watchdog verdict, not a rejection');
    assert.equal(first.boundary.userData.authoredAssetState, 'awaiting-authored-admission',
      'a stall-aborted owner re-requests at its natural rung — retriable, never ready');
    assert.equal(first.boundary.userData.authoredReadmissionReason, 'upgrade-stall-abort');
    assert.ok(!first.boundary.userData.authoredUpgradePromise,
      'the stale completion promise is dropped so the re-request starts a fresh admission');
    pump.flushFrame();
    await flushMicrotasks();
    assert.deepEqual(starts, [1, 2], 'the freed slot admits the queued job');

    resolveHang({ stale: true });
    await flushMicrotasks();
    describe = describeAuthoredUpgradeQueue(scene);
    assert.equal(describe.inFlight, AUTHORED_UPGRADE_STEADY_LIMIT,
      'a late resolve of the expired job cannot decrement the newer slot');
    assert.equal(second.boundary.userData.authoredAssetState, undefined);
    resolveSecond('b-done');
    assert.deepEqual(await secondCompletion.then((r) => r.status), 'completed');
    for (const { work } of fillers) work.resolve('filler-done');
    for (const { completion } of fillers) assert.equal((await completion).status, 'completed');
    describe = describeAuthoredUpgradeQueue(scene);
    assert.equal(describe.inFlight, 0);
    assert.equal(describe.pending, 0);
  } finally {
    pump.restore();
  }
});

test('a stalled upload cancels its signal and can immediately retry on the same boundary', async () => {
  const pump = fakeDisplayPump();
  try {
    const scene = new THREE.Group();
    const oldWork = deferred(), freshWork = deferred();
    let oldSignal, freshSignal, retry;
    const first = stationJob(scene, 'station_retry', ({ options }) => {
      oldSignal = options.signal;
      options.noteUpgradePhase('renderer-compile-chain');
      oldSignal.addEventListener('abort', () => {
        retry = enqueueBoundaryUpgrade(scene, replacement);
      }, { once: true });
      return oldWork.promise;
    });
    const replacement = { ...first, options: {}, run({ options }) {
      freshSignal = options.signal;
      return freshWork.promise;
    } };
    const original = enqueueBoundaryUpgrade(scene, first);
    pump.flushFrame();
    await flushMicrotasks();
    pump.clock.now = AUTHORED_ASYNC_DEADLINE_MS;
    pump.fireTimer(5000);
    assert.equal((await original).status, 'aborted-stalled');
    const evidence = scene.userData.authoredUpgradeDiagnostics.jobs[0].timeoutEvidence;
    assert.equal(evidence.trigger, 'stall-watchdog');
    assert.equal(evidence.preparePhase, 'renderer-compile-chain');
    assert.equal(oldSignal.aborted, true, 'the abandoned upload must see cancellation before its next owner check');
    assert.throws(() => oldSignal.throwIfAborted(), { name: 'AbortError' });
    assert.ok(retry && retry !== original, 'retry must not join the abandoned promise');
    pump.flushFrame();
    await flushMicrotasks();
    oldWork.reject(new Error('late failure from the abandoned upload'));
    await flushMicrotasks();
    assert.notEqual(freshSignal, oldSignal);
    assert.equal(freshSignal.aborted, false);
    assert.equal(describeAuthoredUpgradeQueue(scene).inFlight, 1);
    freshWork.resolve('recovered');
    assert.equal((await retry).result, 'recovered');
    assert.equal(scene.userData.authoredUpgradeDiagnostics.jobs[1].timeoutEvidence, undefined);
    const queue = describeAuthoredUpgradeQueue(scene);
    assert.equal(queue.inFlight, 0);
    assert.equal(queue.pending, 0);
  } finally {
    pump.restore();
  }
});

test('an owner that departs mid-flight aborts and marks the boundary for readmission', async () => {
  const pump = fakeDisplayPump();
  try {
    const scene = new THREE.Group();
    const job = stationJob(scene, 'station_gone', () => never());
    const completion = enqueueBoundaryUpgrade(scene, job);
    pump.flushFrame();
    await flushMicrotasks();
    job.entity.alive = false;
    pump.fireTimer(5000);
    const result = await completion;
    assert.equal(result.status, 'awaiting-authored-admission');
    assert.equal(job.boundary.userData.authoredAssetState, 'awaiting-authored-admission');
    const describe = describeAuthoredUpgradeQueue(scene);
    assert.equal(describe.inFlight, 0);
    assert.equal(describe.pending, 0);
  } finally {
    pump.restore();
  }
});

test('cancelAuthoredUpgradeQueue settles queued and in-flight work and clears timers', async () => {
  const pump = fakeDisplayPump();
  try {
    const scene = new THREE.Group();
    const starts = [];
    const first = stationJob(scene, 'station_x', () => { starts.push(1); return never(); });
    const second = stationJob(scene, 'station_y', () => { starts.push(2); return never(); });
    const firstCompletion = enqueueBoundaryUpgrade(scene, first);
    const secondCompletion = enqueueBoundaryUpgrade(scene, second);
    pump.flushFrame();
    await flushMicrotasks();
    assert.deepEqual(starts, [1]);
    const timersBefore = pump.pending();
    assert.ok(timersBefore >= 1, 'the admission deadline and wake timers are armed');

    assert.equal(cancelAuthoredUpgradeQueue(scene, 'fixture-retired'), true);
    const [firstResult, secondResult] = await Promise.all([firstCompletion, secondCompletion]);
    assert.equal(secondResult.status, 'cancelled-before-load');
    assert.equal(firstResult.status, 'awaiting-authored-admission');
    await flushMicrotasks();
    assert.equal(pump.pending(), 0, 'retirement clears every held timer');
    const describe = describeAuthoredUpgradeQueue(scene);
    assert.equal(describe.pending, 0);
    assert.equal(describe.inFlight, 0);
    assert.equal(describe.running, false);

    const third = stationJob(scene, 'station_z', () => Promise.resolve('resumed'));
    const thirdCompletion = enqueueBoundaryUpgrade(scene, third);
    pump.flushFrame();
    assert.equal((await thirdCompletion).status, 'completed',
      'a cancelled queue still serves a later live owner');
  } finally {
    pump.restore();
  }
});

test('the overlap pipeline release frees the serial slot exactly once', async () => {
  const pump = fakeDisplayPump();
  try {
    const scene = new THREE.Group();
    const starts = [];
    let context1;
    let resolveHang1;
    let resolveHang2;
    const first = stationJob(scene, 'station_overlap', (context) => {
      starts.push(1);
      context1 = context;
      return new Promise((resolve) => { resolveHang1 = resolve; });
    }, { overlapAuthoredPipelineCompile: true });
    const second = stationJob(scene, 'station_next', () => {
      starts.push(2);
      return new Promise((resolve) => { resolveHang2 = resolve; });
    });
    const firstCompletion = enqueueBoundaryUpgrade(scene, first);
    const secondCompletion = enqueueBoundaryUpgrade(scene, second);
    pump.flushFrame();
    await flushMicrotasks();
    assert.deepEqual(starts, [1]);
    assert.equal(typeof context1.options.onAuthoredPipelineStaged, 'function',
      'the overlap branch receives the staged release on its admitted options');

    assert.equal(context1.options.onAuthoredPipelineStaged(), true);
    assert.equal(context1.options.onAuthoredPipelineStaged(), false,
      'a repeated staged signal cannot release the slot twice');
    pump.flushFrame();
    await flushMicrotasks();
    assert.deepEqual(starts, [1, 2],
      'the released slot admits the next job while the first finishes its GPU stage');
    assert.equal(describeAuthoredUpgradeQueue(scene).inFlight, 1);

    resolveHang1('first-done');
    assert.equal((await firstCompletion).status, 'completed');
    assert.equal(describeAuthoredUpgradeQueue(scene).inFlight, 1,
      'the settled first job must not decrement the slot the second job owns');
    resolveHang2('second-done');
    assert.equal((await secondCompletion).status, 'completed');
    assert.equal(describeAuthoredUpgradeQueue(scene).inFlight, 0);
  } finally {
    pump.restore();
  }
});

function liveRenderFixture() {
  const calls = [];
  const render = {
    admissionRunGeneration: 3,
    renderer: { tag: 'native-target' },
    compileObjectPipelines(root, options) {
      calls.push({ thisIsRender: this === render, root, options });
      return Promise.resolve('compiled');
    },
    touchSubjectExactTarget: () => Promise.resolve(true),
    prepareAuthoredGpuResidency: () => Promise.resolve('resident'),
    yieldToNextPresent: () => Promise.resolve(),
  };
  const liveState = { render, entities: new Map(), world: {}, camera: {} };
  const priorWindow = globalThis.window;
  globalThis.window = { SF: { state: liveState } };
  return {
    render,
    liveState,
    calls,
    restore() {
      if (priorWindow === undefined) delete globalThis.window;
      else globalThis.window = priorWindow;
    },
  };
}

test('queued admission cancellation reaches both the compile upload and the separate residency port', async () => {
  const fixture = liveRenderFixture();
  const boundary = new THREE.Group();
  const root = new THREE.Group();
  const entity = { id: 245, alive: true };
  const admission = createAsyncAdmission({ label: 'attached-boundary' });
  let uploadSignal;
  fixture.render.prepareAuthoredGpuResidency = (_subject, options) => {
    uploadSignal = options.admissionSignal;
    admission.abort('superseded at upload');
    return Promise.resolve();
  };
  try {
    const options = residencyOptionsForBoundary(entity, boundary, fixture.render.renderer);
    await assert.rejects(prepareAuthoredVisualPipelines(root, { ...options, asyncAdmission: admission }),
      error => error === admission.signal.reason && error.name === 'AbortError');
    assert.equal(fixture.calls[0].options.admissionSignal, admission.signal);
    assert.equal(uploadSignal, admission.signal);
    assert.equal(options.isResidencyOwnerActive(), true, 'the outer boundary is still live');
  } finally {
    admission.finish();
    fixture.restore();
  }
});

test('required loading and attached flight reuse only complete residency for the same root and current owner', async () => {
  const fixture = liveRenderFixture();
  const boundary = new THREE.Group();
  const entity = { id: 'opening-ship', alive: true };
  const root = new THREE.Group();
  const resident = { skipped: false, geometryResidency: { skipped: false } };
  const uploaded = { skipped: false, fallback: true };
  fixture.liveState.mode = 'loading';
  fixture.render.isRequiredOpeningEntity = (candidate) =>
    fixture.liveState.mode === 'loading' && candidate === entity;
  try {
    for (const [kind, gpuResidency, expected] of [
      ['complete', resident, resident],
      ['missing', undefined, uploaded],
      ['failed', { ...resident, geometryResidency: { skipped: true, reason: 'context-lost' } }, uploaded],
      ['stale epoch', resident, uploaded],
      ['foreign root', resident, uploaded],
      ['flight', resident, uploaded],
      ['flight attached', resident, resident],
      ['flight partial', { ...resident, geometryResidency: { skipped: false, partial: true } }, uploaded],
      ['flight stale epoch', resident, uploaded],
      ['flight foreign buffers', resident, uploaded],
      ['flight mode changed', resident, uploaded],
    ]) {
      const uploads = [];
      const flight = kind.startsWith('flight');
      fixture.liveState.mode = flight ? 'flight' : 'loading';
      const compiled = { pipelines: { skipped: false }, gpuResidency };
      if (flight) {
        compiled.attached = kind !== 'flight';
        compiled.pipelines.buffers = kind === 'flight foreign buffers' ? { ...resident } : gpuResidency;
      }
      fixture.render.compileObjectPipelines = async (subject, compileOptions) => {
        assert.equal(subject, root);
        assert.equal(compileOptions.openingRequired, !flight);
        if (kind.endsWith('stale epoch')) boundary.userData.admissionEpoch++;
        if (kind === 'flight mode changed') fixture.liveState.mode = 'menu';
        return compiled;
      };
      fixture.render.prepareAuthoredGpuResidency = async (subject) => {
        uploads.push(subject);
        return uploaded;
      };
      const options = residencyOptionsForBoundary(entity, boundary, fixture.render.renderer);
      let subject = root;
      if (kind === 'foreign root') {
        subject = new THREE.Group();
        const prepare = options.prepareAuthoredPipelines;
        options.prepareAuthoredPipelines = () => prepare(root);
      }
      const result = await prepareAuthoredVisualPipelines(subject, options);
      assert.equal(result.gpuResidency, expected, kind);
      assert.deepEqual(uploads, expected === resident ? [] : [subject], kind);
    }
  } finally {
    fixture.restore();
  }
});

test('three attached flight roots can release the lane to a ship without waiting for a second upload', async () => {
  const pump = fakeDisplayPump();
  const fixture = liveRenderFixture();
  const scene = new THREE.Group();
  const driver = deferred(), extraPass = deferred();
  const starts = [];
  let uploads = 0, waits = 0;
  fixture.liveState.mode = 'flight';
  fixture.render.compileObjectPipelines = async (root) => {
    starts.push(root.name);
    await driver.promise;
    const buffers = { skipped: false, geometryResidency: { skipped: false } };
    return { attached: true, pipelines: { skipped: false, buffers }, gpuResidency: buffers };
  };
  fixture.render.yieldToNextPresent = async () => { waits++; };
  fixture.render.prepareAuthoredGpuResidency = () => { uploads++; return extraPass.promise; };
  try {
    const enqueue = (type, id) => {
      const root = new THREE.Group();
      root.name = id;
      const job = stationJob(scene, id, ({ options }) => prepareAuthoredVisualPipelines(root, options));
      job.entity.type = type;
      job.key = `entity:${type}:${id}`;
      job.options = residencyOptionsForBoundary(job.entity, job.boundary, fixture.render.renderer);
      return enqueueBoundaryUpgrade(scene, job);
    };
    const all = ['a', 'b', 'c'].map(id => enqueue('fx', id));
    for (let n = 0; n < 3; n++) { pump.flushFrame(); await flushMicrotasks(24); }
    all.push(enqueue('ship', 'pilot'));
    pump.flushFrame(); await flushMicrotasks(24);
    assert.deepEqual(starts, ['a', 'b', 'c']);
    assert.equal(describeAuthoredUpgradeQueue(scene).inFlight, 3);
    const owners = describeAuthoredUpgradeQueue(scene, { activeOnly: true });
    assert.equal(owners.pending, 1);
    assert.deepEqual(owners.jobs.map(job => [job.key, job.phase]),
      ['a', 'b', 'c'].map(id => [`entity:fx:${id}`, 'renderer-compile-chain']));
    driver.resolve();
    await flushMicrotasks(48);
    pump.flushFrame(); await flushMicrotasks(48);
    assert.equal(uploads, 0, 'the exact-target chain already completed these uploads');
    assert.equal(waits, 0, 'no extra present is needed for a completed chain');
    assert.deepEqual(starts, ['a', 'b', 'c', 'pilot']);
    assert.equal(describeAuthoredUpgradeQueue(scene).inFlight, 0);
    assert.deepEqual(describeAuthoredUpgradeQueue(scene, { activeOnly: true }).jobs, []);
    assert.ok((await Promise.all(all)).every(result => !result.error));
  } finally {
    driver.resolve(); extraPass.resolve();
    cancelAuthoredUpgradeQueue(scene);
    await flushMicrotasks(48);
    fixture.restore();
    pump.restore();
  }
});

test('a queued loading admission adopts flight pacing while retaining its GPU owner', async () => {
  const pump = fakeDisplayPump();
  const fixture = liveRenderFixture();
  const scene = new THREE.Group();
  const gpu = deferred();
  let admitted;
  try {
    fixture.liveState.mode = 'loading';
    const job = stationJob(scene, 'loading_phase_station', ({ options }) => {
      admitted = options;
      return gpu.promise;
    });
    const requested = residencyOptionsForBoundary(job.entity, job.boundary, fixture.render.renderer);
    job.options = requested;
    assert.equal(requested.overlapAuthoredPipelineCompile, true);
    assert.equal(requested.yieldBetweenGpuStages, false);
    assert.equal(requested.retainGpuOwnershipUntilSettled, true);
    const done = enqueueBoundaryUpgrade(scene, job);
    holdAuthoredUpgradeQueueForFirstFlight(scene);
    fixture.liveState.mode = 'flight';
    pump.flushFrame(); await flushMicrotasks();
    assert.equal(admitted, undefined, 'the ambient station remains behind the first-flight hold');
    resumeAuthoredUpgradeQueueAfterOpening(scene);
    pump.flushFrame(); await flushMicrotasks();
    assert.ok(admitted, 'the existing queue admits the job after its owner releases the hold');
    assert.equal(admitted.yieldBetweenGpuStages, true, 'the current phase enables inter-stage presents');
    assert.equal(admitted.overlapAuthoredPipelineCompile, false, 'loading overlap cannot leak into flight');
    assert.equal(admitted.retainGpuOwnershipUntilSettled, true, 'pacing never drops the in-flight resource lease');
    assert.equal(admitted.onAuthoredPipelineStaged, undefined, 'an ambient job keeps its serial slot through GPU settle');
    assert.equal(requested.yieldBetweenGpuStages, false, 'the caller request bag is not rewritten');
    gpu.resolve('settled');
    assert.equal((await done).status, 'completed');
  } finally {
    cancelAuthoredUpgradeQueue(scene, 'fixture-retired');
    gpu.resolve('retired');
    fixture.restore();
    pump.restore();
  }
});

test('captured residency ports invoke the captured render and fail closed when it departs', async () => {
  const fixture = liveRenderFixture();
  try {
    const entity = { id: 'station_ports', type: 'station', alive: true, data: {} };
    const boundary = new THREE.Group();
    const options = residencyOptionsForBoundary(entity, boundary, {});
    assert.equal(typeof options.prepareAuthoredPipelines, 'function');
    assert.equal(await options.prepareAuthoredPipelines(boundary), 'compiled');
    assert.equal(fixture.calls.length, 1);
    assert.equal(fixture.calls[0].thisIsRender, true,
      'the captured port runs against the captured render object');

    delete fixture.render.prepareAuthoredGpuResidency;
    await assert.rejects(
      options.prepareAuthoredGpuResidency(boundary, {}),
      (error) => error.name === 'AbortError' && /owner became inactive/.test(error.message),
      'a removed port fails as owner-inactive lifecycle, not a TypeError',
    );

    fixture.render.admissionRunGeneration = 4;
    await assert.rejects(
      options.prepareAuthoredPipelines(boundary),
      (error) => error.name === 'AbortError',
      'a generation bump mid-run rejects the stale continuation',
    );

    fixture.liveState.render = { admissionRunGeneration: 5 };
    await assert.rejects(
      options.prepareAuthoredPipelines(boundary),
      (error) => error.name === 'AbortError',
    );
    assert.equal(fixture.calls.length, 1, 'no stale port ever invokes the dead render');
  } finally {
    fixture.restore();
  }
});

test('a held boundary residency upload cannot continue across context loss', async () => {
  const fixture = liveRenderFixture();
  let held = deferred();
  let uploads = 0;
  fixture.render.contextRecovery = { losses: 0, generation: 0 };
  fixture.render.prepareAuthoredGpuResidency = async (_root, options) => {
    await held.promise;
    if (!options.isActive()) {
      const error = new Error('owner became inactive');
      error.name = 'AbortError';
      throw error;
    }
    uploads++;
    return 'resident';
  };
  try {
    const entity = { id: 'context-owner', type: 'station', alive: true, data: {} };
    const boundary = new THREE.Group();
    const old = residencyOptionsForBoundary(entity, boundary, fixture.render.renderer);
    const pending = old.prepareAuthoredGpuResidency(boundary);
    fixture.render.contextRecovery.losses++;
    held.resolve();
    await assert.rejects(pending, (error) => error.name === 'AbortError');
    assert.equal(uploads, 0, 'the old-context continuation cannot submit');
    held = deferred();
    const duringLoss = residencyOptionsForBoundary(entity, boundary, fixture.render.renderer);
    const pendingRestore = duringLoss.prepareAuthoredGpuResidency(boundary);
    fixture.render.contextRecovery.generation++;
    held.resolve();
    await assert.rejects(pendingRestore, (error) => error.name === 'AbortError');
    assert.equal(uploads, 0, 'a lost-context admission cannot submit after restoration');
    const current = residencyOptionsForBoundary(entity, boundary, fixture.render.renderer);
    assert.equal(await current.prepareAuthoredGpuResidency(boundary), 'resident');
    assert.equal(uploads, 1, 'a current-context admission can upload normally');
  } finally {
    held.resolve();
    fixture.restore();
  }
});

test('the opening publication gate refuses a foreign generation and settles for the live one', async () => {
  const fixture = liveRenderFixture();
  try {
    const released = deferred();
    getLoadSession(fixture.render).holds.graphPublicationFrozen = true;
    getLoadSession(fixture.render).holds.waitForGraphPublicationRelease = () => released.promise;

    await assert.rejects(
      waitForOpeningGraphPublicationRelease({ expectedRender: {} }),
      (error) => error.name === 'AbortError',
      'a gate owned by another render object never resolves into this picture',
    );

    const gate = waitForOpeningGraphPublicationRelease({ expectedRender: fixture.render });
    getLoadSession(fixture.render).holds.graphPublicationFrozen = false;
    released.resolve('released');
    assert.equal(await gate, 'released');

    const stale = deferred();
    getLoadSession(fixture.render).holds.graphPublicationFrozen = true;
    getLoadSession(fixture.render).holds.waitForGraphPublicationRelease = () => stale.promise;
    const staleGate = waitForOpeningGraphPublicationRelease({ expectedRender: fixture.render });
    fixture.render.admissionRunGeneration = 9;
    stale.resolve('released');
    await assert.rejects(staleGate, (error) => error.name === 'AbortError',
      'a release that lands after the generation moved cannot publish old work');
  } finally {
    fixture.restore();
  }
});

test('pipeline preparation rejects through the admission instead of authorizing a stale root', async () => {
  const clock = {
    setTimer: () => ({}),
    clearTimer: () => {},
  };
  const timedOut = createAsyncAdmission({
    label: 'pipeline-owner',
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  timedOut.abort('boundary retired');
  const calls = [];
  const root = new THREE.Group();
  await assert.rejects(
    prepareAuthoredVisualPipelines(root, {
      asyncAdmission: timedOut,
      prepareAuthoredPipelines: () => { calls.push('compile'); return Promise.resolve(); },
      prepareAuthoredGpuResidency: () => { calls.push('gpu'); return Promise.resolve(); },
    }),
    (error) => error.name === 'AbortError',
  );
  assert.deepEqual(calls, [], 'an expired admission runs no GPU stage');

  const admission = createAsyncAdmission({
    label: 'pipeline-hang',
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  const preparation = prepareAuthoredVisualPipelines(root, {
    asyncAdmission: admission,
    prepareAuthoredPipelines: () => never(),
    prepareAuthoredGpuResidency: () => never(),
  });
  admission.abort('superseded');
  await assert.rejects(preparation, (error) => error.name === 'AbortError',
    'a wedged compile rejects the preparation instead of resolving stale');
});

function postRouteOwner(compileImpl) {
  const compileCalls = [];
  const renderer = {
    getRenderTarget: () => null,
    setRenderTarget() {},
    async compileAsync(...args) {
      compileCalls.push(args);
      if (compileImpl) return compileImpl(...args);
      return undefined;
    },
    info: { programs: [] },
  };
  const owner = Object.assign(Object.create(renderSystem), {
    state: { render: { admissionRunGeneration: 3 } },
    renderer,
    _renderGraph: { sceneTarget: {} },
  });
  return { owner, compileCalls };
}

test('a post-route compile rejects for a disposed owner and a retired generation', async () => {
  const healthy = postRouteOwner();
  await healthy.owner._compilePostRoute(
    POST_PROCESS_ROUTE.GRAPH, {}, {}, {},
  );
  assert.equal(healthy.compileCalls.length, 1, 'a live owner still compiles for the graph target');

  const disposed = postRouteOwner();
  disposed.owner._rendererResourcesDisposed = true;
  await assert.rejects(
    disposed.owner._compilePostRoute(POST_PROCESS_ROUTE.GRAPH, {}, {}, {}),
    (error) => error.name === 'AbortError',
  );
  assert.equal(disposed.compileCalls.length, 0,
    'a disposed owner never starts a compile against stale targets');

  const missing = postRouteOwner();
  missing.owner.renderer = null;
  await assert.rejects(
    missing.owner._compilePostRoute(POST_PROCESS_ROUTE.GRAPH, {}, {}, {}),
    (error) => error.name === 'AbortError',
  );

  const stalled = deferred();
  const midFlight = postRouteOwner(() => stalled.promise);
  const compile = midFlight.owner._compilePostRoute(POST_PROCESS_ROUTE.GRAPH, {}, {}, {});
  await flushMicrotasks();
  assert.equal(midFlight.compileCalls.length, 1);
  midFlight.owner.state.render.admissionRunGeneration = 4;
  stalled.resolve('late-compile');
  await assert.rejects(compile, (error) => error.name === 'AbortError',
    'a compile resolving into a newer generation rejects instead of reporting success');
});

test('a synchronous exact-target touch throws on a retired port instead of leaking a rejection', async () => {
  const fixture = liveRenderFixture();
  try {
    const entity = { id: 'touch_port', type: 'station', alive: true, data: {} };
    const boundary = new THREE.Group();
    const options = residencyOptionsForBoundary(entity, boundary, {});
    assert.equal(typeof options.touchAuthoredExactTarget, 'function');
    await options.touchAuthoredExactTarget(boundary);

    fixture.render.touchSubjectExactTarget = () => Promise.resolve(true);
    assert.throws(
      () => options.touchAuthoredExactTarget(boundary),
      (error) => error.name === 'AbortError' && /owner became inactive/.test(error.message),
      'a swapped port fails the synchronous caller as owner-inactive, not an unhandled rejection',
    );
    fixture.render.admissionRunGeneration = 4;
    assert.throws(
      () => options.touchAuthoredExactTarget(boundary),
      (error) => error.name === 'AbortError',
    );
    assert.equal(boundary.userData.authoredAssetState, undefined,
      'no state was ever marked ready by a dead touch');
  } finally {
    fixture.restore();
  }
});

test('captured residency owner snapshot distinguishes a retired same-id entity from its replacement', async () => {
  const fixture = liveRenderFixture();
  try {
    const entity = { id: 'player-owner', type: 'ship', alive: true, isPlayer: true, pos: { x: 0, z: 0 }, data: {} };
    const replacement = { ...entity };
    fixture.liveState.playerId = entity.id;
    fixture.liveState.entities.set(entity.id, entity);
    fixture.liveState.entityList = [entity];
    fixture.liveState.world = { currentSectorId: 'sector_helios_prime' };
    const boundary = new THREE.Group();
    const options = residencyOptionsForBoundary(entity, boundary, fixture.render.renderer);

    await options.prepareAuthoredPipelines(boundary);
    const isActive = fixture.calls[0].options.isActive;
    assert.equal(typeof isActive.ownerSnapshot, 'function');
    const current = isActive.ownerSnapshot();
    assert.equal(current.entityId, entity.id);
    assert.equal(current.entityIsCurrent, true);
    assert.equal(current.entityStillRequired, true);
    assert.equal(current.admissionGenerationMatches, true);
    assert.equal(current.portMatches, true);

    fixture.liveState.entities.set(entity.id, replacement);
    fixture.liveState.entityList = [replacement];
    const retired = isActive.ownerSnapshot();
    assert.equal(retired.entityIsCurrent, false);
    assert.equal(retired.entityStillRequired, true,
      'the snapshot keeps predicate membership separate from identity replacement');
  } finally {
    fixture.restore();
  }
});

test('only proven retired empty-pool cancellation gets the expected owner disposition', () => {
  const snapshot = {
    ownerType: 'authored-boundary', entityStillRequired: false, nestedAdmissionOwnerActive: false,
    entityAlive: true, entityIsCurrent: true, boundaryAttached: true, renderMatches: true,
    rendererMatches: true, admissionGenerationMatches: true, contextLossGenerationMatches: true, portMatches: true,
    nestedAdmissionOwner: { ownerType: 'render-package-pool-admission', cancelled: true,
      requestedOwnerActive: true, liveSlotCount: 0, liveOwnerCount: 0, poolRetiring: true, chunkRetired: false },
  };
  assert.equal(isRetiredPackagePoolResidencyOwner(snapshot), true);
  for (const change of [null, { ownerType: 'unknown' }, { cancelled: false },
    { liveSlotCount: 2, liveOwnerCount: 2 }, { requestedOwnerActive: false },
    { requestedOwnerActive: null }, { poolRetiring: false }]) {
    const nestedAdmissionOwner = change === null ? null : { ...snapshot.nestedAdmissionOwner, ...change };
    assert.equal(isRetiredPackagePoolResidencyOwner({ ...snapshot, nestedAdmissionOwner }), false,
      `uncertain, live or upstream-withdrawn owner stays unexpected: ${JSON.stringify(change)}`);
  }
  assert.equal(isRetiredPackagePoolResidencyOwner({ ...snapshot, entityStillRequired: true }), false);
  assert.equal(isRetiredPackagePoolResidencyOwner({ ...snapshot, admissionGenerationMatches: false }), false);
});

test('GPU residency snapshot names nested authored-job cancellation while outer boundary stays live', async () => {
  const pump = fakeDisplayPump();
  const fixture = liveRenderFixture();
  const scene = new THREE.Group();
  const boundary = new THREE.Group();
  scene.add(boundary);
  const entity = { id: 'cutter-residency-owner', type: 'ship', alive: true, data: {} };
  fixture.liveState.entities.set(entity.id, entity);
  fixture.liveState.entityList = [entity];
  let requestedActive = true;
  const requestedOwner = () => requestedActive;
  requestedOwner.ownerSnapshot = () => ({ requestedBoundaryCurrent: requestedActive });
  const pending = deferred();
  let jobOwnerActive;
  const job = {
    boundary,
    entity,
    key: `entity:ship:${entity.id}`,
    assetUrls: [],
    run: ({ options }) => { jobOwnerActive = options.isResidencyOwnerActive; return pending.promise; },
    options: { isResidencyOwnerActive: requestedOwner },
  };
  let warningSnapshot = null;
  fixture.render.prepareAuthoredGpuResidency = (_root, options) => {
    warningSnapshot = options.isActive.ownerSnapshot();
    assert.equal(options.isActive(), false, 'the nested job owner is the cancellation source');
    return Promise.resolve('resident');
  };
  try {
    const completion = enqueueBoundaryUpgrade(scene, job);
    pump.flushFrame();
    await flushMicrotasks();
    assert.equal(typeof jobOwnerActive, 'function');
    requestedActive = false;

    const residency = residencyOptionsForBoundary(entity, boundary, fixture.render.renderer);
    await residency.prepareAuthoredGpuResidency(boundary, {
      isResidencyOwnerActive: jobOwnerActive,
    });

    assert.equal(warningSnapshot.entityAlive, true);
    assert.equal(warningSnapshot.entityIsCurrent, true);
    assert.equal(warningSnapshot.renderMatches, true);
    assert.equal(warningSnapshot.portMatches, true);
    assert.equal(warningSnapshot.nestedAdmissionOwnerActive, false);
    assert.equal(warningSnapshot.nestedAdmissionOwner.jobStillNeeded, true,
      'the live scene job was cancelled by its requested owner, not detachment');
    assert.equal(warningSnapshot.nestedAdmissionOwner.requestedOwnerActive, false);
    assert.deepEqual(warningSnapshot.nestedAdmissionOwner.requestedOwner,
      { requestedBoundaryCurrent: false });

    cancelAuthoredUpgradeQueue(scene, 'fixture-retired');
    await completion;
  } finally {
    pending.resolve('settled-after-cancel');
    cancelAuthoredUpgradeQueue(scene, 'fixture-retired');
    fixture.restore();
    pump.restore();
  }
});

test('identical port functions on a replaced native renderer still fail closed', async () => {
  const fixture = liveRenderFixture();
  try {
    const entity = { id: 'native_swap', type: 'station', alive: true, data: {} };
    const boundary = new THREE.Group();
    const options = residencyOptionsForBoundary(entity, boundary, {});
    assert.equal(await options.prepareAuthoredPipelines(boundary), 'compiled');
    assert.equal(options.isResidencyOwnerActive(), true);

    fixture.render.renderer = { tag: 'swapped-native' };
    assert.equal(options.isResidencyOwnerActive(), false,
      'the base owner predicate honors the captured native renderer identity');
    await assert.rejects(
      options.prepareAuthoredPipelines(boundary),
      (error) => error.name === 'AbortError',
      'same ports and same generation on a different native renderer are a dead owner',
    );
    assert.throws(
      () => options.touchAuthoredExactTarget(boundary),
      (error) => error.name === 'AbortError',
    );
    assert.equal(fixture.calls.length, 1, 'the swapped native renderer never receives a call');
  } finally {
    fixture.restore();
  }
});

test('a cancelled job cannot clobber a fresh admission for the same boundary and key', async () => {
  const pump = fakeDisplayPump();
  try {
    const scene = new THREE.Group();
    const boundary = new THREE.Group();
    scene.add(boundary);
    const entity = { id: 'station_re', type: 'station', alive: true, data: {} };
    let resolveStale;
    const staleJob = {
      boundary,
      entity,
      key: 'entity:station:station_re',
      assetUrls: [],
      estimatedBytes: 0,
      run: () => new Promise((resolve) => { resolveStale = resolve; }),
      options: {},
    };
    const staleCompletion = enqueueBoundaryUpgrade(scene, staleJob);
    pump.flushFrame();
    await flushMicrotasks();
    assert.equal(cancelAuthoredUpgradeQueue(scene, 'scene-retired'), true);
    assert.equal((await staleCompletion).status, 'awaiting-authored-admission');

    const freshJob = {
      boundary,
      entity,
      key: 'entity:station:station_re',
      assetUrls: [],
      estimatedBytes: 0,
      run: () => {
        boundary.userData.authoredAssetState = 'ready';
        return Promise.resolve('fresh-done');
      },
      options: {},
    };
    const freshCompletion = enqueueBoundaryUpgrade(scene, freshJob);
    pump.flushFrame();
    const freshResult = await freshCompletion;
    assert.equal(boundary.userData.authoredAssetState, 'ready');

    resolveStale({ stale: true });
    await flushMicrotasks();
    assert.equal(boundary.userData.authoredAssetState, 'ready',
      'the superseded job cannot overwrite the fresh boundary state');
    const describe = describeAuthoredUpgradeQueue(scene);
    assert.equal(describe.inFlight, 0);
    assert.equal(describe.pending, 0);
    assert.ok(freshResult.status === 'ready' || freshResult.status === 'completed');
  } finally {
    pump.restore();
  }
});

test('a timed-out ship admission never publishes its boundary as ready', async () => {
  const pump = fakeDisplayPump();
  try {
    const scene = new THREE.Group();
    const boundary = new THREE.Group();
    scene.add(boundary);
    const job = {
      boundary,
      entity: { id: 'player_ship', type: 'ship', isPlayer: true, alive: true, data: {} },
      key: 'entity:ship:player_ship',
      assetUrls: [],
      estimatedBytes: 0,
      run: () => never(),
      options: {},
    };
    const completion = enqueueBoundaryUpgrade(scene, job);
    pump.flushFrame();
    await flushMicrotasks();
    pump.clock.now += AUTHORED_ASYNC_DEADLINE_MS + 1000;
    pump.fireTimer(5000);
    const result = await completion;
    assert.equal(result.status, 'aborted-stalled');
    assert.equal(result.error, null);
    assert.equal(boundary.userData.authoredAssetState, 'awaiting-authored-admission',
      'a player ship past the stall bound re-requests at its natural rung — never ready');
    assert.equal(boundary.userData.authoredReadmissionReason, 'upgrade-stall-abort');
  } finally {
    pump.restore();
  }
});

test('post-route compiles are observed while cohort owners defer awaiting across presents', async () => {
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  try {
    const disposed = postRouteOwner();
    disposed.owner._rendererResourcesDisposed = true;
    const early = disposed.owner._compilePostRoute(POST_PROCESS_ROUTE.GRAPH, {}, {}, {});
    const stalled = deferred();
    const fixture = postRouteOwner(() => stalled.promise);
    const late = fixture.owner._compilePostRoute(POST_PROCESS_ROUTE.GRAPH, {}, {}, {});
    await flushMicrotasks();
    fixture.owner.state.render.admissionRunGeneration += 1;
    stalled.resolve('retired');
    // Cohort issuance yields to presentation before the owner gathers its promises.
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(unhandled, []);
    await assert.rejects(early, (error) => error.name === 'AbortError');
    await assert.rejects(late, (error) => error.name === 'AbortError');
  } finally {
    process.removeListener('unhandledRejection', onUnhandled);
  }
});

test('an observed background admission rejection stays off the global unhandledRejection', async () => {
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  try {
    const stalled = deferred();
    const owner = postRouteOwner(() => stalled.promise);
    let observerCalls = 0;
    const compile = observePipelineAdmission(
      owner.owner._compilePostRoute(POST_PROCESS_ROUTE.GRAPH, {}, {}, {}),
      () => { observerCalls += 1; },
    );
    await flushMicrotasks();
    owner.owner.state.render.admissionRunGeneration = 4;
    stalled.resolve('late-compile');
    for (let i = 0; i < 4; i++) await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(unhandled, [],
      'the fire-and-forget caller leaves no global unhandled rejection');
    assert.equal(observerCalls, 0, 'an expected AbortError is silent lifecycle');
    await assert.rejects(compile,
      (error) => error.name === 'AbortError' && /became inactive/.test(error.message),
      'the returned promise still rejects with the same owner-inactive reason');
  } finally {
    process.removeListener('unhandledRejection', onUnhandled);
  }
});

test('observePipelineAdmission returns the same promise unchanged', async () => {
  const rejected = deferred();
  const failure = Object.assign(new Error('compile blew up'), { code: 'TEST_COMPILE' });
  let seen = null;
  const observed = observePipelineAdmission(rejected.promise, (error) => { seen = error; });
  assert.equal(observed, rejected.promise, 'identity is preserved for awaiting callers');
  rejected.reject(failure);
  await assert.rejects(observed, (error) => error === failure,
    'the public promise rejects with the original error');
  assert.equal(seen, failure, 'a non-Abort rejection is reported to the observer once');

  const fulfilled = deferred();
  const observedOk = observePipelineAdmission(fulfilled.promise);
  assert.equal(observedOk, fulfilled.promise);
  fulfilled.resolve('compiled');
  assert.equal(await observedOk, 'compiled', 'fulfillment value passes through unchanged');
});

test('a software renderer widens the on-glass stall bound and admission deadline', async () => {
  const pump = fakeDisplayPump();
  const fixture = liveRenderFixture();
  fixture.liveState.render.gpu = { tier: 'software' };
  try {
    const scene = new THREE.Group();
    const ship = stationJob(scene, 'ship_glass_software', () => never());
    ship.entity.type = 'ship';
    ship.entity.activity = { presentationTier: PRESENTATION_TIER.R0_GLASS };
    const completion = enqueueBoundaryUpgrade(scene, ship);
    pump.flushFrame();
    await flushMicrotasks();
    assert.equal(describeAuthoredUpgradeQueue(scene).inFlight, 1);
    assert.ok(
      pump.clock.timers.some((timer) => !timer.cleared && timer.ms === 240000),
      'the admission deadline rides the software bound, not the hardware one',
    );
    // Past the hardware admission deadline and ambient stall bound: still in flight — a
    // software host's legitimate decode is not abandoned mid-run.
    pump.clock.now += AUTHORED_ASYNC_DEADLINE_MS + 1000;
    pump.fireTimer(5000);
    await flushMicrotasks();
    assert.equal(describeAuthoredUpgradeQueue(scene).inFlight, 1);
    // At the software bound the same watchdog still settles the wedged lane.
    pump.clock.now += 240000 - AUTHORED_ASYNC_DEADLINE_MS - 1000;
    pump.fireTimer(5000);
    const result = await completion;
    assert.equal(result.status, 'aborted-stalled');
  } finally {
    pump.restore();
    fixture.restore();
  }
});

test('an ignored cleanup finally runs once and a throwing observer stays inert', async () => {
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  try {
    const aborted = deferred();
    let cleanups = 0;
    observePipelineAdmission(aborted.promise.finally(() => { cleanups += 1; }));
    aborted.reject(Object.assign(new Error('admission aborted'), { name: 'AbortError' }));

    const failed = deferred();
    observePipelineAdmission(failed.promise, () => { throw new Error('observer exploded'); });
    failed.reject(new Error('non-abort failure'));

    for (let i = 0; i < 4; i++) await new Promise((resolve) => setImmediate(resolve));
    assert.equal(cleanups, 1, 'the cleanup child ran exactly once');
    assert.deepEqual(unhandled, [],
      'neither the observed cleanup chain nor the throwing observer reaches the global handler');
  } finally {
    process.removeListener('unhandledRejection', onUnhandled);
  }
});

test('releasing an opening warm drops cached drawables and disposed package records', () => {
  const scene = new THREE.Scene();
  const root = new THREE.Group();
  const drawable = new THREE.Mesh();
  const childBoundary = new THREE.Group();
  let childReleases = 0;
  childBoundary.userData.releaseAuthoredAssetResidency = () => {
    childReleases += 1;
    calls.push('child-residency');
  };
  root.add(drawable, childBoundary);
  scene.add(root);
  root.userData.rosterPrewarm = 'opening-species-warm';
  const activeSession = { scene, drawables: [drawable] };
  const calls = [];
  const instances = [
    { dispose() { calls.push('first'); } },
    { dispose() { calls.push('failed'); throw new Error('fixture disposal failed'); } },
    { dispose() { calls.push('last'); } },
  ];
  const decodeOwner = { type: 'crucible-roster-warm-decode' };
  const warm = {
    root,
    packageInstances: instances,
    decodeResidencyOwner: decodeOwner,
    warmPackageResidency: {
      release() {
        assert.equal(instances.length, 0, 'all instance bookkeeping retires before the shared lease');
        calls.push('residency');
      },
    },
  };
  const owner = Object.assign(Object.create(renderSystem), {
    state: { mode: 'flight', render: stageLoadSession({ 'paint.firstPlayableFrameAt': 1, parkedWarmRoots: [root] }) },
    scene,
    _rosterPrewarmRoots: [root],
    _earlyCrucibleWarm: warm,
    _touchDrawableCensus: { ...activeSession, generation: 2 },
    _assetResidency: {
      releaseOwner(target, reason) {
        assert.equal(target, decodeOwner);
        calls.push('decode-owner');
        return 1;
      },
    },
  });
  owner._ensureCrucibleWarmResidencyTeardown(warm);

  assert.deepEqual(owner._releaseOrdinaryOpeningWarm('fixture-first-picture'), { released: 1, pending: 0 });
  assert.equal(root.parent, null);
  assert.equal(owner._earlyCrucibleWarm, null);
  assert.deepEqual(owner._rosterPrewarmRoots, []);
  assert.deepEqual(owner.state.render.parkedWarmRoots, []);
  assert.equal(owner._touchDrawableCensus, null, 'the renderer no longer pins the retired root through its census');
  assert.deepEqual(activeSession.drawables, [drawable], 'an in-flight session retains its untouched snapshot');
  assert.deepEqual(calls, ['first', 'failed', 'last', 'residency', 'decode-owner', 'child-residency'],
    'detached warm releases root and nested boundary residency leases immediately; paced disposal still owns subtree teardown');
  assert.equal(childReleases, 1, 'the nested boundary owner drains exactly once');
  assert.equal(owner._warmDisposeQueue.includes(root), true, 'paced disposal queue still owns the subtree work');

  root.userData.releaseAuthoredAssetResidency('fixture-queued-disposal');
  assert.deepEqual(calls, ['first', 'failed', 'last', 'residency', 'decode-owner', 'child-residency'],
    'one failing instance cannot skip later releases');
  assert.equal(warm.packageInstances, instances, 'retire the existing array so other holders release the same records');
  assert.deepEqual(instances, []);
  root.userData.releaseAuthoredAssetResidency('fixture-repeat');
  assert.deepEqual(calls, ['first', 'failed', 'last', 'residency', 'decode-owner', 'child-residency'], 'release stays idempotent');
  assert.equal(childReleases, 1);
});

test('a restored context can arm a first playable paint without waiting on the old task', async () => {
  const recovery = { generation: 0, losses: 1, simPaused: true };
  const state = { mode: 'flight', contextRestoreSeq: 3, world: {}, render: { contextRecovery: recovery } };
  const queue = [];
  const owner = Object.assign(Object.create(renderSystem), {
    state, _contextRecovery: recovery,
    renderer: { getContext: () => ({ isContextLost: () => false }) },
    _rendererLifecycle: { setTimeout(callback) { queue.push(callback); } },
  });
  // The mesh-streaming hold lives on the LoadSession's holds group.
  getLoadSession(owner).holds.deferMeshStreaming = true;
  assert.equal(scheduleFirstPlayablePaintRelease(owner), true);
  const oldPaint = queue.shift();
  assert.equal(scheduleFirstPlayablePaintRelease(owner), false, 'the original task is still within its grace');

  state.contextRestoreSeq++;
  assert.deepEqual(await runWebGlContextRestoreRebuild(owner, recovery, async () => ({})), { ok: true, generation: 1 });
  assert.equal(commitContextRecoverySubmission(owner, captureContextRecoverySubmission(owner)), true);
  assert.equal(scheduleFirstPlayablePaintRelease(owner), true, 'the replacement may arm on its first submitted frame');
  const restoredPaint = queue.shift();
  oldPaint();
  assert.ok(!Number.isFinite(getLoadSession(state.render).paint.firstPlayableFrameAt), 'the old context cannot prove a restored paint (paint.firstPlayableFrameAt stays unset)');
  assert.equal(scheduleFirstPlayablePaintRelease(owner), false, 'the successor task still owns the arm');
  restoredPaint();
  const firstPlayable = getLoadSession(state.render).paint.firstPlayableFrameAt;
  assert.ok(Number.isFinite(firstPlayable));
  assert.equal(getLoadSession(owner).holds.deferMeshStreaming, false);

  recovery.losses++;
  state.contextRestoreSeq++;
  assert.deepEqual(await runWebGlContextRestoreRebuild(owner, recovery, async () => ({})), { ok: true, generation: 2 });
  assert.equal(scheduleFirstPlayablePaintRelease(owner), false, 'steady flight needs no second opening paint receipt');
  assert.equal(getLoadSession(state.render).paint.firstPlayableFrameAt, firstPlayable);
});
