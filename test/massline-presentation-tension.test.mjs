import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveMasslineFray,
  writeMasslineFrayStrandLine,
  MASSLINE_FRAY_LOAD,
} from '../src/render/masslinePresentation.js';
import { createMasslineCenterline, writeMasslineCenterline } from '../src/render/masslineCableSurface.js';

test('the rope only frays at 0.8 load or while parting', () => {
  assert.equal(resolveMasslineFray(0, false).count, 0);
  assert.equal(resolveMasslineFray(0.79, false).count, 0);
  assert.equal(resolveMasslineFray(MASSLINE_FRAY_LOAD, false).count, 3);
  assert.equal(resolveMasslineFray(0.3, true).count, 3);
  assert.equal(resolveMasslineFray(0.3, true).amount, 1);
});

test('the peel grows with load and is capped by the strand lay law', () => {
  const a = resolveMasslineFray(0.8, false).offset;
  const b = resolveMasslineFray(0.9, false).offset;
  const c = resolveMasslineFray(1, false).offset;
  assert.ok(a < b && b < c);
  assert.ok(Math.abs(c - 0.92) < 1e-9);
});

test('strand offsets are deterministic, pinned at the hitches, and three strands differ', () => {
  const src = createMasslineCenterline(16);
  writeMasslineCenterline(src, { segments: 16, ax: 0, az: 0, dx: 40, dz: 0, px: 0, pz: 1 });
  const lines = [0, 1, 2].map((k) => writeMasslineFrayStrandLine(createMasslineCenterline(16), src, k, 3, 1, 3, 0.5));
  const again = writeMasslineFrayStrandLine(createMasslineCenterline(16), src, 1, 3, 1, 3, 0.5);
  assert.deepEqual(Array.from(again.z), Array.from(lines[1].z));
  for (const line of lines) {
    assert.ok(Math.abs(line.z[0]) < 1e-6 && Math.abs(line.z[16]) < 1e-5);
  }
  assert.notEqual(lines[0].z[5], lines[1].z[5]);
  assert.notEqual(lines[1].z[5], lines[2].z[5]);
});
