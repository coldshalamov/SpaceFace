import test from 'node:test';
import assert from 'node:assert/strict';
import { checkpointFlight } from './helpers/checkpoint-flight.mjs';
import { createCampaign47aState } from '../src/story/campaign47a/campaignSchema.js';
import { createDockIntent } from '../src/core/dockIntent.js';
import { removeCargo } from '../src/systems/cargo.js';

for (const [speed, method, pay] of [[8, 'sealed_delivery', 600], [11, 'partial_settle', 450]]) {
  test('Tethys pays for the live alloy load at ' + speed + ' m/s', t => {
    const { sim, state, jobs } = checkpointFlight(t);
    state.run.kind = 'adventure';
    state.story = { beatIndex: 1, flags: {}, campaign47a: createCampaign47aState() };
    const offer = jobs.ensureBoard('station_helios').slots.find(m => m?.storyTag === 'campaign47a:b1:alloy_run');
    // ee437fd663 ("Fly Kessler's load... [FND:CONTENT-BRIEFS-IN-VERBS]") deliberately
    // rewrote the briefs in verbs: the numeric "8 m/s" is now "walking pace". The
    // sealed/partial payment behaviour below still docks at the real thresholds.
    assert.match(offer.brief, /walking pace/);
    assert.ok(jobs.acceptMission(offer.id));
    const ticket = state.missions.active.find(m => m.storyTag === offer.storyTag);
    const { cmdtyId, qty } = ticket.params;
    const pilot = state.entities.get(state.playerId);
    const dock = (stationId, sectorId) => {
      state.world.currentSectorId = sectorId;
      state.tick++;
      sim.bus.emit('dock:docked', createDockIntent(state, { stationId }, pilot));
    };
    const payments = [], lines = [], crates = [];
    sim.bus.on('mission:completed', p => payments.push(p));
    sim.bus.on('comms:popup', p => { if (p.id === 'alloy_seal_' + ticket.id) lines.push(p); });
    sim.bus.on('cargo:delivered', p => crates.push(p));
    if (speed === 8) {
      assert.equal(removeCargo(state, cmdtyId, 1), 1);
      pilot.vel.x = 11;
      dock(ticket.destStationId, ticket.destSectorId);
      assert.equal(ticket.status, 'active');
      assert.equal(state.player.cargo.items[cmdtyId], qty - 1);
      assert.equal(lines.length, 0);
      dock(ticket.stationId, 'sector_helios_prime');
    }
    assert.equal(state.player.cargo.items[cmdtyId], qty);
    pilot.vel.x = speed;
    dock(ticket.destStationId, ticket.destSectorId);
    assert.equal(ticket.status, 'completed');
    assert.equal(ticket.params.completionMethod, method);
    assert.equal(state.player.cargo.items[cmdtyId] || 0, 0);
    assert.deepEqual(crates.map(p => p.qty), [qty]);
    assert.deepEqual(payments.map(p => p.rewardCr), [pay]);
    assert.equal(lines[0].sender, 'KESSLER');
    assert.match(lines[0].text, new RegExp(pay + ' cr'));
    assert.ok(state.story.campaign47a.stepProgress['1'].completed.includes('alloy_run'));
  });
}
