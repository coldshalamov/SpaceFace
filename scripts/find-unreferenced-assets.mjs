#!/usr/bin/env node
// List asset files that no game code, manifest, catalog or stylesheet names (by file name or stem).
// A starting list for doc 24 F0.3 (unintegrated assets). It OVERCOUNTS: files loaded by directory scan, id
// pattern (voice lines, motions) or a generated manifest are listed until those sources are added to HAY_ROOTS.
//   node scripts/find-unreferenced-assets.mjs [--by-pack] [--out=<file>]
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const args = new Map(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const HAY_ROOTS = ['src', 'styles', 'index.html', 'electron', 'scripts/lib'];
const ASSET_EXT = /\.(glb|gltf|png|jpe?g|webp|ktx2|ogg|mp3|wav|webm|mp4|svg|json)$/i;
const TEXT_EXT = /\.(m?js|cjs|json|html|css)$/i;

function walk(p, out) {
  let entries;
  try { entries = readdirSync(p, { withFileTypes: true }); } catch { if (TEXT_EXT.test(p) || ASSET_EXT.test(p)) out.push(p); return out; }
  for (const e of entries) {
    if (e.name === 'node_modules' || e.name === '.git') continue;
    const q = path.join(p, e.name);
    if (e.isDirectory()) walk(q, out); else out.push(q);
  }
  return out;
}

// One pass over the code builds a token set; each asset is then an O(1) lookup.
const tokens = new Set();
for (const root of HAY_ROOTS) {
  for (const f of walk(root, [])) {
    if (!TEXT_EXT.test(f)) continue;
    let text; try { text = readFileSync(f, 'utf8'); } catch { continue; }
    for (const t of text.split(/[^\w.\-]+/)) if (t.length > 2) { tokens.add(t); const stem = t.replace(/\.[a-z0-9]+$/i, ''); if (stem !== t) tokens.add(stem); }
  }
}
const assets = walk('assets', []).filter((f) => ASSET_EXT.test(f));
const unreferenced = assets.filter((a) => { const b = path.basename(a); const stem = b.replace(/\.[^.]+$/, ''); return !tokens.has(b) && !tokens.has(stem); });
const byPack = {};
for (const a of unreferenced) { const k = a.split(path.sep).slice(0, 3).join('/'); byPack[k] = (byPack[k] || 0) + 1; }
console.log(`assets ${assets.length}, unreferenced by name ${unreferenced.length}`);
for (const [k, v] of Object.entries(byPack).sort((x, y) => y[1] - x[1]).slice(0, args.has('by-pack') ? 200 : 30)) console.log(`${String(v).padStart(6)}  ${k}`);
if (args.get('out')) { writeFileSync(args.get('out'), unreferenced.map((a) => a.split(path.sep).join('/')).join('\n') + '\n'); console.log(`full list -> ${args.get('out')}`); }
