// Docked escort jobs: the pilot is not offered a turn-in until the convoy has actually reached
// the berth. The sim's settle step refuses an escort without `_escorteeArrived`, so the dock
// attention reader must not promise a settle it will refuse — the player docks, sees the escort
// still running, and waits for the convoy to arrive.
import test from 'node:test';
import assert from 'node:assert/strict';

import { readyTurnInsAt, missionDockAttention } from '../src/missions/missionAttention.js';

function dockState(active) {
  return { missions: { active }, player: { cargo: { items: {} } } };
}

test('an escort whose convoy is still en route is not a turn-in at the berth', () => {
  const escort = {
    id: 'escort-1',
    status: 'active',
    type: 'escort',
    destStationId: 'station_helios',
    stationId: 'station_other',
    params: {},
  };
  const state = dockState([escort]);

  assert.deepEqual(readyTurnInsAt(state, 'station_helios'), []);
  const attention = missionDockAttention(state, 'station_helios');
  assert.equal(attention.reason, 'Escort: wait for the convoy to dock');
});

test('an escort becomes a turn-in once the convoy has docked', () => {
  const escort = {
    id: 'escort-1',
    status: 'active',
    type: 'escort',
    destStationId: 'station_helios',
    stationId: 'station_other',
    params: {},
    _escorteeArrived: true,
  };
  const state = dockState([escort]);

  const ready = readyTurnInsAt(state, 'station_helios');
  assert.equal(ready.length, 1);
  assert.equal(ready[0].id, 'escort-1');
});

test('a no-cargo passenger job is still a turn-in without a hold check', () => {
  const passenger = {
    id: 'pax-1',
    status: 'active',
    type: 'passenger_transport',
    destStationId: 'station_helios',
    params: {},
  };
  const state = dockState([passenger]);

  const ready = readyTurnInsAt(state, 'station_helios');
  assert.equal(ready.length, 1);
  assert.equal(ready[0].id, 'pax-1');
});
