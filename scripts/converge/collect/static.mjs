// CX-080 — evidence that is cheap to read but is NOT a scored metric.
//
// Two of the plan's numbers belong to plans that have not landed (CX-053's live placeholder census,
// CX-061's mode-tagged barks). Reporting them as 0 would pass a merge that broke them, and turning a
// code scan into a scored proxy would invite optimising the scan instead of the picture. So this
// file only records *diagnostics*: facts a reader can use to see whether the owning plan has
// started, never a number the merge rule gates on.

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { ROOT } from '../util.mjs';

const FALLBACK_NAME = /\b[A-Za-z0-9_]*(?:Fallback|Placeholder|Resolving)[A-Za-z0-9_]*\b/g;
const SCAN_DIRS = ['src/render', 'src/ui'];

function walk(dir, out) {
  let names = [];
  try { names = readdirSync(dir); } catch { return out; }
  for (const name of names) {
    const path = join(dir, name);
    let stat = null;
    try { stat = statSync(path); } catch { continue; }
    if (stat.isDirectory()) walk(path, out);
    else if (/\.(m?js)$/.test(name)) out.push(path);
  }
  return out;
}

export function scanNamedFallbacks(dirs = SCAN_DIRS) {
  const hits = new Map();
  for (const dir of dirs) {
    for (const file of walk(join(ROOT, dir), [])) {
      let text = '';
      try { text = readFileSync(file, 'utf8'); } catch { continue; }
      FALLBACK_NAME.lastIndex = 0;
      let match;
      while ((match = FALLBACK_NAME.exec(text)) !== null) {
        const symbol = match[0];
        if (!hits.has(symbol)) hits.set(symbol, new Set());
        hits.get(symbol).add(relative(ROOT, file).replaceAll('\\', '/'));
      }
    }
  }
  const symbols = [...hits.entries()]
    .map(([symbol, files]) => ({ symbol, files: [...files].sort() }))
    .sort((a, b) => a.symbol.localeCompare(b.symbol));
  return {
    kind: 'diagnostic',
    note: 'Named fallback/placeholder/resolving symbols in the render and UI source. The scored '
      + 'placeholder count belongs to CX-053\'s live scene census, which is not built.',
    symbols: symbols.length,
    files: [...new Set(symbols.flatMap((s) => s.files))].length,
    owners: symbols.slice(0, 40),
  };
}

export function scanBarks() {
  const path = join(ROOT, 'src', 'data', 'barks.js');
  if (!existsSync(path)) return { kind: 'diagnostic', note: 'src/data/barks.js is absent', present: false };
  const text = readFileSync(path, 'utf8');
  const hasModeField = /(?:^|[\s,{])mode\s*:/.test(text);
  const situationCells = (text.match(/^\s*['"]?(?:scan|warn|attack|flee|taunt)['"]?\s*:/gm) || []).length;
  return {
    kind: 'diagnostic',
    note: 'Whether the bark catalog carries a per-line mode tag. CX-061 owns the scored wrong-mode '
      + 'count; until tags exist the scoreboard cannot measure it.',
    present: true,
    hasModeField,
    situationCells,
    file: 'src/data/barks.js',
  };
}

export function collectDiagnostics() {
  return {
    namedFallbacks: scanNamedFallbacks(),
    barks: scanBarks(),
  };
}
