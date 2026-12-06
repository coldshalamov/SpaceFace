// Contract for the M2b SOUTH/EAST frontier region: the region file exports sector data only —
// no cluster records, no vocabulary mirrors. Sector/anchor/zone/origin shape is pinned here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import {
  SOUTH_SECTOR_IDS,
  SOUTH_ORIGINS,
  SOUTH_SECTORS,
  SOUTH_ANCHORS,
  SOUTH_ZONES,
} from '../src/data/frontierRegions/south.js';
import { FACTION_META } from '../src/data/factions.js';
import {
  HAZARD_TYPES,
  POI_TYPES,
  SECTOR_PALETTE_CLASSES,
  SECTORS,
  STATION_TYPES,
} from '../src/data/sectors.js';
import { SECTOR_ORIGIN_LATTICE_WU } from '../src/data/sectorCoordinates.js';
import { ZONE_TYPES } from '../src/data/sectorZones.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SOUTH_SRC = join(__dirname, '..', 'src', 'data', 'frontierRegions', 'south.js');

const STATION_TYPE_SET = new Set(STATION_TYPES);
const HAZARD_TYPE_SET = new Set(HAZARD_TYPES);
const POI_TYPE_SET = new Set(POI_TYPES);
const ZONE_TYPE_SET = new Set(Object.keys(ZONE_TYPES));
const FACTION_IDS = new Set(FACTION_META.map((f) => f.id));
const PALETTE_CLASSES = new Set(Object.keys(SECTOR_PALETTE_CLASSES));
const FIELD_TYPES = new Set([
  'ast_common_rock', 'ast_metallic', 'ast_icy', 'ast_crystalline',
  'ast_gas_cloud', 'ast_rare_exotic',
]);
const ASSIGNED = Object.freeze({
  sector_eunomia_gulf: { x: 10, y: 14 },
  sector_sedna_dark: { x: 5, y: 15 },
  sector_dione_lane: { x: 8, y: -1 },
});

function hasXZ(p) {
  return p && Number.isFinite(p.x) && Number.isFinite(p.z);
}

function sectorById(id) {
  return SOUTH_SECTORS.find((s) => s.id === id);
}

test('exports the assigned SOUTH/EAST ids only', () => {
  assert.deepEqual([...SOUTH_SECTOR_IDS], Object.keys(ASSIGNED));
  assert.equal(SOUTH_SECTORS.length, 3);
  for (const id of SOUTH_SECTOR_IDS) {
    assert.ok(sectorById(id), `missing sector card ${id}`);
    assert.ok(SOUTH_ORIGINS[id], `missing origin ${id}`);
    assert.ok(SOUTH_ANCHORS[id], `missing anchors ${id}`);
    assert.ok(SOUTH_ZONES[id], `missing zones ${id}`);
  }
});

test('4096-lattice origins match assigned origin cells', () => {
  const lattice = SECTOR_ORIGIN_LATTICE_WU;
  for (const [id, cell] of Object.entries(ASSIGNED)) {
    assert.deepEqual(SOUTH_ORIGINS[id], {
      x: cell.x * lattice,
      z: cell.y * lattice,
    });
    const card = sectorById(id);
    assert.deepEqual(card.position, { x: cell.x, y: cell.y });
  }
});

test('sector cards use existing vocabularies and stable ids', () => {
  const seenStation = new Set();
  const seenField = new Set();
  const seenPoi = new Set();
  const seenZone = new Set();

  for (const sector of SOUTH_SECTORS) {
    assert.match(sector.id, /^sector_[a-z0-9_]+$/);
    assert.ok(Number.isFinite(sector.tier) && sector.tier >= 0);
    assert.ok(sector.security >= 0 && sector.security <= 1);
    assert.equal(typeof sector.charted, 'boolean');
    assert.ok(FACTION_IDS.has(sector.factionId), `bad faction ${sector.factionId}`);
    assert.ok(PALETTE_CLASSES.has(sector.paletteClass), `bad paletteClass ${sector.paletteClass}`);
    assert.ok(sector.palette && Number.isFinite(sector.palette.key));
    assert.ok(Number.isFinite(sector.worldRadius) && sector.worldRadius > 0);
    assert.ok(Array.isArray(sector.neighbors) && sector.neighbors.length >= 1);
    assert.ok(Array.isArray(sector.stations) && sector.stations.length >= 1);
    assert.ok(Array.isArray(sector.fields) && sector.fields.length >= 1);
    assert.ok(Array.isArray(sector.pois) && sector.pois.length >= 1);

    for (const st of sector.stations) {
      assert.match(st.id, /^station_[a-z0-9_]+$/);
      assert.equal(seenStation.has(st.id), false, `duplicate station id ${st.id}`);
      seenStation.add(st.id);
      assert.ok(STATION_TYPE_SET.has(st.type), `bad station type ${st.type}`);
      assert.ok(FACTION_IDS.has(st.factionId));
      assert.ok(Array.isArray(st.services) && st.services.length >= 1);
    }
    for (const f of sector.fields) {
      assert.match(f.id, /^f_[a-z0-9_]+$/);
      assert.equal(seenField.has(f.id), false, `duplicate field id ${f.id}`);
      seenField.add(f.id);
      assert.ok(FIELD_TYPES.has(f.type), `bad field type ${f.type}`);
    }
    for (const p of sector.pois) {
      assert.match(p.id, /^poi_[a-z0-9_]+$/);
      assert.equal(seenPoi.has(p.id), false, `duplicate poi id ${p.id}`);
      seenPoi.add(p.id);
      assert.ok(POI_TYPE_SET.has(p.type), `bad poi type ${p.type}`);
    }
    for (const h of sector.hazards || []) {
      assert.ok(HAZARD_TYPE_SET.has(h.type), `bad hazard type ${h.type}`);
      assert.ok(hasXZ(h.center));
    }
  }

  for (const id of SOUTH_SECTOR_IDS) {
    for (const z of SOUTH_ZONES[id]) {
      assert.match(z.id, /^zone_[a-z0-9_]+$/);
      assert.equal(seenZone.has(z.id), false, `duplicate zone id ${z.id}`);
      seenZone.add(z.id);
      assert.ok(ZONE_TYPE_SET.has(z.type), `bad zone type ${z.type}`);
      assert.ok(FACTION_IDS.has(z.factionId));
      assert.ok(hasXZ(z.center));
      assert.ok(Number.isFinite(z.radius) && z.radius > 0);
      assert.equal(typeof z.reason, 'string');
      assert.ok(z.reason.length > 0);
    }
    assert.ok(SOUTH_ZONES[id].length >= 1, `${id} needs >=1 named zone`);
  }
});

test('anchors cover stations, gates, fields, POIs with finite local XZ', () => {
  for (const id of SOUTH_SECTOR_IDS) {
    const sector = sectorById(id);
    const anchors = SOUTH_ANCHORS[id];
    assert.ok(Array.isArray(anchors.stations) && anchors.stations.length >= 1);
    assert.ok(Array.isArray(anchors.gates) && anchors.gates.length >= 1);
    assert.ok(Array.isArray(anchors.fields) && anchors.fields.length >= 1);
    assert.ok(Array.isArray(anchors.pois) && anchors.pois.length >= 1);

    for (const st of sector.stations) {
      const a = anchors.stations.find((x) => x.id === st.id);
      assert.ok(a, `missing station anchor ${id}/${st.id}`);
      assert.ok(hasXZ(a.pos), `bad station pos ${id}/${st.id}`);
      assert.equal(typeof a.archetypeGlb, 'string');
    }
    for (const f of sector.fields) {
      const a = anchors.fields.find((x) => x.id === f.id);
      assert.ok(a, `missing field anchor ${id}/${f.id}`);
      assert.ok(hasXZ(a.center));
      assert.ok(Number.isFinite(a.clusterRadius) && a.clusterRadius > 0);
    }
    for (const p of sector.pois) {
      const a = anchors.pois.find((x) => x.id === p.id);
      assert.ok(a, `missing poi anchor ${id}/${p.id}`);
      assert.ok(hasXZ(a.pos));
      assert.equal(typeof a.landmarkGlb, 'string');
    }
    for (const g of anchors.gates) {
      assert.match(g.to, /^sector_[a-z0-9_]+$/);
      assert.ok(hasXZ(g.pos), `bad gate pos ${id}->${g.to}`);
      assert.ok(
        sector.neighbors.includes(g.to),
        `gate ${id}->${g.to} not listed in neighbors`,
      );
    }
    for (const n of sector.neighbors) {
      assert.ok(
        anchors.gates.some((g) => g.to === n),
        `neighbor ${n} missing gate on ${id}`,
      );
    }
  }
});

test('anchor gates are reciprocal; externals target live sectors', () => {
  const internalPairs = new Set();
  for (const id of SOUTH_SECTOR_IDS) {
    for (const g of SOUTH_ANCHORS[id].gates) {
      if (SOUTH_SECTOR_IDS.includes(g.to)) {
        internalPairs.add(`${id}->${g.to}`);
        assert.notEqual(g.external, true, `internal gate marked external: ${id}->${g.to}`);
        const back = SOUTH_ANCHORS[g.to].gates.find((x) => x.to === id);
        assert.ok(back, `missing reciprocal gate ${g.to}->${id}`);
      } else {
        assert.equal(g.external, true, `external gate needs external:true ${id}->${g.to}`);
        assert.ok(
          SECTORS.some((s) => s.id === g.to),
          `external gate target must be a live sector: ${g.to}`,
        );
      }
    }
  }
});

test('source is deterministic pure data (no Math.random; one shared-constant import)', () => {
  const src = readFileSync(SOUTH_SRC, 'utf8');
  assert.equal(/Math\.random\s*\(/.test(src), false, 'Math.random forbidden');
  assert.equal(/Date\.now\s*\(/.test(src), false, 'Date.now forbidden');
  assert.equal(/performance\.now\s*\(/.test(src), false, 'performance.now forbidden');
  const imports = [...src.matchAll(/^import\s.+from\s+'([^']+)';?$/gm)].map((m) => m[1]);
  assert.deepEqual(
    imports,
    ['../../core/coordinates.js', '../sectorPaletteClasses.js'],
    'only the shared lattice constant and the palette leaf may be imported',
  );
  assert.equal(/require\s*\(/.test(src), false, 'no require() allowed');
});

test('live exports are frozen at the surface', () => {
  assert.ok(Object.isFrozen(SOUTH_SECTOR_IDS));
  assert.ok(Object.isFrozen(SOUTH_ORIGINS));
  assert.ok(Object.isFrozen(SOUTH_ANCHORS));
  assert.ok(Object.isFrozen(SOUTH_ZONES));
});
