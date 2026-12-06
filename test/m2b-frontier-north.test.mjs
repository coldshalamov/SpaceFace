// Contract for the M2b NORTH frontier region: the region file exports sector data only —
// no cluster records, no gate-edge tables. Sector/anchor/zone/origin shape is pinned here.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import {
  NORTH_ANCHORS,
  NORTH_ORIGINS,
  NORTH_SECTOR_IDS,
  NORTH_SECTORS,
  NORTH_ZONES,
} from '../src/data/frontierRegions/north.js';
import { FACTION_META } from '../src/data/factions.js';
import {
  HAZARD_TYPES,
  POI_TYPES,
  SECTOR_PALETTE_CLASSES,
  SECTORS,
  STATION_TYPES,
} from '../src/data/sectors.js';
import { SECTOR_GLOBAL_ORIGINS, SECTOR_ORIGIN_LATTICE_WU } from '../src/data/sectorCoordinates.js';
import { ZONE_TYPES } from '../src/data/sectorZones.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const NORTH_SRC = join(__dirname, '../src/data/frontierRegions/north.js');

const ASSIGNED_CELLS = Object.freeze({
  sector_rhea_cinder: Object.freeze({ x: -6, y: 12 }),
  sector_haumea_rift: Object.freeze({ x: -3, y: 14 }),
  sector_eris_margin: Object.freeze({ x: 1, y: 14 }),
  sector_phoebe_echo: Object.freeze({ x: 2, y: 18 }),
});

const FIELD_TYPES = new Set([
  'ast_common_rock',
  'ast_metallic',
  'ast_icy',
  'ast_crystalline',
  'ast_gas_cloud',
  'ast_rare_exotic',
]);

const FACTION_IDS = new Set(FACTION_META.map((f) => f.id));
const STATION_TYPE_SET = new Set(STATION_TYPES);
const HAZARD_TYPE_SET = new Set(HAZARD_TYPES);
const POI_TYPE_SET = new Set(POI_TYPES);
const ZONE_TYPE_SET = new Set(Object.keys(ZONE_TYPES));
const PALETTE_KEYS = new Set(Object.keys(SECTOR_PALETTE_CLASSES));

function hasXZ(p) {
  return p && Number.isFinite(p.x) && Number.isFinite(p.z);
}

function sectorById(id) {
  return NORTH_SECTORS.find((s) => s.id === id);
}

test('exports the assigned north ids on the shared lattice', () => {
  assert.equal(SECTOR_ORIGIN_LATTICE_WU, 4096);
  assert.deepEqual([...NORTH_SECTOR_IDS], Object.keys(ASSIGNED_CELLS));
  assert.equal(NORTH_SECTORS.length, 4);
  assert.deepEqual(
    NORTH_SECTORS.map((s) => s.id),
    [...NORTH_SECTOR_IDS],
  );
  for (const id of NORTH_SECTOR_IDS) {
    assert.ok(NORTH_ORIGINS[id], `missing origin ${id}`);
    assert.ok(NORTH_ANCHORS[id], `missing anchors ${id}`);
    assert.ok(NORTH_ZONES[id], `missing zones ${id}`);
  }
});

test('frontier ids stay off the live story set and origins match live tables', () => {
  const storyIds = new Set(SECTORS.filter((s) => s.charted).map((s) => s.id));
  for (const id of NORTH_SECTOR_IDS) {
    assert.ok(!storyIds.has(id), `frontier id collides with story set: ${id}`);
    assert.deepEqual(SECTOR_GLOBAL_ORIGINS[id], NORTH_ORIGINS[id]);
  }
});

test('assigned origin cells map to unique 4096-lattice global origins', () => {
  const lattice = SECTOR_ORIGIN_LATTICE_WU;
  const seen = new Set();
  for (const id of NORTH_SECTOR_IDS) {
    const expected = ASSIGNED_CELLS[id];
    const origin = NORTH_ORIGINS[id];
    assert.deepEqual(origin, {
      x: expected.x * lattice,
      z: expected.y * lattice,
    });
    const key = `${origin.x},${origin.z}`;
    assert.ok(!seen.has(key), `duplicate origin ${key}`);
    seen.add(key);
    // No collision with any other live galactic origin.
    for (const [otherId, co] of Object.entries(SECTOR_GLOBAL_ORIGINS)) {
      if (otherId === id) continue;
      assert.notEqual(`${co.x},${co.z}`, key, `${id} collides with ${otherId}`);
    }
  }
});

test('sector cards use existing faction/palette/danger vocabularies', () => {
  for (const sector of NORTH_SECTORS) {
    assert.ok(FACTION_IDS.has(sector.factionId), `${sector.id} faction`);
    assert.ok(PALETTE_KEYS.has(sector.paletteKey), `${sector.id} paletteKey`);
    assert.equal(
      sector.palette,
      SECTOR_PALETTE_CLASSES[sector.paletteKey],
      `${sector.id} palette must be the live SECTOR_PALETTE_CLASSES object for its key`,
    );
    assert.ok(Number.isFinite(sector.security) && sector.security >= 0 && sector.security <= 1);
    assert.ok(Number.isInteger(sector.tier) && sector.tier >= 0);
    assert.equal(sector.charted, false, 'frontier remains uncharted');
    assert.ok(Array.isArray(sector.enemyLevel) && sector.enemyLevel.length === 2);
    assert.ok(sector.stations.length >= 1);
    assert.ok(sector.fields.length >= 1);
    assert.ok(sector.pois.length >= 1);
    for (const st of sector.stations) {
      assert.ok(STATION_TYPE_SET.has(st.type), `${st.id} station type`);
      assert.ok(FACTION_IDS.has(st.factionId), `${st.id} station faction`);
    }
    for (const f of sector.fields) {
      assert.ok(FIELD_TYPES.has(f.type), `${f.id} field type`);
    }
    for (const h of sector.hazards || []) {
      assert.ok(HAZARD_TYPE_SET.has(h.type), `hazard ${h.type}`);
    }
    for (const p of sector.pois) {
      assert.ok(POI_TYPE_SET.has(p.type), `${p.id} poi type`);
    }
    assert.deepEqual(sector.position, ASSIGNED_CELLS[sector.id]);
  }
});

test('local anchors cover stations, reciprocal gates, fields, and POIs', () => {
  const allIds = new Set();
  for (const id of NORTH_SECTOR_IDS) {
    const sector = sectorById(id);
    const anchors = NORTH_ANCHORS[id];
    assert.ok(anchors, `missing anchors: ${id}`);

    assert.ok(anchors.stations.length >= 1);
    for (const st of sector.stations) {
      const a = anchors.stations.find((x) => x.id === st.id);
      assert.ok(a && hasXZ(a.pos), `station anchor ${id}/${st.id}`);
      assert.ok(!allIds.has(st.id), `duplicate station id ${st.id}`);
      allIds.add(st.id);
    }

    assert.ok(anchors.fields.length >= 1);
    for (const f of sector.fields) {
      const a = anchors.fields.find((x) => x.id === f.id);
      assert.ok(a && hasXZ(a.center) && a.clusterRadius > 0, `field anchor ${id}/${f.id}`);
      assert.ok(!allIds.has(f.id), `duplicate field id ${f.id}`);
      allIds.add(f.id);
    }

    assert.ok(anchors.pois.length >= 1);
    for (const p of sector.pois) {
      const a = anchors.pois.find((x) => x.id === p.id);
      assert.ok(a && hasXZ(a.pos), `poi anchor ${id}/${p.id}`);
      assert.ok(!allIds.has(p.id), `duplicate poi id ${p.id}`);
      allIds.add(p.id);
    }

    assert.ok(Array.isArray(anchors.gates) && anchors.gates.length >= 1);
    const gateTos = new Set(anchors.gates.map((g) => g.to));
    for (const n of sector.neighbors) {
      assert.ok(gateTos.has(n), `${id} missing gate to neighbor ${n}`);
    }
    for (const g of anchors.gates) {
      assert.ok(hasXZ(g.pos), `gate pos ${id}->${g.to}`);
      assert.ok(sector.neighbors.includes(g.to), `gate ${g.to} not in neighbors of ${id}`);
    }
  }
});

test('north neighbors are symmetric inside the cluster', () => {
  for (const id of NORTH_SECTOR_IDS) {
    const sector = sectorById(id);
    for (const n of sector.neighbors) {
      if (!NORTH_SECTOR_IDS.includes(n)) continue;
      const other = sectorById(n);
      assert.ok(other.neighbors.includes(id), `asymmetric neighbors ${id}<->${n}`);
    }
  }
});

test('each north sector has >=1 named zone with live zone/faction vocabulary', () => {
  const zoneIds = new Set();
  for (const id of NORTH_SECTOR_IDS) {
    const zones = NORTH_ZONES[id];
    assert.ok(Array.isArray(zones) && zones.length >= 1, `zones missing: ${id}`);
    for (const z of zones) {
      assert.ok(z.id && z.name && z.reason);
      assert.ok(ZONE_TYPE_SET.has(z.type), `${z.id} zone type`);
      assert.ok(FACTION_IDS.has(z.factionId), `${z.id} faction`);
      assert.ok(hasXZ(z.center) && Number.isFinite(z.radius) && z.radius > 0);
      assert.ok(!zoneIds.has(z.id), `duplicate zone id ${z.id}`);
      zoneIds.add(z.id);
    }
  }
});

test('source is deterministic pure data (no non-deterministic RNG calls)', () => {
  // Strip line + block comments so docstrings do not false-positive the ban list.
  const src = readFileSync(NORTH_SRC, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!/\bMath\.random\s*\(/.test(src), 'Math.random() forbidden');
  assert.ok(!/\bDate\.now\s*\(/.test(src), 'Date.now() forbidden');
  assert.ok(!/\bperformance\.now\s*\(/.test(src), 'performance.now() forbidden');
  assert.ok(!/\bcrypto\.getRandomValues\s*\(/.test(src), 'crypto randomness forbidden');
});
