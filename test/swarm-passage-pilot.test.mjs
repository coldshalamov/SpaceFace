import test from 'node:test';
import assert from 'node:assert/strict';
import { blockedShot, passageResult } from './helpers/swarmPassage.mjs';

test('Rush Hour requires a loaded departure, a clean clear and exactly one 80 Scrap stamp', () => {
  const paid = { departures: [{ count: 3 }], contacts: [], hits: [], phase: 'cleanup', alive: true,
    strings: 1, freightStruck: 0, bonuses: [{ line: 'Clean through traffic.', credits: 80 }] };
  assert.equal(passageResult(paid), null);
  for (const [change, expected] of [
    [{ departures: [], strings: 0 }, 'no loaded departure'],
    [{ departures: [{ count: 0 }] }, 'no loaded departure'],
    [{ contacts: [{ tick: 210 }] }, 'hit by freight'],
    [{ hits: [{ tick: 213 }] }, 'pilot hit freight'],
    [{ phase: 'active' }, 'round not cleared'],
    [{ alive: false }, 'round not cleared'],
    [{ strings: 2 }, 'departure count disagrees with ledger'],
    [{ freightStruck: 1 }, 'missing clean passage credit'],
    [{ bonuses: [] }, 'missing or incorrect payment'],
    [{ bonuses: [...paid.bonuses, ...paid.bonuses] }, 'missing or incorrect payment'],
    [{ bonuses: [{ ...paid.bonuses[0], credits: 79 }] }, 'missing or incorrect payment'],
    [{ bonuses: [{ ...paid.bonuses[0], line: 'other' }] }, 'missing or incorrect payment'],
  ]) assert.equal(passageResult({ ...paid, ...change }), expected);
});

test('Rush Hour checks where the car and the shot meet, including inherited velocity', () => {
  const pilot = { pos: { x: 0, z: 0 }, vel: { x: 0, z: 50 } };
  const aim = { x: 400, z: 0 };
  const car = (x, z, vz) => ({ pos: { x, z }, vel: { x: 0, z: vz }, radius: 20 });
  const blocked = (...cars) => blockedShot(pilot, aim, 200, cars);
  assert.equal(blocked(), false);
  assert.equal(blocked(car(200, 150, -100)), true);
  assert.equal(blocked(car(200, 0, -100)), false);
  assert.equal(blocked(car(-100, 0, 0)), false);
  assert.equal(blocked(car(900, 0, 50)), false);
  assert.equal(blocked(car(200, 0, 0), car(450, 0, 50)), true);
});
