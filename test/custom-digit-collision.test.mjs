// A duplicated custom code (malformed/imported save, or legacy power names
// merged at restore) must fire one action per press in a context that admits
// both owners — without stealing the code in a context that admits only the
// other owner. Settings' swap prevents creating duplicates, and restore's
// normalizeControlBindings keeps them, so binding() is the enforcement point.

import test from 'node:test';
import assert from 'node:assert/strict';

import { actionForCode } from '../src/core/inputCapture.js';
import { binding, flightBindingTable } from '../src/data/inputBindingLabels.js';

function flightState(bindings) {
  return { settings: { controls: { bindings }, gameplay: {} }, mode: 'flight', ui: {} };
}

function swarmState(bindings) {
  return {
    settings: { controls: { bindings }, gameplay: {} },
    mode: 'flight', ui: {},
    run: { kind: 'survival', phase: 'live', ruleset: 'swarm' },
  };
}

function lowHullState(bindings) {
  return {
    settings: { controls: { bindings }, gameplay: {} },
    mode: 'flight', ui: {},
    playerId: 1,
    player: {},
    entities: new Map([[1, { id: 1, hull: 10, hullMax: 100, team: 1 }]]),
  };
}

test('one custom Digit2 saved on Pull and Shove fires Pull only, whichever order the save lists them', () => {
  for (const bindings of [
    { pull: ['Digit2'], shove: ['Digit2', 'KeyJ'] },
    { shove: ['Digit2', 'KeyJ'], pull: ['Digit2'] },
  ]) {
    const state = flightState(bindings);
    assert.deepEqual(binding(state, 'pull'), ['Digit2'], 'the queue owner keeps the code');
    assert.deepEqual(binding(state, 'shove'), ['KeyJ'], 'the rival loses only the duplicated code');
    assert.equal(actionForCode(state, 'Digit2'), 'pull');
    const table = flightBindingTable(state);
    assert.deepEqual(table.pull, ['Digit2']);
    assert.deepEqual(table.shove, ['KeyJ'], 'the sampled table the tick reads agrees');
  }
});

test('legacy power names merged onto the same code collide the same way', () => {
  const state = flightState({ deployWell: ['Digit2'], deployRepulsor: ['Digit2'] });
  assert.deepEqual(binding(state, 'pull'), ['Digit2']);
  assert.deepEqual(binding(state, 'shove'), []);
  assert.equal(actionForCode(state, 'Digit2'), 'pull');
});

test('a code duplicated across disjoint contexts is not stolen where only one owner fires', () => {
  // Cruise is flight-only; the low-hull flee is combat-only-at-low-hull.
  // Flight admits both, so Cruise (first in actionForCode order) wins there;
  // a low-hull combat admits only the flee, so the flee keeps the code.
  const bindings = { cruise: ['Digit6'], travelBurn: ['Digit6'] };
  const flight = flightState(bindings);
  assert.deepEqual(binding(flight, 'cruise'), ['Digit6']);
  assert.deepEqual(binding(flight, 'travelBurn'), []);

  const lowHull = lowHullState(bindings);
  assert.deepEqual(binding(lowHull, 'travelBurn'), ['Digit6'], 'the flee is not stolen by a verb this context refuses');
  assert.deepEqual(binding(lowHull, 'cruise'), []);

  // The sampled table follows the context switch on the same bindings object.
  assert.deepEqual(flightBindingTable(flight).cruise, ['Digit6']);
  assert.deepEqual(flightBindingTable(lowHull).travelBurn, ['Digit6']);
  assert.deepEqual(flightBindingTable(lowHull).cruise, []);
  assert.deepEqual(flightBindingTable(flight).cruise, ['Digit6'], 'and back again');
});

test('Swarm-only and flight-only owners each keep the code in their own door', () => {
  const bindings = { cruise: ['Digit2'], callIn: ['Digit2'] };
  assert.deepEqual(binding(flightState(bindings), 'cruise'), ['Digit2']);
  const swarm = swarmState(bindings);
  assert.deepEqual(binding(swarm, 'callIn'), ['Digit2']);
  const table = flightBindingTable(swarm);
  assert.deepEqual(table.callIn, ['Digit2']);
  assert.deepEqual(table.cruise, [], 'Cruise never fires in Swarm, so it cannot claim the press there');
});

test('factory seats and the stock-seat rule are untouched', () => {
  const fresh = flightState(null);
  assert.deepEqual(binding(fresh, 'pull'), ['Digit1', 'Numpad1', 'Mouse4']);
  assert.deepEqual(binding(fresh, 'shove'), ['Digit2', 'Numpad2', 'Mouse5']);

  const stolen = flightState({ pull: ['Digit2'] });
  assert.deepEqual(binding(stolen, 'shove'), ['Numpad2', 'Mouse5'], 'only the taken stock code moves');

  const station = { ...flightState({ pull: ['Digit2'], shove: ['Digit2'] }), ui: { docked: true } };
  assert.deepEqual(binding(station, 'pull'), ['Digit2'], 'one label owner even where no flight verb fires');
  assert.deepEqual(binding(station, 'shove'), []);
});
