import test from 'node:test';
import assert from 'node:assert/strict';
import { TACTICAL_MAP_PALETTE, contrastRatio } from '../src/ui/map/tacticalMapGrammar.js';

test('primary navigation roles retain high contrast on the native chart ground', () => {
  for (const role of ['ink','player','objective','hostile','station','gate']) {
    assert.ok(contrastRatio(TACTICAL_MAP_PALETTE[role], TACTICAL_MAP_PALETTE.ground) >= 4.5, role);
  }
});
