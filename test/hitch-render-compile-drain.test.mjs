import test from 'node:test';
import assert from 'node:assert/strict';
import { createBackgroundDrainDispatcher } from '../src/render/compilePresentSlice.js';

test('background drain dispatcher never runs in the arming turn and coalesces while armed', async () => {
  const events = [];
  const dispatch = createBackgroundDrainDispatcher(() => events.push('drain'), { label: 'test-drain' });
  assert.equal(dispatch(), true);
  events.push('arming-turn');
  assert.equal(dispatch(), false, 'the armed drain is already owed');
  assert.deepEqual(events, ['arming-turn'], 'no compile work runs inside the presented callback');
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(events, ['arming-turn', 'drain']);
  assert.equal(dispatch(), true, 'a later frame may arm the next drain');
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(events, ['arming-turn', 'drain', 'drain']);
});
