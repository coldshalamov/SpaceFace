// Re-record the wreck/aftermath pack source identity after an intentional source change.
//
// The pack builder verifies each source against assets/incubator/wreck_aftermath_pack/evidence/
// build-report.json and refuses to build on drift. That guard is right: it stops an unnoticed edit
// shipping. When a source change IS intended (damage maps, relief passes, geometry remasters), the
// new identity must be recorded deliberately, exactly as the everyday-kit lane does.
//
//   node scripts/record-wreck-pack-sources.mjs --dry-run
//   node scripts/record-wreck-pack-sources.mjs --note="relief pass"
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const ROOT = process.cwd();
const REPORT = 'assets/incubator/wreck_aftermath_pack/evidence/build-report.json';
const SRC = 'assets/incubator/wreck_aftermath_pack/source';
const DRY = process.argv.includes('--dry-run');
const noteArg = process.argv.find((a) => a.startsWith('--note='));
const NOTE = noteArg ? noteArg.slice(7) : 'source change';

const reportPath = path.join(ROOT, REPORT);
const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
const assets = report.assets || [];
if (!assets.length) throw new Error(`${REPORT} has no assets array`);

let changed = 0, missing = 0;
const rows = [];
for (const record of assets) {
  const p = path.join(ROOT, SRC, `${record.id}.glb`);
  if (!fs.existsSync(p)) { missing++; continue; }
  const bytes = fs.readFileSync(p);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (record.sha256 === sha256 && Number(record.bytes) === bytes.length) continue;
  changed++;
  rows.push({ id: record.id, from: record.bytes, to: bytes.length, was: (record.sha256 || '').slice(0, 12), now: sha256.slice(0, 12) });
  if (!DRY) {
    record.sha256 = sha256;
    record.bytes = bytes.length;
    record.previousSha256 = record.previousSha256 || rows[rows.length - 1].was;
    record.sourceChangeNote = NOTE;
  }
}

if (!DRY && changed) fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);

console.log(`${DRY ? 'would update' : 'updated'} ${changed} of ${assets.length} wreck-pack source records`);
for (const r of rows) console.log(`  ${r.id.padEnd(34)} ${String(r.from).padStart(8)} -> ${String(r.to).padStart(8)}  ${r.was} -> ${r.now}`);
if (missing) console.log(`sources missing for ${missing} recorded ids`);
