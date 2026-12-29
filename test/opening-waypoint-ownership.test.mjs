// Opening waypoint ownership — New Game cold-start must not install a competing
// kind:'mission' marker while the staged tutorial owns the first-session rail.
// Mission Log CURRENT ACTION must carry the opening's live instruction (the same words as the
// tracker) during teaching so the public first-15 route has one unmistakable opening objective.
//
// Companion to check:first-15-runtime (browser) and contract-47a-first-loop
// (tutorial off). Run:
//   node --test test/opening-waypoint-ownership.test.mjs

import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import {
  CONTRACT_47A_B0_TAG,
  missions as missionsProto,
} from '../src/systems/missions.js';
import {
  BEATS,
  buildOnboardingObjectiveWaypoint,
  onboarding as onboardingProto,
} from '../src/systems/onboarding.js';
import {
  recommendedActions,
  stagedOpeningOwnsCommand,
} from '../src/ui/screens/missionLog.js';
import { berthAnchorFor } from '../src/data/collisionProxyManifests.js';
import { commitCoursePayload } from '../src/ui/chart/chartScreen.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { world as worldProto } from '../src/systems/world.js';

function harness({ tutorialHints = true, seed = 47 } = {}) {
  const state = createGameState(seed);
  state.mode = 'flight';
  // Recovery may select only a body in the contract's actual sector.
  state.world.currentSectorId = 'sector_helios_prime';
  state.simTime = 0;
  state.playerId = 1;
  state.settings.gameplay.tutorialHints = tutorialHints;
  state.entities.set(1, {
    id: 1, type: 'ship', alive: true,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
  });
  const beacon = {
    id: 2, type: 'beacon', alive: true,
    pos: { x: 220, z: -40 },
    data: { kind: 'kessler_handoff_beacon' },
  };
  const asteroid = {
    id: 3, type: 'asteroid', alive: true,
    pos: { x: 180, z: -60 }, data: { typeId: 'ast_common_rock', fieldId: 'f_helios_starter', asteroidSlotId: 'slot-test-1' },
  };
  const station = {
    id: 4, type: 'station', alive: true,
    pos: { x: -420, z: 100 },
    data: { stationId: 'station_helios', name: 'Helios Station' },
  };
  state.entities.set(2, beacon);
  state.entities.set(3, asteroid);
  state.entities.set(4, station);
  state.entityList.push(beacon, asteroid, station);
  // Default new-game onboarding is absent until game:started; leave unset so
  // _tutorialOwnsOpening treats the opening as tutorial-owned when hints are on.

  const bus = createBus();
  const helpers = {
    voice: { say: () => true },
    mulberry32: (value) => {
      let a = value >>> 0;
      return () => ((a = (a + 0x6D2B79F5) >>> 0) / 4294967296);
    },
  };
  const missions = Object.assign({}, missionsProto);
  const onboarding = Object.assign({}, onboardingProto);
  // Headless: skip DOM panel injection from game:started.
  onboarding._injectStyle = () => {};
  onboarding._buildPanel = () => {};
  onboarding._refreshBeatPanel = () => {};
  missions.init({ state, bus, helpers, registry: { get: () => null } });
  onboarding.init({ state, bus, helpers, registry: { get: () => null } });
  return { state, bus, missions, onboarding, beacon, asteroid };
}

function isStoryOrOnboardingOwned(wp) {
  return !!(wp && (wp.kind === 'story' || wp.onboarding === true));
}

function tickOnboarding(h, seconds = 0.75) {
  for (let t = 0; t < seconds; t += 0.25) {
    h.state.simTime += 0.25;
    h.onboarding.update(0.25, h.state);
  }
}

test('default New Game: cold-start tracks 47-A without claiming a mission waypoint while tutorial owns opening', () => {
  const h = harness({ tutorialHints: true });
  h.bus.emit('game:started');

  const mission = h.state.missions.active.find((m) => m && m.storyTag === CONTRACT_47A_B0_TAG);
  assert.ok(mission, 'cold-start still installs the 47-A recovery contract');
  assert.equal(h.state.ui.trackedMissionId, mission.id, 'contract remains tracked for later handoff');
  assert.equal(h.state.onboarding.active, true, 'tutorial is active after game:started');
  assert.equal(h.state.onboarding.finished, false);
  assert.equal(stagedOpeningOwnsCommand(h.state), true);

  // The rope beat opens the rail. The tracked 47-A never owns the opening marker: a stale
  // mission-kind claim does not survive the mission refresh while the tutorial owns the opening.
  tickOnboarding(h);
  assert.equal(BEATS[h.state.onboarding.currentBeat].key, 'rope', 'the rope beat opens the rail');
  const wp0 = h.state.nav.waypoint;
  if (wp0) {
    assert.ok(
      isStoryOrOnboardingOwned(wp0),
      `opening waypoint must be story/onboarding-owned (got kind=${wp0.kind} onboarding=${wp0.onboarding})`,
    );
  }
  h.state.nav.waypoint = { kind: 'mission', missionId: mission.id, label: '47-A sample', pos: h.asteroid.pos };
  h.missions.update(1.0, h.state);
  assert.notEqual(h.state.nav.waypoint?.kind, 'mission', 'mission kind must not own the opening marker during tutorial');

  // Mission Log CURRENT ACTION: the story first-route names the live lesson, not a competing
  // 47-A TRACKED card.
  let actions = recommendedActions(h.state, h.state.missions.active, h.state.ui.trackedMissionId);
  assert.equal(actions[0].label, 'STORY', 'opening CURRENT ACTION is the story first-route');
  assert.equal(actions[0].title, h.state.onboarding.beatAction, 'the log names the lesson the tracker names');

  // The dock lesson stamps a beat-stable marker; a mission refresh must not clobber it.
  h.state.onboarding.beatDoneAt.rope = h.state.simTime;
  h.state.onboarding.beatDoneAt.raider = h.state.simTime;
  h.state.onboarding.currentBeat = BEATS.findIndex((beat) => beat.key === 'dock');
  h.state.onboarding.beatAction = BEATS[h.state.onboarding.currentBeat].line;
  h.onboarding._setObjectiveWaypoint(true);
  const onboardingWp = h.state.nav.waypoint;
  assert.ok(onboardingWp, 'the dock lesson plants its Helios marker');
  assert.equal(onboardingWp.onboarding, true);
  assert.equal(onboardingWp.markerId, 'onboarding:berth', 'the marker id outlives the beat rename');
  assert.equal(onboardingWp.stationId, 'station_helios');

  // Stale mission-kind claims are reclaimed by the teaching rail.
  h.state.nav.waypoint = { kind: 'mission', missionId: mission.id, label: '47-A sample', pos: h.asteroid.pos };
  h.onboarding._setObjectiveWaypoint(false);
  assert.equal(h.state.nav.waypoint.onboarding, true, 'periodic onboarding update reclaims mission marker');
  assert.equal(h.state.nav.waypoint.markerId, 'onboarding:berth');

  h.missions.update(1.0, h.state);
  assert.equal(h.state.nav.waypoint.onboarding, true, 'mission update must preserve onboarding waypoint');
  assert.equal(h.state.nav.waypoint.markerId, 'onboarding:berth');
  assert.notEqual(h.state.nav.waypoint.kind, 'mission');

  actions = recommendedActions(h.state, h.state.missions.active, h.state.ui.trackedMissionId);
  assert.equal(actions[0].label, 'STORY');
  assert.equal(actions[0].title, 'Dock at Helios Station.',
    'the log names the lesson the tracker names, not story beat 0 and its retired "Follow the anomaly"');
});

test('automatic tether entry yields to an armed player course, which can explicitly retarget the derelict', () => {
  const h = harness();
  h.bus.emit('game:started');
  const derelict = {
    id: 5, type: 'wreck', alive: true, pos: { x: 40, z: -25 },
    data: { kind: 'derelict', onboarding: true },
  };
  h.state.entities.set(derelict.id, derelict);
  h.state.entityList.push(derelict);
  h.onboarding._derelictId = derelict.id;
  h.state.onboarding.active = true;
  h.state.onboarding.finished = false;
  h.state.onboarding.currentBeat = BEATS.findIndex((beat) => beat.key === 'rope');
  h.state.onboarding.beatAction = BEATS[h.state.onboarding.currentBeat].line;

  const helioCourse = {
    kind: 'nav', label: 'Helios Station', targetEntityId: 4,
    pos: { x: -420, z: 100 },
  };
  const helioAutopilot = {
    active: true, status: 'braking', label: 'Helios Station', targetEntityId: 4,
    target: { x: -420, z: 100 },
  };
  h.state.nav.waypoint = { ...helioCourse };
  h.state.nav.autopilot = { ...helioAutopilot };

  // This is the production automatic lesson-entry path, including its forced objective stamp.
  h.onboarding._enterBeat(BEATS[h.state.onboarding.currentBeat]);
  assert.deepEqual(h.state.nav.waypoint, helioCourse,
    'the tether lesson must not replace the active player-selected route');
  assert.deepEqual(h.state.nav.autopilot, helioAutopilot,
    'lesson entry leaves the canonical autopilot target alone');
  assert.equal(h.state.onboarding.active, true, 'the tutorial remains live');
  assert.equal(h.state.entities.get(derelict.id), derelict,
    'the objective actor remains available to track from the map');

  // The real map course resolver marks an asteroid as a local course. Its canonical waypoint
  // kind carries course ownership even though it is not `nav` and autopilot later stops.
  const mapCourse = commitCoursePayload(h.state, {
    kind: 'asteroid', entityId: h.asteroid.id,
    x: h.asteroid.pos.x, z: h.asteroid.pos.z,
    name: 'Training asteroid',
  });
  assert.equal(mapCourse.waypointKind, 'local');
  const world = Object.assign({}, worldProto, { state: h.state, bus: h.bus });
  h.bus.on('ui:setCourse', (payload) => world._onSetCourse(payload || {}));
  h.bus.emit('ui:setCourse', mapCourse);
  assert.equal(h.state.nav.waypoint.kind, 'local');
  assert.equal(h.state.nav.waypoint.targetEntityId, h.asteroid.id);
  assert.equal(h.state.nav.autopilot.active, true);
  h.onboarding._setObjectiveWaypoint(true);
  assert.equal(h.state.nav.waypoint.targetEntityId, h.asteroid.id,
    'tutorial refresh preserves the active map-issued local asteroid course');

  // Arrival is the real ownership boundary: flightV3 clears its transient target id, but
  // the player's local waypoint remains until the player clears or replaces it.
  const flight = Object.assign({}, flightV3);
  flight.init({ state: h.state, bus: h.bus });
  const player = h.state.entities.get(h.state.playerId);
  player.pos.x = h.asteroid.pos.x;
  player.pos.z = h.asteroid.pos.z;
  player.vel = { x: 0, z: 0 };
  h.state.input = { moveX: 0, moveZ: 0, turnIntent: 0, boost: false, brake: false };
  flight._stepCraft(player, h.state.input, 1 / 60, h.state, true);
  assert.equal(h.state.nav.autopilot.active, false);
  assert.equal(h.state.nav.autopilot.status, 'arrived');
  assert.equal(h.state.nav.autopilot.targetEntityId, null);
  assert.equal(h.state.nav.waypoint.targetEntityId, h.asteroid.id,
    'arrival clears only the transient autopilot bind');

  h.onboarding._setObjectiveWaypoint(true);
  assert.equal(h.state.nav.waypoint.targetEntityId, h.asteroid.id,
    'tutorial refresh preserves an actual map-issued local asteroid course after arrival');
  assert.equal(h.state.nav.waypoint.onboarding, undefined,
    'the preserved waypoint remains the player course, not a tutorial objective');

  // Entering an Adventure flight site takes a route, then a local fix.
  // This refresh also runs between the chart closing and the first jump.
  h.state.nav.executor = { engaged:true };
  const leg = { kind:'route', label:'Dark lane · Ceres Belt', pos:{x:-2740,z:758} };
  h.state.nav.waypoint = leg;
  h.onboarding._setObjectiveWaypoint(true);
  assert.equal(h.state.nav.waypoint, leg);
  h.state.nav.executor.engaged = false;
  h.bus.emit('ui:setCourse', { kind:'zone', label:'Freight Lift Apron', pos:{x:112,z:240} });
  h.onboarding._setObjectiveWaypoint(true);
  assert.equal(h.state.nav.waypoint.label, 'Freight Lift Apron');

  // Reuse the canonical public course owner: explicitly selecting the tutorial actor still works.
  h.bus.emit('ui:setCourse', {
    kind: 'nav', label: 'Derelict', pos: derelict.pos, targetEntityId: derelict.id,
  });
  assert.equal(h.state.nav.waypoint.kind, 'nav');
  assert.equal(h.state.nav.waypoint.targetEntityId, derelict.id);
  assert.equal(h.state.nav.autopilot.targetEntityId, derelict.id);
  h.onboarding._setObjectiveWaypoint(true);
  assert.equal(h.state.nav.waypoint.targetEntityId, derelict.id,
    'later automatic lesson refreshes preserve the pilot’s explicit objective course');
});

test('tutorial:finished hands nav ownership back to the tracked 47-A mission', () => {
  const h = harness({ tutorialHints: true });
  h.bus.emit('game:started');
  const mission = h.state.missions.active.find((m) => m && m.storyTag === CONTRACT_47A_B0_TAG);
  assert.ok(mission);

  h.state.nav.waypoint = buildOnboardingObjectiveWaypoint(
    { key: 'dock', line: 'Dock at Helios.' },
    { pos: { x: -420, z: 100 }, label: 'HELIOS' },
  );
  // Finish tutorial the same way production does (finished first, then event).
  h.state.onboarding.finished = true;
  h.state.onboarding.active = false;
  h.state.nav.waypoint = null; // _clearObjectiveWaypoint
  h.bus.emit('tutorial:finished', {});

  assert.ok(h.state.nav.waypoint, 'mission/story nav must restore a waypoint after tutorial handoff');
  assert.equal(h.state.nav.waypoint.kind, 'mission', 'tracked 47-A owns nav after tutorial');
  assert.equal(h.state.nav.waypoint.missionId, mission.id);
  assert.match(h.state.nav.waypoint.label, /47-A|Recovery/i);

  const actions = recommendedActions(
    h.state,
    h.state.missions.active,
    h.state.ui.trackedMissionId,
  );
  assert.equal(actions[0].label, 'TRACKED', 'post-tutorial CURRENT ACTION returns to tracked 47-A');
  assert.match(actions[0].title, /47-A|Sample/i);
});

test('tutorialHints off: cold-start still installs mission-owned 47-A waypoint immediately', () => {
  const h = harness({ tutorialHints: false });
  // Match contract-47a-first-loop: no active tutorial.
  h.state.onboarding = { active: false, finished: true };
  h.missions.newGame();

  const mission = h.state.missions.active.find((m) => m && m.storyTag === CONTRACT_47A_B0_TAG);
  assert.ok(mission);
  assert.ok(h.state.nav.waypoint, 'without tutorial, cold-start claims nav immediately');
  assert.equal(h.state.nav.waypoint.kind, 'mission');
  assert.equal(h.state.nav.waypoint.missionId, mission.id);
  assert.deepEqual(h.state.nav.waypoint.pos, h.asteroid.pos);
  assert.equal(stagedOpeningOwnsCommand(h.state), false);

  const actions = recommendedActions(
    h.state,
    h.state.missions.active,
    h.state.ui.trackedMissionId,
  );
  assert.equal(actions[0].label, 'TRACKED');
});

test('a berth objective names its station by stable id, never by a runtime entity id', () => {
  // A waypoint targetEntityId is read as a rope route anchor (tetherGameplay →
  // masslineTargetScoring 'route-anchor'), so naming Helios there made the station outrank the
  // hostile and tow contexts the opening lessons are actually about. The objective may carry the
  // stable stationId only; berthOffer matches the [E] chip by that id.
  const station = { id: 7, pos: { x: -420, z: 100 } };
  const wp = buildOnboardingObjectiveWaypoint(
    { key: 'dock', line: 'Dock at Helios Station.' },
    { pos: station.pos, label: 'HELIOS', stationId: 'station_helios' },
  );
  assert.equal(wp.stationId, 'station_helios', 'the objective names the station it docks at');
  assert.equal(wp.targetEntityId, undefined, 'a berth objective never carries a rope route anchor');
  const throughStation = buildOnboardingObjectiveWaypoint(
    { key: 'dock', line: 'Dock at Helios Station.' },
    { pos: station.pos, label: 'HELIOS', targetEntityId: station.id, stationId: 'station_helios' },
  );
  assert.equal(throughStation.targetEntityId, undefined,
    'even a caller that passes a runtime id cannot make the berth a rope anchor');
});

test('the berth objective measures to the dock anchor, and the [E] chip agrees', () => {
  const h = harness({ tutorialHints: false });
  const state = h.state;
  const helios = state.entityList.find((e) => e && e.type === 'station'
    && e.data && e.data.stationId === 'station_helios');
  assert.ok(helios, 'the live Helios body is present');
  const hull = state.entities.get(state.playerId);
  const target = onboardingProto._stationObjectiveTarget.call(
    Object.assign(Object.create(onboardingProto), { state }), helios, 'HELIOS');
  const anchor = berthAnchorFor(helios, hull);
  assert.ok(anchor);
  assert.equal(Math.round(target.pos.x), Math.round(anchor.x));
  assert.equal(Math.round(target.pos.z), Math.round(anchor.z));
  assert.equal(target.stationId, 'station_helios');
  assert.equal(target.targetEntityId, undefined);
});

import { createScreenProjectionMemo } from '../src/ui/flightViewProjection.js';
import { padAimReticlePosition } from '../src/ui/uiRoot.js';
import { createThreatHalo } from '../src/ui/threatHalo.js';
import { fakeDom } from './helpers/fake-dom.mjs';

test('opening waypoint reservation and stick aim agree through zoom and resize', t => {
  const { state, bus, beacon } = harness();
  const doc = globalThis.document, win = globalThis.window;
  globalThis.document = fakeDom();
  globalThis.window = { innerWidth: 1280, innerHeight: 720 };
  t.after(() => { globalThis.document = doc; globalThis.window = win; });
  const root = document.createElement('div');
  root.removeChild = child => {
    root.children.splice(root.children.indexOf(child), 1);
    child.parentNode = null;
  };
  const halo = createThreatHalo(root, bus);
  t.after(() => halo.destroy());
  const pilot = state.entities.get(state.playerId);
  state.nav.waypoint = buildOnboardingObjectiveWaypoint(
    { key: 'beacon', line: 'Fly to the beacon.' },
    { pos: beacon.pos, label: 'Beacon' });
  state.input.aimFromStick = true;
  state.input.aimWorld = { ...state.nav.waypoint.pos };
  const projections = createScreenProjectionMemo();
  let calls = 0, zoom = 1;
  const worldToScreen = (p, out) => {
    calls++;
    return Object.assign(out, { x: window.innerWidth / 2 + zoom * p.x,
      y: window.innerHeight / 2 + zoom * p.z, onScreen: true });
  };
  const host = { helpers: { worldToScreen }, hud: { projections } };
  for (const [w, h, scale] of [[1280, 720, 1], [1920, 1080, 2]]) {
    window.innerWidth = w; window.innerHeight = h; zoom = scale; calls = 0;
    projections.begin(worldToScreen, state);
    halo.update(pilot, state, worldToScreen, null, false, null, null, projections);
    assert.equal(calls, 1);
    assert.deepEqual(padAimReticlePosition(host, state, projections.width, projections.height),
      { x: w / 2 + zoom * beacon.pos.x, y: h / 2 + zoom * beacon.pos.z });
    assert.equal(calls, 1, 'aim consumes the same sampled point as the reservation');
    projections.end();
  }
});
