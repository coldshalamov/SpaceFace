// Older runtime-witness reports still carry packed snapshot byte counts.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  collectRuntimeWitnessSample,
  formatRuntimeWitnessReport,
} from '../src/core/runtimeWitness.js';

test('the witness sample carries fence bytes and the report prints p50/p95', () => {
  const state = {
    simTime: 12,
    tick: 720,
    mode: 'flight',
    entities: new Map(),
    render: { snapshotFence: { sequence: 41, packed: 212, bytes: 15264 } },
  };
  const sample = collectRuntimeWitnessSample(state, {}, 1_000);
  assert.equal(sample.fenceBytesPacked, 15264);

  const report = formatRuntimeWitnessReport({
    verdict: { kind: 'presenting', headline: '', next: '' },
    samples: [
      { fenceBytesPacked: 12000 },
      { fenceBytesPacked: 15264 },
      { fenceBytesPacked: 15264 },
      { fenceBytesPacked: 30000 },
    ],
  });
  assert.match(report, /packed snapshot bytes\/frame: p50 15264 \/ p95 30000 \/ last 30000/);
});

test('a window with no packs reads n/a rather than zero', () => {
  const report = formatRuntimeWitnessReport({
    verdict: { kind: 'loading-stuck', headline: '', next: '' },
    samples: [{ fenceBytesPacked: 0 }, { fenceBytesPacked: 0 }],
  });
  assert.match(report, /packed snapshot bytes\/frame: n\/a/);
});
