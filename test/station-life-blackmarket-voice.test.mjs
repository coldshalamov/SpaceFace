// A black-market station announces in its own voice. The table was keyed 'black_market' while every
// station row says type 'blackmarket', so those stations spoke the trade hub's line.
import assert from 'node:assert/strict';
import test from 'node:test';
import { SECTORS } from '../src/data/sectors.js';
import { stationLifeProfile } from '../src/data/stationLife.js';

test('every station kind in the sector table has its own announcement, black markets included', () => {
  const stations = SECTORS.flatMap(s => s.stations || []);
  const market = stations.find(st => st.type === 'blackmarket');
  assert.ok(market, 'the sector table holds a black market');
  const state = { simTime: 0, factions: {} };
  assert.equal(stationLifeProfile(state, market.id).prefix, 'Backstairs');
  const hub = stations.find(st => st.type === 'trade_hub');
  const hubPrefix = stationLifeProfile(state, hub.id).prefix;
  const borrowed = [...new Set(stations.filter(st => st.type !== 'trade_hub'
    && stationLifeProfile(state, st.id).prefix === hubPrefix).map(st => st.type))];
  assert.deepEqual(borrowed, [], 'a station kind with no row of its own speaks as a trade hub');
});
