import test from 'node:test';
import assert from 'node:assert/strict';
import { flightDestinationSurface, swarmOwnsObjective } from '../src/ui/hud.js';

// Swarm never shows Adventure's objective tracker or act line, however the page got there
// (cold Swarm start, or Swarm after an Adventure run on the same page).
const command = { owner: 'navigation', waypoint: { kind: 'nav', reason: 'Dock at Helios Station', label: 'Dock at Helios Station', pos: { x: 100, z: 0 } } };

for (const run of [
  { kind: 'survival', ruleset: 'swarm', phase: 'active' },
  { kind: 'survival', ruleset: 'swarm', phase: 'ended' },
  { kind: 'survival', ruleset: 'swarm', phase: 'prep' },
]) {
  test(`Swarm run (${run.phase}) hides the Adventure objective and the act line`, () => {
    const state = { run, story: { beatIndex: 0 }, simTime: 1, player: { pos: { x: 0, z: 0 } } };
    assert.equal(swarmOwnsObjective(state), true);
    const dest = flightDestinationSurface(state, command);
    assert.equal(dest.show, false);
    assert.equal(dest.line, '');
    assert.equal(dest.actLine, '');
  });
}

test('an inactive or absent run leaves the Adventure tracker to Adventure', () => {
  assert.equal(swarmOwnsObjective({ run: { kind: 'survival', ruleset: 'swarm', phase: 'inactive' } }), false);
  assert.equal(swarmOwnsObjective({}), false);
});
