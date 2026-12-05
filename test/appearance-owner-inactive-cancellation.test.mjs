// An admission whose owner went away is a cancellation, whichever layer noticed it. The Swarm
// first-picture barrier used to recognise only the exact-touch code, so when its own deadline
// lapsed mid-admit on a slow machine the receipt check's code (SF_APPEARANCE_OWNER_INACTIVE)
// failed the whole launch: "Incomplete appearance admission: owner-inactive while admitting
// asteroid:312". The predicate must accept every owner-inactive code and nothing else.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  assertCompleteAppearanceAdmission,
  isOwnerInactiveCancellation,
} from '../src/render/appearanceAdmissionReceipt.js';

function thrownBy(receipt) {
  try { assertCompleteAppearanceAdmission(receipt); } catch (error) { return error; }
  assert.fail('the receipt should not pass');
}

test('the receipt check\'s own owner-inactive error is a cancellation', () => {
  const error = thrownBy({ skipped: true, reason: 'owner-inactive' });
  assert.equal(error.name, 'AbortError');
  assert.equal(isOwnerInactiveCancellation(error), true);
  const nested = thrownBy({ pipelines: [{ ok: true }], gpuResidency: { skipped: true, reason: 'owner-inactive' } });
  assert.equal(isOwnerInactiveCancellation(nested), true, 'a nested owner-inactive skip is the same cancellation');
});

test('the touch and texture-upload owner-inactive codes are cancellations too', () => {
  for (const code of ['SF_EXACT_TARGET_OWNER_INACTIVE', 'GPU_RESIDENCY_OWNER_INACTIVE']) {
    const error = new Error('owner became inactive');
    error.name = 'AbortError';
    error.code = code;
    assert.equal(isOwnerInactiveCancellation(error), true, code);
  }
});

test('real admission failures are never mistaken for a cancellation', () => {
  assert.equal(isOwnerInactiveCancellation(thrownBy({
    skipped: true, incomplete: true, readinessTimedOut: true, reason: 'pending-exact-program',
  })), false, 'a readiness timeout still fails the launch');
  assert.equal(isOwnerInactiveCancellation(thrownBy({ skipped: true, contextLost: true, reason: 'context-lost' })), false);
  assert.equal(isOwnerInactiveCancellation(thrownBy({ partial: true, reason: 'upload failed' })), false);
  assert.equal(isOwnerInactiveCancellation(new Error('boom')), false);
  assert.equal(isOwnerInactiveCancellation(null), false);
  assert.equal(isOwnerInactiveCancellation('SF_APPEARANCE_OWNER_INACTIVE'), false);
});
