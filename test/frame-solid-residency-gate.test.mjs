// E6 measurement layer: the probe gate must name every failing clause, the 250 ms lane
// sampler must keep mid-route residency backlog/fail-open visible, and the sampler must never
// report a per-frame refusal count as the blink verdict.
import assert from 'node:assert/strict';
import test from 'node:test';

import { summarizeFrameSolid } from '../scripts/lib/frameSolidSampler.mjs';

test('the 250 ms lane summary carries residency backlog and fail-open depth', () => {
  const rec = {
    frames: 10,
    lanes: [
      { t: 0, residencyQueuePending: 0, residencyRefusedDraws: 0, residencyAdmittedFailOpen: 0,
        residencyFailOpen: 0, residencyPresentedRefusedEntities: 0 },
      { t: 250, residencyQueuePending: 12, residencyRefusedDraws: 40, residencyAdmittedFailOpen: 2,
        residencyFailOpen: 3, residencyPresentedRefusedEntities: 1 },
      { t: 500, residencyQueuePending: 0, residencyRefusedDraws: 41, residencyAdmittedFailOpen: 2,
        residencyFailOpen: 3, residencyPresentedRefusedEntities: 1 },
    ],
  };
  const summary = summarizeFrameSolid(rec);
  const lanes = summary.lanes;
  assert.equal(lanes.samples, 3);
  assert.equal(lanes.residencyQueuePending.max, 12, 'a mid-route backlog is retained');
  assert.equal(lanes.residencyQueuePending.busyShare, 0.33);
  assert.equal(lanes.residencyAdmittedFailOpen.max, 2);
  assert.equal(lanes.residencyRefusedDraws.max, 41);
  assert.equal(lanes.residencyPresentedRefusedEntities.max, 1);
});
