import assert from 'node:assert/strict';
import test from 'node:test';
import { WEAR_BY_CLASS, wearClassFor } from '../src/data/palettes.js';

test('WEAR_BY_CLASS: all eleven body classes, one number each', () => {
  assert.deepEqual(Object.keys(WEAR_BY_CLASS).sort(), [
    'boss', 'civil_station', 'civil_trader', 'foundry_prop', 'friendly_military', 'hostile_fodder',
    'hostile_heavy', 'outlaw_station', 'player', 'wreck', 'yard_station',
  ]);
});

test('wear is hardship: wreck > boss > outlaw > heavy > yard > fodder > prop > player > friendly military > civil', () => {
  const order = ['wreck', 'boss', 'outlaw_station', 'hostile_heavy', 'yard_station', 'hostile_fodder',
    'foundry_prop', 'player', 'friendly_military', 'civil_trader'];
  for (let i = 1; i < order.length; i++) {
    assert.ok(WEAR_BY_CLASS[order[i - 1]] > WEAR_BY_CLASS[order[i]], `${order[i - 1]} wears more than ${order[i]}`);
  }
  assert.equal(WEAR_BY_CLASS.civil_trader, 0);
  assert.equal(WEAR_BY_CLASS.civil_station, 0);
});

test('wearClassFor sorts bodies into their class, unmapped falls back by team', () => {
  assert.equal(wearClassFor({ type: 'wreck' }), 'wreck');
  assert.equal(wearClassFor({ type: 'ship', isPlayer: true, team: 0 }), 'player');
  assert.equal(wearClassFor({ type: 'ship', team: 1 }, { weight: 'heavy' }), 'hostile_heavy');
  assert.equal(wearClassFor({ type: 'ship', team: 1 }, { weight: 'light' }), 'hostile_fodder');
  assert.equal(wearClassFor({ type: 'ship', team: 1, data: { swarmCharacter: { tier: 'boss' } } }), 'boss');
  assert.equal(wearClassFor({ type: 'station' }, { personality: 'pirate' }), 'outlaw_station');
  assert.equal(wearClassFor({ type: 'station' }, { personality: 'blue_collar' }), 'yard_station');
  assert.equal(wearClassFor({ type: 'station' }, { personality: 'lawful' }), 'civil_station');
  assert.equal(wearClassFor({ type: 'place', data: { placeId: 'place_foundry_crate' } }), 'foundry_prop');
  assert.equal(wearClassFor({ type: 'ship', team: 0 }, { personality: 'lawful' }), 'friendly_military');
  assert.equal(wearClassFor({ type: 'ship', team: 2 }), 'civil_trader');
  assert.equal(wearClassFor({}), 'civil_trader');
});
