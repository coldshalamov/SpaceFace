import assert from 'node:assert/strict';
import test from 'node:test';
import { MessageChannel } from 'node:worker_threads';
import { cargoOffer, cargoProfile, missionCourse } from '../scripts/check-mission-cargo-loading-runtime.mjs';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';
import { applyLaneInputWrites } from '../src/core/simLaneCommands.js';
import scenarioContract from '../src/data/scenarios/47a.scenario.json' with { type: 'json' };
import { flightDestinationSurface, resolveFlightObjectiveCommand } from '../src/ui/hud.js';
import { trackedCargoGuidance } from '../src/ui/station/screens/market.js';

test('the seeded cargo route can be bought, pursued and settled by the actual mission owner', async t => {
  const { port1, port2 } = new MessageChannel();
  t.after(() => { port1.close(); port2.close(); });
  const h = await bootSimHost({
    seed: 47, scenarioContract,
    initExtra: { playerProfile: { port: port1, rows: { settings: JSON.stringify(cargoProfile) } } },
  });
  t.after(() => h.dispose());
  await h.enterFlight({ steps: 1 });
  const { state, bus } = h;
  const { id, stationId, destStationId, params: { cmdtyId: commodityId } } = cargoOffer;
  const dock = (id, docked = true) => {
    applyLaneInputWrites(state, [
      { path: 'ui.docked', value: docked }, { path: 'ui.dockedStationId', value: docked ? id : null },
    ]);
    bus.emit(docked ? 'dock:docked' : 'dock:undocked', { stationId: id });
  };
  assert.equal(state.onboarding.finished, true);
  dock(stationId);
  const reply = await h.send(0, { kind: 'rpc', id: 'offer', op: 'missionsCall',
    args: { method: 'postBoardOffer', offer: cargoOffer } });
  assert.deepEqual(reply.rpcAcks[0].result.result, { ok: true, offerId: id });
  bus.emit('ui:acceptMission', { missionId: id });
  const mission = state.missions.active.find(m => m.sourceOfferId === id);
  assert.equal(state.ui.trackedMissionId, mission.id);
  const guidance = () => trackedCargoGuidance(state, commodityId, 'Provisions').state;
  assert.equal(guidance(), 'missing');
  const before = state.player.credits;
  bus.emit('ui:buy', { commodityId, qty: 1 });
  assert.ok(state.player.credits < before);
  assert.equal(guidance(), 'aboard');
  assert.equal(mission.objectiveProgress, 0);

  dock(stationId, false);
  const wp = state.nav.waypoint;
  assert.equal(wp.stationId, destStationId);
  bus.emit('ui:setCourse', missionCourse(wp));
  await h.step(8);
  assert.equal(state.nav.waypoint.missionId, mission.id);
  assert.equal(state.nav.autopilot.active, true);
  const tracker = flightDestinationSurface(state, resolveFlightObjectiveCommand(state));
  assert.match(tracker.line, /Sell .*Coalition HQ.*\d+\s*k?m\b.*ETA\s*\d/is);
  dock(destStationId);
  bus.emit('ui:sell', { commodityId, qty: 1 });
  assert.equal(mission.status, 'completed');
});
