import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseBenchRows } from '../scripts/engine/budget-check.mjs';

test('the fight bench reports profile, budget, GC, and god-load gate rows', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'spaceface-bench-rows-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const out = join(dir, 'report.json');
  const run = spawnSync(process.execPath, [
    '--expose-gc', '--max-semi-space-size=256', '--min-semi-space-size=256',
    'scripts/bench-sim-fight.mjs', '--profile', '--budget', '--gc', '--load=god', '--gate=0.001',
    '--steps=60', '--warm=0', '--top=2', `--out=${out}`,
  ], { encoding: 'utf8', timeout: 130_000 });

  assert.ifError(run.error);
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.match(run.stdout, /^god load gate 0\.001 ms: mean tick .+ EXCEEDS$/m);
  const [report] = JSON.parse(readFileSync(out, 'utf8'));
  const budget = parseBenchRows(run.stdout);
  assert.deepEqual(budget, report.budgetRows);
  assert.equal(budget.ticks, 60);
  assert.equal(budget.allocWindows, 1);
  assert.ok(budget.allocBytesPerTick > 0);
  assert.ok(budget.aiThinksPerTick > 0);
  assert.ok(budget.systemsPerTick > 0);

  assert.match(run.stdout, /^per-system \(ms per step, measured span;/m);
  assert.ok(report.systems.length > 2);
  assert.equal(report.worstSteps.length, 10);
  assert.match(run.stdout, /^long steps \(>33 ms\) with a gc pause >=5 ms:/m);
  assert.match(run.stdout, /^god load: bolts mean /m);
  assert.ok(Object.hasOwn(report.godLoad.subRows, 'physics.post.sweepProjectiles'));
});
