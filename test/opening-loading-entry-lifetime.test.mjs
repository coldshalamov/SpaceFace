import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as readiness from '../src/render/pipelineReadiness.js';
import { freezeOpeningGraphPublication, releaseOpeningGraphPublication,
  armSectorArrivalPublishRelease } from '../src/render/renderer.js';
import { syncRepresentativeCombatActors } from '../src/render/representativeCombatActors.js';
import { stageOpeningMeshes } from '../src/render/openingAdmission.js';
import { getLoadRequirement, getLoadSession } from '../src/core/loadSession.js';
import { stageLoadSession } from '../src/core/loadSession.js';
// Source-slice tests evaluate renderer code with `new Function`; the slice reads this global.
globalThis.getLoadSession = getLoadSession;

const renderer = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
function between(source, start, end) {
  const a = source.indexOf(start), b = source.indexOf(end, a);
  assert.ok(a >= 0 && b > a, `missing production owner: ${start}`);
  assert.equal(source.indexOf(start, a + 1), -1, `ambiguous production owner: ${start}`);
  return source.slice(a, b);
}

// Use the live module so the renderer and recovery share the same requirement registry.
const api = { ...readiness, freezeOpeningGraphPublication, releaseOpeningGraphPublication };
const loadingSource = between(renderer, '    state.render.beginOpeningLoadingAdmission = () => {',
  '    let openingCohort = createOpeningAdmissionCohort();');

function fixture() {
  const calls = [];
  const state = { mode: 'loading', simTime: 0,
    world: { currentSectorId: 'helios', enterSerial: 1 }, contextRestoreSeq: 0,
    entityList: [], entities: new Map(),
    render: stageLoadSession({ renderer: {}, admissionRunGeneration: 1, 'holds.deferMeshStreaming': false,
      'holds.graphPublicationFrozen': false, 'holds.vfxFrozen': false }) };
  const owner = stageLoadSession({ state, _meshes: new Map(), _meshBuildQueuedIds: new Set(),
    _meshBuildQueue: [], _meshBuildQueueHead: 0, 'holds.deferMeshStreaming': false,
    'picture.prepared': false });
  // This is the complete live renderer's mesh-entry owner, including the graph/defer reset
  // before its asynchronous iterator checks. Empty required entities avoid graphics work.
  new Function('state', 'cam', 'THREE', 'openingSubmissionCamera', '_meshLocalXZ',
    'rendererGenerationIsActive', 'releaseOpeningGraphPublication', 'createOpeningLoadingAdmission',
    'enqueueMissingMeshBuildsSteps', 'observePipelineAdmission', 'yieldToBrowser',
    'entityVisualCullRadius', 'isInitialAuthoredCompositionEntity',
    'resumeAuthoredUpgradeQueueForLoadingHulls', 'scene', 'syncRepresentativeCombatActors',
    'stageOpeningMeshes', 'admitRequiredOpeningShipMeshes', 'renderer', loadingSource)
    .call(owner, state, { follow() { calls.push('begin'); }, obj: { updateMatrixWorld() {} } },
      { Sphere: class { constructor(center, radius) { this.center = center; this.radius = radius; } }, Vector3: class {} },
      () => null, {}, () => true, api.releaseOpeningGraphPublication, api.createOpeningLoadingAdmission,
      function* () {}, api.observePipelineAdmission, () => Promise.resolve(), () => 1, () => false,
      () => false, null, syncRepresentativeCombatActors, stageOpeningMeshes,
      api.admitRequiredOpeningShipMeshes, state.render.renderer);
  Object.assign(state.render, {
    prepareOpeningFirstPicture: async () => { calls.push('seal'); return true; },
    // f5847ee2f7 ([FND:LOAD-16]): publication recaptures membership from
    // plan.drawLeaves and owes the shadow unit — the stub must carry both or
    // the sector unit never completes and publication refuses the picture.
    captureOpeningSubmissionPlan: () => {
      calls.push('capture');
      return { complete: true, drawLeaves: [], firstPlayablePipelineSet: { complete: true } };
    },
    drainOpeningSubmissionPlan: async (_plan, options) => {
      calls.push('submission');
      options?.originatingRequirement?.completeUnit('shadow', { contextEpoch: state.contextRestoreSeq });
      return { ok: true };
    },
    prepareOpeningGpuResources: async () => { calls.push('resources'); return { skipped: false }; },
  });
  return { api, owner, state, calls,
    start: options => api.waitForOpeningFirstPicture(state,  options) };
}

for (const replacement of ['flight', 'cancelled-loading', 'render', 'world', 'serial',
  'generation', 'sector', 'renderer', 'context', 'context-lost']) {
  test(`queued loading entry preserves ${replacement} successor ownership`, async () => {
    const f = fixture();
    let active = true;
    const pending = f.start({ isActive: () => active });
    // The public launch gate has captured its owner, but its queued mesh callback has not run.
    if (replacement === 'flight') f.state.mode = 'flight';
    if (replacement === 'cancelled-loading') active = false;
    if (replacement === 'render') f.state.render = { ...f.state.render };
    if (replacement === 'world') f.state.world = { ...f.state.world };
    if (replacement === 'serial') f.state.world.enterSerial++;
    if (replacement === 'generation') f.state.render.admissionRunGeneration++;
    if (replacement === 'sector') f.state.world.currentSectorId = 'ceres';
    if (replacement === 'renderer') f.state.render.renderer = {};
    if (replacement === 'context') f.state.contextRestoreSeq++;
    if (replacement === 'context-lost') f.state.render.contextLost = true;
    const current = f.state.render;
    getLoadSession(f.owner).holds.deferMeshStreaming = getLoadSession(current).holds.deferMeshStreaming = true;
    getLoadSession(f.owner).picture.prepared = true;
    f.api.freezeOpeningGraphPublication(f.owner);
    const gate = getLoadSession(f.owner).holds.graphPublicationGate;
    await assert.rejects(pending, /superseded|context was lost/);
    assert.deepEqual(f.calls, [], 'reject before the real mesh owner can reset successor state');
    assert.equal(getLoadSession(f.owner).holds.deferMeshStreaming, true);
    assert.equal(getLoadSession(current).holds.deferMeshStreaming, true);
    assert.equal(getLoadSession(f.owner).picture.prepared, true);
    assert.equal(getLoadSession(f.owner).holds.graphPublicationGate, gate);
    assert.equal(getLoadSession(current).holds.graphPublicationFrozen, true);
    assert.equal(getLoadSession(f.owner).opening.loadingAdmission ?? undefined, undefined);
  });
}

test('current loading owner still stages and admits one exact picture', async () => {
  const f = fixture();
  assert.equal(await f.start(), true);
  assert.deepEqual(f.calls, ['begin', 'seal', 'capture', 'submission', 'resources']);
  assert.equal(getLoadSession(f.state).picture.ready, true);
  assert.equal(getLoadSession(f.state.render).census.requiredPackageAdmission.status, 'accepted');
});

test('overlapping launch callers still join the same queued mesh entry', async () => {
  const f = fixture();
  const first = f.start(), second = f.start();
  assert.equal(first, second);
  assert.equal(await first, true);
  assert.equal(f.calls.filter(call => call === 'begin').length, 1);
  assert.equal(f.calls.filter(call => call === 'seal').length, 1);
});


test('a queued arrival belongs to the captured sector, session and recovery epoch', () => {
  for (const change of ['exit', 'replacement', 'context', 'epoch', 'serial', 'replaced-recovery', 'recovery', 'none']) {
    const { state, owner } = fixture();
    state.mode = 'flight';
    const resumed = [];
    state.render.resumeDeferredPipelineAdmissions = options => resumed.push(options);
    armSectorArrivalPublishRelease(owner);
    const session = getLoadSession(owner);
    const req = session.currentRequirement();
    const key = req.snapshot().key;
    if (change === 'exit') state.mode = 'menu';
    if (change === 'replacement') session.beginRequirement({ ...key, arrival: 'next' });
    if (change === 'context') state.render.contextLost = true;
    if (change === 'epoch') state.contextRestoreSeq++;
    if (change === 'serial') state.world.enterSerial++;
    if (change === 'replaced-recovery') state.render.contextRecovery = {};
    if (change === 'recovery') {
      session.invalidateRequirementReceipts(++state.contextRestoreSeq);
      assert.equal(api.republishRequirementAfterContextReconstruction(state.render, state.contextRestoreSeq), true);
      api.armOpeningPublication(state, session, req);
      assert.equal(req.noteSubmittedFrame(key), false);
      assert.equal(resumed.length, 0);
      req.noteSubmittedFrame(req.snapshot().key);
    }
    req.noteSubmittedFrame(key);
    req.noteSubmittedFrame(key);
    assert.equal(resumed.length, change === 'none' || change === 'recovery' ? 1 : 0, change);
  }
});

const arrivalSource = between(renderer, '    state.render.runArrivalMaterialization = async (...args) => {',
  '    state.render.prepareOpeningGpuResources');

for (const outcome of ['success', 'throw-after-mint', 'skip', 'superseded', 'epoch-changed']) {
  test('arrival materialization release ownership on ' + outcome, async () => {
    const { state, owner } = fixture();
    state.mode = 'flight';
    owner._liveSectorCookGeneration = 0;
    const session = getLoadSession(owner);
    const error = new Error('webgl-context-lost during materialization');
    const result = outcome === 'skip' ? { skipped: true, reason: 'not-flight' }
      : { liveScene: true, skipped: false };
    let resumed = 0;
    state.render.resumeDeferredPipelineAdmissions = () => { resumed++; };
    const materializeArrival = async () => {
      if (outcome === 'skip') return result;
      owner._liveSectorCookGeneration++;
      await Promise.resolve();
      if (outcome === 'superseded') owner._liveSectorCookGeneration++;
      if (outcome === 'epoch-changed') state.contextRestoreSeq++;
      // residencyManager.js:13179 calls the renderer's hold shim even on rejection.
      session.holds.firstFlightDeferred = true;
      if (outcome !== 'success') throw error;
      return result;
    };
    new Function('state', 'materializeArrival', 'getLoadSession', 'getLoadRequirement',
      'armSectorArrivalPublishRelease', 'captureLiveSectorCookStale', arrivalSource)
      .call(owner, state, materializeArrival, getLoadSession, getLoadRequirement,
        armSectorArrivalPublishRelease, () => cook => cook !== owner._liveSectorCookGeneration);
    const pending = state.render.runArrivalMaterialization();
    if (outcome === 'success' || outcome === 'skip') assert.equal(await pending, result);
    else await assert.rejects(pending, caught => caught === error);
    assert.equal(resumed, 0);
    const req = getLoadRequirement(session);
    if (outcome !== 'success' && outcome !== 'throw-after-mint') {
      assert.equal(req, null);
      return;
    }
    const { key, deferredRelease } = req.snapshot();
    assert.equal(deferredRelease, 'unclaimed');
    assert.equal(session.holds.firstFlightDeferred, true);
    req.noteSubmittedFrame(key);
    assert.equal(session.holds.firstFlightDeferred, false);
    req.noteSubmittedFrame(key);
    assert.equal(resumed, 1);
  });
}
