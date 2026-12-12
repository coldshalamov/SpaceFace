import test from 'node:test';
import assert from 'node:assert/strict';
import { openingFlight, takeHitchTicket } from './helpers/opening-flight.mjs';

test('paying a job taken early clears the tutor without swallowing the next job', t => {
  const h = openingFlight(t);
  const { state, ob, bus, jobs, tick } = h;
  const active = takeHitchTicket(h);
  assert.equal(ob.active, true);
  assert.equal(ob.deferredMissionId, active.id);
  const receipts = [];
  bus.on('mission:completed', p => receipts.push(p));
  bus.emit('mining:yield', { minerId: state.playerId, commodityId: active.params.cmdtyId,
    qty: active.objectiveTarget, acceptedAmount: active.objectiveTarget });
  assert.ok(receipts.some(p => p.missionId === active.id && p.rewardCr > 0));
  assert.equal(ob.finished, true);
  assert.equal(ob.active, false);
  assert.equal(ob.rescue.active, false);
  assert.equal(ob.finishedAt, undefined);
  assert.equal(ob.deferredMissionId, null);
  assert.equal(ob.beatAction, '');
  assert.ok(!state.nav.waypoint?.onboarding);
  const next = jobs.ensureBoard('station_helios').slots.find(s => s?.params?.starterStep === 2);
  assert.ok(jobs.acceptMission(next.id));
  tick(6);
  assert.ok(state.missions.active.some(m => m.params?.starterStep === 2));
  assert.equal(ob.active, false);
  assert.ok(!state.nav.waypoint?.onboarding);
});
