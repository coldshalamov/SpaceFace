import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createOpeningAdmissionCohort,
  openingSliceWithinBudget,
  openingSubjectIdentity,
  shouldAdmitOpeningSubject,
} from '../src/render/openingAdmission.js';

test('frozen opening cohort rejects late identities without growing the watermark', () => {
  const cohort = createOpeningAdmissionCohort({ nowMs: 10 });
  const captured = cohort.capture(['player:kestrel', 'station:helios']);
  assert.equal(captured.frozen, true);
  assert.equal(captured.size, 2);
  assert.equal(cohort.admits('player:kestrel'), true);
  assert.equal(cohort.admits('traffic:late-hauler'), false);
  assert.equal(cohort.extendBlocked('traffic:late-hauler'), false);
  assert.equal(cohort.size, 2);
  assert.deepEqual(cohort.snapshot().identities, ['player:kestrel', 'station:helios']);
});

test('frozen cohort gates late compile subjects through admits()', () => {
  const cohort = createOpeningAdmissionCohort();
  const player = { uuid: 'player-root', userData: { entityId: 1 } };
  const late = { uuid: 'late-root', userData: { entityId: 99 } };
  cohort.capture([openingSubjectIdentity(player)]);
  assert.equal(shouldAdmitOpeningSubject(cohort, player), true);
  assert.equal(shouldAdmitOpeningSubject(cohort, late), false);
  assert.equal(cohort.admits(openingSubjectIdentity(late)), false);
});

test('opening slice budget uses the live helper, not a hardcoded pass', () => {
  assert.equal(openingSliceWithinBudget(7, { targetMs: 8, hardMs: 12 }).targetMet, true);
  assert.equal(openingSliceWithinBudget(10, { targetMs: 8, hardMs: 12 }).targetMet, false);
  assert.equal(openingSliceWithinBudget(10, { targetMs: 8, hardMs: 12 }).hardMet, true);
  assert.equal(openingSliceWithinBudget(13, { targetMs: 8, hardMs: 12 }).ok, false);
});
