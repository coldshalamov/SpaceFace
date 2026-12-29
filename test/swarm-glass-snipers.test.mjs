import assert from 'node:assert/strict';
import test from 'node:test';

import { watchSpecialist } from './helpers/swarmGlass.mjs';

// Round seven also flies the harmless Gold Wasp through the room: the Lancers' business is with the pilot.
test('round 7, a pilot who sits still: the Lancers wind up and fire from inside the picture', { timeout: 300_000 }, async (t) => {
  const seen = await watchSpecialist(t, 7, 'lancer_sniper', 40);
  assert.ok(seen.lit.length >= 32 && seen.shots.length >= 16, `they wind up and fire (${seen.lit.length} runs, ${seen.shots.length} shots)`);
});
