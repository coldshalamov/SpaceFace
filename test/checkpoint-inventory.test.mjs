import assert from 'node:assert/strict';
import test from 'node:test';
import { addCargo, sellableCargoQuantity, releasableContractUnits } from '../src/systems/cargo.js';
import { mining } from '../src/systems/mining.js';
import { campaignFlight } from './helpers/campaignStore.mjs';

const good = 'cmdty_microchips';
const pods = s => s.entityList.filter(e => e.alive && e.data?.jettisonedCargo);
async function shipments(t) {
  // f736857731 (SAVE-S2) routes slot writes through the campaign file store.
  const h = await campaignFlight(t, [mining]);
  const { state, jobs, cargo } = h;
  const board = state.missions.boards.station_helios = { slots: [] };
  for (const destination of ['station_ceres', 'station_drift']) {
    board.slots.push({ id: destination, stationId: 'station_helios', type: 'cargo_delivery',
      destStationId: destination, destSectorId: 'sector_ceres_belt', title: 'Chips for ' + destination,
      preloadedCargo: true, reward_cr: 200, collateral_cr: 0, params: { cmdtyId: good, qty: 2 } });
    assert.ok(jobs.acceptMission(destination));
  }
  jobs.trackMission(state.missions.active[1].id);
  assert.equal(cargo.jettison(good, 2, { confirmSealed: true }), 2);
  assert.equal(pods(state).length, 1);
  return h;
}

test('a conflicting owner cannot claim the pilot’s seal', async t => {
  const { save, state } = await shipments(t);
  pods(state)[0].data.ownerId += 50;
  assert.ok(await save.save('quick'));
  assert.ok(await save.load('quick'));
  assert.notEqual(state.nav.waypoint?.targetEntityId, pods(state)[0].id);
  assert.equal(sellableCargoQuantity(state, good), 0);
});

for (const legacy of [false, true]) {
  test('two chip jobs, one overboard, reload and physically recover only its seal' + (legacy ? ' (legacy pod)' : ''), async t => {
    const { save, sim, state, jobs } = await shipments(t);
    if (legacy) delete pods(state)[0].data.contractSeals;
    assert.ok(await save.save('quick'));
    assert.ok(await save.load('quick'));
    assert.equal(pods(state).length, 1);
    const [kept, lost] = state.missions.active;
    const pod = pods(state)[0];
    assert.deepEqual(pod.data.contractSeals, [{ missionId: lost.id, qty: 2 }]);
    assert.equal(state.nav.waypoint.targetEntityId, pod.id);
    assert.equal(state.player.cargo.items[good], 2);
    assert.equal(releasableContractUnits(state, kept), 2);
    assert.equal(releasableContractUnits(state, lost), 0);
    assert.equal(sellableCargoQuantity(state, good), 0);
    assert.equal(addCargo(state, good, 2), 2);
    assert.equal(sellableCargoQuantity(state, good), 2);
    jobs._onDockedObjectives(lost.destStationId);
    assert.equal(state.missions.active.length, 2, 'replacement chips cannot stand in');
    jobs._onDockedObjectives(kept.destStationId);
    assert.equal(state.missions.active.length, 1);
    assert.equal(state.player.cargo.items[good], 2);
    sim.registry.get('mining')._collectPayload(pod, state.entities.get(state.playerId));
    assert.equal(pods(state).length, 0);
    assert.equal(releasableContractUnits(state, lost), 2);
    assert.equal(state.nav.waypoint.stationId, lost.destStationId);
    jobs._onDockedObjectives(lost.destStationId);
    assert.equal(state.missions.active.length, 0);
    assert.equal(state.player.cargo.items[good], 2);
    assert.ok(await save.save('quick'));
    assert.ok(await save.load('quick'));
    assert.equal(pods(state).length, 0);
    assert.equal(sellableCargoQuantity(state, good), 2);
  });
}
