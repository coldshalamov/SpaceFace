// test/playtest-gates.test.mjs
// Tests for weekly playtest recording and auditing (PQ-167 Leaf .02).

import test from 'node:test';
import assert from 'node:assert/strict';

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createDemoSession } from '../scripts/export-session-report.mjs';
import { auditWeeklyPlaytests, recordNewPlaytest } from '../scripts/run-weekly-playtest.mjs';

test('Demo receipts cannot count as owner playtests', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-demo-playtests-'));
  try {
    fs.writeFileSync(path.join(dir, 'demo-session.json'), JSON.stringify(createDemoSession()));
    assert.equal(auditWeeklyPlaytests(dir).ok, false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Recording refuses invented sessions and findings', () => {
  assert.throws(() => recordNewPlaytest({ week: '1' }), /no demo session/);
});

test('Observed inputs round-trip; missing capture and nonconsecutive weeks fail', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-playtests-'));
  try {
    const capture = path.join(dir, 'capture.mp4');
    fs.writeFileSync(capture, 'test fixture capture, not production evidence');
    const findings = [1, 2, 3].map(n => ({ observation: 'Fixture observation ' + n, packet: 'PQ-137' }));
    for (let w = 1; w <= 4; w++) {
      const startedAt = Date.UTC(2026, 7, w * 7, 12);
      const input = path.join(dir, 'input.json');
      fs.writeFileSync(input, JSON.stringify({ sessionId: 'fixture_' + w, startedAt, endedAt: startedAt + 2700000, durationMs: 2700000, verbs: { shove: 200 }, funnel: { firstFlightAt: 0 } }));
      const args = { file: input, capture, findings, commit: 'a'.repeat(40), observedByOwner: true, week: w, out: dir };
      const result = recordNewPlaytest(args);
      assert.throws(() => recordNewPlaytest(args), /already exists/);
      const loaded = JSON.parse(fs.readFileSync(result.sessionJsonPath));
      assert.equal(loaded.funnel.firstFlightAt, 0);
      const report = fs.readFileSync(result.mdPath, 'utf8');
      assert.ok(!report.includes('baselineCheck: green'));
      assert.ok(report.includes('Not Reached'), 'Missing funnel milestones remain missing');
    }
    assert.equal(auditWeeklyPlaytests(dir).ok, true);
    const p = path.join(dir, '2026-08-28-week-4-session.json');
    const original = fs.readFileSync(p, 'utf8');
    const fourth = JSON.parse(original);
    fourth.startedAt -= 86400000 * 4; fourth.endedAt -= 86400000 * 4;
    fs.writeFileSync(p, JSON.stringify(fourth));
    assert.equal(auditWeeklyPlaytests(dir).ok, false, 'Four files are not four consecutive weeks');
    fs.writeFileSync(p, original);
    fs.unlinkSync(capture);
    assert.equal(auditWeeklyPlaytests(dir).ok, false, 'Missing capture cannot admit evidence');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
