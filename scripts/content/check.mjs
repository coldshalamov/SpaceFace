// Build-time content check — the three first content kinds against hand-written JSON Schema
// (plan job F11-CONTENT-PACK, decision memo D27: plain hand-written JSON Schema + Ajv).
//
//   npm run -s content:check                        validate the real tables (gate step `content`)
//   node scripts/content/check.mjs --kind=weapon --fixture=<row.json>
//                                                   validate one fixture row (used by
//                                                   test/content-check.test.mjs to prove the
//                                                   lint fires on seeded bad rows)
//
// Each schema in schemas/ describes the rows its data module exports; the `definitions`
// entries with empty enums (weaponId, techId, commodityId, ...) are filled here from the
// live tables before compiling, so "id references another table" is checked against the
// real ids and can never go stale. `file:line` style errors print the data file, the row
// id and the field path. Exits 1 on any error.
//
// This check runs at build time only. It does NOT replace the runtime user-content
// validators inside the data modules: user-dropped JSON arrives after the build, and those
// passes (e.g. weapons.js userWeaponProblem) are what guard it.

import Ajv from 'ajv';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Windows ESM dynamic import needs a file:// URL for absolute paths.
const importRepoModule = (repoRelative) => import(pathToFileURL(join(REPO, repoRelative)).href);

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');

const SCHEMA_FILES = {
  weapon: join(HERE, 'schemas', 'weapon.schema.json'),
  enemy: join(HERE, 'schemas', 'enemy.schema.json'),
  sector: join(HERE, 'schemas', 'sector.schema.json'),
};
const DATA_FILES = {
  weapon: 'src/data/weapons.js',
  enemy: 'src/data/enemies.js',
  sector: 'src/data/sectors.js',
};

// The id vocabularies the schemas reference, read from the owning tables at run time.
async function referenceIdSets() {
  const [weapons, ships, commodities, tech, mining, combatDefs, enemies, factions, doctrine] =
    await Promise.all([
      importRepoModule('src/data/weapons.js'),
      importRepoModule('src/data/ships.js'),
      importRepoModule('src/data/commodities.js'),
      importRepoModule('src/data/tech.js'),
      importRepoModule('src/data/mining.js'),
      importRepoModule('src/data/combatDefs.js'),
      importRepoModule('src/data/enemies.js'),
      importRepoModule('src/data/factions/index.js'),
      importRepoModule('src/ai/combatDoctrine.js'),
    ]);
  const weaponIds = weapons.WEAPONS.map((w) => w.id);
  return {
    weaponId: [...new Set(weaponIds)],
    techId: tech.TECH_NODES.map((t) => t.id),
    commodityId: commodities.COMMODITIES.map((c) => c.id),
    statusId: combatDefs.STATUS_DEFS.map((s) => s.id),
    moduleId: [...new Set([
      ...weapons.WEAPONS.flatMap((w) => (w.attackTraits || []).flatMap((t) => Array.isArray(t) ? [t[0]] : [t])),
    ])],
    shipId: ships.SHIPS.map((s) => s.id),
    factionId: [...factions.FACTION_BY_ID.keys()],
    doctrineId: Object.values(doctrine.CombatDoctrineId),
    enemyId: enemies.ENEMY_TYPES.map((e) => e.id),
    asteroidTypeId: mining.ASTEROIDS.map((a) => a.id || a.type),
    sectorId: null, // filled after SECTORS itself is imported (self reference)
  };
}

// Fill every definition named `<kind>Id`-style that the schema left empty, then compile.
function compileSchema(AjvCtor, schema, idSets) {
  const defs = schema.definitions || (schema.definitions = {});
  for (const [name, def] of Object.entries(defs)) {
    if (def && Array.isArray(def.enum) && def.enum.length === 0) {
      const ids = idSets[name];
      if (!ids) throw new Error(`schema ${schema.$id}: definition "${name}" has no reference id set`);
      if (name === 'sectorId' && !ids.length) throw new Error('sectorId set not filled yet');
      def.enum = [...ids].sort();
      def.description = `${name} values from the live tables (injected by scripts/content/check.mjs)`;
    }
  }
  const ajv = new AjvCtor({ allErrors: true, strict: false });
  return ajv.compile(schema);
}

export const KINDS = Object.keys(SCHEMA_FILES);

/** Validate `rows` as `kind`; returns [{ row, path, message }] (empty = clean). */
export async function validateRows(kind, rows) {
  if (!SCHEMA_FILES[kind]) throw new Error(`unknown content kind "${kind}"`);
  const idSets = await referenceIdSets();
  const [dataMod, schema] = await Promise.all([
    importRepoModule(DATA_FILES[kind]),
    Promise.resolve(JSON.parse(readFileSync(SCHEMA_FILES[kind], 'utf8'))),
  ]);
  if (kind === 'sector') {
    idSets.sectorId = dataMod.SECTORS.map((s) => s.id);
  } else if (kind === 'enemy') {
    idSets.enemyId = dataMod.ENEMY_TYPES.map((e) => e.id);
    idSets.weaponId = [...new Set([...idSets.weaponId])];
  }
  const validate = compileSchema(Ajv, schema, idSets);
  const errors = [];
  for (const row of rows) {
    if (!validate(row)) {
      for (const err of validate.errors) {
        errors.push({
          row,
          rowId: String((row && row.id) ?? '<no id>'),
          path: err.instancePath || '(row)',
          message: err.message,
          keyword: err.keyword,
          params: err.params,
        });
      }
    }
  }
  return errors;
}

function formatError(kind, e) {
  return `${DATA_FILES[kind]}  ${e.rowId}  ${e.path}: ${e.message}`;
}

async function main() {
  const argv = process.argv.slice(2);
  const kindArg = argv.find((a) => a.startsWith('--kind='));
  const fixtureArg = argv.find((a) => a.startsWith('--fixture='));

  if (kindArg || fixtureArg) {
    if (!kindArg || !fixtureArg) {
      console.error('fixture mode needs both --kind=<weapon|enemy|sector> and --fixture=<row.json>');
      return 2;
    }
    const kind = kindArg.slice('--kind='.length);
    const row = JSON.parse(readFileSync(resolve(fixtureArg.slice('--fixture='.length)), 'utf8'));
    const errors = await validateRows(kind, [row]);
    if (!errors.length) {
      console.log(`FAIL fixture passed when it must fail: ${fixtureArg} (${kind})`);
      return 1;
    }
    for (const e of errors) console.log(`${DATA_FILES[kind]}  ${e.rowId}  ${e.path}: ${e.message}`);
    return 1;
  }

  let failed = 0;
  for (const kind of KINDS) {
    const dataMod = await importRepoModule(DATA_FILES[kind]);
    const rows = kind === 'weapon' ? dataMod.WEAPONS : kind === 'enemy' ? dataMod.ENEMY_TYPES : dataMod.SECTORS;
    const errors = await validateRows(kind, rows);
    if (errors.length) {
      failed += errors.length;
      console.log(`FAIL ${DATA_FILES[kind]} — ${errors.length} error(s) in ${rows.length} rows:`);
      for (const e of errors) console.log('  ' + formatError(kind, e));
    } else {
      console.log(`ok   ${DATA_FILES[kind]} — ${rows.length} rows valid`);
    }
  }
  if (failed) {
    console.log(`\ncontent check: ${failed} error(s)`);
    return 1;
  }
  console.log('\ncontent check: all kinds valid');
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main();
}
