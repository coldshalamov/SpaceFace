import test from 'node:test';
import assert from 'node:assert/strict';

import {
  stationArrivalDestination,
  stationBerthStage,
} from '../src/presentation/stationBerthStage.js';
import { stationScreen } from '../src/ui/station/stationScreen.js';

const WORK_DOORS = ['contracts', 'market', 'shipworks', 'bar', 'industry', 'factions', 'ledger'];

test('Helios Concourse opens the berth stage, and work doors keep the station plate', () => {
  assert.deepEqual(stationBerthStage('station_helios'), { scene: 'berth' });
  assert.deepEqual(stationBerthStage('station_helios', 'concourse'), { scene: 'berth' });
  for (const door of WORK_DOORS) {
    assert.equal(stationBerthStage('station_helios', door), null, `Helios ${door} uses the station plate`);
  }
});

test('other stations keep the same Concourse berth window and work-door plate contract', () => {
  for (const stationId of ['station_ceres', 'station_forge', 'station_depot3']) {
    assert.deepEqual(stationBerthStage(stationId), { scene: 'berth' });
    assert.deepEqual(stationBerthStage(stationId, 'concourse'), { scene: 'berth' });
    for (const door of WORK_DOORS) {
      assert.equal(stationBerthStage(stationId, door), null, `${stationId} ${door} uses the station plate`);
    }
  }
});

test('stationScreen requests the berth stage when docked at Helios or any other station', () => {
  assert.deepEqual(
    stationScreen.stage({ state: { ui: { dockedStationId: 'station_helios' } } }),
    { scene: 'berth' },
  );
  assert.deepEqual(
    stationScreen.stage({ state: { ui: { dockedStationId: 'station_ceres' } } }),
    { scene: 'berth' },
  );
});

test('Helios arrival pairs with the berth stage: first-dock Jobs skips it, Concourse opens it', () => {
  const firstDockState = {
    onboarding: { active: true, finished: false, beatDoneAt: {} },
    story: { beatIndex: 0 },
    missions: { active: [{ status: 'active', storyTag: 'campaign47a:sample' }] },
  };
  const firstDest = stationArrivalDestination(firstDockState, 'station_helios');
  assert.equal(firstDest, 'contracts');
  assert.equal(stationBerthStage('station_helios', firstDest), null);

  const concourseState = {
    onboarding: { active: false, finished: true, beatDoneAt: { dock: 12, choice: 30 } },
    story: { beatIndex: 2 },
    missions: { active: [{ status: 'active' }] },
  };
  const concourseDest = stationArrivalDestination(concourseState, 'station_helios');
  assert.equal(concourseDest, 'concourse');
  assert.deepEqual(stationBerthStage('station_helios', concourseDest), { scene: 'berth' });
});
