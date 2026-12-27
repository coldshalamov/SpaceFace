import assert from 'node:assert/strict';
import test from 'node:test';
import { createLodState, resolvePresentedLodLevel } from '../src/render/lod.js';

test('a boosted approach recovers a large station in one frame despite recent distant swaps', () => {
  const lod = createLodState();
  const fly = (px, t) => resolvePresentedLodLevel(lod, px, t, false, 'station');
  assert.equal(fly(510, 0), 'lod0');
  fly(72, .1);
  assert.equal(fly(72, 1.7), 'lod1');
  fly(15, 1.8);
  assert.equal(fly(15, 3.4), 'lod2');
  assert.equal(lod.swapTimes.length, 2);
  assert.equal(fly(480, 3.42), 'lod0');
  assert.equal(lod.level, 'lod0');
  assert.equal(lod.lastPx, 480);
  // Retain the new close tier across the next zoom swing.
  fly(12, 3.5);
  assert.equal(fly(12, 5.3), 'lod0');
  assert.equal(fly(12, 13.5), 'lod1');
});

test('ordinary close-band breathing still dwells and coarse camera cuts skip the middle model', () => {
  const lod = createLodState();
  const fly = (px, t) => resolvePresentedLodLevel(lod, px, t, false, 'asteroid');
  lod.adopt('lod1', 72);
  assert.equal(fly(159, 0), 'lod1');
  assert.equal(fly(104, .12), 'lod1');
  assert.equal(fly(180, .25), 'lod1');
  assert.equal(fly(240, .33), 'lod0');
  lod.adopt('lod2', 15);
  assert.equal(fly(550, .36), 'lod0');
});
