// Strict owner comparison against PackBrain before H5 (b0c6513).
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runHotpathPair } from './helpers/hotpathReference.mjs';

const reference = [{ path: 'src/ai/pack/packBrain.js',
  fixture: 'test/fixtures/pro-hotpath/packBrain-before.js.gz',
  sha256: '9480efc36f8d12186a7efe198893393de418eeb252de5cf6975ac4f357e278c4' }];

test('tactical AI preserves 3600 ticks of pack state, ordered effects and rounded hazard slots', () => {
  const work = mkdtempSync(join(tmpdir(), 'sf-hotpath-ai-work-'));
  try {
    runHotpathPair({ child: 'test/helpers/hotpathTacticalAI.mjs', rows: reference,
      ticks: 3600, label: 'tactical AI hazard selection',
      env: { SF_HOTPATH_WORK_DIRECTORY: work } });
    const before = JSON.parse(readFileSync(join(work, 'reference.json'), 'utf8'));
    const after = JSON.parse(readFileSync(join(work, 'candidate.json'), 'utf8'));
    assert.ok(after.matrixSqrtCalls < before.matrixSqrtCalls,
      'rounded retained gaps should be computed less often in the dense matrix');
    assert.ok(after.packSqrtCalls < before.packSqrtCalls,
      'the production pack step must use the cheaper selection');
    assert.deepEqual(after.matrixCallsByTick.map(row => row.queryCount),
      before.matrixCallsByTick.map(row => row.queryCount), 'query cadence cannot change');
    assert.deepEqual(after.witnesses, before.witnesses);
    assert.equal(Object.keys(before.witnesses).length, 8);
    for (const count of Object.values(before.witnesses)) assert.ok(count > 0);
    process.stdout.write(JSON.stringify({ workBefore: before.matrixSqrtCalls + before.packSqrtCalls,
      workAfter: after.matrixSqrtCalls + after.packSqrtCalls }) + '\n');
  } finally { rmSync(work, { recursive: true, force: true }); }
});
