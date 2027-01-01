import test from 'node:test';
import assert from 'node:assert/strict';
import { ACHIEVEMENTS } from '../src/data/achievements.js';
import { medalStamp } from '../src/ui/orrery/medalStamps.js';

test('every revealed achievement and skill mark has its own die', () => {
  const marks = new Set();
  for (const id of [...ACHIEVEMENTS.map(row => row.id), 'feat_clean_tow', 'feat_hopper_swing', 'feat_tug_won']) {
    const svg = medalStamp({ id });
    assert.match(svg, /^<svg .*aria-hidden="true"/);
    assert.notEqual(svg, medalStamp({}), id);
    assert.ok(!marks.has(svg), id);
    marks.add(svg);
  }
});

test('masked achievements never disclose the cut of their stamp', () => {
  for (const row of ACHIEVEMENTS) {
    assert.equal(medalStamp({ ...row, masked: true }), medalStamp({}));
  }
});
