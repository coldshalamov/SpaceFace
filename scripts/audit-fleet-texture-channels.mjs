// Run the embedded-texture channel audit over every shipped release GLB, grouped by slot role.
//
// The existing `audit-texture-channels.mjs` takes a file list on the command line, which cannot hold
// the whole fleet on Windows. This walks the release tree itself and aggregates the same findings so
// a defect is named by package and material.
//
//   node scripts/audit-fleet-texture-channels.mjs [--out=report.json]
import fs from 'node:fs';
import path from 'node:path';
import { auditEmbeddedTextureChannels } from '../tools/art/lib/textureChannelAudit.mjs';
import { parseStrictEmbeddedGlb } from '../tools/art/lib/strictGlbValidation.mjs';

const ROOT = process.cwd();
const outArg = process.argv.find((a) => a.startsWith('--out='));
const ROOTS = ['assets/ships/release/parts'];

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.name.endsWith('.glb')) out.push(full);
  }
  return out;
}

const files = ROOTS.flatMap((root) => walk(root));
const aggregate = new Map();
const perFile = [];
let errorCount = 0, warningCount = 0;

for (const file of files) {
  const label = path.relative(ROOT, file).replace(/\\/g, '/');
  let parsed;
  try {
    parsed = parseStrictEmbeddedGlb(fs.readFileSync(file), label);
  } catch (error) {
    errorCount++;
    perFile.push({ label, parseError: String(error.message || error) });
    continue;
  }
  const audit = await auditEmbeddedTextureChannels(parsed, label);
  const severe = audit.findings.filter((f) => f.severity === 'error' || f.severity === 'warning');
  for (const finding of severe) {
    const bucket = `${finding.severity}\0${finding.code}`;
    const list = aggregate.get(bucket) || [];
    list.push({ label, message: finding.message });
    aggregate.set(bucket, list);
    if (finding.severity === 'error') errorCount++; else warningCount++;
  }
  if (severe.length) perFile.push({ label, findings: severe });
}

console.log(`release GLBs scanned: ${files.length}`);
console.log(`errors: ${errorCount}  warnings: ${warningCount}`);
for (const [bucket, list] of [...aggregate.entries()].sort((a, b) => b[1].length - a[1].length)) {
  const [severity, code] = bucket.split('\0');
  console.log(`\n${severity.toUpperCase()} ${code} (${list.length})`);
  const byMessage = new Map();
  for (const row of list) {
    // Collapse the material name so families read as one row.
    const key = row.message.replace(/Material_[A-Za-z0-9_]+|[A-Za-z0-9_]+_(?:normal|base|orm|rough|ao)[A-Za-z0-9_-]*/g, '<map>');
    byMessage.set(key, (byMessage.get(key) || 0) + 1);
  }
  for (const [message, count] of [...byMessage.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12)) {
    console.log(`  ${String(count).padStart(4)}  ${message.slice(0, 190)}`);
  }
  for (const row of list.slice(0, 40)) console.log(`        ${row.label} :: ${row.message.slice(0, 170)}`);
}

if (outArg) {
  fs.writeFileSync(outArg.slice(6), JSON.stringify({
    scannedAt: new Date().toISOString(),
    files: files.length,
    errors: errorCount,
    warnings: warningCount,
    byCode: Object.fromEntries([...aggregate.entries()].map(([bucket, list]) => [bucket.replace('\0', ':'), list])),
    perFile,
  }, null, 2));
  console.log(`\nwrote ${outArg.slice(6)}`);
}
