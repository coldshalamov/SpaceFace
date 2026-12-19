// L08 (LOAD-35): GLB decode bytes are charged once per backing allocation.
// The live package route hands the prepass only a freshly fetched, exclusively
// owned ArrayBuffer, and one joined decode makes one prepass, so its peak
// (span + independent meshopt scratch + decoded output) is a single
// reserveDecode charge. The unused backing-identity reservation API was
// removed; these pins keep the legacy arithmetic, planner dedupe and limits.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  GOVERNOR_CPU_RESIDENCY_BYTE_CEILING,
  GOVERNOR_RESIDENCY_BYTE_CEILING,
  createResourceGovernor,
  selectEvictions,
} from '../src/render/resourceGovernor.js';

const freshGovernor = () => createResourceGovernor({
  maxCpuBytes: 4096, maxGpuBytes: 4096, maxDecodeBytes: 4096,
});
const CHARGE_ERROR = { name: 'RangeError', message: 'Invalid or unavailable decode byte reservation.' };

test('(v) the legacy route and planner dedupe keep BEFORE arithmetic', () => {
  // Legacy route parity: BEFORE, double release decremented exactly once.
  const legacy = freshGovernor();
  const first = legacy.reserveDecode(300);
  const second = legacy.reserveDecode(200);
  assert.equal(legacy.reservedDecodeBytes, 500);
  first();
  first();
  assert.equal(legacy.reservedDecodeBytes, 200, 'legacy release stays exactly-once');
  second();
  assert.equal(legacy.reservedDecodeBytes, 0);

  // Planner parity: shared memory-unit identity was already counted once.
  const backing = new ArrayBuffer(512);
  const plan = selectEvictions([
    { key: 'a', roles: ['evictable'], memoryUnits: [{ identity: backing, bytes: 512 }] },
    { key: 'b', roles: ['evictable'], memoryUnits: [{ identity: backing, bytes: 256 }] },
  ], { maxBytes: 4096 });
  assert.equal(plan.residentBytes, 512, 'planner dedup by backing identity unchanged');
});

test('(vi) admission limits and policy literals are unchanged', () => {
  assert.equal(GOVERNOR_RESIDENCY_BYTE_CEILING, 384 * 1024 * 1024);
  assert.equal(GOVERNOR_CPU_RESIDENCY_BYTE_CEILING, 512 * 1024 * 1024);

  const governor = createResourceGovernor({ maxCpuBytes: 1024, maxGpuBytes: 1024, maxDecodeBytes: 512 });
  // Existing policy: a single larger package can run alone on an empty pool.
  assert.equal(governor.canReserveDecode(600), true);

  const filled = governor.reserveDecode(512);
  assert.equal(governor.reservedDecodeBytes, 512, 'filled exactly to the decode limit');
  assert.equal(governor.canReserveDecode(1), false, 'legacy admission at a full pool unchanged');
  assert.throws(() => governor.reserveDecode(1), CHARGE_ERROR);
  filled();
  assert.equal(governor.reservedDecodeBytes, 0, 'baseline restored after the limit exercise');
  assert.equal(governor.canReserveDecode(1), true, 'admissible again below the limit');
});
