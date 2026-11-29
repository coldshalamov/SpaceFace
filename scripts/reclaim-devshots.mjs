// Find abandoned scratch evidence under .devshots: old, large, and not referenced by any
// review record. Prints a plan; deletes nothing unless --delete is passed.
//
//   node scripts/reclaim-devshots.mjs                 # report only
//   node scripts/reclaim-devshots.mjs --delete        # delete the safe set
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const DEV = path.join(ROOT, '.devshots');
const DELETE = process.argv.includes('--delete');
// Anything touched this recently is a live session's working set.
const PROTECT_DAYS = Number(process.env.PROTECT_DAYS || 3);

// Never delete: the game lock lives here, and these are structural.
const ALWAYS_KEEP = new Set(['fleet', 'game-queue']);

function dirStats(dir) {
  let files = 0, bytes = 0, newest = 0, oldest = Infinity;
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop();
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { stack.push(p); continue; }
      try {
        const st = fs.statSync(p);
        files++; bytes += st.size;
        if (st.mtimeMs > newest) newest = st.mtimeMs;
        if (st.mtimeMs < oldest) oldest = st.mtimeMs;
      } catch { /* vanished or locked */ }
    }
  }
  return { files, bytes, newest, oldest };
}

// Collect every path referenced by the review records so evidence is never silently destroyed.
const referenced = new Set();
function walkCollect(dir) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { walkCollect(p); continue; }
    if (!/\.(json|md|jsonl)$/i.test(e.name)) continue;
    let text;
    try { text = fs.readFileSync(p, 'utf8'); } catch { continue; }
    for (const m of text.matchAll(/\.devshots\/[A-Za-z0-9_.@/-]+/g)) referenced.add(m[0].replace(/[.,)'"`]+$/, ''));
  }
}
// Scan every place a record could cite evidence, not just the graphics review tree.
for (const rel of [
  'design',
  'docs',
  'test',
  'tools',
  'scripts',
  'build_map.md',
  'AGENTS.md',
]) {
  const p = path.join(ROOT, rel);
  if (!fs.existsSync(p)) continue;
  if (fs.statSync(p).isDirectory()) walkCollect(p);
  else {
    try {
      const text = fs.readFileSync(p, 'utf8');
      for (const m of text.matchAll(/\.devshots\/[A-Za-z0-9_.@/-]+/g)) referenced.add(m[0].replace(/[.,)'"`]+$/, ''));
    } catch { /* skip */ }
  }
}

const topRef = new Set();
for (const r of referenced) {
  const seg = r.split('/')[1];
  if (seg) topRef.add(seg);
}

const now = Date.now();
const rows = [];
for (const e of fs.readdirSync(DEV, { withFileTypes: true })) {
  if (!e.isDirectory()) continue;
  if (ALWAYS_KEEP.has(e.name)) continue;
  const full = path.join(DEV, e.name);
  const s = dirStats(full);
  const ageDays = (now - s.newest) / 86400000;
  const isReferenced = topRef.has(e.name);
  const live = ageDays < PROTECT_DAYS;
  rows.push({ name: e.name, ...s, ageDays, isReferenced, live, full });
}

rows.sort((a, b) => b.bytes - a.bytes);

const safe = rows.filter((r) => !r.live && !r.isReferenced);
const kept = rows.filter((r) => r.live || r.isReferenced);

const mb = (b) => `${(b / 1073741824).toFixed(1)} GB`;
console.log(`=== safe to delete (older than ${PROTECT_DAYS}d, unreferenced) ===`);
console.log(`    ${safe.length} dirs, ${mb(safe.reduce((s, r) => s + r.bytes, 0))}`);
for (const r of safe.slice(0, 30)) console.log(`  ${mb(r.bytes).padStart(9)}  ${String(r.files).padStart(7)}f  ${r.ageDays.toFixed(0).padStart(3)}d  ${r.name}`);

console.log(`\n=== kept (live or referenced) ===`);
console.log(`    ${kept.length} dirs, ${mb(kept.reduce((s, r) => s + r.bytes, 0))}`);
for (const r of kept.slice(0, 20)) console.log(`  ${mb(r.bytes).padStart(9)}  ${r.live ? 'LIVE ' : 'REF  '}  ${r.ageDays.toFixed(0).padStart(3)}d  ${r.name}`);

if (DELETE) {
  let removed = 0, freed = 0;
  for (const r of safe) {
    try { fs.rmSync(r.full, { recursive: true, force: true, maxRetries: 3 }); removed++; freed += r.bytes; }
    catch (err) { console.log(`  FAILED ${r.name}: ${err.message}`); }
  }
  console.log(`\ndeleted ${removed} dirs, ~${mb(freed)} reclaimed`);
}
