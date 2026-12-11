// fh2-d-chart-port-markers-b: unique wrecks, the Pallas and Vesta caches, trade reads and
// career readouts show on the new chart — as layers on the one chart-layer table. The
// WebGL relief (atlasRelief.js) is gone: the baked terrain layer carries the ground.
//
// Driven through the live producers: a uniqueWrecks bearing record in the shape the
// durable system writes, pallas/vesta cache records built with the data owners' own fresh
// state and evidence ids, market memory quotes on real stations of real sectors, and an
// npcJobs entry joined to a live entity — the same seams the producers' own tests use.
// Marks are read back through collectChartMarks, the table every chart surface collects from.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { PALLAS_HIDDEN_CACHE, freshPallasHiddenCacheState } from '../src/data/pallasHiddenCache.js';
import { VESTA_ORE_CACHE, freshVestaOreCacheState } from '../src/data/vestaOreCache.js';
import { sectorGlobalOrigin, sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { SECTORS } from '../src/data/sectors.js';
import { NPC_JOB_KIND, NPC_JOB_PHASE } from '../src/systems/npcJobs.js';
import {
  CHART_LAYERS,
  collectChartMarks,
  sectorTradeRead,
} from '../src/ui/chart/chartLayers.js';
import { buildChartLegend, chartLegendGaps, chartLegendRowsForBand } from '../src/ui/chart/chartLegend.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const marksOf = (layerId, band, opts) => collectChartMarks(null, band, null, { ...opts, layerIds: [layerId] });

// ---------------------------------------------------------------------------------------------
// Unique wrecks
// ---------------------------------------------------------------------------------------------

function wreckState(record) {
  return { player: { uniqueWrecks: { bearings: { [record.wreckId]: record } } } };
}

const WRECK = {
  wreckId: 'wreck_choir_tender',
  name: 'Choir-Tender',
  sectorId: 'sector_helios_prime',
  phase: 'rumored',
  bearingCenter: { x: 4128, z: -304 },
  radius: 360,
  exactPos: { x: 4240, z: -448 },
  fixedPos: null,
};

test('a rumored unique wreck draws its search ring at the bearing centre, never the exact hull', () => {
  const marks = marksOf('unique-wrecks', 'system', { state: wreckState(WRECK), sectorId: WRECK.sectorId });
  assert.equal(marks.length, 1);
  assert.equal(marks[0].markKind, 'unique-wreck');
  assert.equal(marks[0].featureId, 'unique-wreck:wreck_choir_tender');
  assert.equal(marks[0].x, 4128);
  assert.equal(marks[0].z, -304);
  assert.equal(marks[0].radius, 360);
  assert.equal(marks[0].name, 'Choir-Tender');
  assert.equal(marks[0].showLabel, false);

  // Fixed by scanner: the mark sits on the hull itself and is named.
  const fixed = { ...WRECK, phase: 'fixed', fixedPos: { x: 4240, z: -448 } };
  const fixedMarks = marksOf('unique-wrecks', 'system', { state: wreckState(fixed), sectorId: WRECK.sectorId });
  assert.equal(fixedMarks.length, 1);
  assert.equal(fixedMarks[0].x, 4240);
  assert.equal(fixedMarks[0].z, -448);
  assert.equal(fixedMarks[0].radius, 0);
  assert.equal(fixedMarks[0].showLabel, true);

  // No state, no marks; another sector draws nothing.
  assert.deepEqual(marksOf('unique-wrecks', 'system', { sectorId: WRECK.sectorId }), []);
  assert.deepEqual(marksOf('unique-wrecks', 'system', { state: wreckState(WRECK), sectorId: 'sector_ceres_belt' }), []);
});

// ---------------------------------------------------------------------------------------------
// Hidden caches (Pallas black-wake, Vesta shift-end)
// ---------------------------------------------------------------------------------------------

function pallasState(phase) {
  const own = freshPallasHiddenCacheState();
  own.phase = phase;
  own.evidence = {
    evidenceId: PALLAS_HIDDEN_CACHE.evidenceId,
    sourcePoiId: PALLAS_HIDDEN_CACHE.cluePoiId,
    signalId: PALLAS_HIDDEN_CACHE.clueSignalId,
    foundAt: 10,
  };
  own.search = {
    center: sectorLocalToGlobalForSector(PALLAS_HIDDEN_CACHE.searchCenterLocal, PALLAS_HIDDEN_CACHE.sectorId),
    radius: PALLAS_HIDDEN_CACHE.searchRadiusWu,
  };
  if (phase === 'choice') {
    own.cache = {
      poiId: PALLAS_HIDDEN_CACHE.cachePoiId,
      fixedPos: sectorLocalToGlobalForSector(PALLAS_HIDDEN_CACHE.cacheLocalPos, PALLAS_HIDDEN_CACHE.sectorId),
      foundAt: 20,
    };
  }
  return { world: { pallasHiddenCache: own } };
}

test('the Black-Wake cache draws its search ring, then its fixed point once investigated', () => {
  const centre = sectorLocalToGlobalForSector(PALLAS_HIDDEN_CACHE.searchCenterLocal, PALLAS_HIDDEN_CACHE.sectorId);
  const marks = marksOf('pallas-cache', 'system', { state: pallasState('searching'), sectorId: PALLAS_HIDDEN_CACHE.sectorId });
  assert.equal(marks.length, 1);
  assert.equal(marks[0].markKind, 'pallas-cache');
  assert.equal(marks[0].name, 'Black-Wake Weapons Cache');
  assert.equal(marks[0].x, centre.x);
  assert.equal(marks[0].z, centre.z);
  assert.equal(marks[0].radius, PALLAS_HIDDEN_CACHE.searchRadiusWu);
  assert.equal(marks[0].showLabel, false);

  const fixedPos = sectorLocalToGlobalForSector(PALLAS_HIDDEN_CACHE.cacheLocalPos, PALLAS_HIDDEN_CACHE.sectorId);
  const fixed = marksOf('pallas-cache', 'system', { state: pallasState('choice'), sectorId: PALLAS_HIDDEN_CACHE.sectorId });
  assert.equal(fixed.length, 1);
  assert.equal(fixed[0].x, fixedPos.x);
  assert.equal(fixed[0].radius, 0);
  assert.equal(fixed[0].showLabel, true);

  // Unfound draws nothing, and neither does looking at another sector.
  const unfound = { world: { pallasHiddenCache: freshPallasHiddenCacheState() } };
  assert.deepEqual(marksOf('pallas-cache', 'system', { state: unfound, sectorId: PALLAS_HIDDEN_CACHE.sectorId }), []);
  assert.deepEqual(marksOf('pallas-cache', 'system', { state: pallasState('searching'), sectorId: 'sector_helios_prime' }), []);
});

function vestaState(phase) {
  const own = freshVestaOreCacheState();
  own.phase = phase;
  own.evidence = {
    evidenceId: VESTA_ORE_CACHE.evidenceId,
    sourcePoiId: VESTA_ORE_CACHE.relayPoiId,
    signalId: VESTA_ORE_CACHE.relaySignalId,
    foundAt: 10,
  };
  own.search = {
    center: sectorLocalToGlobalForSector(VESTA_ORE_CACHE.searchCenterLocal, VESTA_ORE_CACHE.sectorId),
    radius: VESTA_ORE_CACHE.searchRadiusWu,
  };
  if (phase === 'choice') {
    own.cache = {
      poiId: VESTA_ORE_CACHE.cachePoiId,
      fixedPos: sectorLocalToGlobalForSector(VESTA_ORE_CACHE.cacheLocalPos, VESTA_ORE_CACHE.sectorId),
      foundAt: 20,
    };
  }
  return { world: { vestaOreCache: own } };
}

test('the Shift-End ore cache draws its residue ring, then its fixed point once investigated', () => {
  const centre = sectorLocalToGlobalForSector(VESTA_ORE_CACHE.searchCenterLocal, VESTA_ORE_CACHE.sectorId);
  const marks = marksOf('vesta-cache', 'system', { state: vestaState('searching'), sectorId: VESTA_ORE_CACHE.sectorId });
  assert.equal(marks.length, 1);
  assert.equal(marks[0].markKind, 'vesta-cache');
  assert.equal(marks[0].name, 'Shift-End Ore Cache');
  assert.equal(marks[0].x, centre.x);
  assert.equal(marks[0].z, centre.z);
  assert.equal(marks[0].radius, VESTA_ORE_CACHE.searchRadiusWu);

  const fixedPos = sectorLocalToGlobalForSector(VESTA_ORE_CACHE.cacheLocalPos, VESTA_ORE_CACHE.sectorId);
  const fixed = marksOf('vesta-cache', 'system', { state: vestaState('choice'), sectorId: VESTA_ORE_CACHE.sectorId });
  assert.equal(fixed.length, 1);
  assert.equal(fixed[0].x, fixedPos.x);
  assert.equal(fixed[0].radius, 0);
  assert.equal(fixed[0].showLabel, true);

  const unfound = { world: { vestaOreCache: freshVestaOreCacheState() } };
  assert.deepEqual(marksOf('vesta-cache', 'system', { state: unfound, sectorId: VESTA_ORE_CACHE.sectorId }), []);
});

// ---------------------------------------------------------------------------------------------
// Trade reads — a zoom-gated overlay at the system band only
// ---------------------------------------------------------------------------------------------

function tradeState() {
  const [a, b] = SECTORS.filter((s) => (s.stations || []).length > 0);
  const stationA = a.stations[0].id;
  const stationB = b.stations[0].id;
  const state = {
    simTime: 1200,
    player: {
      marketMemory: {
        [stationA]: { cmdty_ore_iron: { buy: 40, sell: 52, seenAt: 1100 } },
        [stationB]: { cmdty_ore_iron: { buy: 70, sell: 95, seenAt: 1100 } },
      },
    },
  };
  return { state, a, b, stationA, stationB };
}

test('trade shows best-known sector prices and the best margin at system band, and nowhere closer', () => {
  const { state, a, b } = tradeState();
  const opts = { state, commodityId: 'cmdty_ore_iron', sectors: SECTORS };

  // The producer the galaxy painter reads still answers from its new home.
  const read = sectorTradeRead(state, 'cmdty_ore_iron', SECTORS);
  assert.equal(read.arrow.from, a.id);
  assert.equal(read.arrow.to, b.id);
  assert.equal(read.arrow.margin, 55);

  const marks = marksOf('trade', 'system', opts);
  const sectorMarks = marks.filter((m) => m.markKind === 'trade-sector');
  assert.equal(sectorMarks.length, 2);
  const markA = sectorMarks.find((m) => m.sectorId === a.id);
  assert.ok(markA, 'the cheap sector carries a trade mark');
  assert.equal(markA.x, sectorGlobalOrigin(a.id).x);
  assert.equal(markA.z, sectorGlobalOrigin(a.id).z);
  assert.match(markA.label, /buy 40 · sell 52/);

  const arrows = marks.filter((m) => m.markKind === 'trade-arrow');
  assert.equal(arrows.length, 1);
  assert.equal(arrows[0].fromSectorId, a.id);
  assert.equal(arrows[0].toSectorId, b.id);
  assert.equal(arrows[0].label, '+55 cr each');
  const midA = sectorGlobalOrigin(a.id); const midB = sectorGlobalOrigin(b.id);
  assert.equal(arrows[0].x, (midA.x + midB.x) / 2);
  assert.equal(arrows[0].z, (midA.z + midB.z) / 2);

  // Zoom-gated: at mid and local the overlay leaves the chart.
  assert.deepEqual(marksOf('trade', 'mid', opts), []);
  assert.deepEqual(marksOf('trade', 'local', opts), []);
  // No selected good, no invented prices.
  assert.deepEqual(marksOf('trade', 'system', { state, sectors: SECTORS }), []);
});

// ---------------------------------------------------------------------------------------------
// Career readouts — a zoom-gated overlay at the system band only
// ---------------------------------------------------------------------------------------------

function careersState({ withHull = true } = {}) {
  const SECTOR = 'sector_ceres_belt';
  const entity = {
    id: 42, alive: true, type: 'ship', pos: { x: 1234, z: -567 },
    data: { name: 'Mirror Hauler', factionId: 'faction_helios', defId: 'ship_mule' },
  };
  const entry = {
    sectorId: SECTOR,
    entityId: withHull ? 42 : null,
    job: {
      id: 'job:mirror', kind: NPC_JOB_KIND.HAULER, phase: NPC_JOB_PHASE.TRANSIT,
      routeIndex: 0, loopCount: 3, corrupt: false,
      route: [{ id: 'from', pos: { x: 0, z: 0 }, label: 'origin_berth', targetRef: 'dest:station_ceres' }],
    },
  };
  return {
    SECTOR,
    state: {
      world: { currentSectorId: SECTOR },
      entities: new Map(withHull ? [[42, entity]] : []),
      npcJobs: { byId: { 'job:mirror': entry } },
    },
  };
}

test('a working hull carries its career mark at system band, and nowhere closer', () => {
  const { state, SECTOR } = careersState();
  const marks = marksOf('careers', 'system', { state, sectorId: SECTOR });
  assert.equal(marks.length, 1);
  assert.equal(marks[0].markKind, 'career');
  assert.equal(marks[0].featureId, 'career:job:mirror');
  assert.equal(marks[0].x, 1234);
  assert.equal(marks[0].z, -567);
  assert.equal(marks[0].label, 'Hauler · Mirror Hauler · In transit');
  assert.equal(marks[0].sectorId, SECTOR);

  assert.deepEqual(marksOf('careers', 'mid', { state, sectorId: SECTOR }), []);
  assert.deepEqual(marksOf('careers', 'local', { state, sectorId: SECTOR }), []);

  // A virtual job (no hull in the sector) still lists in the roster but places no mark.
  const virtual = careersState({ withHull: false });
  assert.deepEqual(marksOf('careers', 'system', { state: virtual.state, sectorId: SECTOR }), []);
  // No ledger, no marks — the layer never invents workers.
  assert.deepEqual(marksOf('careers', 'system', { state: { world: {} }, sectorId: SECTOR }), []);
});

// ---------------------------------------------------------------------------------------------
// The legend, the band gating, and the deleted modules
// ---------------------------------------------------------------------------------------------

test('every ported mark kind is named in the legend at its band, and the six old modules are gone', () => {
  const layerIds = CHART_LAYERS.map((l) => l.id);
  for (const id of ['unique-wrecks', 'pallas-cache', 'vesta-cache', 'trade', 'careers']) {
    assert.ok(layerIds.includes(id), `${id} is registered on the one table`);
  }
  const legendKinds = buildChartLegend().map((r) => r.markKind);
  for (const kind of ['unique-wreck', 'pallas-cache', 'vesta-cache', 'trade-sector', 'trade-arrow', 'career']) {
    assert.ok(legendKinds.includes(kind), `legend names ${kind}`);
  }
  assert.deepEqual(chartLegendGaps([
    { markKind: 'unique-wreck' }, { markKind: 'pallas-cache' }, { markKind: 'vesta-cache' },
    { markKind: 'trade-sector' }, { markKind: 'trade-arrow' }, { markKind: 'career' },
  ]), []);

  // Trade and careers name their marks at the system band only.
  const systemKinds = chartLegendRowsForBand('system').map((r) => r.markKind);
  const localKinds = chartLegendRowsForBand('local').map((r) => r.markKind);
  for (const kind of ['trade-sector', 'trade-arrow', 'career']) {
    assert.ok(systemKinds.includes(kind), `${kind} is named at system band`);
    assert.ok(!localKinds.includes(kind), `${kind} stops naming itself at local band`);
  }

  for (const gone of [
    'src/ui/pallasHiddenCacheMapLayer.js',
    'src/ui/uniqueWreckMapLayer.js',
    'src/ui/vestaOreCacheMapLayer.js',
    'src/ui/map/chartTradeRead.js',
    'src/ui/map/careersReadout.js',
    'src/ui/map/atlasRelief.js',
  ]) {
    assert.equal(fs.existsSync(path.join(ROOT, gone)), false, `${gone} is deleted`);
  }
});
