// The board's "Fly to the sample" key on the whole running simulation: a pilot docks before roping
// anything, presses it once, and the ship clears the berth, reaches the sample and lets the Rope take it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';
import { createDockIntent } from '../src/core/dockIntent.js';
import { laneInputWrite } from '../src/core/simLaneCommands.js';
import { berthAnchorFor, berthOfferStation } from '../src/ui/berthOffer.js';
import { commitDockedUiState } from '../src/ui/dockStateCommit.js';
import { commitStationUndock } from '../src/ui/station/stationHubModel.js';
import { heldOpeningJob } from '../src/ui/station/stationMissionModel.js';

const HELIOS = 'station_helios';

test('dock first, press Fly to the sample, arrive at the sample', async (t) => {
  const host = await bootSimHost({ seed: 73311 });
  t.after(() => host.dispose());
  await host.enterFlight();
  const { state, bus } = host;
  const pilot = () => state.entities.get(state.playerId);
  const until = async (seconds, done) => {
    for (let i = 0; i < seconds * 6 && !done(); i++) await host.step(10);
    return done();
  };
  let berth = false;
  bus.on('dock:range', (p) => { berth = p.inRange === true && p.stationId === HELIOS; });
  await host.step(30);
  const station = berthOfferStation(state).station;
  const fix = berthAnchorFor(station, pilot());
  bus.emit('ui:setCourse', { pos: { x: fix.x, z: fix.z }, targetEntityId: station.id, label: 'Helios Station',
    waypointKind: 'local', autopilot: true, berthAutopilot: true, berthStationId: HELIOS });
  assert.ok(await until(90, () => berth), 'the berth run reaches the dock gate');
  const receipt = createDockIntent(state, { stationId: HELIOS }, pilot());
  bus.emit('dock:docked', receipt);
  commitDockedUiState(state, receipt, bus);

  const job = heldOpeningJob(state);
  bus.emit('ui:trackMission', { missionId: job.id, flyOnUndock: true });
  commitStationUndock(bus, { intent: 'explicit', source: 'job-board', held: true });
  laneInputWrite(state, 'ui.docked', false);
  laneInputWrite(state, 'ui.dockedStationId', null);
  const sample = state.entityList.find((e) => e.alive && e.data?.contract47aSample);
  const range = () => Math.hypot(sample.pos.x - pilot().pos.x, sample.pos.z - pilot().pos.z);
  assert.equal(state.nav.autopilot.active, true);
  assert.match(state.nav.waypoint.label, /47-A sample/, 'the mark stays the job, not a private course');
  assert.ok(await until(90, () => state.nav.autopilot.active !== true), `still flying, ${Math.round(range())} m out`);
  assert.equal(state.nav.autopilot.status, 'arrived');
  assert.ok(range() < 130, `${Math.round(range())} m from the sample`);
  assert.match(state.nav.waypoint.label, /47-A sample/);
});
