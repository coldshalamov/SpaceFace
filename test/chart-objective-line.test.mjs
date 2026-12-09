// The chart draws the way to a tracked off-sector objective with one dashed line when no
// course is plotted to it. Drives the live producer (`activeMapGoal` over a tracked mission
// / plotted route) into `chartObjectiveLinePoints`; nothing here hand-builds the goal the
// helper is asked about. The screen points are the draw's own inputs (sector tokens on the
// galaxy frame), supplied as a plain map like `_drawGalaxy` projects.
import test from 'node:test';
import assert from 'node:assert/strict';
import { activeMapGoal } from '../src/ui/galaxyMap.js';
import { chartObjectiveLinePoints } from '../src/ui/map/chartObjectiveLine.js';

const HOME = 'sector_helios_prime';
const AWAY = 'sector_tethys_junction';
const screenOf = new Map([
  [HOME, { x: 100, y: 200 }],
  [AWAY, { x: 400, y: 80 }],
]);
const shipPoint = { x: 112, y: 188 };

function baseState(overrides = {}) {
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 10, z: 20 } };
  return {
    playerId: 1,
    entities: new Map([[1, player]]),
    entityList: [player],
    world: { currentSectorId: HOME },
    ui: { trackedMissionId: null },
    nav: { waypoint: null, route: null },
    missions: { active: [] },
    ...overrides,
  };
}

const trackedAway = {
  id: 'm_far', status: 'active', type: 'cargo_delivery', title: 'Deliver to Tethys',
  destStationId: 'station_tethys', destSectorId: AWAY,
};

function lineFor(state, extra = {}) {
  return chartObjectiveLinePoints({
    goal: activeMapGoal(state),
    currentSectorId: state.world.currentSectorId,
    route: state.nav.route,
    routeLayer: true,
    missionLayer: true,
    shipPoint,
    pointForSector: screenOf,
    ...extra,
  });
}

test('tracked off-sector objective with no plotted route draws ship→goal points', () => {
  const state = baseState({
    ui: { trackedMissionId: 'm_far' },
    missions: { active: [trackedAway] },
  });
  assert.equal(activeMapGoal(state).sectorId, AWAY, 'live producer sees the tracked goal off-sector');
  assert.deepEqual(lineFor(state), [shipPoint, screenOf.get(AWAY)]);
  assert.equal(state.nav.route, null, 'drawing the way never plots a course');
});

test('no objective tracked draws no line', () => {
  const state = baseState();
  assert.equal(activeMapGoal(state), null, 'live producer has no goal');
  assert.equal(lineFor(state), null);
});

test('a plotted route that already reaches the goal suppresses the dashed line (no double line)', () => {
  const state = baseState({
    ui: { trackedMissionId: 'm_far' },
    missions: { active: [trackedAway] },
    nav: { waypoint: null, route: { legs: [{ from: HOME, to: AWAY }] } },
  });
  assert.equal(activeMapGoal(state).sectorId, AWAY);
  assert.equal(lineFor(state), null, 'the Hand beam already shows this way');
});

test('a goal in the current sector draws no galaxy line (system/local beams own it)', () => {
  const state = baseState({
    ui: { trackedMissionId: 'm_home' },
    missions: { active: [{ ...trackedAway, id: 'm_home', destSectorId: HOME }] },
  });
  assert.equal(lineFor(state), null);
});

test('with both route and mission layers off, the line is gated like the goal ring', () => {
  const state = baseState({
    ui: { trackedMissionId: 'm_far' },
    missions: { active: [trackedAway] },
  });
  assert.equal(lineFor(state, { routeLayer: false, missionLayer: false }), null);
});
