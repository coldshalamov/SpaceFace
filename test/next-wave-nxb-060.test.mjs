import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

import { classifyRequiredPackageAdmission } from '../src/render/pipelineReadiness.js';

const settle = (value, existing = null) => classifyRequiredPackageAdmission({
  capturedGeneration: 8, currentGeneration: 8, existing, settled: { ok: true, value },
});

test('a rejected package stays rejected when a later result fulfills', () => {
  const failed = classifyRequiredPackageAdmission({
    capturedGeneration: 8, currentGeneration: 8,
    settled: { ok: false, error: new Error('ship_kestrel content-hash mismatch') },
  });
  assert.equal(failed.status, 'rejected');
  assert.equal(failed.ready, false);
  assert.equal(failed.packageId, 'ship_kestrel');
  assert.match(failed.reason, /content-hash mismatch/);

  const later = settle({ skipped: false, packageId: 'ship_kestrel' }, { ...failed, generation: 8 });
  assert.equal(later.status, 'rejected');
  assert.equal(later.ready, false);
  assert.equal(later.publish, false);
});

test('an accepted package is ready, and a stand-in or missing package is not', () => {
  const accepted = settle({ skipped: false, packageId: 'ship_kestrel' });
  assert.equal(accepted.status, 'accepted');
  assert.equal(accepted.ready, true);
  assert.equal(accepted.packageId, 'ship_kestrel');

  const procedural = settle({ skipped: false, authoredAssetState: 'procedural-settled' });
  assert.equal(procedural.status, 'rejected');
  assert.equal(procedural.ready, false);

  const missing = settle(null);
  assert.equal(missing.status, 'rejected');
  assert.equal(missing.ready, false);
  assert.match(missing.reason, /missing/);

  const incomplete = settle({ skipped: true, reason: 'opening-plan-incomplete' });
  assert.equal(incomplete.status, 'pending');
  assert.equal(incomplete.ready, false);
});

test('the opening budgets are gone and a failed package does not clear another body', () => {
  const readiness = readFileSync(new URL('../src/render/pipelineReadiness.js', import.meta.url), 'utf8');
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const loader = readFileSync(new URL('../src/render/renderPackageLoader.js', import.meta.url), 'utf8');
  assert.doesNotMatch(readiness, /Math\.max\(timeoutMs, 360000\)/);
  assert.doesNotMatch(readiness, /openingGateBudgetMs/);
  // The opening picture wait carries no budget argument: it ends when the picture is ready, and a
  // load that cannot finish is the stall watch's business.
  assert.match(main, /waitForOpeningFirstPictureWithSingleOwnerRetry\(state, \{/);
  assert.doesNotMatch(main, /openingGateBudgetMs|INITIAL_AUTHORED_VISUAL_TIMEOUT_MS/);
  assert.doesNotMatch(main, /void cook\.catch/);
  assert.match(main, /admissionRunGeneration = token\.generation/);
  assert.match(loader, /if \(cache\.get\(contentHash\) === entry\) cache\.delete\(contentHash\)/);
  assert.doesNotMatch(loader, /cache\.clear\(/);
});
