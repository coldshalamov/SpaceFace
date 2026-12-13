// The chart draws the way to a tracked off-sector objective with one dashed line when no
// course is plotted to it. Drives the live producer (`activeMapGoal` over a tracked mission
// / plotted route) into `chartObjectiveLinePoints`; nothing here hand-builds the goal the
// helper is asked about. The screen points are the draw's own inputs (sector tokens on the
// galaxy frame), supplied as a plain map like `_drawGalaxy` projects.
import test from 'node:test';
import assert from 'node:assert/strict';
import { activeMapGoal, chartScreen } from '../src/ui/chart/chartScreen.js';
import { chartObjectiveLinePoints } from '../src/ui/chart/chartObjective.js';
import { createSimulation } from '../src/core/sim.js';
import { world } from '../src/systems/world.js';
// The level draws live on the chart's marks stage (src/ui/chart/chartMarks.js); a fixture's stubs of
// stage methods ride over onto the stage the fixture paints through.
const STAGE_STUBS = ['_placeLabels', '_paintLabels', '_drawEdgeScale', '_drawLocalPreview', '_drawGalaxyPreview', '_edgeScaleReservedRect'];
const marksOf = (chart) => { const marks = chart._markStage(); for (const key of STAGE_STUBS) if (Object.hasOwn(chart, key)) marks[key] = chart[key]; return marks; };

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

test('mission layer only: a plotted course to the goal does not suppress the line (the Hand beam is layer-off)', () => {
  const state = baseState({
    ui: { trackedMissionId: 'm_far' },
    missions: { active: [trackedAway] },
    nav: { waypoint: null, route: { legs: [{ from: HOME, to: AWAY }] } },
  });
  assert.equal(activeMapGoal(state).sectorId, AWAY);
  assert.deepEqual(
    lineFor(state, { routeLayer: false, missionLayer: true }),
    [shipPoint, screenOf.get(AWAY)],
    'with the route layer off nothing else shows the way, so the dashed line must draw',
  );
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

// ---------------------------------------------------------------------------
// Headless draw probe (the ceres-arrival-story pattern): a real simulation
// state, the real galaxy screen object, and the real `_drawGalaxy` — against
// a recording canvas instead of a browser. This proves the dashed stroke
// itself is issued by the draw, not merely that the pure helper returns
// points. Camera, projection and the goal producer are all the live ones;
// only the canvas surface is faked, and it records dash + path + style at
// every stroke.
// ---------------------------------------------------------------------------

function recordingCanvas() {
  const strokes = [];
  const props = {};
  let dash = [];
  let path = [];
  const grad = { addColorStop() {} };
  const g = new Proxy({}, {
    get(_target, key) {
      if (key in props) return props[key];
      switch (key) {
        case 'measureText': return (text) => ({ width: String(text).length * 6 });
        case 'createLinearGradient':
        case 'createRadialGradient': return () => grad;
        case 'setLineDash': return (d) => { dash = Array.from(d || []); };
        case 'beginPath': return () => { path = []; };
        case 'moveTo': return (x, y) => { path.push({ x, y }); };
        case 'lineTo': return (x, y) => { path.push({ x, y }); };
        case 'stroke': return () => strokes.push({
          dash: [...dash],
          style: props.strokeStyle,
          lineWidth: props.lineWidth,
          path: path.map((p) => ({ ...p })),
        });
        default: return () => {};
      }
    },
    set(_target, key, value) { props[key] = value; return true; },
  });
  return { g, strokes };
}

function galaxyScene({ route = null } = {}) {
  const sim = createSimulation({ seed: 47, systems: [{ ...world, update() {} }], updateOrder: [] });
  const s = sim.state;
  s.mode = 'flight';
  s.run.kind = 'adventure';
  s.world.currentSectorId = HOME;
  s.world.discovery = {
    ...(s.world.discovery || {}),
    [HOME]: { discovered: true, visited: true },
    [AWAY]: { discovered: true, visited: true },
  };
  s.missions.active = [...(s.missions.active || []), { ...trackedAway }];
  s.ui.trackedMissionId = 'm_far';
  s.nav.waypoint = null;
  s.nav.route = route;
  const W = 1440;
  const H = 900;
  const canvas = { width: W, height: H, setAttribute() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: W, height: H, right: W, bottom: H }) };
  const chart = Object.create(chartScreen);
  Object.assign(chart, {
    _ctx: { state: s, bus: sim.bus, registry: sim.registry },
    _clickTargets: [],
    _layers: { route: true, mission: true, market: true, discovery: true, faction: true, events: true, security: true, hazard: true, holdings: true, traffic: false },
    _cams: { galaxy: { cx: 0, cy: 0, zoom: 1 }, system: { cx: 0, cy: 0, zoom: 1.5 }, local: { cx: 0, cy: 0, zoom: 1.5 } },
    _canvas: canvas, _dpr: 1, _root: null,
    _drawSensorLattice() {}, _drawLocalPreview() {}, _drawEdgeScale() {},
    _placeLabels: () => [], refresh() {}, _updateEngageControl() {}, _updateRailSections() {},
    _updatePlotControl() {}, _updateNavFoot() {}, _syncFramingControls() {}, _updateRibbon() {},
  });
  // A plotted course already drawn in (progress complete), so the Hand beam
  // really paints its full home→goal path in the suppressed case below.
  if (route) chart._lastRouteDest = AWAY;
  const { g, strokes } = recordingCanvas();
  chart.onShow(chart._ctx);
  chart._clickTargets = [];
  marksOf(chart)._drawGalaxy(g, s, W, H);
  return { sim, s, chart, strokes, close() { chart.onHide?.(); sim.dispose(); } };
}

const near = (a, b, tol) => Math.hypot(a.x - b.x, a.y - b.y) <= tol;
const isDashed66 = (stroke) => stroke.dash.length === 2 && stroke.dash[0] === 6 && stroke.dash[1] === 6;

test('probe: real galaxy draw strokes the [6,6] dashed line ship→goal for a tracked off-sector objective', () => {
  const f = galaxyScene();
  try {
    assert.equal(activeMapGoal(f.s).sectorId, AWAY, 'live producer: tracked goal is off-sector');
    assert.equal(f.s.nav.route, null, 'nothing plotted');
    const homePt = f.chart._galaxyScreen.get(HOME);
    const awayPt = f.chart._galaxyScreen.get(AWAY);
    assert.ok(homePt && awayPt, 'live projection placed both sector tokens');
    const dashed = f.strokes.filter(isDashed66);
    assert.equal(dashed.length, 1, `exactly one [6,6] dashed stroke drawn (saw ${dashed.length})`);
    const [stroke] = dashed;
    assert.equal(stroke.style, '#f2b950', 'objective colour');
    assert.equal(stroke.lineWidth, 2, '2 px');
    assert.equal(stroke.path.length, 2, 'straight two-point polyline');
    assert.ok(near(stroke.path[0], homePt, 80), `ship end at the home token (${JSON.stringify(stroke.path[0])} vs ${JSON.stringify(homePt)})`);
    assert.ok(near(stroke.path[1], awayPt, 1), `goal end at the goal sector token (${JSON.stringify(stroke.path[1])} vs ${JSON.stringify(awayPt)})`);
    assert.equal(f.s.nav.route, null, 'drawing the way never plots a course');
  } finally { f.close(); }
});

test('probe: real galaxy draw draws no [6,6] dashed line when a plotted route already reaches the goal (route layer on)', () => {
  const route = { legs: [{ from: HOME, to: AWAY, fuel: 10 }] };
  const f = galaxyScene({ route });
  try {
    assert.equal(activeMapGoal(f.s).sectorId, AWAY, 'live producer: tracked goal is the plotted destination');
    const homePt = f.chart._galaxyScreen.get(HOME);
    const awayPt = f.chart._galaxyScreen.get(AWAY);
    const dashed = f.strokes.filter(isDashed66);
    assert.equal(dashed.length, 0, `no [6,6] dashed stroke drawn (saw ${dashed.length})`);
    // The deferral is real: the Hand beam itself painted home→goal, undashed.
    const beam = f.strokes.find((stroke) => !isDashed66(stroke) && stroke.path.length === 2
      && near(stroke.path[0], homePt, 1) && near(stroke.path[1], awayPt, 1));
    assert.ok(beam, 'Hand beam stroke home→goal drawn instead');
  } finally { f.close(); }
});
