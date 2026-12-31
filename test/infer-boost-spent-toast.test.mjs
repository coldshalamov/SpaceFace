// A held boost runs until the tank is dry, then stops, and what trickles back does not relight it: the next press
// does. It used to say "Boost spent". The gauge says it now.
import test from 'node:test';
import assert from 'node:assert/strict';

import { flightV3 } from '../src/systems/flightV3.js';

const DT = 1 / 60;
function rig(boost) {
  const said = [];
  const sys = Object.assign(Object.create(flightV3), {
    bus: { emit(name, payload) { if (name === 'toast') said.push(payload.text); } },
    _prevBoost: false,
    _suppressBoostUntilRelease: false,
  });
  const ship = { id: 1, rot: 0, boost: { max: 100, dashImpulse: 0, burnDurS: 0, burnCdS: 0, _boostArmed: true, ...boost } };
  return { said, ship, hold: (steps, down = true) => {
    let on = false;
    for (let i = 0; i < steps; i += 1) on = sys._stepPlayerBoost(ship, down, DT, { playerId: 1 });
    return on;
  } };
}

test('a hold stops at the bottom of the tank, stays stopped while it refills, and says nothing', () => {
  const r = rig({ energy: 40, regenRate: 18, drainRate: 22 });
  assert.equal(r.hold(60), true);
  assert.equal(r.hold(7 * 60), false);
  assert.ok(r.ship.boost.energy > 20, 'the tank came back under the held key');
  assert.deepEqual(r.said, []);
});

test('a hold that arrives with the tank already dry does not flicker', () => {
  const r = rig({ energy: 0.6, regenRate: 18, drainRate: 22 });
  for (let i = 0; i < 60; i += 1) assert.equal(r.hold(1), false);
  assert.deepEqual(r.said, []);
});

test('letting go and pressing again is boost at once, with whatever is in the tank', () => {
  const r = rig({ energy: 0, regenRate: 18, drainRate: 40 });
  r.hold(60);
  r.hold(1, false);
  assert.ok(r.ship.boost.energy < 35, 'under the third of a tank that used to be needed');
  assert.equal(r.hold(1), true);
  assert.deepEqual(r.said, []);
});
