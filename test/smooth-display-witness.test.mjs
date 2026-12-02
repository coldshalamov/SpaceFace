import assert from 'node:assert/strict';
import test from 'node:test';

import { summarizeDisplayWitness } from '../scripts/lib/smoothDisplayWitness.mjs';

const timeOrigin = 1000;
const filetime = 116444736000000000n + BigInt(timeOrigin) * 10000n;

function capture(patchMiddleFrame) {
  const ids = [1, 2, 3];
  const native = [
    { kind: 'calibration', boundary: 'start', qpc: 0, qpcFrequency: 1000, utcFileTime100ns: String(filetime) },
    { kind: 'calibration', boundary: 'end', qpc: 100, utcFileTime100ns: String(filetime + 1000000n) },
    { kind: 'output', refreshNumerator: 60, refreshDenominator: 1 },
    ...ids.map(frameId => ({ kind: 'frame', frameId, qpc: frameId * 16, foreground: true,
      valid: true, accumulatedFrames: 1 })),
    { kind: 'summary' },
  ];
  const rows = ids.map(frameId => ({
    frameId, t: frameId * 16 - 3, live: true, revealed: true, cover: null, markerCpuMs: 0.1,
    actors: [{ role: 'player', id: 8, generation: 1, x: frameId, z: 0, yaw: 0, speed: 12 }],
  }));
  patchMiddleFrame?.(rows[1]);
  return summarizeDisplayWitness(native, { timeOrigin, rows, inputs: [] }, { start: 0, end: 60 });
}

test('the DXGI witness accepts revealed and uncovered submitted flight frames', () => {
  const report = capture();
  assert.equal(report.ok, true);
  assert.equal(report.displayed, 3);
  assert.equal(report.unqualifiedFrames, 0);
  assert.equal(report.intervals.count, 2);
});

test('pre-reveal, covered and unstamped submissions cannot pass as displayed flight response', () => {
  for (const modify of [
    row => { row.revealed = false; },
    row => { row.cover = 'boot'; },
    row => { row.cover = 'world-hold'; },
    row => { row.cover = 'focus-pause'; },
    row => { delete row.cover; },
  ]) {
    const report = capture(modify);
    assert.equal(report.ok, false, 'a valid marker does not prove the stamped flight was playable');
    assert.equal(report.displayed, 2);
    assert.equal(report.unqualifiedFrames, 1);
    assert.equal(report.intervals.count, 0, 'a covered interval also breaks pose continuity');
  }
});
