import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { CERES_WRECK_CATHEDRAL_COURSE_POS } from '../src/data/worldSiteManifests.js';
import { scanReveal } from '../src/systems/scanReveal.js';
import { scanner } from '../src/systems/scanner.js';
import { minimapPingCourses } from '../src/ui/chart/chartMinimap.js';
import { chartPingCourseTargets } from '../src/ui/chart/chartScreen.js';

function boot(sectorId = 'sector_ceres_belt') {
  const sim = createSimulation({ seed: 4701, systems: [scanner, scanReveal] });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.input.actions = state.input.actions || {};
  state.world.currentSectorId = sectorId;
  state.world.activeSector = { id: sectorId, pois: [] };
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 10, hull: 100, hullMax: 100, data: {},
  });
  state.playerId = player.id;
  const events = { results: [], courses: [], investigated: [] };
  bus.on('signal:scanResults', (batch) => events.results.push(batch));
  bus.on('ui:setCourse', (course) => events.courses.push(course));
  bus.on('signal:investigated', (receipt) => events.investigated.push(receipt));
  return { sim, state, bus, player, events };
}

function pulse(t) {
  t.state.input.actions.scanPulse = true;
  t.sim.runTicks(2);
}

function trackLesson(t, signalId) {
  const row = t.events.results.at(-1).signals.find(signal => signal.id === signalId);
  assert.equal(row.discovery.lesson, true);
  t.bus.emit('signal:track', { signalId, source: 'keyboard' });
  assert.equal(t.state.signalInvestigation.trackedId, signalId);
  assert.deepEqual(t.events.courses[0].pos, row.discovery.actionPos);
  assert.equal(t.events.courses[0].reason, row.discovery.sentence);
}

test('a tracked wreck with a buyer lesson survives another pulse and finishes once at the wreck', () => {
  const t = boot();
  const wreck = t.sim.spawn({
    type: 'wreck', team: 2, pos: { x: 400, z: 0 }, radius: 10, mass: 0, collides: false,
    data: { wreckClass: 'hauler', salvagePool: { cmdty_ore_iron: 4 } },
  });
  pulse(t);
  const signalId = `signal:entity:${wreck.id}`;
  assert.equal(wreck.data.scanRevealed.discovery.lesson, true);
  trackLesson(t, signalId);

  t.sim.runTicks(Math.ceil(8.1 / SIM_DT));
  pulse(t);
  assert.equal(t.events.investigated.length, 0);
  t.player.pos.x = wreck.pos.x - 100;
  t.sim.runTicks(2);
  assert.deepEqual(t.events.investigated.map(receipt => receipt.signalId), [signalId]);
  assert.equal(t.state.signalInvestigation.trackedId, null);
});

test('a tracked archive lesson remains repeatable on arrival at its course', () => {
  const t = boot();
  const { x, z } = CERES_WRECK_CATHEDRAL_COURSE_POS;
  t.player.pos = { x: x + 400, z };
  pulse(t);
  const signalId = 'signal:discovery:SF-179';
  trackLesson(t, signalId);

  t.player.pos = { ...t.events.courses[0].pos };
  t.sim.runTicks(Math.ceil(8.1 / SIM_DT));
  pulse(t);
  assert.equal(t.events.investigated.length, 0);
  assert.equal(t.state.signalInvestigation.completed[signalId], undefined);
  assert.ok(t.events.results[1].signals.some(row => row.id === signalId && row.trackable !== false));
});

test('the next pulse drops an identified anomaly from both maps but keeps a triangulated contact', () => {
  const sectorId = 'sector_test_signals';
  const t = boot(sectorId);
  const { state } = t;
  const pois = {};
  state.world.discovery[sectorId] = { pois };
  for (const [poiId, x] of [['poi_close', 400], ['poi_far', 900]]) {
    const anomaly = t.sim.spawn({
      type: 'fx', team: 2, pos: { x, z: 0 }, radius: 10, mass: 0, collides: false,
      data: { poi: true, poiId, poiType: 'anomaly', requiresTriangulation: true, anomalyTriangulated: true },
    });
    state.world.activeSector.pois.push({
      id: anomaly.id, poiId, type: 'anomaly', pos: { ...anomaly.pos },
      requiresTriangulation: true, anomalyTriangulated: true,
    });
    pois[poiId] = { discovered: true, triangulated: true, identified: false, type: 'anomaly' };
  }

  pulse(t);
  assert.deepEqual(state.world.scanPings[sectorId].map(ping => ping.id), ['poi_close', 'poi_far']);

  // world.js proximity identification at distSq <= sr * sr * 0.25:
  //   rec.identified = true;
  //   rec.identifiedAt = Number(state.simTime) || 0;
  pois.poi_close.identified = true;
  pois.poi_close.identifiedAt = state.simTime;
  t.sim.runTicks(Math.ceil(8.1 / SIM_DT));
  pulse(t);

  assert.deepEqual(state.world.scanPings[sectorId].map(ping => ping.id), ['poi_far']);
  assert.deepEqual(chartPingCourseTargets(state, sectorId).map(row => row.targetEntityId), ['poi_far']);
  assert.deepEqual(minimapPingCourses(state).map(row => row.targetEntityId), ['poi_far']);
});
