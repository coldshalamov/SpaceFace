import assert from 'node:assert/strict';
import test from 'node:test';

import { mustRescheduleAfterFrame } from '../src/core/frameLiveness.js';

test('a thrown frame always reschedules unless the presentation is destroyed', () => {
  assert.equal(mustRescheduleAfterFrame({ destroyed: false }), true);
  assert.equal(mustRescheduleAfterFrame({ destroyed: true }), false);
});
