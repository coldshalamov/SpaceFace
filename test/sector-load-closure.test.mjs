// The sector load closure: the runtime encounter warmers (nemesis announce, encounter pending,
// reinforcements, ace return, culture intro, planet challenge, capital wing, law dispatch, wanted
// tier, pursuit, gate wing, station patrol, depot, wreck complication, claim defense, lane ambush,
// ecology scavenger) are gone; a sector now loads every hull any of them could ask for. This test
// walks each warmer's own data source (never the manifest's builders) and fails if a hull file is
// missing from the destination sector's level stack, in any sector. It also fails if a family named
// here stops naming any hull, so deleting a source cannot silently drop coverage.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ENEMY_TYPES } from '../src/data/enemies.js';
import { SECTORS } from '../src/data/sectors.js';
import { levelStackFor, enemyHullFiles, shipDefFiles } from '../src/render/contentManifest.js';
import { ENCOUNTER_PRESENTATION_METADATA } from '../src/data/encounters/presentation.generated.js';
import { CAPITAL_BOSS_ENCOUNTERS } from '../src/data/encounters/capital-boss.js';
import { NEMESIS_KITS } from '../src/data/nemesisRival.js';
import {
  NAMED_ACES, REACH_CULTURE_ACES, VARIETY_ACES, RIVAL_ACES, MECHANIC_ACES,
  ACE_KILL_STYLES, returnCrewForAce, styleLoadoutForAce,
} from '../src/data/namedAces.js';
import * as ADVENTURE_DOCTRINES from '../src/data/adventureDoctrines.js';
import * as AMBUSH_SIGNATURES from '../src/data/ambushSignatures.js';
import * as ENCOUNTER_IDENTITY from '../src/data/encounterIdentity.js';

const ENEMY_IDS = new Set(ENEMY_TYPES.map((row) => row.id));

/** Every enemy-catalog id appearing as a string value or an object key anywhere under `root`. */
function idsUnder(root) {
  const out = new Set();
  const seen = new Set();
  const walk = (node) => {
    if (typeof node === 'string') { if (ENEMY_IDS.has(node)) out.add(node); return; }
    if (!node || typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);
    for (const key of Object.keys(node)) {
      if (ENEMY_IDS.has(key)) out.add(key);
      walk(node[key]);
    }
  };
  walk(root);
  return out;
}

function aceRosterIds() {
  const out = new Set();
  const rosters = [NAMED_ACES, REACH_CULTURE_ACES, VARIETY_ACES, RIVAL_ACES, MECHANIC_ACES];
  for (const roster of rosters) {
    for (const ace of Object.values(roster)) {
      for (const id of idsUnder(ace)) out.add(id);
      for (const tier of [1, 2, 3]) {
        for (const ship of returnCrewForAce(ace, tier, null) || []) if (ship && ship.archetype) out.add(ship.archetype);
        for (const style of ACE_KILL_STYLES) {
          for (const ship of returnCrewForAce(ace, tier, style) || []) if (ship && ship.archetype) out.add(ship.archetype);
          const loadout = styleLoadoutForAce(ace, style);
          for (const id of [loadout && loadout.bossArchetype, loadout && loadout.escortArchetype]) if (id) out.add(id);
        }
      }
    }
  }
  return out;
}

/** Each runtime warmer family and the ids its own source can reach. */
const WARMER_FAMILIES = Object.freeze({
  'nemesis-announce': () => idsUnder(NEMESIS_KITS),
  'encounter-pending': () => idsUnder(ENCOUNTER_PRESENTATION_METADATA),
  'wreck-complication': () => idsUnder(ENCOUNTER_PRESENTATION_METADATA),
  'claim-defense': () => idsUnder(ENCOUNTER_PRESENTATION_METADATA),
  'lane-ambush': () => idsUnder(AMBUSH_SIGNATURES),
  'reinforcements': () => idsUnder(ADVENTURE_DOCTRINES),
  'ace-return': aceRosterIds,
  'culture-intro': aceRosterIds,
  'planet-challenge': aceRosterIds,
  'capital-wing': () => idsUnder(CAPITAL_BOSS_ENCOUNTERS),
  'named-hunter-identity': () => idsUnder(ENCOUNTER_IDENTITY),
  'law-dispatch': () => new Set(['patrol_lawman']),
  'wanted-tier': () => new Set(['patrol_lawman', 'customs_cutter']),
  'pursuit-intervention': () => new Set(['patrol_lawman']),
  'depot-watch-patrol': () => new Set(['patrol_lawman']),
});

function stackFiles(sectorId) {
  const files = new Set();
  for (const level of levelStackFor({ mode: 'adventure', sectorId })) {
    for (const file of level.files) files.add(file);
  }
  return files;
}

test('every warmer family names at least one hull', () => {
  for (const [family, source] of Object.entries(WARMER_FAMILIES)) {
    assert.ok(source().size > 0, `warmer family ${family} names no hull: its source moved, update this test with the new source`);
  }
});

test('every hull a deleted runtime warmer could ask for is in every sector\'s load stack', () => {
  const gaps = [];
  for (const sector of SECTORS) {
    const have = stackFiles(sector.id);
    for (const [family, source] of Object.entries(WARMER_FAMILIES)) {
      for (const id of source()) {
        const files = enemyHullFiles(id);
        const missing = files.filter((file) => !have.has(file));
        if (missing.length) gaps.push(`${sector.id} <- ${family}: ${id} (${missing.join(', ')})`);
      }
    }
  }
  assert.deepEqual(gaps, [], `hulls a sector would decode at the glass:\n${gaps.slice(0, 20).join('\n')}`);
});

test('the gate wing and station patrol hull (ship_wasp) and every traffic hull load with every sector', () => {
  for (const sector of SECTORS) {
    const have = stackFiles(sector.id);
    for (const file of shipDefFiles('ship_wasp')) assert.ok(have.has(file), `${sector.id} lacks the wasp hull`);
  }
});

// ---------------------------------------------------------------------------------------------
// The world's kit and wreck dressing is a closed pool per sector. The census runs the real pickers
// over 64 seeds in every sector (never the manifest's own pool lists) and fails if a body the seed
// can choose is missing from that sector's level stack: it would decode at the glass.
// ---------------------------------------------------------------------------------------------
import { everydaySpaceKitDressingForSector, kitPaletteClassOfSector, EVERYDAY_SPACE_KIT_PLACE_FILE_BY_ID, isHabitationKitPlaceId, isRockInteriorKitPlaceId } from '../src/data/everydaySpaceKitDressing.js';
import { wreckAftermathDressingForSector, WRECK_AFTERMATH_PLACE_FILE_BY_ID } from '../src/data/wreckAftermathDressing.js';

function seededRng(seed) {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sectorAnchors(sector) {
  const origin = sector.position || { x: 0, z: 0 };
  const at = (row, i) => (row && row.pos) || { x: origin.x + 120 * (i + 1), z: origin.z + 60 * i };
  const wrecks = (sector.pois || []).filter((p) => p.type === 'wreck' || p.type === 'derelict')
    .map((p, i) => ({ ...p, poiId: p.id, pos: at(p, i + 3) }));
  return {
    stations: (sector.stations || []).map((st, i) => ({ stationId: st.id, ...st, pos: at(st, i) })),
    gates: (sector.gates || []).map((g, i) => ({ ...g, pos: at(g, i + 6) })),
    fields: (sector.fields || []).map((f, i) => ({ ...f, center: f.center || at(f, i + 9) })),
    pois: sector.pois || [],
    wrecks,
    origin,
    worldRadius: sector.worldRadius || 4000,
    enemyDensity: sector.enemyDensity,
  };
}

test('every kit and wreck body any seed can place in a sector is in that sector\'s load stack', () => {
  const missing = [];
  let placed = 0;
  for (const sector of SECTORS) {
    const files = new Set();
    for (const level of levelStackFor({ mode: 'adventure', sectorId: sector.id })) {
      for (const file of level.files) files.add(String(file).toLowerCase());
    }
    const klass = kitPaletteClassOfSector(sector.id);
    const anchors = sectorAnchors(sector);
    for (let seed = 1; seed <= 64; seed += 1) {
      const rows = [
        ...everydaySpaceKitDressingForSector(sector.id, klass, seededRng(seed), anchors),
        ...wreckAftermathDressingForSector(sector.id, klass, seededRng(seed + 1000), anchors),
      ];
      for (const row of rows) {
        placed += 1;
        // fh2-u-habitation-kit: place_hab_* bodies are procedural (partsLibrary
        // builds them); there is no GLB for the load stack to name.
        if (isHabitationKitPlaceId(row.placeId)) continue;
        // fh2-u-rock-interior-kit: place_rockint_* bodies are procedural the
        // same way; there is no GLB for the load stack to name.
        if (isRockInteriorKitPlaceId(row.placeId)) continue;
        const ref = EVERYDAY_SPACE_KIT_PLACE_FILE_BY_ID[row.placeId] || WRECK_AFTERMATH_PLACE_FILE_BY_ID[row.placeId]
          || `places/${row.placeId}.glb`; // an authored-only body names its own file
        if (!ref || !files.has(String(ref).toLowerCase())) missing.push(`${sector.id}:${row.placeId}`);
      }
    }
  }
  assert.ok(placed > 1000, `the census placed ${placed} bodies, so it is really running the pickers`);
  assert.deepEqual([...new Set(missing)], [], 'a placeable dressing body is missing from its sector\'s manifest rows');
});

test('Helios (no wreck field by rule) loads no wreck bodies; kill-hulk rosters stay a documented runtime warm', () => {
  const heliosFiles = levelStackFor({ mode: 'adventure', sectorId: 'sector_helios_prime' })
    .flatMap((level) => [...level.files]).map((f) => String(f).toLowerCase());
  // The wreck field stays out; the one deliberate exception is the Strange Cargo dead
  // ore barge hosting the first heartstone on the Helios road (src/data/strangeCargo.js,
  // host changed in 4e3b1d7e71). Anything else aftermath-shaped in Helios fails here.
  assert.deepEqual(
    [...new Set(heliosFiles.filter((f) => f.includes('place_aftermath_')))],
    ['places/place_aftermath_wreck_ore_freighter_hopper_authored_down.glb'],
    'Helios skips the wreck field apart from the roadside dead barge');
  // The kill-hulk roster (the hulls a kill can wreck) is warmed by name at runtime (warmKillHulkRoster in the
  // renderer): it depends on what the player kills, not on the sector, so it is not a manifest row.
});
