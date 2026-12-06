import assert from 'node:assert/strict';
import test from 'node:test';

import { mainMenuScreen } from '../src/ui/screens/mainMenu.js';

// The title attract is the title's default live picture (2026-11-29 direction), not a reward for
// sitting still: the marker is '1' (the authored still plus the 36 s plate drift),
// reduced motion never arms it, and teardown clears it.
function makeFixture({ reducedMotion = false } = {}) {
  const rootEl = { dataset: {} };
  return {
    rootEl,
    state: { settings: { video: { motionReduce: reducedMotion } } },
    attract: () => rootEl.dataset.attract,
  };
}

test('title attract arms the live picture, clears on teardown, and never leaves a stale marker', () => {
  const fixture = makeFixture();
  mainMenuScreen._startIdleAttract({ state: fixture.state, rootEl: fixture.rootEl });
  assert.equal(fixture.attract(), '1', 'CX-131: the title holds its authored still and arms the 36 s plate drift (data-attract=1) as soon as the menu shows');
  mainMenuScreen._stopIdleAttract();
  assert.equal(fixture.attract(), undefined, 'screen teardown clears the drift it armed');
  mainMenuScreen._stopIdleAttract();
  assert.equal(fixture.attract(), undefined, 'a second teardown stays clear');
});

test('title attract remains still when reduced motion is active', () => {
  const fixture = makeFixture({ reducedMotion: true });
  mainMenuScreen._startIdleAttract({ state: fixture.state, rootEl: fixture.rootEl });
  assert.equal(fixture.attract(), undefined, 'reduced-motion title route must never start the drift');
  fixture.state.settings.video.motionReduce = false;
  mainMenuScreen._startIdleAttract({ state: fixture.state, rootEl: fixture.rootEl });
  assert.equal(fixture.attract(), '1', 'turning reduced motion off lets the title arm its plate drift');
  mainMenuScreen._stopIdleAttract();
});
