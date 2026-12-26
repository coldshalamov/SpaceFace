import test from 'node:test';
import assert from 'node:assert/strict';
import { localEconEvent } from '../src/ui/station/barContacts.js';

const events = (list) => ({ simTime: 0, economy: { econEvents: list } });

test('RC-30: a Ceres-only event is no tag at Helios', () => {
  const state = events([{ stationId: 'station_ceres', commodityId: 'iron', type: 'glut', tStart: 0, tEnd: 1000 }]);
  assert.equal(localEconEvent(state, 'station_helios'), null);
});

test('RC-30: a Helios event is Helios gossip', () => {
  const ev = { stationId: 'station_helios', commodityId: 'iron', type: 'shortage', tStart: 0, tEnd: 1000 };
  const got = localEconEvent(events([ev, { stationId: 'station_ceres', commodityId: 'copper', type: 'glut', tStart: 0, tEnd: 1000 }]), 'station_helios');
  assert.equal(got.stationId, 'station_helios');
  assert.equal(got.commodityId, 'iron');
  assert.equal(got.type, 'shortage');
});
