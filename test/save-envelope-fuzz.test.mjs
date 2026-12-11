import test from 'node:test';
import assert from 'node:assert/strict';
import { runFuzz, CORE_VALIDATE_REASONS } from '../scripts/fb-fuzz-save-envelope.mjs';

test('500 seeded envelope mutations are accepted or rejected safely', { timeout: 240000 }, async () => {
  const report = await runFuzz({ cases: 500, seed: 4242 });
  assert.equal(report.exceptions, 0);
  assert.equal(report.violationCount, 0, JSON.stringify(report.violations));
  assert.ok(report.accepted > 0);
  for (const reason of CORE_VALIDATE_REASONS) assert.ok(report.histogram[reason], `missing ${reason}`);
});
