import test from 'node:test';
import assert from 'node:assert/strict';
import { hazardArcAccessPolicy } from '../src/render/vfx/hazardArcVfx.js';

test('reduce-flashing dims the arcs but keeps them moving; reduce-motion is the reverse', () => {
  assert.deepEqual(hazardArcAccessPolicy({ reducedFlash: true }), { motionReduced: false, flashReduced: true });
  assert.deepEqual(hazardArcAccessPolicy({ reducedMotion: true }), { motionReduced: true, flashReduced: false });
  assert.deepEqual(hazardArcAccessPolicy({}), { motionReduced: false, flashReduced: false });
  assert.deepEqual(hazardArcAccessPolicy(null), { motionReduced: false, flashReduced: false });
});
