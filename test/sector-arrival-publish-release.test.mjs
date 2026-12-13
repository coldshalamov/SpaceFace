// A gate jump stays in flight and re-arms publication after its short arrival settle.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  SECTOR_ARRIVAL_PUBLISH_HOLD_SECONDS,
  armSectorArrivalPublishRelease,
  releaseDeferredPipelineAdmissionsAfterVeil,
} from '../src/render/renderer.js';
import { isLoadingHullUpgradeJob } from '../src/render/partsLibrary.js';
import { FORCED_FRAME_BUDGET_MS, noteForcedFrameSpend } from '../src/render/decodeTasks.js';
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
