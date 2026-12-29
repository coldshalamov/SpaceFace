import assert from 'node:assert/strict';
import test from 'node:test';

import { watchSpecialist } from './helpers/swarmGlass.mjs';

// The Anchors come behind the rest of their round, some twenty seconds in.
test('round 14, a pilot who sits still: the Anchors stop, raise their fields and fire, and only a shove breaks one', { timeout: 300_000 }, async (t) => {
  const seen = await watchSpecialist(t, 14, 'field_anchor_controller', 50);
  assert.ok(seen.lit.length >= 12 && seen.shots.length >= 100, `they wind up and fire (${seen.lit.length} runs, ${seen.shots.length} shots)`);
  assert.ok(seen.held >= 12, `the field comes up again and again (${seen.held})`);
  assert.ok(seen.broken <= seen.held * 0.25, `${seen.broken} broke with nobody shoving, ${seen.held} held`);
});
