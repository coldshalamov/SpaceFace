// Stage the bounded Godot comparison project and only the GLBs named by a tape.
// Output is generated, disposable, and confined to .devshots/runtime-engine-comparison.

import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256File } from './visual-recipes.mjs';
import { validateTape, summarizeTape } from './tape-schema.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const argv = Object.fromEntries(process.argv.slice(2).map((a) => {
  const m = a.match(/^--([^=]+)(?:=(.*))?$/);
  return m ? [m[1], m[2] ?? true] : [a, true];
}));
const OUTPUT_BASE = resolve(ROOT, '.devshots/runtime-engine-comparison');
const OUT_ROOT = resolve(ROOT, String(argv.out || OUTPUT_BASE));
const PROJECT = join(OUT_ROOT, 'project');
const TAPE = resolve(ROOT, String(argv.tape || join(OUT_ROOT, 'foundry-round6-seed73311.tape.json')));

function within(root, file) {
  const rel = relative(root, file);
  return rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

if (!within(OUTPUT_BASE, OUT_ROOT)) throw new Error(`--out must be under ${OUTPUT_BASE}`);
if (!existsSync(TAPE)) throw new Error(`tape not found: ${TAPE}`);
const tape = JSON.parse(readFileSync(TAPE, 'utf8'));
const validation = validateTape(tape);
if (!validation.ok) {
  console.error(validation.errors.slice(0, 80).join('\n'));
  throw new Error('tape schema validation failed; project not staged');
}
const copied = [];
const hashes = [];
const assetRoot = realpathSync(join(ROOT, 'assets'));
const stagedAssetRoot = join(PROJECT, 'assets', 'parts');
const assets = new Map();
for (const [visualKey, entry] of Object.entries(tape.assets || {})) {
  if (entry.kind !== 'glb') continue;
  const src = realpathSync(resolve(ROOT, entry.path));
  const rel = String(entry.stagedPath || `res://assets/parts/${entry.path.replace(/^assets\/ships\/parts\//, '')}`).replace(/^res:\/\//, '');
  const dest = resolve(PROJECT, rel);
  if (!within(assetRoot, src) || !within(stagedAssetRoot, dest) || !dest.toLowerCase().endsWith('.glb')) {
    throw new Error(`asset path escapes its directory: ${visualKey}`);
  }
  const actual = sha256File(src);
  if (actual !== entry.sha256) throw new Error(`source hash mismatch: ${visualKey}`);
  if (assets.has(dest) && assets.get(dest) !== src) throw new Error(`overlapping asset paths: ${rel}`);
  assets.set(dest, src);
  hashes.push({ visualKey, path: rel, sha256: actual, expected: entry.sha256, ok: true });
  copied.push({ visualKey, from: entry.path, to: rel, bytes: statSync(src).size });
}

mkdirSync(OUT_ROOT, { recursive: true });
if (!within(realpathSync(OUTPUT_BASE), realpathSync(OUT_ROOT))) throw new Error('Output directory resolves outside the comparison folder');
// Use a fresh project so import caches and exports from a different tape cannot leak in.
mkdirSync(PROJECT);
cpSync(join(HERE, 'godot'), PROJECT, { recursive: true });
mkdirSync(join(PROJECT, 'tape'));
mkdirSync(join(PROJECT, 'web'));
copyFileSync(TAPE, join(PROJECT, 'tape', 'foundry-round6-seed73311.tape.json'));
for (const [dest, src] of assets) {
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(src, dest);
}

const receipt = {
  schema: 'spaceface.engineComparison.staging.v1',
  project: PROJECT,
  tape: TAPE,
  copied,
  hashes,
  tapeSummary: summarizeTape(tape),
  warnings: validation.warnings,
  export: {
    webOutput: join(PROJECT, 'web'),
    command: 'godot --headless --path .devshots/runtime-engine-comparison/project --export-release Web web/index.html',
  },
};
mkdirSync(OUT_ROOT, { recursive: true });
writeFileSync(join(OUT_ROOT, 'staging-receipt.json'), `${JSON.stringify(receipt, null, 2)}\n`);
console.log(JSON.stringify({ ok: true, project: PROJECT, copied: copied.length, tape: summarizeTape(tape), warnings: validation.warnings.length }, null, 2));
