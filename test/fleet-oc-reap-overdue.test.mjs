import test from 'node:test';
import assert from 'node:assert/strict';
import { sessionStartMs, isOverdue } from '../scripts/fleet/oc-reap.mjs';

const ID = 'ses_fleet_W2_DEAD_DELETES_1_2026_12_08T06_04_38';
const START = Date.UTC(2026, 11, 8, 6, 4, 38);

test('start time is parsed as UTC from the id', () => {
  assert.equal(sessionStartMs(ID), START);
  assert.equal(sessionStartMs('ses_fleet_X_2026_01_02T03_04_05'), Date.UTC(2026, 0, 2, 3, 4, 5));
});

test('an old session is overdue', () => {
  assert.equal(isOverdue(ID, 100, START + 101 * 60_000), true);
});

test('a fresh session is kept', () => {
  assert.equal(isOverdue(ID, 100, START + 99 * 60_000), false);
  assert.equal(isOverdue(ID, 100, START - 5 * 60_000), false);
});

test('a malformed id is never overdue', () => {
  const far = START + 1000 * 60 * 60_000;
  for (const bad of ['ses_fleet_W2', 'ses_fleet_W2_2026_12_08', 'ses_other_W2_2026_12_08T06_04_38', 'ses_fleet_W2_2026_12_08T06_04_38x', '', null, undefined]) {
    assert.equal(sessionStartMs(bad), null, String(bad));
    assert.equal(isOverdue(bad, 100, far), false, String(bad));
  }
});
