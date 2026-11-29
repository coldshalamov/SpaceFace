// Compare every render package's declared source binding against the release GLB it ships from.
//
// A package records the exact bytes it was compiled from (`provenance.sourceGlb`). If the release
// GLB has since changed, the package is a picture of a file that no longer exists: the player flies
// the package, so every texture and material fix made to the release is invisible until the package
// is rebuilt. This is the check that separates "the art is wrong" from "the art never shipped".
//
//   node scripts/audit-render-package-freshness.mjs [--json=out.json]
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const ROOT = process.cwd();
const PILOTS = 'assets/ships/render-packages/pilots.json';
const jsonArg = process.argv.find((a) => a.startsWith('--json='));

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const pilots = JSON.parse(fs.readFileSync(path.join(ROOT, PILOTS), 'utf8')).pilots;

const rows = [];
const hashCache = new Map();
for (const pilot of pilots) {
  const metadataPath = path.join(ROOT, pilot.metadataUrl);
  let metadata;
  try { metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8')); }
  catch { rows.push({ key: pilot.key, state: 'no-metadata' }); continue; }

  const declared = metadata.provenance?.sourceGlb || null;
  const releasePath = path.join(ROOT, pilot.sourceUrl);
  if (!fs.existsSync(releasePath)) { rows.push({ key: pilot.key, state: 'missing-release', declared }); continue; }

  let current = hashCache.get(pilot.sourceUrl);
  if (!current) {
    const bytes = fs.readFileSync(releasePath);
    current = { sha256: sha256(bytes), bytes: bytes.length };
    hashCache.set(pilot.sourceUrl, current);
  }

  const sourceMatch = declared && declared.sha256 === current.sha256;
  const pilotMatch = pilot.releaseSha256 === current.sha256;
  rows.push({
    key: pilot.key,
    slot: pilot.slot,
    state: sourceMatch && pilotMatch ? 'fresh' : 'stale',
    declaredSha256: declared?.sha256 ?? null,
    declaredBytes: declared?.bytes ?? null,
    currentSha256: current.sha256,
    currentBytes: current.bytes,
    pilotSha256: pilot.releaseSha256,
    release: pilot.sourceUrl,
  });
}

const counts = rows.reduce((acc, row) => { acc[row.state] = (acc[row.state] || 0) + 1; return acc; }, {});
console.log(`packages: ${rows.length}`);
for (const [state, count] of Object.entries(counts).sort((a, b) => b[1] - a[1])) {
  console.log(`  ${state.padEnd(16)} ${count}`);
}

const stale = rows.filter((row) => row.state !== 'fresh');
if (stale.length) {
  const bySlot = {};
  for (const row of stale) bySlot[row.slot] = (bySlot[row.slot] || 0) + 1;
  console.log('\nstale by slot:', JSON.stringify(bySlot));
  console.log('\nfirst 40 stale packages:');
  for (const row of stale.slice(0, 40)) {
    const delta = row.declaredBytes && row.currentBytes
      ? `${row.declaredBytes} -> ${row.currentBytes} B`
      : row.state;
    console.log(`  ${row.key.padEnd(38)} ${delta}`);
  }
}

if (jsonArg) {
  fs.writeFileSync(jsonArg.slice(7), JSON.stringify({
    checkedAt: new Date().toISOString(), counts, rows,
  }, null, 2));
  console.log(`\nwrote ${jsonArg.slice(7)}`);
}
process.exitCode = counts.stale ? 1 : 0;
