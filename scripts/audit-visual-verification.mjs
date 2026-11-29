// Report the TRUE visual-verification state of the fleet.
//
// A review event can claim anything. What counts is whether a frame exists that is newer than the
// package bytes, because a frame older than the bytes shows different content. This reads the
// shipped packages and their evidence frames and reports what is actually proven.
//
//   node scripts/audit-visual-verification.mjs
//   node scripts/audit-visual-verification.mjs --json=out.json
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const PASS = 'design/program/fleet/graphics-asset-review/material-pass';
const jsonArg = process.argv.find((a) => a.startsWith('--json='));

const packages = fs.readFileSync(path.join(ROOT, PASS, 'packages.jsonl'), 'utf8')
  .trim().split('\n').map(JSON.parse);

const rows = [];
for (const p of packages) {
  const eventPath = path.join(ROOT, PASS, 'events', `${p.key}.json`);
  let event = null;
  try { event = JSON.parse(fs.readFileSync(eventPath, 'utf8')); } catch { /* no event */ }

  const pkgAbs = path.join(ROOT, p.package);
  const pkgMtime = fs.existsSync(pkgAbs) ? fs.statSync(pkgAbs).mtimeMs : 0;

  const frames = [];
  for (const e of event?.evidence || []) {
    if (!/\.png$/i.test(e)) continue;
    const abs = path.join(ROOT, e);
    if (!fs.existsSync(abs)) continue;
    frames.push({ path: e, mtime: fs.statSync(abs).mtimeMs });
  }
  const newest = frames.length ? Math.max(...frames.map((f) => f.mtime)) : 0;

  // A package is visually proven only when a frame is newer than the bytes it depicts.
  const state = !frames.length ? 'no-frame'
    : newest > pkgMtime ? 'proven'
      : 'stale-frame';

  rows.push({
    key: p.key,
    slot: p.slot,
    state,
    frames: frames.length,
    newestFrame: newest ? new Date(newest).toISOString() : null,
    packageWritten: pkgMtime ? new Date(pkgMtime).toISOString() : null,
  });
}

const counts = rows.reduce((m, r) => { m[r.state] = (m[r.state] || 0) + 1; return m; }, {});
const total = rows.length;
const proven = counts.proven || 0;

console.log(`packages: ${total}`);
console.log(`  visually proven (frame newer than bytes): ${proven}`);
console.log(`  stale frame (shows older content):        ${counts['stale-frame'] || 0}`);
console.log(`  no frame at all:                          ${counts['no-frame'] || 0}`);
console.log(`\nvisual verification: ${((proven / total) * 100).toFixed(1)}%`);

const bySlot = {};
for (const r of rows) {
  bySlot[r.slot] = bySlot[r.slot] || { proven: 0, total: 0 };
  bySlot[r.slot].total++;
  if (r.state === 'proven') bySlot[r.slot].proven++;
}
console.log('\nby slot:');
for (const [slot, v] of Object.entries(bySlot).sort((a, b) => b[1].total - a[1].total)) {
  console.log(`  ${slot.padEnd(10)} ${String(v.proven).padStart(4)}/${String(v.total).padEnd(4)} ${((v.proven / v.total) * 100).toFixed(0)}%`);
}

const work = rows.filter((r) => r.state !== 'proven').sort((a, b) => a.key.localeCompare(b.key));
if (work.length) {
  console.log(`\nnext ${Math.min(20, work.length)} to re-capture:`);
  for (const r of work.slice(0, 20)) console.log(`  ${r.state === 'no-frame' ? 'NO FRAME' : 'STALE   '}  ${r.key}`);
}

if (jsonArg) fs.writeFileSync(jsonArg.slice(7), JSON.stringify({ total, proven, counts, rows }, null, 2));
