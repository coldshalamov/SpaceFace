// Static, non-game validation for a comparison tape and its referenced asset files.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { validateTape, summarizeTape } from './tape-schema.mjs';
import { sha256File } from './visual-recipes.mjs';

const file = resolve(process.argv[2] || '.devshots/runtime-engine-comparison/foundry-round6-seed73311.tape.json');
const tape = JSON.parse(readFileSync(file, 'utf8'));
const validation = validateTape(tape);
const assetRows = [];
for (const [visualKey, entry] of Object.entries(tape.assets || {})) {
  if (entry.kind !== 'glb') continue;
  const path = resolve(entry.path);
  const row = { visualKey, path: entry.path, exists: existsSync(path) };
  if (row.exists) {
    row.bytes = statSync(path).size;
    row.sha256 = sha256File(path);
    row.hashOk = row.sha256 === entry.sha256;
  }
  assetRows.push(row);
}
const missing = assetRows.filter((row) => !row.exists);
const badHash = assetRows.filter((row) => row.exists && !row.hashOk);
const result = {
  file,
  schemaOk: validation.ok,
  errors: validation.errors,
  warnings: validation.warnings,
  summary: summarizeTape(tape),
  glbAssets: assetRows.length,
  missing,
  badHash,
  omissions: tape.validation?.omissions || [],
};
console.log(JSON.stringify(result, null, 2));
if (!validation.ok || missing.length || badHash.length) process.exitCode = 2;
