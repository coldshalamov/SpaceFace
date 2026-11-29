// Measure real texture coverage from the shipped packages themselves, not from any cached
// inventory. For every render package, report the material slots that carry no albedo/normal and
// are not emissive, grouped by material name, so work can be aimed at genuine defects.
//
//   node scripts/measure-texture-coverage.mjs
//   node scripts/measure-texture-coverage.mjs --json=out.json
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const ROOT = process.cwd();
const PACKAGES = 'assets/ships/release/render-packages';
const jsonArg = process.argv.find((a) => a.startsWith('--json='));

// Materials that are correctly untextured by design. Each entry is a decision, not a convenience:
//   Canopy/glass      - transmission and specular carry the read; grain would fight the reflection
//   Emissive/glow     - emission is the surface; an albedo or normal has nothing to modulate
//   __dead            - extinguished glow/glass roles on derelicts: a dead lamp is a dark panel
//   lights            - lamp lenses and signal faces, authored as flat colour on purpose
//   hazard stripe     - warning markings must stay clean and legible; wear on them reads as a bug
//   solar cell        - photovoltaic faces have an authored look, not a worn-industrial one
//   deck grate        - the grate pattern is the detail; a wear tile muddies it
//   VoidDisc/Fracture - narrative absences, meant to read as featureless voids
const EXPECTED_BARE = [
  /^Material_Canopy$/,
  /^Material_Glass/,
  /_glass$/i,
  /glass__dead$/i,
  /^Material_Emissive/,
  /^Material_Thruster$/,
  /_light_/,
  /^esk_light/,
  /^Material_slit_LOD/,
  /^Material_lamp_LOD/,
  /glow_[a-z]+__dead$/i,
  /^esk_hazard_stripe$/,
  /^esk_hazard_volatile$/,
  /^esk_solar_cell$/,
  /^esk_deck_grate$/,
  /VoidDisc|FractureMouth/i,
];

function isExpectedBare(name) {
  return EXPECTED_BARE.some((re) => re.test(name));
}

function readGlbJson(p) {
  const b = fs.readFileSync(p);
  const jl = b.readUInt32LE(12);
  return JSON.parse(b.subarray(20, 20 + jl).toString('utf8'));
}

const pkgs = fs.readdirSync(PACKAGES, { withFileTypes: true })
  .filter((d) => d.isDirectory() && d.name !== '_shared')
  .map((d) => d.name)
  .filter((name) => fs.existsSync(path.join(PACKAGES, name, 'render.glb')));

const flatByName = new Map();
const perPackage = [];
let totalSlots = 0, texturedSlots = 0, expectedBareSlots = 0, defectSlots = 0;

for (const key of pkgs) {
  const p = path.join(PACKAGES, key, 'render.glb');
  let g;
  try { g = readGlbJson(p); } catch { continue; }
  const defects = [];
  for (const m of g.materials || []) {
    const name = m.name || '(unnamed)';
    const pb = m.pbrMetallicRoughness || {};
    const hasAlbedo = Boolean(pb.baseColorTexture);
    const hasNormal = Boolean(m.normalTexture);
    const hasOrm = Boolean(pb.metallicRoughnessTexture);
    const emissive = Boolean(m.emissiveFactor && m.emissiveFactor.some((v) => v > 0));
    totalSlots++;
    // A large opaque structural surface with colour but no relief reads as flat plastic beside a
    // detailed neighbour. Albedo alone is not coverage for those roles: they need relief too.
    // Emissive/glass/canopy/hazard/void roles are legitimately flat and handled below.
    if (emissive || isExpectedBare(name)) {
      if (hasAlbedo || hasNormal) texturedSlots++; else expectedBareSlots++;
      continue;
    }
    if (hasAlbedo && hasNormal) { texturedSlots++; continue; }
    defectSlots++;
    flatByName.set(name, flatByName.get(name) || new Set());
    {
      const reason = !hasAlbedo ? 'no albedo' : 'ALBEDO BUT NO RELIEF';
      defects.push(`${name} (${reason})`);
      if (!flatByName.has(name)) flatByName.set(name, new Set());
      flatByName.get(name).add(key);
    }
    continue;
  }
  if (defects.length) perPackage.push({ key, defects: [...new Set(defects)] });
}

const rows = [...flatByName.entries()]
  .map(([name, set]) => ({ name, packages: set.size, sample: [...set].slice(0, 4) }))
  .sort((a, b) => b.packages - a.packages);

console.log(`packages scanned: ${pkgs.length}`);
console.log(`material slots: ${totalSlots} | textured: ${texturedSlots} | bare by design: ${expectedBareSlots} | DEFECTS: ${defectSlots}`);
console.log(`packages with >=1 defect: ${perPackage.length}`);
console.log('\ndistinct defect material names:');
for (const r of rows) console.log(`  ${String(r.packages).padStart(3)}  ${r.name.padEnd(34)} ${r.sample.join(', ')}`);

if (jsonArg) {
  const out = jsonArg.slice(7);
  fs.writeFileSync(out, JSON.stringify({
    scannedAt: new Date().toISOString(),
    packages: pkgs.length,
    slots: { total: totalSlots, textured: texturedSlots, expectedBare: expectedBareSlots, defects: defectSlots },
    byMaterial: rows,
    byPackage: perPackage,
  }, null, 2));
  console.log(`\nwrote ${out}`);
}
