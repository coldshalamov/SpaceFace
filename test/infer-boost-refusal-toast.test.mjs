// Shift never refuses. It used to say "Boost recharging" or "Boost empty" and do nothing; now a low tank gives a
// weaker shove and the gauge is the only thing that speaks. A dead drive is a different matter, and still does.
import test from 'node:test';
import assert from 'node:assert/strict';

import { straightOn } from '../src/core/flight/kick.js';
import { flightV3 } from '../src/systems/flightV3.js';

function press(energy, { drive = 1, times = 1 } = {}) {
  const events = [];
  const flight = Object.assign(Object.create(flightV3), {
    bus: { emit(name, payload) { events.push({ name, payload }); } },
    _driveAuthority: { forward: drive },
  });
  const boost = { dashImpulse: 40, energy, max: 60 };
  const ship = { id: 1, rot: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, mass: 20, boost, data: { shipId: 'ship_kestrel' } };
  const state = { playerId: 1, simTime: 1, entities: { get() { return null; } },
    combat: { entities: { 1: { subsystems: { subsystem_drive: { effectiveDisabled: drive < 0.5 } } } } } };
  const fired = [];
  for (let i = 0; i < times; i++) fired.push(!!flight._kick(ship, boost, state, straightOn(state.simTime)));
  return { fired, boost, shoves: events.filter((e) => e.name === 'ship:dash').map((e) => e.payload.impulse),
    said: events.filter((e) => e.name === 'toast').map((e) => e.payload.text) };
}

test('one press straight after another gives another shove, and nothing is said', () => {
  const { fired, shoves, said, boost } = press(60, { times: 3 });
  assert.deepEqual(fired, [true, true, true]);
  assert.deepEqual(shoves.map(Math.round), [40, 40, 40]);
  assert.ok(boost.energy < 1e-6);
  assert.deepEqual(said, []);
});

test('half a kick in the tank is half a shove, and an empty one adds nothing, both without a word', () => {
  const half = press(10);
  assert.ok(Math.abs(half.shoves[0] - 20) < 1e-9 && half.boost.energy < 1e-9);
  assert.deepEqual(half.said, []);
  const empty = press(0);
  assert.deepEqual([empty.shoves, empty.said], [[0], []]);
});

test('a dead drive still says why the shove is so small, and a healthy one does not', () => {
  assert.deepEqual(press(60, { drive: 0.22 }).said, ['Drive out — thrust is down to a crawl']);
  assert.deepEqual(press(60).said, []);
});
