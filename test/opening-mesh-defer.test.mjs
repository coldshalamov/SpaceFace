import assert from 'node:assert/strict';
import test from 'node:test';

import {
  applyFirstPlayablePaintRelease,
  freezeOpeningGraphPublication,
  render,
  releaseOpeningMeshDefer,
  serviceRenderMeshResidency,
  shouldScheduleFirstPlayablePaintRelease,
} from '../src/render/renderer.js';
import { getLoadSession } from '../src/render/loadSession.js';
import { seedLoadSession } from './loadSessionSeed.mjs';
// Source-slice tests evaluate renderer code with `new Function`; the slice reads this global.
globalThis.getLoadSession = getLoadSession;

test('frozen loading picture holds the prepared owner until its graph release', () => {
  let syncs = 0, cameraFollows = 0;
  const owner = seedLoadSession(Object.assign(Object.create(render), {
    state: { mode: 'loading', simTime: 5, tick: 10, timeScale: 0, entities: new Map(),
      world: { currentSectorId: 'helios' }, render: { openingGraphPublicationFrozen: true, firstPlayableFrameAt: 1234 } },
    _openingFirstPicturePrepared: true, _contextLost: false, _rendererResourcesDisposed: false,
    _notePicturePresent() {}, _presentationPublisher: { consume: () => ({}) },
    _snapshotFence: null, _presentationWorld: null, _meshes: new Map(), _meshBuildQueue: [], _meshBuildQueueHead: 0,
    _syncAuthoredInstanceSubmission() {}, _syncAsteroidInstanceSubmission() {},
    syncEntityViews() { syncs++; }, cam: { follow() { cameraFollows++; }, obj: {} },
  }));
  owner.prepareFrame(1, 1 / 60);
  assert.equal(syncs, 0, 'frozen loading must not reselect visibility and LOD');
  assert.equal(cameraFollows, 0, 'frozen loading must not change the census camera');
  owner.state.render.openingGraphPublicationFrozen = false;
  owner.prepareFrame(1, 1 / 60);
  assert.equal(syncs, 1, 'ordinary loading preparation resumes after release');
  assert.equal(cameraFollows, 1);
  owner.state.mode = 'flight';
  owner.state.render.openingGraphPublicationFrozen = true;
  owner.prepareFrame(1, 1 / 60);
  assert.equal(syncs, 2, 'post-paint flight keeps moving while publication remains frozen');
});

test('first-playable-paint always clears mesh streaming defer even off the flight mode', () => {
  const owner = seedLoadSession({
    _deferNoncriticalMeshStreaming: true,
    _meshReconcileDirty: false,
    _openingFirstPicturePrepared: true,
    _firstPlayablePaintScheduled: true,
  });
  releaseOpeningMeshDefer(owner, 'menu');
  assert.equal(getLoadSession(owner).holds.deferMeshStreaming, false);
  assert.equal(owner._meshReconcileDirty, true);
  assert.equal(getLoadSession(owner).picture.prepared, false);
  assert.equal(getLoadSession(owner).paint.scheduled, false);
});

test('first-playable-paint keeps the scheduled flag only while flight continues', () => {
  const owner = seedLoadSession({
    _deferNoncriticalMeshStreaming: true,
    _meshReconcileDirty: false,
    _openingFirstPicturePrepared: true,
    _firstPlayablePaintScheduled: true,
  });
  releaseOpeningMeshDefer(owner, 'flight');
  assert.equal(getLoadSession(owner).holds.deferMeshStreaming, false);
  assert.equal(getLoadSession(owner).picture.prepared, false);
  assert.equal(getLoadSession(owner).paint.scheduled, true);
});

test('first-playable paint keeps leftover authored publications frozen through first flight', async () => {
  const owner = seedLoadSession({
    state: {
      mode: 'flight',
      simTime: 0,
      render: {
        resumeDeferredPipelineAdmissions: () => ({ skipped: true }),
      },
    },
    _deferNoncriticalMeshStreaming: true,
    _meshReconcileDirty: false,
    _openingFirstPicturePrepared: true,
  });
  assert.equal(freezeOpeningGraphPublication(owner), true);
  let released = false;
  const waiting = owner.state.render.waitForOpeningGraphPublicationRelease().then(() => { released = true; });
  await Promise.resolve();
  assert.equal(owner.state.render.openingVfxFrozen, true, 'VFX hold the exact census until first paint');
  applyFirstPlayablePaintRelease(owner);
  await Promise.resolve();
  assert.equal(released, false, 'leftover FX must not publish on first paint');
  assert.equal(owner.state.render.openingGraphPublicationFrozen, true);
  assert.equal(owner.state.render.openingVfxFrozen, false,
    'exhaust, weapon fire and particles resume at first paint while authored publication stays held');
  releaseOpeningMeshDefer(owner, 'flight');
  await waiting;
  assert.equal(released, true);
});

test('first-playable paint releases authored child publications frozen at the exact census', async () => {
  const owner = seedLoadSession({
    state: { render: {} },
    _deferNoncriticalMeshStreaming: true,
    _meshReconcileDirty: false,
    _openingFirstPicturePrepared: true,
  });
  assert.equal(freezeOpeningGraphPublication(owner), true);
  assert.equal(owner.state.render.openingGraphPublicationFrozen, true);
  let released = false;
  const waiting = owner.state.render.waitForOpeningGraphPublicationRelease().then(() => { released = true; });
  await Promise.resolve();
  assert.equal(released, false);
  releaseOpeningMeshDefer(owner, 'flight');
  await waiting;
  assert.equal(released, true);
  assert.equal(owner.state.render.openingGraphPublicationFrozen, false);
  assert.equal(owner.state.render.openingVfxFrozen, false);
  assert.equal(owner.state.render.waitForOpeningGraphPublicationRelease, null);
});

test('a failed opening submission validation still releases the mesh streaming defer', () => {
  // Live seed-47 regression: a first-visible geometry delta failed the opening validation and the
  // old latch skipped releaseOpeningMeshDefer, so no ship spawned or promoted after the first
  // picture ever gained a mesh for the rest of the session.
  let admissionsResumed = 0;
  const owner = seedLoadSession({
    state: {
      mode: 'flight',
      render: seedLoadSession({
        openingSubmissionValidation: { ok: false, reason: 'first-visible-geometry-delta' },
        resumeDeferredPipelineAdmissions: () => { admissionsResumed++; },
      }),
    },
    _deferNoncriticalMeshStreaming: true,
    _meshReconcileDirty: false,
    _openingFirstPicturePrepared: true,
    _firstPlayablePaintScheduled: true,
  });
  applyFirstPlayablePaintRelease(owner);
  assert.equal(Number.isFinite(owner.state.render.firstPlayableFrameAt), true,
    'the streaming latch must stamp even when the opening diagnostic failed');
  assert.equal(getLoadSession(owner).holds.deferMeshStreaming, false,
    'mesh streaming must resume even when the opening diagnostic failed');
  assert.equal(getLoadSession(owner).picture.prepared, false,
    'the first-picture hold must end so syncEntityViews and camera follow resume');
  assert.equal(owner._meshReconcileDirty, true, 'a recovery scan must be requested');
  assert.equal(admissionsResumed, 1, 'deferred pipeline admissions must resume');
});

test('a passing opening validation stamps firstPlayableFrameAt and releases the defer', () => {
  const owner = seedLoadSession({
    state: {
      mode: 'flight',
      render: seedLoadSession({
        openingSubmissionValidation: { ok: true },
      }),
    },
    _deferNoncriticalMeshStreaming: true,
    _meshReconcileDirty: false,
    _openingFirstPicturePrepared: true,
    _firstPlayablePaintScheduled: true,
  });
  applyFirstPlayablePaintRelease(owner);
  assert.equal(Number.isFinite(owner.state.render.firstPlayableFrameAt), true);
  assert.equal(getLoadSession(owner).holds.deferMeshStreaming, false);
  assert.equal(getLoadSession(owner).picture.prepared, false);
});

test('a same-sector recook flight still schedules the paint release for its re-armed defer', () => {
  // F9/Continue in the cooked sector keeps the first-playable receipt finite but
  // mode:changed -> 'flight' re-arms the streaming defer. Gating the latch on the
  // receipt alone parked streaming for the whole post-reload flight: the reconcile
  // flag never cleared and no new entity gained a mesh.
  const owner = seedLoadSession({
    state: { mode: 'flight', render: { firstPlayableFrameAt: 1234 } },
    _firstPlayablePaintScheduled: false,
    _deferNoncriticalMeshStreaming: true,
  });
  assert.equal(shouldScheduleFirstPlayablePaintRelease(owner), true);
});

test('a later flight releases its fresh defer despite a retained completed paint latch and queues the hostile', () => {
  const player = { id: 1, type: 'ship', alive: true, isPlayer: true,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, data: {} };
  const hostile = { id: 348, type: 'ship', alive: true, presentationAdmission: 'pending',
    pos: { x: 60, z: 0 }, vel: { x: 0, z: 0 }, radius: 12,
    data: { defId: 'ship_wasp', runRole: 'enemy' } };
  const state = { mode: 'flight', playerId: 1, simTime: 8.183, tick: 497,
    entities: new Map([[1, player], [348, hostile]]), entityList: [player, hostile],
    camera: { zoom: 144 }, settings: { video: { fov: 50 } }, player: {}, world: {},
    render: seedLoadSession({ firstPlayableFrameAt: 55228.5, firstFlightResidencyHoldUntil: 20,
      deferNoncriticalMeshStreaming: true }) };
  let drains = 0;
  const owner = seedLoadSession({ state, _firstPlayablePaintScheduled: true,
    _firstPlayablePaintScheduledAtMs: performance.now() - 60000,
    _deferNoncriticalMeshStreaming: true, _meshReconcileDirty: true,
    _meshes: new Map([[1, {}]]), _meshBuildQueuedIds: new Set(), _meshBuildQueue: [],
    _meshBuildQueueHead: 0, _renderResidencyPollS: 0, _sectorHandoffStreamHoldS: 0,
    _drainProtectedFirstFlightBuilds() {
      drains++;
      return 0;
    },
  });
  assert.equal(serviceRenderMeshResidency(owner, 0.5), 'deferred');
  assert.equal(owner._meshBuildQueue.length, 0, 'the retained defer blocks even the on-glass hostile');
  assert.equal(shouldScheduleFirstPlayablePaintRelease(owner), true,
    'the old first-paint receipt cannot prove a newly armed defer was released');
  getLoadSession(owner).paint.scheduledAtMs = performance.now();
  assert.equal(shouldScheduleFirstPlayablePaintRelease(owner), false, 'one current paint chain keeps its bounded grace');
  applyFirstPlayablePaintRelease(owner);
  assert.equal(state.render.firstPlayableFrameAt, 55228.5, 'the prior opening receipt stays intact');
  assert.equal(getLoadSession(owner).holds.deferMeshStreaming, false);
  assert.equal(state.render.deferNoncriticalMeshStreaming, false);
  assert.equal(shouldScheduleFirstPlayablePaintRelease(owner), false, 'an already completed release does not duplicate');
  assert.equal(serviceRenderMeshResidency(owner, 0.5), 'held-first-flight', 'the separate first-flight hold remains active');
  // The residency census is sliced. A busy first beat may yield before enqueue;
  // it must resume under the hold rather than require one atomic census frame.
  for (let beat = 0; beat < 32 && !owner._meshBuildQueuedIds.has(hostile.id); beat++) {
    state.tick++;
    state.simTime += 1 / 60;
    assert.equal(serviceRenderMeshResidency(owner, 0.5), 'held-first-flight');
  }
  assert.ok(owner._meshBuildQueuedIds.has(hostile.id), 'the missing hostile reaches the normal bounded build lane while held');
  assert.ok(drains >= 1 && drains <= 33, 'protected builds keep their bounded per-beat drain');
  assert.equal(hostile.presentationAdmission, 'pending', 'queue recovery does not bypass authored admission');
});

test('the paint latch stays armed for the opening flight and does not refire after release', () => {
  const opening = {
    state: { mode: 'flight', render: {} },
    _firstPlayablePaintScheduled: false,
    _deferNoncriticalMeshStreaming: true,
  };
  assert.equal(shouldScheduleFirstPlayablePaintRelease(opening), true);
  getLoadSession(opening).paint.scheduled = true;
  getLoadSession(opening).paint.scheduledAtMs = performance.now();
  assert.equal(shouldScheduleFirstPlayablePaintRelease(opening), false);
  const steady = {
    state: { mode: 'flight', render: { firstPlayableFrameAt: 1234 } },
    _firstPlayablePaintScheduled: false,
    _deferNoncriticalMeshStreaming: false,
  };
  assert.equal(shouldScheduleFirstPlayablePaintRelease(steady), false);
  const docked = {
    state: { mode: 'station', render: {} },
    _firstPlayablePaintScheduled: false,
    _deferNoncriticalMeshStreaming: true,
  };
  assert.equal(shouldScheduleFirstPlayablePaintRelease(docked), false);
});

test('a stale armed paint latch re-arms while the first-playable stamp is still missing', () => {
  // Live regression: the armed afterBrowserPaint chain (rAF -> timer -> rAF) can drop its
  // callback without a trace; _firstPlayablePaintScheduled then stayed true forever and
  // firstPlayableFrameAt never stamped — streaming, the residency hold, and the probe's
  // flight wait all wedged behind a frame that had already submitted. The release is
  // idempotent, so once the arm outlives the rearm grace the latch must schedule again.
  const wedged = seedLoadSession({
    state: { mode: 'flight', render: {} },
    _firstPlayablePaintScheduled: true,
    _firstPlayablePaintScheduledAtMs: performance.now() - 60000,
    _deferNoncriticalMeshStreaming: true,
  });
  assert.equal(shouldScheduleFirstPlayablePaintRelease(wedged), true);
  assert.equal(getLoadSession(wedged).paint.rearms, 1);
  applyFirstPlayablePaintRelease(wedged);
  assert.equal(shouldScheduleFirstPlayablePaintRelease(wedged), false,
    'a completed release never re-arms even with a stale scheduled flag');
});

test('a flag armed without a timestamp re-arms immediately while the stamp is missing', () => {
  // releaseOpeningMeshDefer sets _firstPlayablePaintScheduled = true during flight without a
  // timestamp — the opening-picture failsafe calls it directly. That state means "released, no
  // chain pending": if firstPlayableFrameAt is still missing the next frame must re-arm at once
  // rather than waiting out a grace measured from nothing.
  const released = seedLoadSession({
    state: { mode: 'flight', render: {} },
    _firstPlayablePaintScheduled: true,
    _deferNoncriticalMeshStreaming: true,
  });
  assert.equal(shouldScheduleFirstPlayablePaintRelease(released), true);
  assert.equal(getLoadSession(released).paint.rearms, 1);
});

test('the paint release keeps working when the first painted frame is no longer flight', () => {
  const owner = seedLoadSession({
    state: {
      mode: 'menu',
      render: {},
    },
    _deferNoncriticalMeshStreaming: true,
    _meshReconcileDirty: false,
    _openingFirstPicturePrepared: true,
    _firstPlayablePaintScheduled: true,
  });
  applyFirstPlayablePaintRelease(owner);
  assert.ok(!Number.isFinite(getLoadSession(owner).paint.firstPlayableFrameAt), 'a non-flight paint stamps no first-playable time');
  assert.equal(getLoadSession(owner).holds.deferMeshStreaming, false);
  assert.equal(getLoadSession(owner).paint.scheduled, false);
});
