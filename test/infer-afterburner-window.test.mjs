// An Afterburner burns, goes out and lights again twelve seconds later. Between burns Shift is the hull's ordinary
// boost. It used to be dead, and say "Afterburner cooling".
import test from 'node:test';
import assert from 'node:assert/strict';

import { flightV3 } from '../src/systems/flightV3.js';

function rig(boost, { lockThrust = false } = {}) {
  const said = [];
  const sys = Object.assign(Object.create(flightV3), {
    bus: { emit(name, payload) { if (name === 'toast') said.push(payload.text); } },
    _prevBoost: true,
    _suppressBoostUntilRelease: false,
  });
  const ship = { id: 1, data: { derived: { signature: { lockThrust } } }, boost: {
    energy: 80, max: 100, regenRate: 0, drainRate: 1, dashImpulse: 0, topSpeedPct: 0.4,
    burnDurS: 4, burnCdS: 12, _burnT: 0.01, _burnCdT: 0, _burnActive: true, _boostArmed: true, ...boost } };
  return { said, ship, step: (down = true) => sys._stepPlayerBoost(ship, down, 1 / 60, { playerId: 1 }) };
}

test('the hold goes on as an ordinary boost when the burner goes out, and nothing is said', () => {
  const { said, ship, step } = rig();
  for (let i = 0; i < 3; i += 1) assert.equal(step(), true);
  assert.equal(ship.boost._burnT, 0);
  assert.ok(ship.boost._burnCdT > 11.9);
  assert.equal(ship.boost._burnActive, false);
  assert.deepEqual(said, []);
});

test('a fresh press while it winds back is an ordinary boost, and lights it when it is ready', () => {
  const { said, ship, step } = rig({ _burnT: 0, _burnCdT: 0.05, _burnActive: false });
  step(false);
  assert.equal(step(), true);
  assert.equal(ship.boost._burnActive, false);
  for (let i = 0; i < 3; i += 1) step();
  assert.equal(ship.boost._burnActive, true);
  assert.deepEqual(said, []);
});

test('the Shiv frees the heading when its burn ends and held Shift keeps ordinary boost', () => {
  const { said, step, ship } = rig({ _burnDir: 1.2 }, { lockThrust: true });
  for (let i = 0; i < 3; i += 1) {
    assert.equal(step(), true);
    assert.equal(ship.boost._burnActive, false);
    assert.equal(ship.boost._burnDir, null);
  }
  assert.ok(ship.boost.energy < 80 && ship.boost._burnCdT > 11.9);
  assert.deepEqual(said, []);
});
