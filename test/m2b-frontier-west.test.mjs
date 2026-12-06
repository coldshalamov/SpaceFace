// Contract for the M2b WEST frontier region: the region file exports sector data only —
// no cluster record, no vocabulary mirrors, no danger-math copy. Data is read through the
// projection helpers (westSectorCards / westGlobalOrigins / westAnchors / westZones).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  WEST_REGION_IDS,
  westSectorCards,
  westGlobalOrigins,
  westAnchors,
  westZones,
} from '../src/data/frontierRegions/west.js';
import { FACTION_META } from '../src/data/factions.js';
import {
  HAZARD_TYPES,
  POI_TYPES,
  SECTOR_PALETTE_CLASSES,
  SECTORS,
  STATION_TYPES,
  dangerTier,
  wealthIndex,
  dangerIndex,
} from '../src/data/sectors.js';
import { SECTOR_ORIGIN_LATTICE_WU } from '../src/data/sectorCoordinates.js';
import { ZONE_TYPES } from '../src/data/sectorZones.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const WEST_SRC = join(__dirname, '..', 'src', 'data', 'frontierRegions', 'west.js');

const ASSIGNED = Object.freeze({
  sector_nyx_march: { x: -9, y: 4 },
  sector_hyperion_cut: { x: -7, y: 0 },
  sector_kepler_scar: { x: -11, y: 7 },
  sector_orcus_shadow: { x: -10, y: 11 },
});

const STATION_VOCAB = STATION_TYPES;
const HAZARD_VOCAB = HAZARD_TYPES;
const POI_VOCAB = POI_TYPES;
const ZONE_VOCAB = Object.keys(ZONE_TYPES);
const FACTION_VOCAB = FACTION_META.map((f) => f.id);
const PALETTE_VOCAB = Object.keys(SECTOR_PALETTE_CLASSES);

function finiteXZ(p) {
  return p && Number.isFinite(p.x) && Number.isFinite(p.z);
}

function hasPos(obj) {
  return finiteXZ(obj && obj.pos);
}

function hasCenter(obj) {
  return finiteXZ(obj && obj.center)
    && Number.isFinite(obj.clusterRadius)
    && obj.clusterRadius > 0;
}

let failures = 0;
function check(cond, msg) {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    failures += 1;
  }
}

// ── Projection helpers (the pack's whole data surface) ───────────────────────
const cards = westSectorCards();
const origins = westGlobalOrigins();
const anchors = westAnchors();
const zones = westZones();
check(cards.length === 4, 'westSectorCards length');
check(Object.keys(origins).length === 4, 'westGlobalOrigins keys');
check(Object.keys(anchors).length === 4, 'westAnchors keys');
check(Object.keys(zones).length === 4, 'westZones keys');

/** Region-shaped view rebuilt from the projection helpers. */
const regions = WEST_REGION_IDS.map((id) => ({
  id,
  sector: cards.find((c) => c.id === id),
  origin: origins[id],
  anchors: anchors[id],
  zones: zones[id],
}));

// ── Live lattice + story set ─────────────────────────────────────────────────
check(SECTOR_ORIGIN_LATTICE_WU === 4096, 'live lattice constant');
const storyIds = new Set(SECTORS.filter((s) => s.charted).map((s) => s.id));
check(WEST_REGION_IDS.length === 4, 'exactly 4 west regions');
for (const id of WEST_REGION_IDS) {
  check(!storyIds.has(id), `west region must not collide with story set: ${id}`);
  check(SECTORS.some((s) => s.id === id), `west region is wired into live SECTORS: ${id}`);
}

// ── Assigned region / origin cells ───────────────────────────────────────────
for (const region of regions) {
  const { x, y } = ASSIGNED[region.id];
  check(
    region.sector.position.x === x && region.sector.position.y === y,
    `sector.position matches origin cell ${region.id}`,
  );
  check(
    region.origin.x === x * 4096 && region.origin.z === y * 4096,
    `globalOrigin lattice for ${region.id}`,
  );
}

// ── Unique IDs across the pack ───────────────────────────────────────────────
const allIds = new Set();
function claimId(id, kind) {
  check(typeof id === 'string' && id.length > 0, `${kind} id non-empty`);
  check(!allIds.has(id), `unique id: ${id}`);
  allIds.add(id);
}

for (const id of WEST_REGION_IDS) claimId(id, 'sector');
for (const region of regions) {
  for (const st of region.sector.stations || []) claimId(st.id, 'station');
  for (const f of region.sector.fields || []) claimId(f.id, 'field');
  for (const p of region.sector.pois || []) claimId(p.id, 'poi');
  for (const z of region.zones || []) claimId(z.id, 'zone');
}

// ── Per-region geography + vocab ─────────────────────────────────────────────
const paletteKeysUsed = new Set();
const factionKeysUsed = new Set();
const dangerTiersUsed = new Set();

for (const region of regions) {
  const s = region.sector;
  const a = region.anchors;
  check(s.id === region.id, `sector.id matches region ${region.id}`);
  check(Number.isFinite(s.tier) && s.tier >= 0, `tier ${region.id}`);
  check(Number.isFinite(s.security) && s.security >= 0 && s.security <= 1, `security ${region.id}`);
  check(Number.isFinite(s.worldRadius) && s.worldRadius > 0, `worldRadius ${region.id}`);
  check(FACTION_VOCAB.includes(s.factionId), `faction vocab ${region.id}`);
  check(PALETTE_VOCAB.includes(s.paletteKey), `paletteKey vocab ${region.id}`);
  check(s.palette && Number.isFinite(s.palette.key), `palette block ${region.id}`);
  check(Array.isArray(s.neighbors) && s.neighbors.length > 0, `neighbors ${region.id}`);
  check(Array.isArray(s.stations) && s.stations.length >= 1, `>=1 station card ${region.id}`);
  check(Array.isArray(s.fields) && s.fields.length >= 1, `>=1 field card ${region.id}`);
  check(Array.isArray(s.pois) && s.pois.length >= 1, `>=1 poi card ${region.id}`);
  check(Array.isArray(region.zones) && region.zones.length >= 1, `>=1 named zone ${region.id}`);
  check(Array.isArray(a.gates) && a.gates.length >= 1, `>=1 gate anchor ${region.id}`);

  paletteKeysUsed.add(s.paletteKey);
  factionKeysUsed.add(s.factionId);
  dangerTiersUsed.add(dangerTier(s));

  // Station card ↔ anchor join
  for (const st of s.stations) {
    check(STATION_VOCAB.includes(st.type), `station type ${st.id}`);
    check(FACTION_VOCAB.includes(st.factionId), `station faction ${st.id}`);
    const anchor = a.stations.find((x) => x.id === st.id);
    check(!!anchor && hasPos(anchor), `station anchor pos ${st.id}`);
  }

  // Field card ↔ anchor join
  for (const f of s.fields) {
    const anchor = a.fields.find((x) => x.id === f.id);
    check(!!anchor && hasCenter(anchor), `field anchor center ${f.id}`);
  }

  // POI card ↔ anchor join
  for (const p of s.pois) {
    check(POI_VOCAB.includes(p.type), `poi type ${p.id}`);
    const anchor = a.pois.find((x) => x.id === p.id);
    check(!!anchor && hasPos(anchor), `poi anchor pos ${p.id}`);
  }

  // Hazards use vocab + finite centers
  for (const h of s.hazards || []) {
    check(HAZARD_VOCAB.includes(h.type), `hazard type ${region.id}/${h.type}`);
    check(finiteXZ(h.center) && Number.isFinite(h.radius) && h.radius > 0, `hazard geom ${region.id}`);
  }

  // Gates: every neighbor has a gate; every gate targets a neighbor
  const neighborSet = new Set(s.neighbors);
  for (const n of s.neighbors) {
    const g = a.gates.find((x) => x.to === n);
    check(!!g && hasPos(g), `gate for neighbor ${region.id}→${n}`);
  }
  for (const g of a.gates) {
    check(neighborSet.has(g.to), `gate target is neighbor ${region.id}→${g.to}`);
    check(hasPos(g), `gate pos finite ${region.id}→${g.to}`);
  }

  // Zones
  for (const z of region.zones) {
    check(ZONE_VOCAB.includes(z.type), `zone type ${z.id}`);
    check(FACTION_VOCAB.includes(z.factionId), `zone faction ${z.id}`);
    check(typeof z.name === 'string' && z.name.length > 0, `zone name ${z.id}`);
    check(typeof z.reason === 'string' && z.reason.length > 0, `zone reason ${z.id}`);
    check(finiteXZ(z.center) && Number.isFinite(z.radius) && z.radius > 0, `zone geom ${z.id}`);
  }

  // Live danger helpers finite and in range
  const dt = dangerTier(s);
  const wi = wealthIndex(s);
  const di = dangerIndex(s);
  check(Number.isInteger(dt) && dt >= 0 && dt <= 5, `dangerTier ${region.id}`);
  check(Number.isFinite(wi) && wi >= 0.3 && wi <= 1.6, `wealthIndex ${region.id}`);
  check(Number.isFinite(di) && di >= 0 && di <= 1, `dangerIndex ${region.id}`);
}

// Distinct identities via existing vocab only
check(factionKeysUsed.size >= 3, `distinct factions across west (got ${factionKeysUsed.size})`);
check(paletteKeysUsed.size >= 2, `distinct palettes across west (got ${paletteKeysUsed.size})`);
check(dangerTiersUsed.size >= 2, `distinct danger tiers across west (got ${dangerTiersUsed.size})`);

// ── Reciprocal internal gates; story-facing gates are bridges ────────────────
const westSet = new Set(WEST_REGION_IDS);
for (const region of regions) {
  for (const g of region.anchors.gates) {
    if (!westSet.has(g.to)) {
      check(g.bridge === true, `external gate marked bridge ${region.id}→${g.to}`);
      continue;
    }
    const other = regions.find((r) => r.id === g.to);
    check(!!other, `internal gate target exists ${g.to}`);
    const back = other.anchors.gates.find((x) => x.to === region.id);
    check(!!back && hasPos(back), `reciprocal gate ${g.to}→${region.id}`);
    check(other.sector.neighbors.includes(region.id), `reciprocal neighbor list ${g.to} includes ${region.id}`);
  }
}

// ── Source hygiene: no Math.random; exactly one import (the shared lattice) ──
const src = readFileSync(WEST_SRC, 'utf8');
check(!/\bMath\.random\b/.test(src), 'no Math.random in west.js');
check(!/\brequire\s*\(/.test(src), 'no require() in west.js');
const imports = [...src.matchAll(/^import\s.+from\s+'([^']+)';?$/gm)].map((m) => m[1]);
check(
  imports.length === 2
    && imports[0] === '../../core/coordinates.js'
    && imports[1] === '../sectorPaletteClasses.js',
  `exactly the shared lattice and palette-leaf imports allowed (got ${JSON.stringify(imports)})`,
);

// ── Assert node:assert deep structural smoke ─────────────────────────────────
assert.equal(cards.length, 4);
assert.deepEqual(
  Object.fromEntries(cards.map((c) => [c.id, { x: c.position.x, y: c.position.y }])),
  ASSIGNED,
);

if (failures) {
  console.error(`m2b-frontier-west.test: ${failures} failure(s)`);
  process.exit(1);
}
console.log('m2b-frontier-west.test: PASS');
console.log(JSON.stringify({
  regionIds: WEST_REGION_IDS,
  originCells: Object.fromEntries(cards.map((c) => [c.id, { x: c.position.x, y: c.position.y }])),
  factions: [...factionKeysUsed].sort(),
  palettes: [...paletteKeysUsed].sort(),
  dangerTiers: [...dangerTiersUsed].sort((a, b) => a - b),
}, null, 2));
process.exit(0);
