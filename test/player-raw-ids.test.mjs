// INFERENCE_CLASSES raw-IDs class — a player-facing name/title/label is human copy, never
// the internal camelcase/snake_case ID (`sector_helios_prime`, `cmdty_food`, `wpn_pulse`).
// Scans the core player-facing data tables so the class stays closed.
import test from 'node:test';
import assert from 'node:assert/strict';

import { SHIPS } from '../src/data/ships.js';
import { WEAPONS } from '../src/data/weapons.js';
import { MODULES } from '../src/data/modules.js';
import { COMMODITIES } from '../src/data/commodities.js';
import { FACTION_META } from '../src/data/factions/index.js';
import { SECTORS } from '../src/data/sectors.js';
import { SURVIVAL_ARENAS } from '../src/data/survivalArenas.js';
import { PILOT_NODES } from '../src/data/pilotTree.js';
import { LINE_HEADS } from '../src/data/lineProgression.js';

// The raw internal-ID shape: a lowercase snake_case token namespaced like the data keys
// (`sector_ceres_belt`, `faction_scn`, `ship_wasp`, `wpn_pulse`, `mod_x`, `cmdty_food`,
// `station_helios`, `ast_*`, `enemy_*`, `ZONE_*`). Human copy never looks like this.
const RAW_ID = /\b(?:sector|faction|ship|wpn|mod|cmdty|station|ast|enemy|ZONE)_[a-z0-9_]+\b/i;

function rowsOf(table, tableName) {
  const list = Array.isArray(table) ? table : Object.values(table || {});
  const out = [];
  for (const row of list) {
    if (!row || typeof row !== 'object') continue;
    for (const key of ['name', 'title', 'label']) {
      if (row[key] == null) continue;
      out.push({ tableName, id: row.id || row.key || '?', key, value: row[key] });
    }
  }
  return out;
}

test('every player-facing name/title/label is human copy, never a raw internal ID', () => {
  const offenders = [];
  const tables = [
    ['SHIPS', SHIPS], ['WEAPONS', WEAPONS], ['MODULES', MODULES], ['COMMODITIES', COMMODITIES],
    ['FACTION_META', FACTION_META], ['SECTORS', SECTORS], ['SURVIVAL_ARENAS', SURVIVAL_ARENAS],
    ['PILOT_NODES', PILOT_NODES], ['LINE_HEADS', LINE_HEADS],
  ];
  let checked = 0;
  for (const [tableName, table] of tables) {
    for (const row of rowsOf(table, tableName)) {
      checked += 1;
      if (typeof row.value !== 'string' || !row.value.trim()) {
        offenders.push(`${row.tableName}.${row.id}.${row.key}: empty or non-string`);
        continue;
      }
      if (RAW_ID.test(row.value)) {
        offenders.push(`${row.tableName}.${row.id}.${row.key}: raw ID "${row.value}"`);
      }
    }
  }
  assert.ok(checked > 100, `the census actually ran over the tables (${checked} rows)`);
  assert.deepEqual(offenders, [], 'raw internal IDs must never be the player-facing label');
});
