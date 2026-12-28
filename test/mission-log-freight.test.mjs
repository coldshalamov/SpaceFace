import assert from 'node:assert/strict';
import test from 'node:test';
import { recommendedActions } from '../src/ui/screens/missionLog.js';

function actions(held, sealed = 0) {
  const commodityId = 'cmdty_ore_iron';
  const active = sealed ? [{ status: 'active', preloadedCargo: true, params: { cmdtyId: commodityId, qty: sealed } }] : [];
  const state = {
    nav: { waypoint: { kind: 'trade', commodityId, stationId: 'station_helios' } },
    player: { cargo: {
      capVolume: 250, usedVolume: held, slotCount: 1,
      slots: held ? [{ commodityId, qty: held }] : [],
      items: { [commodityId]: held, cmdty_munitions: 100 },
    } },
    missions: { active },
  };
  return recommendedActions(state, active, null);
}

test('trade waypoints recommend selling only the unreserved part of a load', () => {
  const [partial] = actions(20, 17);
  assert.match(partial.body, /Sell 3 units.*Iron Ore/);
  assert.match(partial.meta, /20 units aboard/);
  const [sealed] = actions(20, 20);
  assert.match(sealed.body, /reserved/i);
  assert.doesNotMatch(sealed.body, /Sell 20|Load cargo/);
});

test('Mission Log readiness counts free slots even when a stack has room', () => {
  assert.equal(actions(0).find(a => a.label === 'READINESS').meta, '1 slot free');
  assert.equal(actions(19).find(a => a.label === 'HOLD').meta, '0 slots free');
});
