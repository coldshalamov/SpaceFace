// Re-record the everyday space kit build report's source identity after an intentional source change.
//
// build-pack-release-assets.mjs refuses to build when a kit source GLB's bytes no longer match the
// record in assets/incubator/everyday_space_kit/evidence/build-report.json. That guard is correct:
// it stops an unnoticed or accidental source edit from shipping. When a source change IS intended
// (for example the shared wear-map pass in texture-everyday-kit.mjs), this records the new identity
// deliberately, so the guard keeps protecting every other asset.
//
//   node scripts/record-everyday-kit-sources.mjs --dry-run
//   node scripts/record-everyday-kit-sources.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const ROOT = process.cwd();
const REPORT = 'assets/incubator/everyday_space_kit/evidence/build-report.json';
const SRC_DIR = 'assets/incubator/everyday_space_kit/source';
const DRY = process.argv.includes('--dry-run');

const reportPath = path.join(ROOT, REPORT);
const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
const assets = report.assets || [];
if (!assets.length) throw new Error(`${REPORT} has no assets array`);

let changed = 0;
const rows = [];
for (const record of assets) {
  const p = path.join(ROOT, SRC_DIR, `${record.id}.glb`);
  if (!fs.existsSync(p)) { rows.push({ id: record.id, note: 'source missing' }); continue; }
  const bytes = fs.readFileSync(p);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const same = record.sha256 === sha256 && Number(record.bytes) === bytes.length;
  if (!same) {
    changed++;
    if (!DRY) { record.sha256 = sha256; record.bytes = bytes.length; }
    rows.push({ id: record.id, from: `${record.bytes}`, to: `${bytes.length}`, was: record.sha256?.slice(0, 12), now: sha256.slice(0, 12) });
  }
}

if (!DRY && changed) fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);

console.log(`${DRY ? 'would update' : 'updated'} ${changed} of ${assets.length} kit source records`);
for (const r of rows) {
  if (r.note) console.log(`  ${r.id.padEnd(30)} ${r.note}`);
  else console.log(`  ${r.id.padEnd(30)} ${r.from} -> ${r.to} bytes  ${r.was} -> ${r.now}`);
}
