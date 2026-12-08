import test from 'node:test';
import assert from 'node:assert/strict';
import { createTimeEffects, requestHitStop, releaseExpiredHitStop, HIT_STOP_TIME_SOURCE } from '../src/core/timeEffects.js';

const MS = 1000 / 60;

test('three requests in one tick give the longest, not the sum', () => {
  const state = {};
  const fx = createTimeEffects(state);
  assert.equal(requestHitStop(state, 3, 'a', 1000), true);
  assert.equal(requestHitStop(state, 5, 'b', 1000), true);
  assert.equal(requestHitStop(state, 2, 'c', 1000), false);
  assert.equal(state.timeScale, 0);
  releaseExpiredHitStop(state, 1000 + 5 * MS - 0.5);
  assert.equal(state.timeScale, 0, 'still stopped just before the longest ends');
  releaseExpiredHitStop(state, 1000 + 5 * MS + 0.5);
  assert.equal(state.timeScale, 1, 'released at the longest, not at 3+5+2');
  assert.equal(fx.describeRequests()[HIT_STOP_TIME_SOURCE], undefined);
});

test('a stop never stacks with a live pause and bad input is ignored', () => {
  const state = {};
  const fx = createTimeEffects(state);
  fx.set('ui:pausing-screen', { scale: 0 });
  assert.equal(requestHitStop(state, 0, 'x', 0), false);
  requestHitStop(state, 2, 'x', 0);
  releaseExpiredHitStop(state, 100);
  assert.equal(state.timeScale, 0, 'the pause still holds after the stop ends');
});
