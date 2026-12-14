// WONKY-3 item 12 — after part of a sealed manifest is dumped, the Market's tracked line
// used to tell the pilot to load more units, which a sealed reservation cannot do. The line
// now says what is still possible: undock and deliver what remains at the recorded rate.
// Loose freight keeps the load-more option because the berth sells that good.
import test from 'node:test';
import assert from 'node:assert/strict';

import { trackedCargoGuidance } from '../src/ui/station/screens/market.js';

const ORE = 'cmdty_ore_iron';
const NAME = 'Iron Ore';

function stateFor(mission, aboard) {
  return {
    simTime: 0,
    player: { credits: 0, cargo: { items: { [ORE]: aboard }, capVolume: 80, usedVolume: 0, usedMass: 0 } },
    missions: { active: [mission] },
    ui: { dockedStationId: 'station_helios', trackedMissionId: mission.id },
  };
}

test('a dumped sealed manifest says to deliver what remains, not to load more', () => {
  const m = {
    id: 'm1', type: 'cargo_delivery', status: 'active',
    stationId: 'station_helios', destStationId: 'station_ceres',
    reward_cr: 700, objectiveProgress: 0, preloadedCargo: true,
    params: { cmdtyId: ORE, qty: 7, sealedRemaining: 7, sealAccounted: true },
  };
  const guidance = trackedCargoGuidance(stateFor(m, 3), ORE, NAME);
  assert.equal(guidance.state, 'partial');
  assert.match(guidance.text, /undock and deliver what remains aboard/i);
  assert.doesNotMatch(guidance.text, /load \d+ units? more/i);
  assert.match(guidance.text, /300 cr/);
});

test('a short loose manifest still offers the load-more route', () => {
  const m = {
    id: 'm2', type: 'cargo_delivery', status: 'active',
    stationId: 'station_helios', destStationId: 'station_ceres',
    reward_cr: 1000, objectiveProgress: 0,
    params: { cmdtyId: ORE, qty: 10 },
  };
  const guidance = trackedCargoGuidance(stateFor(m, 4), ORE, NAME);
  assert.equal(guidance.state, 'partial');
  assert.match(guidance.text, /Load 6 units more to settle in full/);
});
