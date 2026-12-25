// Offline place inventories share geometry and texture descriptions. The game
// reads its compact cast directly from archetypes.index.json, never this catalog.
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

export const PLACE_CATALOG = 'assets/cooked/archetypes.catalog.json';

function intern(table, key, value) {
  if (!Object.hasOwn(table, key)) table[key] = value;
  else if (!isDeepStrictEqual(table[key], value)) throw new Error('Conflicting place asset ' + key);
}

const sorted = rows => Object.fromEntries(Object.keys(rows).sort().map(key => [key, rows[key]]));

export function writePlaceInventories(files, places) {
  const packages = Object.create(null), records = Object.create(null);
  for (const place of places) {
    const local = {};
    for (const [key, pkg] of Object.entries(place.packages)) intern(packages, key, pkg);
    for (const [key, { tier, budget, ...asset }] of Object.entries(place.records)) {
      intern(records, key, asset);
      local[key] = { tier, budget };
    }
    const inventory = { ...place, schema: 'spaceface.place.v2', records: local, packages: Object.keys(place.packages) };
    files.set('assets/cooked/places/' + place.id + '.json', JSON.stringify(inventory) + '\n');
  }
  const catalog = { packages: sorted(packages), records: sorted(records) };
  files.set(PLACE_CATALOG, JSON.stringify(catalog) + '\n');
}

export function expandPlace(inventory, catalog) {
  if (inventory.schema !== 'spaceface.place.v2') throw new Error('Rebuild place inventory ' + inventory.id);
  function get(table, key) {
    if (!Object.hasOwn(table, key)) throw new Error(inventory.id + ': missing catalog entry ' + key);
    return table[key];
  }
  const packages = Object.fromEntries(inventory.packages.map(key => [key, get(catalog.packages, key)]));
  const records = {};
  for (const [key, terms] of Object.entries(inventory.records)) {
    records[key] = { ...get(catalog.records, key), ...terms };
  }
  return { ...inventory, schema: 'spaceface.place.v1', packages, records };
}

const read = path => JSON.parse(readFileSync(new URL('../../' + path, import.meta.url), 'utf8'));
let catalog;
export function readCookedPlace(id) {
  return expandPlace(read('assets/cooked/places/' + id + '.json'), catalog ??= read(PLACE_CATALOG));
}
