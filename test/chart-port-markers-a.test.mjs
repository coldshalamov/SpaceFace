// fh2-d-chart-port-markers-a: rumours, lane chatter, convoy raids and race gates
// show on the new chart — as layers on the one chart-layer table.
//
// Driven through the live producers: real purchased-shaped frontier rumor records on
// a real GameState (the seam test/frontier-rumor-corroboration.test.mjs boots), a
// pirateRumor zone record keyed exactly as the owner keys it (rumorKey + zonesForSector
// for the lane's own centre), the SWITCHBACK reached/settled reads over state.world /
// state.convoyRaid, and a real authored race course through raceGateGlobals — the same
// conversion racingHud feeds the circuit instrument. Marks are read back through
// collectChartMarks, the table every chart surface collects from.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { createGameState } from '../src/core/gameState.js';
import { normalizeFrontierRumorState } from '../src/data/frontierRumors.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { SECTORS } from '../src/data/sectors.js';
import { zonesForSector } from '../src/data/sectorZones.js';
import { rumorKey } from '../src/systems/pirateRumor.js';
import { SWITCHBACK } from '../src/features/convoyRaid/catalog.js';
import { RACING_CIRCUITS, courseForLevel, raceGateGlobals } from '../src/data/raceLevels.js';
import {
  CHART_LAYERS,
  collectChartMarks,
  createRacingMap,
  formatRaceTime,
} from '../src/ui/chart/chartLayers.js';
import { buildChartLegend, chartLegendGaps } from '../src/ui/chart/chartLegend.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const marksOf = (layerId, band, opts) => collectChartMarks(null, band, null, { ...opts, layerIds: [layerId] });

// ---------------------------------------------------------------------------------------------
// Rumours
// ---------------------------------------------------------------------------------------------

const RUMOR_SECTOR = SECTORS.find((sector) => (sector.pois || []).some((poi) => poi.type === 'cache'));
const RUMOR_TARGET = RUMOR_SECTOR.pois.find((poi) => poi.type === 'cache');

function rumorState() {
  const state = createGameState(51);
  state.world.sectors = Object.fromEntries(SECTORS.map((sector) => [sector.id, { ...sector, owner: sector.factionId }]));
  state.world.frontierRumors = normalizeFrontierRumorState(null);
  return state;
}

let cardSerial = 0;
function rumoredCard(state, dx = 0, dz = 0, radius = 600) {
  const id = `frontier-rumor:station_x:${(cardSerial += 1)}:cache:${RUMOR_TARGET.id}`;
  state.world.frontierRumors.byId[id] = {
    id,
    schemaVersion: 1,
    kind: 'cache',
    kindLabel: 'Cache Tally',
    targetId: RUMOR_TARGET.id,
    targetName: 'unclaimed cache',
    sectorId: RUMOR_SECTOR.id,
    sectorName: RUMOR_SECTOR.name || RUMOR_SECTOR.id,
    sourceStationId: `station_src_${cardSerial}`,
    sourceSectorId: `sector_src_${cardSerial}`,
    bearingCenter: { x: 1000 + dx, z: -800 + dz },
    radius,
    phase: 'rumored',
    text: 'A cargo tally points somewhere.',
  };
  return id;
}

test('a purchased rumor card draws its search ring on the rumours layer, and only with live state', () => {
  const state = rumorState();
  const id = rumoredCard(state);
  const marks = marksOf('rumours', 'system', { state, sectorId: RUMOR_SECTOR.id });
  assert.equal(marks.length, 1);
  assert.equal(marks[0].markKind, 'rumor');
  assert.equal(marks[0].featureId, `rumor:${id}`);
  assert.equal(marks[0].x, 1000);
  assert.equal(marks[0].z, -800);
  assert.equal(marks[0].radius, 600);
  assert.equal(marks[0].name, 'Cache Tally');
  assert.equal(marks[0].sectorId, RUMOR_SECTOR.id);

  // No state, no marks — the layer never invents a ring.
  assert.deepEqual(marksOf('rumours', 'system', { sectorId: RUMOR_SECTOR.id }), []);
  // A resolved card leaves the ring with it.
  state.world.frontierRumors.byId[id].phase = 'resolved';
  assert.deepEqual(marksOf('rumours', 'system', { state, sectorId: RUMOR_SECTOR.id }), []);
});

test('two cards naming the same reach also draw the corroboration patch', () => {
  const state = rumorState();
  rumoredCard(state, -140, 0, 700);
  rumoredCard(state, 140, 0, 700);
  const marks = marksOf('rumours', 'system', { state, sectorId: RUMOR_SECTOR.id });
  assert.equal(marks.filter((m) => m.markKind === 'rumor').length, 2);
  const patch = marks.find((m) => m.markKind === 'rumor-corroboration');
  assert.ok(patch, 'the convergence patch is a mark on the same layer');
  assert.equal(patch.count, 2);
  assert.equal(patch.x, 1000, 'precision-weighted centre of the two rings');
  assert.equal(patch.radius, 700, 'the patch radius is the tightest member ring');
});

// ---------------------------------------------------------------------------------------------
// Lane chatter
// ---------------------------------------------------------------------------------------------

const CERES = 'sector_ceres_belt';
const AMBUSH_LANE = 'zone_ceres_ambush';

function chatterState(overrides = {}) {
  const rec = {
    sectorId: CERES,
    zoneId: AMBUSH_LANE,
    zoneName: 'Belt-Shadow Ambush',
    zoneType: 'ambush_lane',
    heat: 2.4,
    eventCount: 4,
    lossCount: 4,
    lastEventAt: 100,
    lastHeadlineAt: 100,
    headlineCount: 1,
    routeDanger: 0,
    routeConvoy: 0,
    routeFeedbackUntil: 0,
    pirateBaseCandidate: null,
    ...overrides,
  };
  return {
    simTime: 160,
    world: { currentSectorId: CERES, sectors: {}, discovery: {} },
    pirateRumor: { zones: { [rumorKey(rec.sectorId, rec.zoneId)]: rec } },
  };
}

test('a lane the boards flag draws its trouble mark at the lane centre; quiet and cooled lanes draw none', () => {
  const zone = zonesForSector(CERES).find((z) => z.id === AMBUSH_LANE);
  assert.ok(zone && zone.center, 'the authored ambush lane exists with a centre');
  const expected = sectorLocalToGlobalForSector(zone.center, CERES);

  const marks = marksOf('lane-chatter', 'system', { state: chatterState(), sectorId: CERES });
  assert.equal(marks.length, 1);
  assert.equal(marks[0].markKind, 'lane-chatter');
  assert.equal(marks[0].label, 'Belt-Shadow Ambush · 4 LOST');
  assert.equal(marks[0].count, 4);
  assert.equal(marks[0].x, expected.x);
  assert.equal(marks[0].z, expected.z);
  assert.equal(marks[0].radius, zone.radius);

  // Cooled with no suspected nest: the canvas tag is empty, so no mark (the zone
  // record still carries the cooled lines through laneChatterForZone).
  assert.deepEqual(marksOf('lane-chatter', 'system', { state: chatterState({ heat: 0 }), sectorId: CERES }), []);
  // Never flagged: nothing at all.
  assert.deepEqual(
    marksOf('lane-chatter', 'system', { state: chatterState({ heat: 0, lastHeadlineAt: null, headlineCount: 0 }), sectorId: CERES }),
    [],
  );
});

// ---------------------------------------------------------------------------------------------
// Convoy raid (SWITCHBACK)
// ---------------------------------------------------------------------------------------------

test('the coupled-freight departure shows once the belt is reached, settled wording after a receipt', () => {
  const unreached = { world: { currentSectorId: 'sector_helios_prime', discovery: {} }, convoyRaid: { receipts: [] } };
  assert.deepEqual(marksOf('convoy-raids', 'system', { state: unreached, sectorId: SWITCHBACK.sectorId }), []);

  const reached = { world: { currentSectorId: SWITCHBACK.sectorId, discovery: {} }, convoyRaid: { receipts: [] } };
  const marks = marksOf('convoy-raids', 'system', { state: reached, sectorId: SWITCHBACK.sectorId });
  assert.equal(marks.length, 1);
  assert.equal(marks[0].markKind, 'convoy-raid');
  assert.equal(marks[0].featureId, 'switchback_freight_departure');
  assert.equal(marks[0].label, 'Freight switchback — coupled hauler');
  const origin = sectorLocalToGlobalForSector(SWITCHBACK.origin, SWITCHBACK.sectorId);
  assert.equal(marks[0].x, origin.x);
  assert.equal(marks[0].z, origin.z);

  const settled = { world: reached.world, convoyRaid: { receipts: [{ kind: 'lawful_delivery' }] } };
  assert.equal(
    marksOf('convoy-raids', 'system', { state: settled, sectorId: SWITCHBACK.sectorId })[0].label,
    'Freight switchback — settled',
  );
  // Looking at another sector draws nothing, exactly as the old marker read.
  assert.deepEqual(marksOf('convoy-raids', 'system', { state: reached, sectorId: 'sector_helios_prime' }), []);
});

// ---------------------------------------------------------------------------------------------
// Race gates
// ---------------------------------------------------------------------------------------------

function authoredCourse() {
  for (const level of RACING_CIRCUITS) {
    const course = courseForLevel(level.id);
    if (course && Array.isArray(course.gates) && course.gates.length >= 3) return { level, course };
  }
  return null;
}

test('a real circuit draws its start and gates at local band, and nothing wider', () => {
  const found = authoredCourse();
  assert.ok(found, 'an authored circuit with gates exists');
  const globals = raceGateGlobals({ gates: found.course.gates, courseSectorId: found.course.sectorId });
  assert.ok(globals.length >= 3, 'the live globals conversion lands the gates');

  const marks = marksOf('race-gates', 'local', { raceGates: globals, sectorId: found.course.sectorId });
  assert.equal(marks.length, globals.length);
  assert.equal(marks[0].markKind, 'race-start');
  assert.equal(marks[0].label, 'Start');
  assert.ok(marks.slice(1).every((m) => m.markKind === 'race-gate'));
  assert.equal(marks[1].label, 'Gate 2');
  assert.equal(marks[0].x, globals[0].x);
  assert.equal(marks[0].z, globals[0].z);

  assert.deepEqual(marksOf('race-gates', 'system', { raceGates: globals, sectorId: found.course.sectorId }), [],
    'race gates wait for the local band');
  assert.deepEqual(marksOf('race-gates', 'local', {}), [], 'no course supplied, no gates invented');
});

// ---------------------------------------------------------------------------------------------
// The moved instrument, the legend, and the deleted modules
// ---------------------------------------------------------------------------------------------

test('the racing instrument moved with its layer: formatRaceTime and the SVG map still work', () => {
  assert.equal(formatRaceTime(83.25), '1:23.25');
  assert.equal(formatRaceTime(Number.NaN), '—');

  const stubEl = (tag) => ({
    tag,
    attrs: {},
    children: [],
    setAttribute(k, v) { this.attrs[k] = String(v); },
    appendChild(c) { this.children.push(c); },
    append(...cs) { this.children.push(...cs); },
  });
  const doc = { createElementNS: (_ns, tag) => stubEl(tag) };
  const map = createRacingMap([{ x: 0, z: 0 }, { x: 100, z: 0 }, { x: 100, z: 100 }], 'Test circuit', doc);
  assert.ok(map && map.element.tag === 'svg');
  const target = map.element.children.find((c) => c.tag === 'circle');
  assert.equal(target.attrs.display, 'none', 'no target until update names a gate');
  map.update({ x: 50, z: 25 }, 1);
  assert.equal(target.attrs.display, '');
  assert.ok(Number.isFinite(Number(target.attrs.cx)) && Number.isFinite(Number(target.attrs.cy)));
});

test('every ported mark kind is named in the generated legend, and the four old modules are gone', () => {
  const layerIds = CHART_LAYERS.map((l) => l.id);
  for (const id of ['rumours', 'lane-chatter', 'convoy-raids', 'race-gates']) {
    assert.ok(layerIds.includes(id), `${id} is registered on the one table`);
  }
  const legendKinds = buildChartLegend().map((r) => r.markKind);
  for (const kind of ['rumor', 'rumor-corroboration', 'lane-chatter', 'convoy-raid', 'race-start', 'race-gate']) {
    assert.ok(legendKinds.includes(kind), `legend names ${kind}`);
  }
  assert.deepEqual(chartLegendGaps([
    { markKind: 'rumor' }, { markKind: 'lane-chatter' }, { markKind: 'convoy-raid' }, { markKind: 'race-gate' },
  ]), []);

  for (const gone of [
    'src/ui/frontierRumorMapLayer.js',
    'src/ui/laneChatterMapLayer.js',
    'src/features/convoyRaid/mapMarkers.js',
    'src/ui/racingMap.js',
  ]) {
    assert.equal(fs.existsSync(path.join(ROOT, gone)), false, `${gone} is deleted`);
  }
});
