import test from 'node:test';
import assert from 'node:assert/strict';
import { flightDestinationSurface, resolveFlightObjectiveCommand, objectiveTravelReadout,
  objectiveBearingGlyph, objectiveBearingDeg, objectiveMarkerLine } from '../src/ui/hud.js';
import { resolveMinimapObjective } from '../src/ui/chart/chartMinimap.js';

const HELIOS = 'sector_helios_prime';
const CERES = 'sector_ceres_belt';

function stateFor(waypoint) {
  return {
    world: { currentSectorId: CERES }, simTime: 10,
    entities: new Map([[1, { pos: { x: 0, z: 0 }, vel: { x: 30, z: 0 } }]]), playerId: 1,
    ui: { trackedMissionId: '47a' }, nav: { waypoint },
    missions: { active: [{ id: '47a', status: 'active', title: 'Contract 47A', deadline_s: 310 }] },
  };
}

test('a tracked objective in another sector names the route instead of a false local bearing', () => {
  const waypoint = { kind: 'mission', missionId: '47a', sectorId: HELIOS,
    reason: 'Target the marked derelict.', pos: { x: 11400, z: 0 } };
  const state = stateFor(waypoint);
  const navBefore = structuredClone(state.nav);
  const destination = flightDestinationSurface(state, resolveFlightObjectiveCommand(state));
  assert.match(destination.line, /Target the marked derelict/);
  assert.match(destination.line, /Plot route to Helios Prime/);
  assert.match(destination.line, /M · Chart/);
  assert.match(destination.line, /5m 00s/, 'the active mission timer remains visible');
  assert.doesNotMatch(destination.line, /11\.4|→|ETA/);
  assert.equal(objectiveTravelReadout(state, waypoint).distanceWu, null);
  assert.equal(objectiveBearingGlyph(state, waypoint), '');
  assert.equal(objectiveBearingDeg(state, waypoint), null);
  assert.equal(resolveMinimapObjective(state), null, 'foreign coordinates must not point on the local minimap');
  assert.deepEqual(state.nav, navBefore, 'presentation never replaces the selected course');

  state.nav.route = { legs: [{ from: CERES, to: HELIOS }], totalHops: 1, totalFuel: 10 };
  assert.match(flightDestinationSurface(state, resolveFlightObjectiveCommand(state)).line, /Next jump: Helios Prime/);
  state.nav.route = { legs: [{ from: CERES, to: 'sector_tethys_junction' },
    { from: 'sector_tethys_junction', to: HELIOS }] };
  const multiHop = flightDestinationSurface(state, resolveFlightObjectiveCommand(state)).line;
  assert.match(multiHop, /Next jump: Tethys Junction/);
  assert.match(multiHop, /To Helios Prime/);

  state.world.currentSectorId = HELIOS;
  const local = flightDestinationSurface(state, resolveFlightObjectiveCommand(state));
  // Tests follow df01ea648d: plain units everywhere — a distance reads "km", never the internal
  // world-unit shorthand "11.4k u".
  assert.match(local.line, /11\.4 km/);
  assert.doesNotMatch(local.line, /Plot route|Next jump/);
  assert.deepEqual(resolveMinimapObjective(state).waypointPos, waypoint.pos);
});

test('an explicitly selected local course owns the display without changing tracked mission', () => {
  const waypoint = { kind: 'local', sectorId: CERES, label: 'Ceres worksite', pos: { x: 100, z: 0 } };
  const state = stateFor(waypoint);
  const command = resolveFlightObjectiveCommand(state);
  assert.equal(command.owner, 'navigation');
  const destination = flightDestinationSurface(state, command);
  assert.match(destination.line, /Ceres worksite/);
  // Tests follow df01ea648d: a hundred world units prints as plain metres.
  assert.match(destination.line, /100 m/);
  assert.doesNotMatch(destination.line, /Helios Prime|47a/);
  assert.equal(state.ui.trackedMissionId, '47a');
  assert.equal(state.nav.waypoint, waypoint);
  assert.deepEqual(resolveMinimapObjective(state).waypointPos, waypoint.pos);
});

test('a resolved story waypoint names the local place and an unresolved bearing keeps its sector', () => {
  const waypoint = { kind: 'story', sectorId: 'sector_tethys_junction', sectorName: 'Tethys Junction',
    label: 'Scale 4 · weigh the delivered crate', pos: { x: 13008, z: 7212 } };
  const state = stateFor(waypoint);

  state.world.currentSectorId = waypoint.sectorId;

  const resolved = resolveMinimapObjective(state);
  assert.match(resolved.label, /^SCALE 4\b/);
  assert.deepEqual(resolved.waypointPos, waypoint.pos);

  state.nav.waypoint = { ...waypoint, pos: null };
  assert.equal(resolveMinimapObjective(state).label, 'TETHYS JUNCTION');
});

test('a resolved story waypoint names the local place and an unresolved bearing keeps its sector', () => {
  const waypoint = { kind: 'story', sectorId: 'sector_tethys_junction', sectorName: 'Tethys Junction',
    label: 'Scale 4 · weigh the delivered crate', pos: { x: 13008, z: 7212 } };
  const state = stateFor(waypoint);

  state.world.currentSectorId = waypoint.sectorId;

  const resolved = resolveRadarObjective(state);
  assert.match(resolved.label, /^SCALE 4\b/);
  assert.deepEqual(resolved.waypointPos, waypoint.pos);

  state.nav.waypoint = { ...waypoint, pos: null };
  assert.equal(resolveRadarObjective(state).label, 'TETHYS JUNCTION');
});

// SWARM-LEAK-01 — the Adventure goal line ("GOAL · HELIOS STATION · 3.6k u · ETA —") painted
// over a live Swarm round: a station 3.6k u away that the arena player cannot fly to. Both owners
// (the HUD marker and the minimap's objective cue) ask one predicate; Adventure keeps its line.
const swarmState = (waypoint) => ({ ...stateFor(waypoint), run: { kind: 'survival', phase: 'active', ruleset: 'swarm' } });

test('a live Swarm run paints no GOAL marker line and no minimap objective cue', () => {
  const waypoint = { kind: 'local', sectorId: CERES, label: 'Helios Prime', pos: { x: 3600, z: 0 } };
  const travel = { distanceWu: 3600, distanceText: '3.6k u', etaText: 'ETA —', etaS: null, closingSpeed: 0 };
  assert.equal(objectiveMarkerLine(swarmState(waypoint), 'Helios Prime', travel), null,
    'the Swarm round owns the only objective readout; no campaign goal line draws');
  assert.equal(resolveMinimapObjective(swarmState(waypoint)), null,
    'the minimap points at no campaign station inside a Swarm round');
});

test('Adventure keeps the same goal line and minimap cue the Swarm gate removed', () => {
  const waypoint = { kind: 'local', sectorId: CERES, label: 'Helios Prime', pos: { x: 3600, z: 0 } };
  const state = stateFor(waypoint);
  const travel = objectiveTravelReadout(state, waypoint);
  assert.match(objectiveMarkerLine(state, 'Helios Prime', travel), /^GOAL · HELIOS PRIME · /);
  assert.deepEqual(resolveMinimapObjective(state).waypointPos, waypoint.pos);
});

