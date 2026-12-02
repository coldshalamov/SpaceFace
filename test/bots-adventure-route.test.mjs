import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { input } from '../src/systems/input.js';
import { createAdventureFirstHour } from '../src/testing/bots/adventureRoute.js';
import { BotInputBridge } from '../src/testing/bots/harness.js';
import { createBotWorldSnapshot } from '../src/testing/bots/pilotBot.js';

function createScenario(t) {
  const helios = 'sector_helios_prime';
  const ceres = 'sector_ceres_belt';
  const player = { id: 1, type: 'ship', alive: true, hull: 20, team: 1, pos: { x: 0, z: 0 } };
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
    ...createGameState(73311),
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
  const inputHost = Object.create(input);
  inputHost.init({ state, bus, helpers: {} });
  const bridge = new BotInputBridge({ getSystem: () => inputHost });
  t.after(() => { bridge.releaseAll(); inputHost.destroy(); route.dispose(); });
  const sampleControls = (intent) => {
    bridge.apply(intent);
    state.tick += 1;
    inputHost.update(1 / 60, state);
  };
  const acceptedJobId = 'active-volatiles';
  const courses = [];
  const jumps = [];
  bus.on('ui:setCourse', (course) => courses.push(course));
  bus.on('world:requestJump', (jump) => { jumps.push(jump); bus.emit('jump:chargeStart'); });
  bus.on('ui:acceptMission', ({ missionId }) => bus.emit('mission:accepted', { missionId: acceptedJobId, sourceOfferId: missionId }));
  const controls = () => route.controls(createBotWorldSnapshot(state));
  return { bus, route, controls, sampleControls, state, player, station, gate, refinery, job, ceres, acceptedJobId, courses, jumps };
}

test('Adventure bot takes over a stalled gate course and requires the authored haul fight and job payout', (t) => {
  const { bus, route, controls, sampleControls, state, player, station, gate, refinery,
    job, ceres, acceptedJobId, courses, jumps } = createScenario(t);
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
  state.nav.waypoint = { pos: gate.pos, targetEntityId: gate.id, label: gate.data.name };
  state.simTime = 6;
  player.pos = { x: 630, z: 0 };
  player.vel = { x: -190, z: 0 };
  assert.equal(controls().keys.size, 0);
  state.simTime = 12;
  assert.equal(controls().keys.size, 0);
  assert.equal(route.lastManualGateApproach, null, 'autopilot has not produced a manual observation');
  state.simTime = 13;
  const takeover = controls();
  assert.deepEqual([...takeover.keys], ['KeyX']);
  assert.match(takeover.log, /taking the helm.*Ceres Belt/);
  assert.deepEqual(JSON.parse(JSON.stringify(route.lastManualGateApproach)), {
    simTime: 13,
    pos: { x: 630, z: 0 },
    vel: { x: -190, z: 0 },
    heading: 0,
    gateEntityId: gate.id,
    gatePosition: { x: 1300, z: 0 },
    distance: 670,
    inRange: false,
    course: { x: 1300, z: 0, targetEntityId: gate.id, label: gate.data.name },
    turnErrorRad: 0,
    closingSpeed: -190,
    lateralSpeed: 0,
    requestedKeys: ['KeyX'],
  });
  player.vel = { x: 0, z: 0 };
  player.rot = -Math.PI / 2;
  state.simTime = 13.1;
  sampleControls(controls());
  assert.equal(route.lastManualGateApproach.simTime, 13.1, 'the cached gate path still refreshes the observation');
  assert.deepEqual(route.lastManualGateApproach.requestedKeys, ['ArrowRight']);
  assert.equal(state.input.turnIntent, 1, 'face the gate with ordinary keyboard yaw');
  assert.equal(state.input.turnIntentFromAim, false, 'the yaw is a deliberate autopilot override');
  assert.equal(state.input.moveX, 0, 'a stationary ship must yaw without drifting sideways');
  assert.equal(state.input.moveZ, 0, 'turn before thrusting across the old direction of flight');
  player.rot = 0;
  state.simTime = 13.2;
  sampleControls(controls());
  assert.equal(state.input.moveZ, 1);
  assert.equal(state.input.moveX, 0, 'release arrow yaw before holding forward');
  for (const [vel, reason] of [
    [{ x: 0, z: 125 }, 'sideways drift'],
    [{ x: -125, z: 0 }, 'receding below the approach speed cap'],
  ]) {
    state.simTime += 0.1;
    player.vel = vel;
    const correction = controls();
    assert.deepEqual([...correction.keys], ['KeyX'], reason);
    sampleControls(correction);
    assert.equal(state.input.brake, true, 'the public brake checks off-course momentum');
  }
  state.simTime += 0.1;
  player.vel = { x: 125, z: 0 };
  sampleControls(controls());
  assert.equal(state.input.brake, false);
  assert.equal(state.input.moveZ, 1, 'closing along the course keeps ordinary forward thrust');
  player.vel = { x: 0, z: 0 };
  assert.equal(courses.filter(course => course.targetEntityId === gate.id).length, 1);

  state.simTime = 15;
  state.nav.autopilot.active = false;
  player.pos = { ...gate.pos };
  assert.deepEqual([...controls().keys], ['KeyX'], 'hold at the gate until this lane fight is cleared');
  const heldAtGate = route.lastManualGateApproach;
  assert.equal(heldAtGate.distance, 0);
  assert.equal(heldAtGate.inRange, true);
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

  const raider = { id: 6, type: 'ship', team: 3, alive: true, hull: 20,
    pos: { x: player.pos.x + 180, z: player.pos.z }, vel: { x: 0, z: 60 },
    data: { ai: { hostileTeams: [player.team] } } };
  state.entities.set(raider.id, raider);
  assert.equal(controls(), null, 'the opening gives the normal pilot time to use the Massline');
  state.simTime = 25;
  state.player.tether = { active: true, targetId: 7 };
  const release = controls();
  assert.equal(release.verbPress, 'KeyF', 'a real tap releases the line before switching to guns');
  assert.equal(release.fire, false);
  assert.equal(controls().verbPress, undefined, 'waiting for release does not keep tapping');
  state.player.tether.active = false;
  state.runtime = { features: { massline2: { enabled: true, cloak: true } } };
  const concealed = { ...raider, id: 8, pos: { x: player.pos.x + 90, z: player.pos.z },
    data: { ...raider.data, cloak: { active: true, radius: 20 } } };
  state.entities.set(concealed.id, concealed);
  player.rot = Math.PI / 2;
  const gunPass = controls();
  assert.equal(gunPass.targetId, raider.id, 'the nearer cloaked hull is unavailable to the pilot');
  sampleControls(gunPass);
  assert.equal(state.input.fire, true, 'the cursor can fire before Helm Assist aligns the hull');
  assert.equal(state.input.turnIntent, -1, 'the gun pass uses real yaw for the approach as well');
  assert.equal(state.input.moveX, 0);
  assert.ok(gunPass.aim.z > raider.pos.z, 'cursor aim leads the target instead of aiming at its current bearing');
  player.rot = 0;
  raider.pos.x += 160;
  const closing = controls();
  assert.equal(closing.fire, false, 'close first when outside the starter gun envelope');
  assert.ok(closing.keys.has('KeyW'));
  assert.deepEqual(jumps, []);

  state.simTime = 26;
  bus.emit('encounter:resolved', { shape, kind: 'ambush', encounterId, outcome: 'cleared' });
  bus.emit('mission:completed', { missionId: job.id, rewardCr: 11 });
  assert.equal(route.milestones.ambushCleared, 26);
  assert.equal(route.firstHaulEncounter.outcome, 'cleared');
  assert.equal(route.failureReason, null);
  assert.equal(route.milestones.payout, undefined);
  controls();
  assert.deepEqual(jumps, [{ targetSectorId: ceres, via: 'gate' }]);

  state.simTime = 27;
  state.world.currentSectorId = ceres;
  controls();
  assert.equal(courses.at(-1).targetEntityId, refinery.id);
  assert.equal(courses.at(-1).berthStationId, 'station_ceres');

  state.simTime = 28;
  bus.emit('dock:range', { stationId: 'station_ceres', shipId: player.id, inRange: true });
  controls();
  assert.equal(state.ui.dockedStationId, 'station_ceres');
  bus.emit('mission:completed', { missionId: acceptedJobId, rewardCr: 44 });
  assert.equal(route.milestones.payout, 28);
  assert.deepEqual(route.lastManualGateApproach, heldAtGate, 'combat, jumping and berthing preserve the last manual observation');
});

test('a live first haul can lose and regain contact, while only its terminal receipt reports failure', (t) => {
  const { bus, route, controls, state, player, gate, acceptedJobId, jumps } = createScenario(t);
  const laneId = 'lane_helios_ceres';
  const encounterId = 'lane_ambush_lane_helios_ceres_1';
  const shape = 'first_haul_ambush';
  controls();
  bus.emit('lane:disrupted', { laneId, encounterId });
  assert.equal(route.firstHaulEncounter, null, 'the lane cannot start the first-haul record before taking the job');
  bus.emit('dock:range', { stationId: 'station_helios', shipId: player.id, inRange: true });
  for (const second of [2, 3, 4]) {
    state.simTime = second;
    controls();
  }
  state.simTime = 5;
  player.pos = { ...gate.pos };
  bus.emit('lane:disrupted', { laneId: 'lane_ceres_vesta', encounterId });
  bus.emit('encounter:resolved', { shape, encounterId, outcome: 'escaped' });
  assert.equal(route.firstHaulEncounter, null);
  bus.emit('lane:disrupted', { laneId, encounterId });
  controls();
  assert.deepEqual(route.firstHaulEncounter, {
    encounterId, startedAt: 5, lastContactId: null, lastContactAt: null, noContactSince: 5, standDown: null, resolvedAt: null, outcome: null,
  });
  assert.equal(route.failureReason, null, 'waiting without a visible contact is not terminal');

  state.simTime = 6;
  const raider = { id: 6, type: 'ship', team: 3, alive: true, hull: 20,
    pos: { x: player.pos.x + 180, z: player.pos.z }, data: { ai: { hostileTeams: [player.team] } } };
  state.entities.set(raider.id, raider);
  controls();
  assert.equal(route.firstHaulEncounter.lastContactId, raider.id);
  assert.equal(route.firstHaulEncounter.lastContactAt, 6);
  assert.equal(route.firstHaulEncounter.noContactSince, null);

  const originalFix = { ...raider.pos };
  state.simTime = 7;
  raider.data.ai.passive = true;
  raider.pos.x += 600;
  bus.emit('pirateDisengage:triggered', { squadId: 'unrelated', reason: 'lawful-patrol-nearby', outcome: 'fled' });
  const sweep = controls();
  assert.deepEqual(sweep.aim, originalFix, 'ordinary helm returns to the last observed fix');
  assert.ok(sweep.keys.has('KeyW'));
  assert.equal(sweep.fire, false);
  bus.emit('encounter:resolved', { shape, encounterId: 'unrelated', outcome: 'escaped' });
  bus.emit('encounter:resolved', { shape: 'ambush_snare', encounterId, outcome: 'escaped' });
  assert.deepEqual(route.firstHaulEncounter, {
    encounterId, startedAt: 5, lastContactId: 6, lastContactAt: 6, noContactSince: 7, standDown: null, resolvedAt: null, outcome: null,
  });
  assert.equal(route.failureReason, null);

  state.simTime = 8;
  bus.emit('pirateDisengage:triggered', { squadId: encounterId, reason: 'lawful-patrol-nearby', outcome: 'fled' });
  assert.equal(controls().aim, undefined, 'an announced stand-down ends the contact search');
  const standDown = { at: 8, reason: 'lawful-patrol-nearby', outcome: 'fled' };
  assert.deepEqual(route.firstHaulEncounter.standDown, standDown);
  assert.equal(route.failureReason, null, 'a stand-down is not yet an encounter resolution');

  state.simTime = 9;
  bus.emit('encounter:resolved', { shape, encounterId, outcome: 'escaped' });
  bus.emit('encounter:resolved', { shape, encounterId, outcome: 'cleared' });
  bus.emit('mission:completed', { missionId: acceptedJobId, rewardCr: 44 });
  controls();
  assert.deepEqual(route.firstHaulEncounter, {
    encounterId, startedAt: 5, lastContactId: 6, lastContactAt: 6, noContactSince: 7, standDown, resolvedAt: 9, outcome: 'escaped',
  });
  assert.equal(route.failureReason, 'first-haul-escaped');
  assert.equal(route.milestones.ambushCleared, undefined);
  assert.equal(route.milestones.payout, undefined);
  assert.deepEqual(jumps, []);
});
