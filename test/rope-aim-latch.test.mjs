// rope-aim-latch step 3: one forgiveness table, read by the rope's reach test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { INPUT_WINDOWS } from '../src/data/inputWindows.js';

test('the forgiveness table is frozen and holds the latch windows the rope reads', () => {
  assert.equal(Object.isFrozen(INPUT_WINDOWS), true);
  for (const key of ['rangeMarginFrac', 'switchMargin', 'holdS', 'instantMargin', 'instantMarginDense', 'denseCount']) {
    assert.equal(Number.isFinite(INPUT_WINDOWS[key]) && INPUT_WINDOWS[key] > 0, true, `${key} is a positive number`);
  }
  assert.ok(INPUT_WINDOWS.instantMarginDense >= INPUT_WINDOWS.instantMargin,
    'a crowded aim never needs a narrower decisive lead than an open one');
  assert.ok(INPUT_WINDOWS.holdS >= 0.1 && INPUT_WINDOWS.holdS <= 0.15, 'the pursuit window stays 100 to 150 ms');
  assert.ok(INPUT_WINDOWS.rangeMarginFrac >= 0.1 && INPUT_WINDOWS.rangeMarginFrac <= 0.15, 'the reach margin stays 10 to 15 percent');
});
