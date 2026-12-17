// The title chunk (bootEntry + titleEntry) must reach no sim, render or vendor code through STATIC imports.
// build-bundle.mjs fails the player build on this at release time; this test shows the break in seconds.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BOOT_DIET_TITLE_BANNED_PREFIXES } from '../scripts/lib/bootDietPrefixes.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STATIC = /(?:^|[\n;])\s*(?:import|export)\s*(?:[^'"()]*?\sfrom\s*)?['"]([^'"]+)['"]/g;

function staticImports(file) {
  const text = fs.readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1');
  const out = [];
  for (const m of text.matchAll(STATIC)) if (m[1].startsWith('.')) out.push(path.resolve(path.dirname(file), m[1]));
  return out;
}

test('the title closure reaches no banned folder through static imports', () => {
  const seen = new Set();
  const via = new Map();
  const stack = ['src/ui/bootEntry.js', 'src/ui/titleEntry.js'].map((f) => path.join(root, f));
  while (stack.length) {
    const f = stack.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    for (const dep of staticImports(f)) {
      if (!via.has(dep)) via.set(dep, f);
      if (fs.existsSync(dep)) stack.push(dep);
    }
  }
  const rel = (f) => path.relative(root, f).split(path.sep).join('/');
  const bad = [...seen].map(rel).filter((r) => BOOT_DIET_TITLE_BANNED_PREFIXES.some((p) => r.startsWith(p)));
  assert.ok(seen.size > 5, 'the walk must actually reach the title modules');
  assert.deepEqual(bad.map((r) => `${r} <- ${rel(via.get(path.join(root, r)))}`), [], 'title closure reaches banned code');
});
