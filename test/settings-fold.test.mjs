// The Settings list ends between two rows, never through one: foldHeight picks the cut, nextFoldTop the page-down.
//
// Run: node --test test/settings-fold.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import { foldHeight, nextFoldTop, FOLD_BAND } from '../src/ui/orrery/settingsLayouts.js';

const rows = (n, h = 56) => Array.from({ length: n }, (_, i) => (i + 1) * h);

test('every row fits: nothing is cut', () => {
  assert.equal(foldHeight(rows(5), 400), null);
  assert.equal(foldHeight(rows(7), 392), null, 'a last row ending exactly at the foot fits');
});

test('a row straddling the chip band is cut above it', () => {
  // 56px rows in 400px: the 7th ends at 392 (inside the 44px band, 356..400), so the cut is the 6th, 336.
  assert.equal(foldHeight(rows(12), 400), 336);
  // a row ending exactly one band above the foot stays: 56px rows in 380px, the 6th ends at 336 = 380 - 44
  assert.equal(foldHeight(rows(12), 380, FOLD_BAND), 336);
  // one pixel less room and the 6th is inside the band, so the cut is the 5th (280)
  assert.equal(foldHeight(rows(12), 379), 280);
});

test('a row taller than the room keeps the whole room, never a zero height', () => {
  assert.equal(foldHeight([900, 956], 400), 400);
});

test('a band larger than the room keeps the whole room', () => {
  assert.equal(foldHeight(rows(12), 40), 40);
  assert.equal(foldHeight(rows(12), 400, 500), 400);
});

test('no rows, no room: no fold', () => {
  assert.equal(foldHeight([], 400), null);
  assert.equal(foldHeight(rows(3), 0), null);
});

test('page down lands on the first row top at or below the foot less the band', () => {
  const tops = [0, 56, 112, 168, 224, 280, 336, 392, 448];
  // viewport 336 tall at the top: edge = 292, so the next row top is 336
  assert.equal(nextFoldTop(tops, 0, 336), 336);
  // from 336: edge = 628, nothing below
  assert.equal(nextFoldTop(tops, 336, 336), null);
  // always ahead of where the list is now
  assert.equal(nextFoldTop([0, 10], 0, 20), 10);
  assert.equal(nextFoldTop([0], 0, 20), null);
});
