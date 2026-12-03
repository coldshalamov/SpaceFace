// CX-010 gap 2 — Easy widens the two release-help windows; Standard and above keep the shipped
// pair. One table owns both numbers so a later tuning pass cannot split them.

import test from 'node:test';
import assert from 'node:assert/strict';

import { THROW_ASSIST_BY_DIFFICULTY, throwAssistFor } from '../src/systems/masslineThrow.js';

const settings = (difficulty) => ({ settings: { gameplay: { difficulty } } });

test('Easy is the plan pair; Standard, Veteran and Ironman keep the shipped pair', () => {
  assert.deepEqual({ ...THROW_ASSIST_BY_DIFFICULTY.casual }, { snapWindowMs: 140, aimTargetGraceWu: 72 });
  for (const id of ['standard', 'veteran', 'ironman']) {
    assert.deepEqual({ ...THROW_ASSIST_BY_DIFFICULTY[id] }, { snapWindowMs: 90, aimTargetGraceWu: 48 }, id);
  }
});

test('the runtime lookup accepts Easy and Casual, and fails closed to Standard', () => {
  assert.equal(throwAssistFor(settings('casual')).aimTargetGraceWu, 72);
  assert.equal(throwAssistFor(settings('easy')).snapWindowMs, 140);
  assert.equal(throwAssistFor(settings('standard')).aimTargetGraceWu, 48);
  assert.equal(throwAssistFor(settings('veteran')).snapWindowMs, 90);
  assert.equal(throwAssistFor(settings('ironman')).aimTargetGraceWu, 48);
  assert.equal(throwAssistFor(settings(undefined)).snapWindowMs, 90);
  assert.equal(throwAssistFor({}).aimTargetGraceWu, 48);
  assert.equal(throwAssistFor(null).snapWindowMs, 90);
});
