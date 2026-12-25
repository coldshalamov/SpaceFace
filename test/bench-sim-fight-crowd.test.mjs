import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

test('swarm12 admits sixty real hostile ships without silently clipping to forty', () => {
  const run = spawnSync(process.execPath, ['scripts/bench-sim-fight.mjs', '--scene=swarm12', '--profile', '--crowd=60', '--steps=120', '--warm=60', '--emit-result'], { encoding: 'utf8', timeout: 180000 });
  assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);
  const row = run.stdout.split('\n').find((line) => line.startsWith('BENCH_RESULT_JSON '));
  assert.ok(row, run.stdout);
  const result = JSON.parse(row.slice('BENCH_RESULT_JSON '.length));
  assert.equal(result.crowd.effective, 60);
  assert.equal(result.run?.phase, 'active');
  assert.ok(result.crowd.meanAiShips >= 57, JSON.stringify(result.crowd));
  // One render-table write per step, as in the live worker. It was two while the bench's commit
  // callback answered nothing, so every picture read as refused and was written again.
  const { steps } = result.publication;
  assert.ok(steps > 0, JSON.stringify(result.publication));
  assert.deepEqual(result.publication, { steps, tableWrites: steps, refused: 0 });
});
