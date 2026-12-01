import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createSystemHotpathProfile, createHotpathCounterAdapter, auditGcWindows, distribution } from '../scripts/lib/systemHotpathProfile.mjs';

test('profile adapter preserves owned state and thrown-call boundaries over 3600 ticks', async () => {
  const profile = createSystemHotpathProfile({ mode: 'cpu', capacity: 3600 });
  const adapter = createHotpathCounterAdapter(profile);
  adapter.register(['fixture', 'empty']);
  adapter.reset();
  const baseline = { value: 0, sign: 1 };
  const candidate = { value: 0, sign: 1 };
  const update = function(dt, ordinal) {
    this.value += this.sign * dt;
    if (ordinal % 11 === 0) this.sign = -this.sign;
    if (ordinal % 97 === 0) throw new Error('fixture exception');
  };
  for (let tick = 0; tick < 3600; tick++) {
    adapter.beginTick({ tick });
    try { update.call(baseline, 1 / 60, tick); } catch {}
    try { adapter.invoke('fixture', update, candidate, [1 / 60, tick]); } catch {}
    adapter.endTick();
    assert.deepEqual(candidate, baseline);
  }
  await profile.flush();
  const result = adapter.snapshot();
  assert.equal(result.totalRecords, null);
  assert.equal(result.recordsMeasured, false);
  assert.equal(result.hotpath.ticksMeasured, 3600);
  assert.equal(result.hotpath.systems.find(row => row.id === 'fixture').invocations, 3600);
  assert.equal(result.hotpath.systems.find(row => row.id === 'empty').invocations, 0);
  assert.equal(result.hotpath.samples.elapsedNs.length, 3600);
  profile.dispose();
});

test('GC overlap audit rejects nested and positive-growth collection windows', () => {
  assert.deepEqual(auditGcWindows([0, 1, 5, 9], [10, 2, 6, 12], [{ startTime: 5.2, duration: 0.5 }]), [0, 2]);
  assert.deepEqual(auditGcWindows([0, 3], [2, 5], [{ startTime: 2.25, duration: 0.25 }]), []);
  assert.deepEqual(auditGcWindows([5], [6], [{ startTime: 0, duration: 10 }, { startTime: 2, duration: 1 }]), [0]);
  assert.deepEqual(distribution([1, 2, 3, 4]), { count: 4, mean: 2.5, median: 2.5,
    q1: 1.75, q3: 3.25, iqr: 1.5, p99: 3.9699999999999998, max: 4 });
});

test('a forced in-bracket GC is rejected even when its signed net heap delta is positive', () => {
  const code = `
    const { createSystemHotpathProfile, createHotpathCounterAdapter } = await import('./scripts/lib/systemHotpathProfile.mjs');
    const profile = createSystemHotpathProfile({ mode: 'allocation', capacity: 2 });
    const counter = createHotpathCounterAdapter(profile);
    counter.register(['fixture']); counter.reset();
    let retained;
    counter.beginTick({ tick: 0 });
    counter.invoke('fixture', () => { global.gc(); retained = Array.from({length: 150000}, (_, i) => ({i, x: i + 1})); }, null, []);
    counter.endTick(); await profile.flush();
    const result = profile.snapshot();
    console.log(JSON.stringify({ valid: result.validAllocationWindow, crossed: result.gcCrossedInvocations,
      delta: result.samples.invocations.rawHeapBytes[0], size: retained.length }));
    profile.dispose();
  `;
  const run = spawnSync(process.execPath, ['--expose-gc', '--single-threaded', '--no-allocation-buffer-parking', '--max-semi-space-size=256', '--no-incremental-marking',
    '--no-concurrent-marking', '--no-concurrent-sweeping', '--input-type=module', '-e', code],
  { cwd: new URL('../', import.meta.url), encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const result = JSON.parse(run.stdout.trim());
  assert.equal(result.valid, false);
  assert.deepEqual(result.crossed, [0]);
  assert.ok(result.delta > 0, `retained positive allocation expected, got ${result.delta}`);
  assert.equal(result.size, 150000);
});
