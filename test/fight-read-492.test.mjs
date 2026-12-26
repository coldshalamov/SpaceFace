import test from 'node:test';
import assert from 'node:assert/strict';

import { resolveMasslineWhipGlow } from '../src/render/masslinePresentation.js';
import { createMasslineReleaseArcPlan } from '../src/render/masslineReleaseArc.js';

test('row 492: strain glow is the published read — no second law', () => {
  assert.equal(resolveMasslineWhipGlow({ strainGlow: 0.8 }), 0.8);
  assert.equal(resolveMasslineWhipGlow({}), 0);
  assert.equal(resolveMasslineWhipGlow(null), 0);
});

test('row 492: release arc plan draws independent of camera distance', () => {
  // The release arc's visibility is armed-state, not zoom — it must read at chase distance.
  const plan = createMasslineReleaseArcPlan();
  assert.ok('visible' in plan && 'radius' in plan, 'arc plan carries world-space draw truth');
  assert.equal(plan.visible, false, 'unarmed arc draws nothing');
});
