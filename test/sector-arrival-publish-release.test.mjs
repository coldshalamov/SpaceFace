// A gate jump stays in flight and re-arms publication after its short arrival settle.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  SECTOR_ARRIVAL_PUBLISH_HOLD_SECONDS,
  armSectorArrivalPublishRelease,
  releaseDeferredPipelineAdmissionsAfterVeil,
} from '../src/render/renderer.js';
import { isLoadingHullUpgradeJob } from '../src/render/partsLibrary.js';
import { createPipelineAdmissionTracker } from '../src/render/pipelineReadiness.js';
import { FORCED_FRAME_BUDGET_MS, noteForcedFrameSpend } from '../src/render/decodeTaskBudget.js';
import { getLoadSession } from '../src/core/loadSession.js';
// Source-slice tests evaluate renderer code with `new Function`; the slice reads this global.
globalThis.getLoadSession = getLoadSession;

const flightOwner = (simTime, overrides = {}) => ({
  state: {
    mode: 'flight',
    simTime,
    render: {
      resumeDeferredPipelineAdmissions: () => ({ skipped: true }),
      ...overrides,
    },
  },
});

test('a sector arrival re-arms publication after its short relative settle', () => {
  const owner = flightOwner(6);
  assert.equal(releaseDeferredPipelineAdmissionsAfterVeil(owner), true);
  assert.equal(releaseDeferredPipelineAdmissionsAfterVeil(owner), false);

  armSectorArrivalPublishRelease(owner);
  assert.equal(releaseDeferredPipelineAdmissionsAfterVeil(owner), false);
  owner.state.simTime += SECTOR_ARRIVAL_PUBLISH_HOLD_SECONDS;
  assert.equal(releaseDeferredPipelineAdmissionsAfterVeil(owner), true,
    'the destination publishes even when the jump came early in flight');
  assert.equal(releaseDeferredPipelineAdmissionsAfterVeil(owner), false);
});

test('the hulls-only cohort admits the destination station, not only ships', () => {
  const station = { type: 'station', data: { stationTypeId: 'trade_hub' } };
  assert.equal(isLoadingHullUpgradeJob({ entity: station }), true,
    'the station is the body the arriving player steers toward');
  assert.equal(isLoadingHullUpgradeJob({ entity: { type: 'ship' } }), true);
  assert.equal(isLoadingHullUpgradeJob({ entity: { isPlayer: true, type: 'wreck' } }), true);
  // Authored `fx` places are exactly the leftover compiles the cohort exists to defer.
  assert.equal(isLoadingHullUpgradeJob({ entity: { type: 'fx', data: { placeId: 'place_lane_pin' } } }), false);
  assert.equal(isLoadingHullUpgradeJob({ entity: { type: 'asteroid' } }), false);
  assert.equal(isLoadingHullUpgradeJob(null), false);
});

test('bounded resume armed inside the auto-flush hold still flushes when the hold lifts', async () => {
  // The measured deadlock (headed Ceres run, 2026-09-12): three queued compiles sat unflushed from
  // sim 4.2 to sim 47.9 with the hold long gone, because resumeAutoFlush() had cleared the timers,
  // set boundedResume, and returned. The only thing that could re-enter the lane was a new
  // compile() — and the next authored job was itself waiting on those three.
  let held = true;
  const compiled = [];
  const frames = [];
  const tracker = createPipelineAdmissionTracker(async (subjects) => {
    compiled.push(...subjects);
    return { compiled: subjects.length };
  }, {
    deferAutoFlush: () => held,
    scheduleResume: (callback) => { frames.push(callback); },
    resumeBatchSize: 4,
  });

  const pending = tracker.compile({ name: 'destination-station' });
  tracker.resumeAutoFlush();
  assert.ok(frames.length > 0, 'the lane must schedule a poll rather than go dead under the hold');

  frames.shift()();
  assert.deepEqual(compiled, [], 'nothing may compile while the hold is up');
  assert.ok(frames.length > 0, 'and the poll must re-arm itself');

  held = false;
  frames.shift()();
  await pending;
  assert.equal(compiled.length, 1, 'the queued compile flushes on the first frame after the hold');
});

test('a synchronous resume scheduler under the hold does not recurse', () => {
  // Test fakes and non-rAF hosts may run the scheduled callback inline. That must keep the old
  // stop-once behaviour instead of re-entering scheduleResumedBatch forever.
  let calls = 0;
  const tracker = createPipelineAdmissionTracker(() => ({ compiled: 0 }), {
    deferAutoFlush: () => true,
    scheduleResume: (callback) => { calls += 1; callback(); },
  });
  void tracker.compile({ name: 'held' });
  tracker.resumeAutoFlush();
  assert.ok(calls >= 1 && calls < 10, `synchronous scheduler must not recurse (calls=${calls})`);
});

test('a synchronous resume scheduler does not recurse when the forced wallet is spent', async () => {
  // The hold poll stops once. The forced-wallet park did not: while spend stays over
  // budget, an inline scheduler re-enters scheduleResumedBatch until the stack dies.
  // An inline host also has no later frame, so the queued compile must flush.
  noteForcedFrameSpend(FORCED_FRAME_BUDGET_MS);
  let calls = 0;
  const compiled = [];
  let held = true;
  const tracker = createPipelineAdmissionTracker((subjects) => {
    compiled.push(...subjects);
    return { compiled: subjects.length };
  }, {
    deferAutoFlush: () => held,
    scheduleResume: (callback) => { calls += 1; held = false; callback(); },
  });
  const pending = tracker.compile({ name: 'forced' });
  tracker.resumeAutoFlush();
  assert.ok(calls >= 1 && calls < 10, `spent wallet must not recurse (calls=${calls})`);
  await pending;
  assert.equal(compiled.length, 1);
  assert.equal(compiled[0] && compiled[0].name, 'forced');
});
