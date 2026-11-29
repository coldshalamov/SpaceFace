// Definitive material-coverage report, read straight from the shipped render packages.
//
// The material-pass inventory (packages.jsonl) is a screening aid that goes stale between refreshes.
// This reads each package's GLB directly, so "textured" means the shipped bytes really carry a map.
//
// A material is judged by role:
//   emissive  - a light. Factor-only is correct; never counted as a gap.
//   glass     - factor-only is correct at these roughness values.
//   hazard    - warning markings stay clean on purpose (paint wear destroys their meaning).
//   rock      - needs albedo + normal (relief is the whole read of stone).
//   surface   - everything else structural: needs a base-colour map at minimum.
//
//   node scripts/graphics-coverage.mjs                 # summary + worst offenders
//   node scripts/graphics-coverage.mjs --json <file>   # machine-readable
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const DEV = 'design/program/fleet/graphics-asset-review/material-pass';

const GLASS = /glass|canopy|optic|lens|solar_cell/i;
const HAZARD = /hazard|warning|_warning/i;
const ROCK = /stone|ore_raw|rock|basalt|boulder/i;
const EMISSIVE_NAME = /emissive|glow|light_|_light$|nav_|_beacon|lamp|thruster/i;

function readGlb(p) {
  const buf = fs.readFileSync(p);
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error(`${p}: not a GLB`);
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  return { json, bytes: buf.length };
}

function classify(name, mat) {
  const pb = mat.pbrMetallicRoughness || {};
  const emissive = mat.emissiveFactor && mat.emissiveFactor.some((v) => v > 0.001);
  if (emissive || EMISSIVE_NAME.test(name)) return 'emissive';
  if (GLASS.test(name)) return 'glass';
  if (HAZARD.test(name)) return 'hazard';
  if (ROCK.test(name)) return 'rock';
  return 'surface';
}

function judge(role, mat) {
  const pb = mat.pbrMetallicRoughness || {};
  const hasBase = !!pb.baseColorTexture;
  const hasNormal = !!mat.normalTexture;
  if (role === 'emissive' || role === 'glass' || role === 'hazard') return 'ok';
  if (role === 'rock') return hasBase && hasNormal ? 'ok' : 'gap';
  return hasBase ? 'ok' : 'gap';
}

// Packages come from the inventory (it lists exactly the shipped set and its paths/keys).
const rows = fs.readFileSync(path.join(ROOT, DEV, 'packages.jsonl'), 'utf8')
  .trim().split('\n').map((l) => JSON.parse(l));

const report = { packages: 0, missing: [], byRole: {}, gaps: [], complete: 0 };
for (const row of rows) {
  const p = path.join(ROOT, row.package);
  if (!fs.existsSync(p)) { report.missing.push(row.key); continue; }
  let glb;
  try { glb = readGlb(p); } catch (e) { report.missing.push(`${row.key}: ${e.message}`); continue; }
  report.packages++;
  const mats = glb.json.materials || [];
  const gapMats = [];
  for (const m of mats) {
    const name = m.name || '(unnamed)';
    const role = classify(name, m);
    report.byRole[role] = report.byRole[role] || { total: 0, gap: 0 };
    report.byRole[role].total++;
    const verdict = judge(role, m);
    if (verdict === 'gap') { report.byRole[role].gap++; gapMats.push({ name, role }); }
  }
  if (gapMats.length) report.gaps.push({ key: row.key, slot: row.slot, bytes: glb.bytes, gapMats });
  else report.complete++;
}

report.gaps.sort((a, b) => b.gapMats.length - a.gapMats.length);
const jsonAt = process.argv.indexOf('--json');
if (jsonAt > 0 && process.argv[jsonAt + 1]) fs.writeFileSync(process.argv[jsonAt + 1], JSON.stringify(report, null, 2));

console.log(`packages read: ${report.packages}`);
console.log(`fully covered: ${report.complete}`);
console.log(`with gaps:     ${report.gaps.length}`);
console.log('by role:', Object.entries(report.byRole).map(([k, v]) => `${k} ${v.total - v.gap}/${v.total} ok`).join(' | '));
console.log('\nworst offenders:');
for (const g of report.gaps.slice(0, 25)) {
  console.log(`  ${g.key.padEnd(34)} ${g.slot.padEnd(7)} ${g.gapMats.map((m) => m.name).join(', ')}`);
}
const totalGap = report.gaps.reduce((s, g) => s + g.gapMats.length, 0);
console.log(`\ntotal gap material slots: ${totalGap}`);
