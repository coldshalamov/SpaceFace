// W-1 2026-12-06: a squad wing keeps making attack passes. squadFrame used to set a one-way
// passComplete latch after its first strike and then return early in REFORM forever, so engaged
// wings of two or more froze after pass one. This pins the cycle: after a strike, extend and
// reform, the same wing re-enters ingress.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runM6, MOTION_LAB_SEED } from '../src/testing/motionScenarios.js';

test('W-1: after strike, extend and reform, the wing starts another pass (no first-pass freeze)', async () => {
  const r = await runM6({ seed: MOTION_LAB_SEED, ticks: 1200 });
  const names = ((r.trace && r.trace.phases) || []).map((p) => p.phase || p.name);
  const strikeAt = names.indexOf('strike');
  assert.ok(strikeAt >= 0, `the wing strikes at least once: ${names.join(' ')}`);
  const reformAfter = names.indexOf('reform', strikeAt);
  assert.ok(reformAfter > strikeAt, `it reforms after the strike: ${names.join(' ')}`);
  assert.ok(names.indexOf('ingress', reformAfter) > reformAfter,
    `and re-enters ingress after that reform instead of holding forever: ${names.join(' ')}`);
});
