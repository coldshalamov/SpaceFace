// The chart opens on your objective: a plain chart open frames the ship and the tracked
// objective together, and the dashed objective route runs through the sectors the
// autopilot would fly (the one preview/plotted chain), with the contamination and
// faction-front reads as layers on the same chart table. Drives the live producers
// (`activeMapGoal` over a tracked mission, the real galaxy screen's onShow camera
// adoption, `contaminationBandFor`'s saved survey note) — nothing hand-builds the goal
// or the framing the assertions read back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { activeMapGoal, buildLocalModel, buildSystemModel, chartScreen } from '../src/ui/chart/chartScreen.js';
import {
  chartObjectiveRoute,
  chartOpenFit,
  CHART_OPEN_LOCAL_SPAN_WU,
  contaminationMarks,
  factionFrontMarks,
} from '../src/ui/chart/chartObjective.js';
import { CHART_LAYERS } from '../src/ui/chart/chartLayers.js';
import { buildChartLegend } from '../src/ui/chart/chartLegend.js';
import { createSimulation } from '../src/core/sim.js';
import { world } from '../src/systems/world.js';
import { setMapOpenIntent, MAP_FOCUS } from '../src/ui/mapAuthority.js';
import { sectorGlobalOrigin } from '../src/data/sectorCoordinates.js';

const HOME = 'sector_helios_prime';
const MID = 'sector_ceres_belt';
const AWAY = 'sector_tethys_junction';

const trackedAway = {
  id: 'm_far', status: 'active', type: 'cargo_delivery', title: 'Deliver to Tethys',
  destStationId: 'station_tethys', destSectorId: AWAY,
};

test('plain chart open frames the ship and the tracked objective together', () => {
  const sim = createSimulation({ seed: 47, systems: [{ ...world, update() {} }], updateOrder: [] });
  const s = sim.state;
  let chart = null;
  try {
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
    s.nav.route = null;

    const W = 1440;
    const H = 900;
    const canvas = { width: W, height: H, setAttribute() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: W, height: H, right: W, bottom: H }) };
    chart = Object.create(chartScreen);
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

    assert.equal(activeMapGoal(s).sectorId, AWAY, 'live producer: tracked goal is off-sector');
    setMapOpenIntent(s, { focus: MAP_FOCUS.GALAXY, source: 'keyboard' });
    chart.onShow(chart._ctx);

    const homeOrigin = sectorGlobalOrigin(HOME);
    const awayOrigin = sectorGlobalOrigin(AWAY);
    const camera = chart._camera;
    assert.ok(camera, 'onShow adopted a unified camera');
    assert.ok(
      Math.abs(camera.focusGlobal.x - (homeOrigin.x + awayOrigin.x) / 2) < 1,
      `camera centres between ship sector and objective sector (focus ${camera.focusGlobal.x},${camera.focusGlobal.z})`,
    );
    assert.ok(
      Math.abs(camera.focusGlobal.z - (homeOrigin.z + awayOrigin.z) / 2) < 1,
      'camera centres between the two points on z too',
    );
    const spanNeeded = Math.max(
      Math.abs(awayOrigin.x - homeOrigin.x),
      Math.abs(awayOrigin.z - homeOrigin.z),
    );
    assert.ok(camera.spanWU >= spanNeeded, `span ${camera.spanWU} frames both points (needs ${spanNeeded})`);
    assert.equal(s.nav.route, null, 'framing the objective never plots a course');
  } finally {
    if (chart) chart.onHide?.();
    sim.dispose();
  }
});

test('objective route polyline runs through the preview sectors to the goal', () => {
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 10, z: 20 } };
  const state = {
    playerId: 1,
    entities: new Map([[1, player]]),
    entityList: [player],
    world: { currentSectorId: HOME },
    ui: { trackedMissionId: 'm_far' },
    nav: { waypoint: null, route: null },
    missions: { active: [{ ...trackedAway }] },
  };
  const screenOf = new Map([
    [HOME, { x: 100, y: 200 }],
    [MID, { x: 250, y: 150 }],
    [AWAY, { x: 400, y: 80 }],
  ]);
  const record = chartObjectiveRoute({
    goal: activeMapGoal(state),
    currentSectorId: HOME,
    route: null,
    routeSectorIds: [HOME, MID, AWAY],
    routeLayer: true,
    missionLayer: true,
    shipPoint: { x: 112, y: 188 },
    pointForSector: screenOf,
  });
  assert.ok(record, 'a tracked off-sector objective has a route record');
  assert.deepEqual(record.points, [{ x: 112, y: 188 }, screenOf.get(MID), screenOf.get(AWAY)],
    'polyline runs ship -> intermediate sector -> goal, the line flown in flight');
  assert.deepEqual(record.sectorIds, [HOME, MID, AWAY]);
  assert.equal(record.hops, 2);
  assert.equal(record.estimate, '2 Jumps (Fuel unavailable)');
  assert.equal(record.straight, false);
  assert.equal(record.marker.sectorId, AWAY);
  assert.equal(record.marker.missionId, 'm_far');

  const straight = chartObjectiveRoute({
    goal: activeMapGoal(state),
    currentSectorId: HOME,
    route: null,
    routeLayer: true,
    missionLayer: true,
    shipPoint: { x: 112, y: 188 },
    pointForSector: screenOf,
  });
  assert.deepEqual(straight.points, [{ x: 112, y: 188 }, screenOf.get(AWAY)],
    'with no charted path the dashed way still points straight at the goal');
  assert.equal(straight.straight, true);
});

test('contamination and faction fronts are layers on the chart table; no-objective fit sits on the ship', () => {
  const layerIds = CHART_LAYERS.map((l) => l.id);
  assert.ok(layerIds.includes('contamination'), 'contamination layer registered');
  assert.ok(layerIds.includes('faction-fronts'), 'faction-front layer registered');
  const legendKinds = buildChartLegend().map((row) => row.markKind);
  assert.ok(legendKinds.includes('contamination-heavy'), 'legend names the contamination mark');
  assert.ok(legendKinds.includes('front'), 'legend names the front mark');

  const surveyed = {
    world: { alienEcology: { mapKnowledge: { [HOME]: { band: 'heavy' } } } },
  };
  const contamination = contaminationMarks(null, 'system', null, { state: surveyed });
  const heavy = contamination.find((m) => m.sectorId === HOME);
  assert.ok(heavy, 'the surveyed sector carries a contamination mark');
  assert.equal(heavy.markKind, 'contamination-heavy');
  assert.equal(heavy.layerId, 'contamination');
  assert.equal(contaminationMarks(null, 'system', null, { state: { world: {} } }).length, 0,
    'unsurveyed space shows no contamination mark');

  const frontModel = {
    featuresForBand: () => [{
      id: `front:${HOME}|${AWAY}`, kind: 'front', name: 'faction_a / faction_b',
      x: 12, z: 34, radius: 0, sectorId: HOME, factionId: 'faction_a',
      fromSectorId: HOME, toSectorId: AWAY,
    }],
  };
  const fronts = factionFrontMarks(frontModel, 'system', null, {});
  assert.equal(fronts.length, 1);
  assert.equal(fronts[0].markKind, 'front');
  assert.equal(fronts[0].layerId, 'faction-fronts');

  const onShip = chartOpenFit({ ship: { x: 40, z: -8 } });
  assert.deepEqual(onShip.focusGlobal, { x: 40, z: -8 }, 'no objective: opens on the ship');
  assert.equal(onShip.spanWU, CHART_OPEN_LOCAL_SPAN_WU, 'no objective: local zoom');
  assert.equal(onShip.hasObjective, false);
});

test('the real chart builders paint the sector-clock mark: system points and local circuit sites', () => {
  const sim = createSimulation({ seed: 47, systems: [{ ...world, update() {} }], updateOrder: [] });
  const s = sim.state;
  try {
    s.mode = 'flight';
    s.run.kind = 'adventure';
    s.world.currentSectorId = HOME;
    s.world.discovery = { ...(s.world.discovery || {}), [HOME]: { discovered: true, visitedCount: 1 } };
    s.simTime = 1420;

    const system = buildSystemModel(s, HOME);
    const point = system.points.find((p) => p.id === 'world-event:helios_candle_barge:2');
    assert.ok(point, 'system chart carries the live candle-barge mark');
    assert.equal(point.poiType, 'world_event');
    assert.equal(point.name, 'Candle barge · give way', 'the mark reads its clock words on the chart');
    assert.equal(point.sectorId, HOME);
    assert.ok(Number.isFinite(point.x) && Number.isFinite(point.z), 'the mark sits at a world place');

    const local = buildLocalModel(s, () => false);
    const site = local.circuitSites.find((p) => p.id === 'world-event:helios_candle_barge:2');
    assert.ok(site, 'local chart carries the same live mark');
    assert.equal(site.name, 'Candle barge · give way');

    s.simTime = 1000;
    const quiet = buildSystemModel(s, HOME);
    assert.ok(!quiet.points.some((p) => String(p.id).startsWith('world-event:')),
      'off the clock, no world-event mark paints');
  } finally {
    sim.dispose();
  }
});
