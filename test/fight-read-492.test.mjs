import test from 'node:test';
import assert from 'node:assert/strict';

import { resolveMasslineWhipGlow } from '../src/render/masslinePresentation.js';

test('row 492: strain glow is the published read — no second law', () => {
  assert.equal(resolveMasslineWhipGlow({ strainGlow: 0.8 }), 0.8);
  assert.equal(resolveMasslineWhipGlow({}), 0);
  assert.equal(resolveMasslineWhipGlow(null), 0);
});
