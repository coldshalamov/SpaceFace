import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createAdventureFirstHour } from '../src/testing/bots/adventureRoute.js';
import { createBotWorldSnapshot } from '../src/testing/bots/pilotBot.js';

test('Adventure bot takes over a stalled gate course and requires the authored haul fight and job payout', () => {
  const helios = 'sector_helios_prime';
  const ceres = 'sector_ceres_belt';
  const player = { id: 1, type: 'ship', alive: true, hull: 20, pos: { x: 0, z: 0 } };
  const station = { id: 2, type: 'station', alive: true, pos: { x: 400, z: 0 }, homeSectorId: helios, data: { stationId: 'station_helios' } };
  const beacon = { id: 3, type: 'beacon', alive: true, pos: { x: 30, z: 0 } };
  const gate = { id: 4, type: 'station', alive: true, pos: { x: 1300, z: 0 }, homeSectorId: helios,
    data: { isGate: true, gateTo: ceres, dockRadius: 70, name: 'Gate → Ceres Belt' } };
  const refinery = { id: 5, type: 'station', alive: true, pos: { x: 1800, z: 0 }, homeSectorId: ceres,
    data: { stationId: 'station_ceres' } };
  const job = { id: 'volatiles', type: 'haul', stationId: 'station_helios', source: 'warmCargoContract',
    destSectorId: ceres, destStationId: 'station_ceres' };
  const entities = [player, station, beacon, gate, refinery];
  const state = {
    simTime: 1, mode: 'flight', playerId: 1, entities: new Map(entities.map(body => [body.id, body])),
    entityList: entities, player: {}, ui: {}, onboarding: { active: true },
    nav: { waypoint: { pos: station.pos, targetEntityId: station.id } },
    missions: { boards: { station_helios: { slots: [job] } }, active: [] },
    world: { currentSectorId: helios, sectors: {
      [helios]: { id: helios, neighbors: [ceres] }, [ceres]: { id: ceres, neighbors: [helios] },
    } },
  };
  const bus = createBus();
  const route = createAdventureFirstHour({ state, bus });
  const acceptedJobId = 'active-volatiles';
  const courses = [];
  const jumps = [];
  bus.on('ui:setCourse', (course) => courses.push(course));
  bus.on('world:requestJump', (jump) => { jumps.push(jump); bus.emit('jump:chargeStart'); });
  bus.on('ui:acceptMission', ({ missionId }) => bus.emit('mission:accepted', { missionId: acceptedJobId, sourceOfferId: missionId }));
  const controls = () => route.controls(createBotWorldSnapshot(state));

  controls();
  assert.equal(courses[0].targetEntityId, station.id);
  assert.equal(courses[0].autopilot, true);
  assert.equal(state.ui.docked, undefined);
  assert.deepEqual(route.milestones, { initialUndock: 1, beacon: 1 });

  state.simTime = 2;
  bus.emit('dock:range', { stationId: 'station_helios', shipId: player.id, inRange: true });
  controls();
  assert.equal(state.ui.docked, true);
  assert.equal(route.milestones.heliosDock, 2);
  assert.equal(route.milestones.jobAccepted, undefined);

  state.simTime = 3;
  controls();
  assert.equal(route.milestones.jobAccepted, 3);
  assert.equal(state.ui.docked, true);
  state.simTime = 4;
  controls();
  assert.equal(route.milestones.jobUndock, 4);
  assert.equal(state.ui.docked, false);

  state.simTime = 5;
  controls();
  assert.equal(courses.at(-1).targetEntityId, gate.id);
  assert.equal(courses.at(-1).autopilot, true);
  assert.deepEqual(jumps, []);

  // The public avoidance cue and closing distance keep the bot on autopilot until progress stalls.
  state.nav.autopilot = { active: true, targetEntityId: gate.id, status: 'avoiding' };
  state.simTime = 6;
  player.pos = { x: 630, z: 0 };
  player.vel = { x: -190, z: 0 };
  assert.equal(controls().keys.size, 0);
  state.simTime = 12;
  assert.equal(controls().keys.size, 0);
  state.simTime = 13;
  const takeover = controls();
  assert.deepEqual([...takeover.keys], ['KeyX']);
  assert.match(takeover.log, /taking the helm.*Ceres Belt/);
  player.vel = { x: 0, z: 0 };
  state.simTime = 13.1;
  assert.deepEqual([...controls().keys], ['KeyW']);
  assert.equal(courses.filter(course => course.targetEntityId === gate.id).length, 1);

  state.simTime = 15;
  state.nav.autopilot.active = false;
  player.pos = { ...gate.pos };
  assert.deepEqual([...controls().keys], ['KeyX'], 'hold at the gate until this lane fight is cleared');
  assert.deepEqual(jumps, [], 'the bot must fight through the ambush before jumping');
  const laneId = 'lane_helios_ceres';
  const encounterId = 'lane_ambush_lane_helios_ceres_1';
  const shape = 'first_haul_ambush';
  bus.emit('mission:completed', { missionId: acceptedJobId, rewardCr: 44 });
  bus.emit('lane:ambushArmed', { laneId, encounterId, shapeId: shape });
  bus.emit('encounter:resolved', { shape, encounterId, outcome: 'cleared' });
  assert.equal(route.milestones.payout, undefined);
  assert.equal(route.milestones.ambushCleared, undefined, 'renderer warm-up grants no encounter credit');

  state.simTime = 16;
  bus.emit('encounter:telegraph', { kind: shape, encounterId });
  bus.emit('lane:disrupted', { laneId, encounterId });
  bus.emit('encounter:resolved', { shape, encounterId: 'unrelated', outcome: 'cleared' });
  bus.emit('encounter:resolved', { shape: 'ambush_snare', encounterId, outcome: 'cleared' });
  assert.equal(route.milestones.ambushCleared, undefined);
  bus.emit('encounter:resolved', { shape, kind: 'ambush', encounterId, outcome: 'cleared' });
  bus.emit('mission:completed', { missionId: job.id, rewardCr: 11 });
  assert.equal(route.milestones.ambushCleared, 16);
  assert.equal(route.milestones.payout, undefined);
  controls();
  assert.deepEqual(jumps, [{ targetSectorId: ceres, via: 'gate' }]);

  state.simTime = 17;
  state.world.currentSectorId = ceres;
  controls();
  assert.equal(courses.at(-1).targetEntityId, refinery.id);
  assert.equal(courses.at(-1).berthStationId, 'station_ceres');

  state.simTime = 18;
  bus.emit('dock:range', { stationId: 'station_ceres', shipId: player.id, inRange: true });
  controls();
  assert.equal(state.ui.dockedStationId, 'station_ceres');
  bus.emit('mission:completed', { missionId: acceptedJobId, rewardCr: 44 });
  assert.equal(route.milestones.payout, 18);
  route.dispose();
});
