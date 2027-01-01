import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { missions as missionOwner, CONTRACT_47A_B1_TAG } from '../src/systems/missions.js';
import { sanitizeNavState } from '../src/save/sanitize.js';
import { world as worldOwner } from '../src/systems/world.js';
import { emitGalaxyMapPrimaryAction, getSearchTargets, resolveGalaxyMapPrimaryAction } from '../src/ui/chart/chartScreen.js';
import { captureEntitySelection } from '../src/ui/sim/stableSelection.js';
import { makeCatalogStationSpawnSpec } from '../src/systems/catalogStationSpawnSpec.js';
import { resolveAutopilotTarget } from '../src/core/flight/flightPresentationReads.js';
import { projectFlightGuidance } from '../src/ui/berthOffer.js';
import { cargoOffer, missionCourse } from '../scripts/check-mission-cargo-loading-runtime.mjs';

function fixture(storyTag = CONTRACT_47A_B1_TAG) {
  const state = createGameState(4711), bus = createBus();
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_helios_prime';
  state.settings.gameplay.tutorialHints = false;
  const owner = Object.create(missionOwner);
  owner.init({ state, bus, registry: { get: () => null }, helpers: {
    voice: { say: () => true }, mulberry32: () => () => 0.5,
  } });
  const mission = { id: 'alloy-run', type: 'cargo_delivery', status: 'active', storyTag,
    title: 'Sealed alloys', stationId: 'station_helios', destStationId: 'station_tethys',
    destSectorId: 'sector_tethys_junction', params: { cmdtyId: 'alloys', qty: 6 } };
  state.missions.active = [mission];
  state.ui.trackedMissionId = mission.id;
  // Isolate planning graph search: the real world course owner still handles each intent.
  const world = Object.create(worldOwner);
  world.state = state; world.bus = bus;
  world.computeRoute = target => ({ legs: [{ from: state.world.currentSectorId, to: target }] });
  const orders = [];
  bus.on('ui:setCourse', payload => { orders.push(payload); world._onSetCourse(payload); });
  return { state, bus, owner, mission, orders };
}

test('a cargo course flies to the same berth the tracker measures, via the chart or mission waypoint', () => {
  for (const path of ['chart', 'waypoint']) {
    const { state, bus, owner, mission } = fixture(null);
    Object.assign(mission, cargoOffer, { id: mission.id });
    const station = { id: 83, alive: true, ...makeCatalogStationSpawnSpec(
      { id: cargoOffer.destStationId, name: 'Coalition HQ', size: 'M', type: 'military', services: [] },
      { id: state.world.currentSectorId }, { x: -920, z: 1080 }, { x: 0, z: 0 }) };
    const player = { id: 21, type: 'ship', alive: true, radius: 14,
      pos: { x: 1280, z: -420 }, vel: { x: -80, z: 60 } };
    state.playerId = player.id;
    state.entityList = [station, player];
    for (const e of state.entityList) state.entities.set(e.id, e);
    state.entityIndex = { byStationId: new Map([[station.data.stationId, station]]), stations: [station] };
    owner._refreshTrackedMissionNav(mission);
    const wp = state.nav.waypoint;
    assert.equal(wp.stationId, station.data.stationId);
    if (path === 'chart') {
      const goal = getSearchTargets(state, 'local', state.world.currentSectorId).find(row => row.id === 'active-map-goal');
      assert.ok(emitGalaxyMapPrimaryAction(bus, resolveGalaxyMapPrimaryAction(state, goal)));
    } else bus.emit('ui:setCourse', missionCourse(wp));
    const ap = state.nav.autopilot;
    assert.equal(ap.active, true);
    assert.equal(state.nav.waypoint.missionId, mission.id);
    const goal = projectFlightGuidance(state).goal;
    assert.ok(goal.travel.etaS > 0);
    assert.notDeepEqual(goal.pos, station.pos);
    assert.equal(ap.stable?.key, 'station:station_coalition', path);
    assert.equal(resolveAutopilotTarget(state, ap).dockingStage, 'corridor-mouth', path);
    player.pos = { ...goal.pos };
    player.vel = { x: 0, z: 0 };
    const final = resolveAutopilotTarget(state, ap);
    assert.equal(final.dockingStage, 'berth');
    assert.deepEqual({ x: final.x, z: final.z }, goal.pos);
    assert.equal(projectFlightGuidance(state).goal.travel.etaS, null);
  }
});

test('a station destination never binds a reused slot, a stale port index or a port in another sector', () => {
  const { state, owner, mission } = fixture(null);
  Object.assign(mission, cargoOffer, { id: mission.id });
  const port = { id: 83, type: 'station', alive: true, pos: { x: -920, z: 1080 },
    data: { stationId: mission.destStationId } };
  state.entityIndex = { byStationId: new Map([[mission.destStationId, port]]) };
  state.entities.set(port.id, { ...port, type: 'asteroid', data: {} });
  assert.equal(owner._missionWaypoint(mission).targetEntityId, undefined);
  state.entities.set(port.id, port);
  port.data.stationId = 'station_helios';
  assert.equal(owner._missionWaypoint(mission).pos, undefined);
  port.data.stationId = mission.destStationId;
  state.world.currentSectorId = 'sector_ceres_belt';
  assert.equal(owner._missionWaypoint(mission).pos, undefined);
});

test('passive mission refresh preserves a plotted and engaged player detour', () => {
  for (const storyTag of [CONTRACT_47A_B1_TAG, null]) {
    const { state, bus, owner, orders } = fixture(storyTag);
    bus.emit('ui:setCourse', { type: 'sector', sectorId: 'sector_vesta_forge' });
    const route = state.nav.route;
    const executor = state.nav.executor = { engaged: true, legs: structuredClone(route.legs),
      destinationSectorId: 'sector_vesta_forge' };
    orders.length = 0;
    owner._refreshNavigation({ silent: true });
    owner._refreshNavigation({ silent: true });
    assert.equal(state.nav.route, route, 'mission progress must not replace the committed course');
    assert.equal(state.nav.executor, executor);
    assert.equal(executor.engaged, true);
    assert.deepEqual(orders, [], 'passive refresh sends no replacement course intent');
    assert.equal(state.nav.waypoint.missionId, 'alloy-run', 'tracking remains informative');
  }
});

test('explicit Track can replace a detour with the selected mission course', () => {
  const { state, bus, owner, mission, orders } = fixture();
  assert.equal(owner.trackMission(mission.id), true);
  bus.emit('ui:setCourse', { type: 'sector', sectorId: 'sector_vesta_forge' });
  orders.length = 0;
  assert.equal(owner.trackMission(mission.id), true);
  assert.equal(state.nav.route.legs.at(-1).to, 'sector_tethys_junction');
  assert.equal(orders.length, 1);
});

test('an unplotted tracked mission still offers its cross-sector course', () => {
  const { state, owner, orders } = fixture();
  state.nav.route = null;
  owner._refreshNavigation({ silent: true });
  assert.equal(state.nav.route.legs.at(-1).to, 'sector_tethys_junction');
  assert.equal(orders.length, 1);
});

test('mission and forced story refresh preserve an explicit local station approach', () => {
  for (const withMission of [true, false]) {
    const { state, bus, owner, orders } = fixture();
    if (!withMission) state.missions.active = [];
    state.story.beatIndex = 1;
    bus.emit('ui:setCourse', { pos: { x: 170, z: -40 }, label: 'Forge Foundry', autopilot: true });
    const waypoint = state.nav.waypoint, autopilot = state.nav.autopilot;
    orders.length = 0;
    owner._refreshNavigation({ forceStory: true, silent: true });
    assert.equal(state.nav.waypoint, waypoint);
    assert.equal(state.nav.autopilot, autopilot);
    assert.equal(autopilot.active, true);
    assert.equal(state.nav.route, null);
    assert.deepEqual(orders, []);
  }
});

function movingGoal() {
  const f = fixture();
  const { state, mission } = f;
  state.world.currentSectorId = 'sector_ceres_belt';
  mission.storyTag = 'campaign47a:b1:infested';
  mission.destSectorId = state.world.currentSectorId;
  const mite = { id: 91, type: 'fauna', name: 'Marked mite', alive: true, occupantGeneration: 4,
    pos: { x: -10617, z: 9983 }, data: {} };
  state.entities.set(mite.id, mite);
  const marker = state.nav.waypoint = { kind: 'mission', missionId: mission.id, missionTitle: mission.title,
    label: 'Refinery hauler — repair-mite clearance', reason: 'Clear four marked repair-mite sites with frag blasts.',
    sectorId: state.world.currentSectorId, pos: { ...mite.pos }, targetEntityId: mite.id,
    stable: captureEntitySelection(mite) };
  mite.pos.x += 1;
  const goal = getSearchTargets(state, 'local', state.world.currentSectorId).find(row => row.id === 'active-map-goal');
  const action = resolveGalaxyMapPrimaryAction(state, goal);
  assert.equal(action.label, 'Track Waypoint');
  return { ...f, mite, marker, action };
}

test('tracking a moving mission goal keeps its guidance and uses the current body pose', () => {
  const { state, bus, mission, mite, marker, action } = movingGoal();
  assert.equal(action.coursePayload.missionId, mission.id);
  mite.pos.x += 3;
  assert.ok(emitGalaxyMapPrimaryAction(bus, action));
  assert.equal(state.nav.waypoint.kind, 'mission');
  assert.equal(state.nav.waypoint.missionId, mission.id);
  assert.equal(state.nav.waypoint.missionTitle, marker.missionTitle);
  assert.equal(state.nav.waypoint.reason, marker.reason);
  assert.deepEqual(state.nav.waypoint.pos, mite.pos);
  assert.equal(state.nav.autopilot.active, true);
  assert.equal(state.nav.autopilot.targetEntityId, mite.id);
  assert.deepEqual(state.nav.autopilot.target, mite.pos);
});

test('a local detour, another body, and a reused id cannot inherit moving mission guidance', () => {
  for (const changed of ['detour', 'other body', 'new generation']) {
    const { state, bus, owner, mite, action } = movingGoal();
    const payload = { ...action.coursePayload };
    if (changed === 'detour') {
      payload.pos = { x: payload.pos.x + 160, z: payload.pos.z };
      delete payload.targetEntityId;
      delete payload.stable;
    } else {
      const other = { ...mite, id: changed === 'other body' ? 92 : mite.id, occupantGeneration: 5 };
      state.entities.set(other.id, other);
      if (changed === 'other body') {
        payload.targetEntityId = other.id;
        payload.stable = captureEntitySelection(other);
      }
    }
    bus.emit('ui:setCourse', payload);
    const detour = state.nav.waypoint;
    assert.equal(detour.kind, 'local', changed);
    assert.equal(detour.missionId, undefined, changed);
    if (changed === 'new generation') assert.equal(state.nav.autopilot.targetEntityId, null);
    owner._refreshNavigation({ silent: true });
    assert.equal(state.nav.waypoint, detour, changed);
  }
});

// ── M4 — route ownership after a reset ─────────────────────────────────────────────────────────
// Scenario: pilot plots own course while A is tracked; A moves sector; A fails; B is selected;
// the old route command for A is retried. Assertions read guidance state (state.nav.waypoint /
// route / autopilot, state.ui.trackedMissionId), never rendered markers.

const PILOT_FIX = { x: -15187.322021484375, z: 7062.294677734375 };
function missionB(overrides = {}) {
  return { id: 'mission-b', type: 'cargo_delivery', status: 'active', title: 'B provisions',
    stationId: 'station_helios', destStationId: 'station_ceres', destSectorId: 'sector_ceres_belt',
    params: { cmdtyId: 'food', qty: 2 }, targetEntityIds: [], ...overrides };
}
function failMission(state, owner, mission) {
  owner._failMission(mission, state.missions.active.indexOf(mission), 'failed');
}

test('M4-A: a pilot-plotted local course survives A moving sector, A failing, and passive selection of B', () => {
  const { state, bus, owner, mission } = fixture();
  const b = missionB();
  state.missions.active = [mission, b];
  assert.equal(owner.trackMission(mission.id), true);
  bus.emit('ui:setCourse', { pos: PILOT_FIX, label: 'Pilot fix', autopilot: true });
  assert.equal(state.nav.waypoint.kind, 'local');
  // A moves to another sector while the pilot course stands.
  mission.destSectorId = 'sector_ceres_belt';
  mission.destStationId = 'station_ceres';
  owner._refreshNavigation({ silent: true });
  assert.deepEqual(state.nav.waypoint.pos, PILOT_FIX, 'passive refresh must not clobber the pilot course');
  failMission(state, owner, mission);
  assert.equal(state.ui.trackedMissionId, b.id, 'failure passively selects the next active mission');
  assert.equal(state.nav.waypoint.kind, 'local', 'the pilot course is not the departed mission\'s to clear');
  assert.deepEqual(state.nav.waypoint.pos, PILOT_FIX);
  assert.deepEqual(state.nav.autopilot.target, PILOT_FIX);
  // Explicit Track of B replaces the detour with B destination — never A stale coordinates.
  assert.equal(owner.trackMission(b.id), true);
  assert.equal(state.nav.waypoint.missionId, b.id);
  assert.equal(state.nav.waypoint.sectorId, 'sector_ceres_belt');
});

test('M4-A: a pilot-plotted sector route survives A failing while B is passively selected', () => {
  const { state, bus, owner, mission } = fixture();
  const b = missionB();
  state.missions.active = [mission, b];
  assert.equal(owner.trackMission(mission.id), true);
  bus.emit('ui:setCourse', { type: 'sector', sectorId: 'sector_vesta_forge' });
  const pilotRoute = state.nav.route;
  assert.equal(pilotRoute.legs.at(-1).to, 'sector_vesta_forge');
  failMission(state, owner, mission);
  assert.equal(state.ui.trackedMissionId, b.id);
  assert.equal(state.nav.route, pilotRoute, 'a route the pilot plotted is not cleared with the departed mission');
  assert.notEqual(state.nav.waypoint?.missionId, mission.id, 'A marker must not stand after A fails');
});

test('M4-B: failing tracked A clears its chart-plotted destination course exactly', () => {
  const { state, bus, owner, mission } = fixture();
  const aPos = { x: 1000, z: 2000 };
  state.nav.waypoint = null;
  bus.emit('ui:setCourse', { type: 'waypoint', waypointKind: 'mission', missionId: mission.id,
    pos: aPos, label: 'A fix' });
  assert.deepEqual(state.nav.waypoint.pos, aPos, 'fixture: the chart command plotted A course');
  failMission(state, owner, mission);
  assert.equal(state.ui.trackedMissionId, null);
  assert.notDeepEqual(state.nav.waypoint?.pos, aPos,
    'A destination coordinates must not survive as guidance after A fails');
  assert.notDeepEqual(state.nav.autopilot?.target, aPos);
  assert.equal(state.nav.autopilot.active, false, 'no burn may stay armed at the departed destination');
});

test('M4-B: failing tracked A leaves B sector resolved before coordinates on passive retrack', () => {
  const { state, owner, mission } = fixture();
  const b = missionB();
  state.missions.active = [mission, b];
  assert.equal(owner.trackMission(mission.id), true);
  assert.equal(state.nav.route.legs.at(-1).to, 'sector_tethys_junction', 'fixture: route plotted for A');
  failMission(state, owner, mission);
  assert.equal(state.ui.trackedMissionId, b.id);
  assert.equal(state.nav.waypoint.missionId, b.id);
  assert.equal(state.nav.waypoint.sectorId, 'sector_ceres_belt', 'B sector resolves first');
  assert.equal(state.nav.route.legs.at(-1).to, 'sector_ceres_belt',
    'the route must serve B sector, not the departed A sector');
});

test('M4-B: a stale local course stamped for another sector cannot block the tracked mission marker', () => {
  const { state, owner, mission } = fixture();
  assert.equal(owner.trackMission(mission.id), true);
  state.nav.waypoint = { kind: 'local', label: 'Old sector fix', sectorId: 'sector_ceres_belt',
    pos: { x: 5, z: 6 } };
  owner._refreshNavigation({ silent: true });
  assert.equal(state.nav.waypoint.kind, 'mission',
    'a local fix stamped for Ceres cannot stand in for guidance in Helios');
  assert.equal(state.nav.waypoint.missionId, mission.id);
  assert.equal(state.nav.waypoint.sectorId, 'sector_tethys_junction');
});

test('M4-B: _missionWaypoint never labels another sector target coordinates with the destination sector', () => {
  const { state, owner } = fixture();
  const stalePos = { x: 999, z: 888 };
  const target = { id: 92, type: 'ship', alive: true, pos: { ...stalePos },
    homeSectorId: 'sector_tethys_junction', data: {} };
  state.entities.set(92, target);
  const b = missionB({ type: 'bounty_hunt', title: 'B hunt', params: {}, targetEntityIds: [92] });
  const waypoint = owner._missionWaypoint(b);
  assert.equal(waypoint.sectorId, 'sector_ceres_belt');
  assert.equal(waypoint.pos, undefined,
    'coordinates stamped for Tethys must not be presented as Ceres coordinates');
  // Control: a target stamped for the destination sector keeps its fix.
  target.homeSectorId = 'sector_ceres_belt';
  assert.deepEqual(owner._missionWaypoint(b).pos, stalePos);
});

test('M4-B: failing tracked A with no pilot course clears A marker and tracking', () => {
  const { state, owner, mission } = fixture();
  assert.equal(owner.trackMission(mission.id), true);
  assert.equal(state.nav.waypoint.missionId, mission.id);
  failMission(state, owner, mission);
  assert.equal(state.ui.trackedMissionId, null);
  assert.notEqual(state.nav.waypoint?.missionId, mission.id);
  assert.notEqual(state.nav.waypoint?.sectorId, 'sector_tethys_junction');
});

test('M4-C: a stale sector route command for departed A cannot steal the route from reselected B', () => {
  const { state, bus, owner, mission } = fixture();
  const b = missionB({ destStationId: 'station_tethys', destSectorId: 'sector_tethys_junction' });
  state.missions.active = [b];
  assert.equal(owner.trackMission(b.id), true);
  assert.equal(state.nav.route.legs.at(-1).to, 'sector_tethys_junction', 'fixture: B route plotted');
  bus.emit('ui:setCourse', { sectorId: 'sector_vesta_forge', missionId: mission.id, waypointKind: 'mission' });
  assert.equal(state.ui.trackedMissionId, b.id, 'a departed mission command must not steal tracking');
  assert.equal(state.nav.waypoint.missionId, b.id);
  assert.equal(state.nav.route.legs.at(-1).to, 'sector_tethys_junction',
    'the old command for A must not repoint the plotted route at A sector');
});

test('M4-C: a stale plotted-position command for departed A cannot resurrect A course over B', () => {
  const { state, bus, owner, mission } = fixture();
  const b = missionB({ destStationId: 'station_tethys', destSectorId: 'sector_tethys_junction' });
  const aPos = { x: 777, z: 888 };
  state.missions.active = [b];
  assert.equal(owner.trackMission(b.id), true);
  bus.emit('ui:setCourse', { type: 'waypoint', waypointKind: 'mission', missionId: mission.id,
    pos: aPos, label: 'A stale fix' });
  assert.equal(state.ui.trackedMissionId, b.id);
  assert.equal(state.nav.waypoint.missionId, b.id, 'A course must not resurrect over B marker');
  assert.notDeepEqual(state.nav.autopilot?.target, aPos);
});

test('a job dropped after a load takes its course and burn with it, like before the load', () => {
  const { state, bus, owner, mission } = fixture();
  bus.emit('ui:setCourse', { type: 'waypoint', waypointKind: 'mission', missionId: mission.id,
    pos: { x: 400, z: 90 }, label: 'Sealed alloys', autopilot: true });
  assert.equal(state.nav.autopilot.active, true);
  state.nav = sanitizeNavState(JSON.parse(JSON.stringify(sanitizeNavState(state.nav))), { forRestore: true });
  assert.equal(state.nav.autopilot.active, true, 'Continue keeps the burn');
  owner._clearMissionNav(mission.id);
  assert.equal(state.nav.waypoint, null);
  assert.equal(state.nav.autopilot.active, false);
});

test('the route one job plotted still gives way to the next job after a load', () => {
  const { state, owner, mission } = fixture();
  const next = { ...mission, id: 'forge-run', destStationId: 'station_forge', destSectorId: 'sector_vesta_forge' };
  state.missions.active.push(next);
  owner._refreshNavigation({ silent: true });
  state.nav = sanitizeNavState(JSON.parse(JSON.stringify(sanitizeNavState(state.nav))), { forRestore: true });
  mission.status = 'failed';
  owner._clearMissionNav(mission.id);
  owner._lastWaypointRouteKey = null;
  owner._refreshNavigation({ silent: true });
  assert.equal(state.nav.route.legs.at(-1).to, 'sector_vesta_forge');
});
