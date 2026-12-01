// UI-DECLUTTER-1: an off-screen target pinned to the bottom edge stays above the command deck.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { clampSelectedTargetMarkerY } from '../src/ui/flightViewProjection.js';

test('a bottom target marker lifts clear of the command deck key row', () => {
  const tall = clampSelectedTargetMarkerY({ x: 1000, y: 1080 - 66, edge: 'bottom' }, 1080);
  assert.ok(tall.y <= 1080 - 150, `tall frame marker at ${tall.y} clears the key row`);
  assert.ok(tall.y >= 240, 'still on the glass');

  const short = clampSelectedTargetMarkerY({ x: 600, y: 720 - 66, edge: 'bottom' }, 720);
  assert.ok(short.y <= 720 - 110, `short frame marker at ${short.y} clears the key row`);

  // Other edges keep the shared placement exactly.
  const left = { x: 30, y: 400, edge: 'left' };
  assert.equal(clampSelectedTargetMarkerY(left, 1080), left);
  assert.equal(left.y, 400);
});
