// fh2-d-chart-layers: the seven chart layers over the live world model.
//
// Driven through the live producers: a real GameState booted by core + world
// newGame (the seam test/chart-renderer.test.mjs boots), rocks / a wreck / a
// pickup / hostile and allied traffic spawned through the live spawn seam, the
// model refreshed from that snapshot with the screen's isHostile hook shape,
// and sensor tracks observed exactly as galaxyMap._syncLocalIntel observes
// them. Layers are then read at each band through a camera zoom.

import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { core } from '../src/core/coreSystem.js';
import { world as worldSystem } from '../src/systems/world.js';
import { ChartWorldModel } from '../src/ui/chart/chartWorldModel.js';
import { ChartCamera } from '../src/ui/chart/chartCamera.js';
import { ChartView } from '../src/ui/chart/chartView.js';
import { CHART_LAYERS, chartLayerById, collectChartMarks } from '../src/ui/chart/chartLayers.js';
import { WORLD_EVENT_BY_ID, worldEventLeadPos } from '../src/data/worldEvents.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import {
  assertChartLegendComplete, buildChartLegend, chartLegendGaps, chartLegendHtml, chartLegendRowsForBand,
} from '../src/ui/chart/chartLegend.js';
import { buildLocalModel, buildSystemModel } from '../src/ui/chart/chartScreen.js';

const HELIOS = 'sector_helios_prime';

function bootWorld(seed = 31) {
  const state = createGameState(seed);
  state.mode = 'flight';
  state.meta.seed = seed;
  const bus = createBus();
  const helpers = {};
  const ctx = { state, bus, helpers, registry: null };
  core.init(ctx);
  const player = helpers.spawnEntity({
    type: 'ship',
    pos: { x: 120, z: -40 },
    radius: 4,
    mass: 12,
    hull: 100,
    hullMax: 100,
    collides: true,
  });
  state.playerId = player.id;
  player.isPlayer = true;
  player.team = 1;
  player.vel = player.vel || { x: 0, z: 0 };
  player.flags = player.flags || { boosting: false, docked: false, invuln: false, collides: true };
  const world = Object.assign(Object.create(worldSystem), {});
  world.init(ctx);
  world.newGame();
  state.world.currentSectorId = HELIOS;
  return { state, helpers, player };
}

function stubContext() {
  const gradient = { addColorStop() {} };
  return {
    save() {}, restore() {}, beginPath() {}, arc() {}, fill() {}, stroke() {},
    fillRect() {}, strokeRect() {}, moveTo() {}, lineTo() {}, closePath() {},
    fillText() {}, setLineDash() {}, translate() {}, rotate() {},
    drawImage() {}, createRadialGradient() { return gradient; },
    createLinearGradient() { return gradient; }, measureText() { return { width: 10 }; },
  };
}

function seededChart(seed = 31) {
  const { state, helpers, player } = bootWorld(seed);
  const rock = helpers.spawnEntity({
    type: 'asteroid',
    pos: { x: player.pos.x + 300, z: player.pos.z + 120 },
    radius: 18,
  });
  const wreck = helpers.spawnEntity({
    type: 'wreck',
    pos: { x: player.pos.x - 200, z: player.pos.z + 80 },
    radius: 10,
  });
  const pickup = helpers.spawnEntity({
    type: 'pickup',
    pos: { x: player.pos.x + 60, z: player.pos.z - 90 },
    radius: 6,
  });
  const hostileTraffic = helpers.spawnEntity({
    type: 'ship',
    team: 2,
    pos: { x: player.pos.x + 500, z: player.pos.z + 40 },
    vel: { x: 10, z: 0 },
    rot: 0,
    data: { name: 'Reaver', hostile: true },
    factionId: 'faction_outlaw',
  });
  const alliedTraffic = helpers.spawnEntity({
    type: 'ship',
    team: 1,
    pos: { x: player.pos.x - 420, z: player.pos.z - 60 },
    vel: { x: -5, z: 0 },
    rot: 0,
    data: { name: 'Wingmate', hostile: false },
    factionId: 'faction_scn',
  });
  assert.ok(rock && wreck && pickup && hostileTraffic && alliedTraffic, 'live spawns landed');

  const model = new ChartWorldModel();
  model.refresh(state, { isHostile: (e) => !!(e.data && e.data.hostile) });
  // Sensor tracks observed the way the chart screen observes them.
  const nowS = Math.max(0, Number(state.simTime) || 0);
  for (const [entity, hostile] of [[hostileTraffic, true], [alliedTraffic, false]]) {
    model.observeContact({
      id: entity.id, type: 'ship', name: (entity.data && entity.data.name) || 'contact',
      factionId: entity.factionId || null, hostile,
      pos: entity.pos, vel: entity.vel, rot: entity.rot, radius: entity.radius,
    }, { timeS: nowS, source: 'chart-sensor' });
  }
  model.observeContact({
    id: 'drifter-1', type: 'ship', name: 'Drifter', factionId: 'faction_free',
    hostile: false, pos: { x: player.pos.x + 640, z: player.pos.z - 200 },
    vel: { x: 0, z: 0 }, rot: 0, radius: 5,
  }, { timeS: nowS, source: 'chart-sensor' });
  return { state, helpers, player, model, rock, wreck, pickup, hostileTraffic, alliedTraffic };
}

const OPTS = { playerFactionId: 'faction_scn' };

test('each chart layer draws at its band and not outside it, through the live model', () => {
  const { model, rock, wreck, hostileTraffic } = seededChart();

  assert.deepEqual(CHART_LAYERS.map((l) => l.id), [
    'terrain', 'contamination', 'faction-fronts', 'rock-fields', 'stations', 'hazards', 'wrecks-pickups', 'traffic', 'contacts', 'rumours', 'lane-chatter', 'convoy-raids', 'world-events', 'race-gates', 'unique-wrecks', 'pallas-cache', 'vesta-cache', 'trade', 'careers',
  ]);

  // Band from the camera zoom alone (system / mid / local), as the view passes it.
  const system = collectChartMarks(model, null, { zoom: 1 }, OPTS);
  const mid = collectChartMarks(model, null, { zoom: 2.4 }, OPTS);
  const local = collectChartMarks(model, null, { zoom: 3.2 }, OPTS);
  const kinds = (marks) => marks.map((m) => m.markKind);
  const byLayer = (marks, layerId) => marks.filter((m) => m.layerId === layerId);

  // System band: terrain and stations only. Stations carry their shape but not
  // yet their name; everything closer-in stays off the chart.
  assert.ok(byLayer(system, 'terrain').some((m) => m.markKind === 'sector' && m.sectorId === HELIOS), 'Helios basin at system band');
  assert.ok(byLayer(system, 'terrain').some((m) => m.markKind === 'lane'), 'lanes at system band');
  const heliosStation = byLayer(system, 'stations').find((m) => m.name === 'Helios Station');
  assert.ok(heliosStation, 'Helios Station at system band');
  assert.equal(heliosStation.showLabel, false, 'station name waits for the closer zoom');
  assert.equal(byLayer(mid, 'stations').find((m) => m.name === 'Helios Station').showLabel, true, 'station named at mid band');
  assert.deepEqual(byLayer(system, 'rock-fields'), [], 'no rock fields at system band');
  assert.deepEqual(byLayer(system, 'hazards'), [], 'no hazards at system band');
  assert.deepEqual(byLayer(system, 'wrecks-pickups'), [], 'no wrecks at system band');
  assert.deepEqual(byLayer(system, 'traffic'), [], 'no traffic at system band');
  assert.deepEqual(byLayer(system, 'contacts'), [], 'no contacts at system band');

  // Mid band: rock-field outlines and hazards join; individual rocks, wrecks,
  // traffic and remembered contacts still wait for local.
  assert.ok(byLayer(mid, 'rock-fields').some((m) => m.markKind === 'rockfield' && m.sectorId === HELIOS && m.count > 0), 'Helios rock field at mid band');
  assert.ok(byLayer(mid, 'hazards').some((m) => m.markKind === 'hazard'), 'a hazard zone at mid band');
  assert.ok(!kinds(mid).includes('rock'), 'individual rocks wait for local');
  assert.deepEqual(byLayer(mid, 'wrecks-pickups'), [], 'no wrecks at mid band');
  assert.deepEqual(byLayer(mid, 'traffic'), [], 'no traffic at mid band');
  assert.deepEqual(byLayer(mid, 'contacts'), [], 'no contacts at mid band');

  // Local band: the spawned rock, wreck and pickup, hostile and allied traffic
  // told apart by stance, and the three remembered contacts by their mark kind.
  assert.ok(byLayer(local, 'rock-fields').some((m) => m.markKind === 'rock' && String(m.featureId).endsWith(`:${rock.id}`)), 'spawned rock at local band');
  assert.ok(byLayer(local, 'wrecks-pickups').some((m) => m.markKind === 'wreck' && String(m.featureId).endsWith(`:${wreck.id}`)), 'spawned wreck at local band');
  assert.ok(byLayer(local, 'wrecks-pickups').some((m) => m.markKind === 'pickup'), 'spawned pickup at local band');
  const traffic = byLayer(local, 'traffic');
  assert.equal(traffic.find((m) => String(m.featureId).endsWith(`:${hostileTraffic.id}`)).stance, 'hostile', 'hostile traffic reads hostile');
  assert.equal(traffic.find((m) => m.name === 'Wingmate').stance, 'friendly', 'allied traffic reads friendly');
  const contacts = byLayer(local, 'contacts');
  assert.ok(contacts.some((m) => m.markKind === 'contact-hostile'), 'hostile contact mark');
  assert.ok(contacts.some((m) => m.markKind === 'contact-friendly'), 'allied contact mark');
  assert.ok(contacts.some((m) => m.markKind === 'contact-neutral' && m.name === 'Drifter'), 'neutral contact mark');

  // Every mark is a focusable target for the input job, and cumulative: what
  // the system band draws is still there close in.
  for (const marks of [system, mid, local]) {
    for (const mark of marks) {
      assert.equal(mark.focusable, true, `${mark.markKind} is focusable`);
      assert.ok(mark.focusId, `${mark.markKind} carries its focus id`);
      assert.ok(CHART_LAYERS.some((l) => l.id === mark.layerId), `${mark.markKind} comes from a registered layer`);
    }
  }
  assert.ok(kinds(local).includes('sector') && kinds(local).includes('station'), 'outer bands stay visible close in');

  // The legend is generated from the same table: complete by construction, and
  // it names every mark kind emitted at any band.
  assert.equal(assertChartLegendComplete(), true);
  const rows = buildChartLegend();
  assert.deepEqual(rows.map((r) => r.markKind), CHART_LAYERS.flatMap((l) => l.legend.map((r) => r.markKind)));
  assert.deepEqual(chartLegendGaps([...system, ...mid, ...local]), [], 'no emitted mark lacks a legend row');
  assert.ok(chartLegendRowsForBand('system').every((r) => r.band === 'system'), 'system-band legend names only system marks');
  assert.ok(chartLegendRowsForBand('local').length > chartLegendRowsForBand('system').length, 'local legend names the close marks too');
  const legendHtml = chartLegendHtml(rows);
  assert.ok(legendHtml.includes('data-chart-mark="station"') && legendHtml.includes('Station'), 'legend HTML names the station mark');
  assert.ok(legendHtml.includes('data-chart-mark="contact-hostile"'), 'legend HTML names hostile contacts');
  assert.ok(legendHtml.includes('data-chart-mark="hazard"'), 'legend HTML names hazards');
});

test('contacts obey the nebula veil and sensor-range memory rules from contactVisibility', () => {
  const { state, player, model } = seededChart(41);
  const nowS = Math.max(0, Number(state.simTime) || 0);
  const ghostPos = { x: player.pos.x + 2600, z: player.pos.z };
  model.observeContact({
    id: 'veil-contact', type: 'ship', name: 'Veiled Runner', factionId: 'faction_free',
    hostile: false, pos: ghostPos, vel: { x: 0, z: 0 }, rot: 0, radius: 5,
  }, { timeS: nowS, source: 'chart-sensor' });

  // Inside a nebula of this sector, a contact past 45% of radar range (4000)
  // ghosts: present, but with no identity. Past 75% it vanishes.
  state.ui = state.ui || {};
  state.ui.radarRange = 4000;
  state.ui.hazardRead = { type: 'nebula', sectorId: HELIOS };
  let marks = collectChartMarks(model, 'local', null, { ...OPTS, state, player, layerIds: ['contacts'] })
    .filter((m) => m.featureId === 'veil-contact');
  assert.equal(marks.length, 1, 'ghost contact still listed');
  assert.equal(marks[0].ghost, true);
  assert.equal(marks[0].name, null, 'ghost carries no identity');
  assert.equal(marks[0].label, 'Contact');

  model.observeContact({
    id: 'veil-contact', type: 'ship', name: 'Veiled Runner', factionId: 'faction_free',
    hostile: false, pos: { x: player.pos.x + 3600, z: player.pos.z }, vel: { x: 0, z: 0 }, rot: 0, radius: 5,
  }, { timeS: nowS, source: 'chart-sensor' });
  marks = collectChartMarks(model, 'local', null, { ...OPTS, state, player, layerIds: ['contacts'] })
    .filter((m) => m.featureId === 'veil-contact');
  assert.equal(marks.length, 0, 'contact past the veil hide fraction vanishes');

  // Charted marks are not sensed: Helios Station keeps its mark in the veil.
  const stations = collectChartMarks(model, 'local', null, { ...OPTS, state, player, layerIds: ['stations'] });
  assert.ok(stations.some((m) => m.name === 'Helios Station'), 'charted station reads through the veil');

  // Out of the nebula the same contact reads with its name again.
  state.ui.hazardRead = null;
  model.observeContact({
    id: 'veil-contact', type: 'ship', name: 'Veiled Runner', factionId: 'faction_free',
    hostile: false, pos: ghostPos, vel: { x: 0, z: 0 }, rot: 0, radius: 5,
  }, { timeS: nowS, source: 'chart-sensor' });
  marks = collectChartMarks(model, 'local', null, { ...OPTS, state, player, layerIds: ['contacts'] })
    .filter((m) => m.featureId === 'veil-contact');
  assert.equal(marks.length, 1);
  assert.equal(marks[0].ghost, false);
  assert.equal(marks[0].name, 'Veiled Runner');
});

test('the chart view paints its live marks from the layers at local zoom only', () => {
  const { state, player, model } = seededChart(7);
  void state;
  const view = new ChartView();
  const viewport = { x: 0, y: 0, width: 1200, height: 800 };

  const close = new ChartCamera({
    focusGlobal: { x: player.pos.x, z: player.pos.z }, spanWU: 3000, reducedMotion: true,
  });
  const localStats = view.draw(stubContext(), { model, camera: close, viewport });
  assert.equal(localStats.bands.local, 1, 'local band owns the close view');
  assert.ok(localStats.liveMarks >= 3, `traffic/wreck/pickup live marks painted (${localStats.liveMarks})`);

  const wide = new ChartCamera({ focusGlobal: { x: 0, z: 0 }, spanWU: 40960, reducedMotion: true });
  const wideStats = view.draw(stubContext(), { model, camera: wide, viewport });
  assert.equal(wideStats.liveMarks, 0, 'no live marks at the wide band');
});

test('world events layer reads the sector clock: live mark at its place, none before, none unreached', () => {
  const layer = chartLayerById('world-events');
  assert.ok(layer, 'world-events layer registered');
  assert.equal(layer.marks, undefined, 'no layer exposes its raw producer — marksFor is the only door');
  const clockState = (simTime) => ({ simTime, world: { currentSectorId: 'sector_helios_prime', discovery: {} } });
  const marksAt = (simTime, sectorId) => layer.marksFor(null, 'system', null, {
    state: clockState(simTime),
    sectorId,
  });

  const live = marksAt(1420, 'sector_helios_prime');
  assert.equal(live.length, 1, 'one Helios event is live at 1420');
  assert.equal(live[0].label, 'Candle barge · give way');
  assert.equal(live[0].featureId, 'world-event:helios_candle_barge:2');
  const expected = sectorLocalToGlobalForSector(
    worldEventLeadPos(WORLD_EVENT_BY_ID.helios_candle_barge, 1420), 'sector_helios_prime');
  assert.equal(live[0].x, expected.x, 'mark sits where the barge leads');
  assert.equal(live[0].z, expected.z, 'mark sits where the barge leads');

  assert.deepEqual(marksAt(1000, 'sector_helios_prime'), [], 'no event on the clock at 1000');
  assert.deepEqual(marksAt(1420, 'sector_vesta_forge'), [], 'an unreached sector shows no events');

  // The production collector reaches the same mark: this is the fn the
  // minimap and the chart view collect through, with their layer lists.
  const collected = collectChartMarks(null, 'system', null, {
    layerIds: ['world-events'],
    state: clockState(1420),
    sectorId: 'sector_helios_prime',
  });
  assert.equal(collected.length, 1, 'collectChartMarks reaches the live world-event mark');
  assert.equal(collected[0].featureId, 'world-event:helios_candle_barge:2');
  assert.equal(collected[0].label, 'Candle barge · give way');
});

test('the chart view paints the world-event live mark when the caller state clock is supplied', () => {
  const { state, model } = seededChart(7);
  state.simTime = 1420;
  const view = new ChartView();
  const viewport = { x: 0, y: 0, width: 1200, height: 800 };
  const at = sectorLocalToGlobalForSector(
    worldEventLeadPos(WORLD_EVENT_BY_ID.helios_candle_barge, 1420), 'sector_helios_prime');
  const camera = new ChartCamera({ focusGlobal: { x: at.x, z: at.z }, spanWU: 3000, reducedMotion: true });

  const withoutState = view.draw(stubContext(), { model, camera, viewport });
  const withState = view.draw(stubContext(), { model, camera, viewport, state });
  assert.equal(withState.liveMarks, withoutState.liveMarks + 1,
    'the clock mark paints beside traffic/wrecks only when state reaches the collector');
});

test('the Events switch gates the world-event live mark in the chart view paint', () => {
  const { state, model } = seededChart(7);
  state.simTime = 1420;
  const view = new ChartView();
  const viewport = { x: 0, y: 0, width: 1200, height: 800 };
  const at = sectorLocalToGlobalForSector(
    worldEventLeadPos(WORLD_EVENT_BY_ID.helios_candle_barge, 1420), HELIOS);
  const camera = new ChartCamera({ focusGlobal: { x: at.x, z: at.z }, spanWU: 3000, reducedMotion: true });

  const on = view.draw(stubContext(), { model, camera, viewport, state, layers: { events: true } });
  const off = view.draw(stubContext(), { model, camera, viewport, state, layers: { events: false } });
  assert.equal(on.liveMarks, off.liveMarks + 1,
    'Events on paints the clock mark; Events off leaves the same paint without it');
});

test('the Events switch gates world-event points in the system and local models', () => {
  const { state } = seededChart(7);
  state.simTime = 1420;
  const isWorldEvent = (p) => p && p.poiType === 'world_event';

  const sysOn = buildSystemModel(state, HELIOS);
  const sysOff = buildSystemModel(state, HELIOS, { events: false });
  assert.ok((sysOn.points || []).some(isWorldEvent),
    'system model carries the world-event point by default (Events on)');
  assert.ok(!(sysOff.points || []).some(isWorldEvent),
    'system model drops the world-event point when Events is off');

  const localOn = buildLocalModel(state, null);
  const localOff = buildLocalModel(state, null, { events: false });
  assert.ok((localOn.circuitSites || []).some(isWorldEvent),
    'local model carries the world-event site by default (Events on)');
  assert.ok(!(localOff.circuitSites || []).some(isWorldEvent),
    'local model drops the world-event site when Events is off');
});
