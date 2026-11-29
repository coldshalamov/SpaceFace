#!/usr/bin/env node
// Write assets/ui/arsenal/<id>.svg — every arsenal mark as a standalone file for CSS masks and <img>.
// Each file is exactly arsenalIcon(id, 24): test/arsenal-identity.test.mjs holds the two equal, byte
// for byte, so redraw a mark in src/ui/orrery/arsenalMarks.js and run this.
//
//   node scripts/export-arsenal-svg.mjs           # write every file, remove any whose id is gone
//   node scripts/export-arsenal-svg.mjs --check   # exit 1 if a file is stale, missing or orphaned
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ARSENAL_IDENTITIES } from '../src/data/arsenalIdentity.js';
import { ARSENAL_TOOL_IDS, arsenalIcon } from '../src/ui/orrery/arsenalGlyphs.js';

const OUT = fileURLToPath(new URL('../assets/ui/arsenal/', import.meta.url));
const check = process.argv.includes('--check');
const ids = [...new Set([...Object.keys(ARSENAL_IDENTITIES), ...ARSENAL_TOOL_IDS])].sort();
const files = existsSync(OUT) ? readdirSync(OUT).filter((name) => name.endsWith('.svg')) : [];
const stale = [], missing = [], orphaned = files.filter((name) => !ids.includes(name.slice(0, -4)));

for (const id of ids) {
  const file = path.join(OUT, `${id}.svg`), markup = `${arsenalIcon(id, 24)}\n`;
  if (!existsSync(file)) { missing.push(id); if (!check) writeFileSync(file, markup); continue; }
  if (readFileSync(file, 'utf8') !== markup) { stale.push(id); if (!check) writeFileSync(file, markup); }
}
if (!check) for (const name of orphaned) rmSync(path.join(OUT, name));

const wrote = missing.length + stale.length + orphaned.length;
console.log(`arsenal svg: ${ids.length} marks, ${wrote} written, ${orphaned.length} removed (${path.relative(process.cwd(), OUT)})`);
if (check && wrote) {
  for (const id of stale) console.error(`  stale:    ${id}.svg — run node scripts/export-arsenal-svg.mjs`);
  for (const id of missing) console.error(`  missing:  ${id}.svg — run node scripts/export-arsenal-svg.mjs`);
  for (const name of orphaned) console.error(`  orphaned: ${name} — no arsenal id by this name`);
  process.exitCode = 1;
}
