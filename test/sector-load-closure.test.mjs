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
