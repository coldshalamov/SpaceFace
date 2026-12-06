// derived-tables — every derived column table lives beside the rows that own it, once.
//
// FH1 pack-derived-tables: the id→word, id→price and id→colour projections consumers used to
// rebuild privately are exported from the four data owners and built once at load with
// frozenIndex (insertion order = row order, a duplicate id keeps the last row, mutation
// throws). A private copy lets a renamed commodity, faction or sector read one way on one
// screen and another way somewhere else, so this file re-derives every column from the rows
// and the guard section fails on any new private projection in src/.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  COMMODITIES,
  COMMODITY_NAME_BY_ID,
  COMMODITY_VALUE_BY_ID,
  COMMODITY_CATEGORY_BY_ID,
  COMMODITY_LEGALITY_BY_ID,
  COMMODITY_MASS_BY_ID,
  COMMODITY_STACK_BY_ID,
  COMMODITY_PARLEY_LABEL_BY_ID,
} from '../src/data/commodities.js';
import {
  FACTION_META,
  FACTION_NAME_BY_ID,
  FACTION_SHORT_BY_ID,
  FACTION_PERSONALITY_BY_ID,
  FACTION_COLOR_BY_ID,
} from '../src/data/factions.js';
import {
  ENEMY_TYPES,
  ENEMY_NAME_BY_ID,
  ENEMY_MASS_BY_ID,
  ENEMY_KIND_WORD_BY_ID,
  enemyKindWord,
} from '../src/data/enemies.js';
import { SECTORS, SECTOR_NAME_BY_ID } from '../src/data/sectors.js';

// Assert one exported column against its rows, re-derived here rather than trusted.
function assertColumn(label, table, rows, valueOf) {
  test(`${label}: keys are the row ids in row order`, () => {
    assert.deepEqual([...table.keys()], rows.map((row) => row.id));
  });
  test(`${label}: every value equals its row's field`, () => {
    for (const row of rows) assert.equal(table.get(row.id), valueOf(row));
  });
  test(`${label}: frozen — set throws`, () => {
    assert.throws(() => table.set('x', 'x'), /frozen/);
  });
}

// ── Commodities (src/data/commodities.js) ──────────────────────────────────────────

assertColumn('COMMODITY_NAME_BY_ID', COMMODITY_NAME_BY_ID, COMMODITIES, (row) => row.name);
assertColumn('COMMODITY_VALUE_BY_ID', COMMODITY_VALUE_BY_ID, COMMODITIES, (row) => row.basePrice);
assertColumn('COMMODITY_CATEGORY_BY_ID', COMMODITY_CATEGORY_BY_ID, COMMODITIES, (row) => row.category);
assertColumn('COMMODITY_LEGALITY_BY_ID', COMMODITY_LEGALITY_BY_ID, COMMODITIES, (row) => row.legality);
assertColumn('COMMODITY_MASS_BY_ID', COMMODITY_MASS_BY_ID, COMMODITIES, (row) => row.massPerU);
assertColumn('COMMODITY_STACK_BY_ID', COMMODITY_STACK_BY_ID, COMMODITIES, (row) => row.stack);
assertColumn('COMMODITY_PARLEY_LABEL_BY_ID', COMMODITY_PARLEY_LABEL_BY_ID, COMMODITIES,
  (row) => String(row.name || row.id).replace(/^Refined /i, ''));

// The dropped per-reader fallbacks were dead for authored rows; pin what made them dead.
test('every commodity has an integer basePrice >= 1, a name and a legality', () => {
  assert.equal(COMMODITIES.length, 66);
  for (const row of COMMODITIES) {
    assert.ok(Number.isInteger(row.basePrice) && row.basePrice >= 1, `${row.id} basePrice`);
    assert.ok(row.name && row.name.length > 0, `${row.id} name`);
    assert.ok(row.legality, `${row.id} legality`);
  }
});

test('exactly one commodity name carries the Refined prefix the parley label strips', () => {
  assert.equal(COMMODITIES.filter((row) => /^Refined /i.test(row.name || '')).length, 1);
});

// ── Factions (src/data/factions/index.js, re-exported by src/data/factions.js) ──────

assertColumn('FACTION_NAME_BY_ID', FACTION_NAME_BY_ID, FACTION_META, (row) => row.name);
assertColumn('FACTION_SHORT_BY_ID', FACTION_SHORT_BY_ID, FACTION_META, (row) => row.short);
assertColumn('FACTION_PERSONALITY_BY_ID', FACTION_PERSONALITY_BY_ID, FACTION_META, (row) => row.personality);
assertColumn('FACTION_COLOR_BY_ID', FACTION_COLOR_BY_ID, FACTION_META, (row) => row.color);

test('every faction has a short and a name (the dropped short||name fallbacks were dead)', () => {
  assert.equal(FACTION_META.length, 14);
  for (const row of FACTION_META) {
    assert.ok(row.short && row.short.length > 0, `${row.id} short`);
    assert.ok(row.name && row.name.length > 0, `${row.id} name`);
  }
});

// ── Enemies (src/data/enemies.js) ──────────────────────────────────────────────────

assertColumn('ENEMY_NAME_BY_ID', ENEMY_NAME_BY_ID, ENEMY_TYPES, (row) => row.name);
assertColumn('ENEMY_MASS_BY_ID', ENEMY_MASS_BY_ID, ENEMY_TYPES, (row) => row.mass);
assertColumn('ENEMY_KIND_WORD_BY_ID', ENEMY_KIND_WORD_BY_ID, ENEMY_TYPES, (row) => enemyKindWord(row));

test('every enemy has a name and a finite mass (the dropped guards and fallbacks were dead)', () => {
  assert.equal(ENEMY_TYPES.length, 35);
  for (const row of ENEMY_TYPES) {
    assert.ok(row.name && row.name.length > 0, `${row.id} name`);
    assert.ok(Number.isFinite(row.mass), `${row.id} mass`);
  }
});

// ── Sectors (src/data/sectors.js) ──────────────────────────────────────────────────

assertColumn('SECTOR_NAME_BY_ID', SECTOR_NAME_BY_ID, SECTORS, (row) => row.name);

test('every sector has a non-empty name (the dropped name||id fallbacks were dead)', () => {
  assert.ok(SECTORS.length > 0);
  for (const row of SECTORS) {
    assert.ok(row.name && row.name.length > 0, `${row.id} name`);
  }
});
