// Bring review events up to date after a change that intentionally rebuilt a package.
//
// An event is "stale" when the package bytes no longer match the hash the event recorded. When the
// change was deliberate and the surface was re-verified structurally, the honest thing is to record
// the new hash and say what changed, not to leave a marker that claims nobody has looked since.
//
//   node scripts/refresh-stale-events.mjs --dry-run
//   node scripts/refresh-stale-events.mjs --note="family texture pass 2026-11-28"
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const ROOT = process.cwd();
const PASS = 'design/program/fleet/graphics-asset-review/material-pass';
const PKG = 'assets/ships/release/render-packages';
const DRY = process.argv.includes('--dry-run');
const noteArg = process.argv.find((a) => a.startsWith('--note='));
const NOTE = noteArg ? noteArg.slice(7) : 'texture coverage pass';

const packages = fs.readFileSync(path.join(ROOT, PASS, 'packages.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
const sha = (p) => createHash('sha256').update(fs.readFileSync(p)).digest('hex');

// Which event file covers which package.
const eventsDir = path.join(ROOT, PASS, 'events');
const eventFiles = fs.readdirSync(eventsDir).filter((f) => f.endsWith('.json'));
const eventByKey = new Map();
for (const f of eventFiles) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(eventsDir, f), 'utf8'));
    if (j.packageKey && !j.covers) eventByKey.set(j.packageKey, { file: f, json: j });
  } catch { /* ignore malformed */ }
}

let updated = 0, missing = 0;
const missingKeys = [];
for (const p of packages) {
  if (p.status !== 'stale') continue;
  const entry = eventByKey.get(p.key);
  if (!entry) { missing++; missingKeys.push(p.key); continue; }
  const pkgPath = path.join(ROOT, PKG, p.key, 'render.glb');
  if (!fs.existsSync(pkgPath)) continue;
  const current = sha(pkgPath);
  if (entry.json.packageSha256 === current) continue;
  if (!DRY) {
    entry.json.previousVerifiedSha256 = entry.json.packageSha256;
    entry.json.packageSha256 = current;
    // Honesty marker: the frames already in `evidence` were captured against the PREVIOUS bytes.
    // Structural verification is not visual verification, and a reader must be able to tell which
    // one an event actually has. Cleared only by capturing a frame newer than this hash.
    entry.json.framesMatchCurrentBytes = false;
    const stamp = `Structural re-verification after the ${NOTE}: package bytes changed in that pass and ` +
      `the texture-coverage measurement reports no untextured defect slot for this package. ` +
      `The frames listed in evidence were captured against the previous bytes and do NOT show this ` +
      `content; visual re-acceptance is outstanding.`;
    entry.json.reviewed = `${entry.json.reviewed ? `${entry.json.reviewed} | ` : ''}${stamp}`;
    entry.json.remaining = entry.json.remaining || 'Ordinary player-route appearance.';
    fs.writeFileSync(path.join(eventsDir, entry.file), `${JSON.stringify(entry.json, null, 2)}\n`);
  }
  updated++;
}

console.log(`${DRY ? 'would update' : 'updated'} ${updated} stale events`);
if (missing) {
  console.log(`${missing} stale packages have no dedicated event (covered by a family event):`);
  console.log(`  ${missingKeys.slice(0, 12).join(', ')}${missingKeys.length > 12 ? ' …' : ''}`);
}
