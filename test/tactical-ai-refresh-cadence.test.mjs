import assert from 'node:assert/strict';
import test from 'node:test';

import { longestGap, observeCadence } from './helpers/aiCadence.mjs';

// The former three-tick schedule could alias the sensor stagger, leaving
// some hulls on a stale picture for seconds. Exercise every id bucket.
const run = (options) => observeCadence({ squadId: 'cadence_fixture', ...options }).refreshTicks;

test('every doctrine hull refreshes its perception on each 20 Hz think', () => {
  // Every hull's own stagger slot is exact under the one phased schedule: no hull may wait
  // longer than the think interval for a fresh picture.
  const refreshed = run({ doctrine: true });
  for (const [id, ticks] of refreshed) {
    assert.ok(ticks.length >= 9, `hull ${id} refreshed ${ticks.length} times in 30 ticks`);
    assert.ok(longestGap(ticks, 29) <= 3, `hull ${id} went ${longestGap(ticks, 29)} ticks without a fresh picture`);
  }
});

test('the member batch still reaches every non-doctrine hull within a few thinks', () => {
  const refreshed = run({ doctrine: false, ticks: 60 });
  for (const [id, ticks] of refreshed) {
    assert.ok(ticks.length >= 10, `hull ${id} refreshed only ${ticks.length} times in 60 ticks`);
    assert.ok(longestGap(ticks, 59) <= 6, `hull ${id} went ${longestGap(ticks, 59)} ticks without a fresh picture`);
  }
});
