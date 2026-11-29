// Give untextured structural materials a Forge surface map, chosen by role.
//
// Some parts (fins, greebles, pods, gear) and a few places were authored with colour factors only:
// Material_Mechanical ships with no map at all, so the surface reads as flat plastic beside hull
// panels that carry relief. This applies the existing Forge tiles in their existing slots — no new
// geometry, no new materials, no extra draw calls:
//   mechanical/metal roles -> forge_machinery (albedo + normal + ORM)
//   rock roles             -> forge_stone     (albedo + normal + ORM)
//   painted/surface roles  -> forge_panel     (albedo + normal + ORM)
// Glass, emissive and hazard roles are left alone on purpose.
//
//   node scripts/texture-part-materials.mjs --dry-run
//   node scripts/texture-part-materials.mjs --only=fin-delta,greeble-pipes
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

const ROOT = process.cwd();
const TEX = 'tools/blender/forge/textures';

const MACHINERY = /mechanical|mech|gunmetal|machine|gear|piston|servo|actuator|brushedmetal|steel|alloy|pipe|truss/i;
const ROCK = /stone|ore_raw|rock|basalt|plinth|monolith|shard|crystal/i;
const GLASS = /glass|canopy|optic|lens|solar/i;
const HAZARD = /hazard|warning/i;
const EMISSIVE = /emissive|glow|light_|_light$|nav_|beacon|lamp|thruster|slit|window/i;

// Only the roles this pass is confident about get a tile. An unknown role is left alone rather
// than given a surface it was not designed for; the coverage report keeps listing it.
function pickTile(name) {
  if (EMISSIVE.test(name) || GLASS.test(name) || HAZARD.test(name)) return null;
  if (ROCK.test(name)) return 'stone';
  if (MACHINERY.test(name)) return 'machinery';
  return null;
}

const DRY = process.argv.includes('--dry-run');
const onlyArg = process.argv.find((a) => a.startsWith('--only='));
const ONLY = onlyArg ? new Set(onlyArg.slice(7).split(',').map((s) => s.trim())) : null;

const coverage = JSON.parse(fs.readFileSync('.devshots/graphics-coverage.json', 'utf8'));
// Everyday-kit bodies are owned by texture-everyday-kit.mjs (its own wear tile and UV policy);
// do not double-texture them here.
const KIT_OWNED = /\besk_/;
const targets = coverage.gaps.filter((g) => (!ONLY || ONLY.has(g.key)) && !KIT_OWNED.test(g.key)
  && !['crusher-module', 'utility-module', 'ore-sorter', 'ore-bulk-container'].includes(g.key));

const pilots = JSON.parse(fs.readFileSync('assets/ships/render-packages/pilots.json', 'utf8'));
const byKey = new Map(pilots.pilots.map((p) => [p.key, p]));

const imageBytes = {};
function image(kind, which) {
  const key = `${kind}_${which}`;
  if (!imageBytes[key]) imageBytes[key] = fs.readFileSync(path.join(ROOT, TEX, `forge_${kind}_${which}.png`));
  return imageBytes[key];
}

let touched = 0;
for (const gap of targets) {
  // Prefer the authoring source so a rebuild keeps the change.
  const pilot = byKey.get(gap.key);
  const candidates = [];
  if (pilot?.sourceUrl) candidates.push(pilot.sourceUrl.replace('assets/ships/release/', 'assets/ships/'));
  candidates.push(pilot?.sourceUrl);
  const input = candidates.find((p) => p && fs.existsSync(path.join(ROOT, p)));
  if (!input) { console.log(`${gap.key.padEnd(32)} SKIP (no source)`); continue; }

  const doc = await io.read(path.join(ROOT, input));
  const root = doc.getRoot();
  const made = {};
  const ensure = (which) => {
    if (!made[which]) {
      const set = {};
      for (const kind of ['albedo', 'normal', 'orm']) {
        set[kind] = doc.createTexture(`forge_${which}_${kind}`).setMimeType('image/png').setImage(image(which, kind));
        set[kind].setURI('');
      }
      made[which] = set;
    }
    return made[which];
  };

  let applied = 0;
  for (const material of root.listMaterials()) {
    const name = material.getName() || '';
    const which = pickTile(name);
    if (!which) continue;
    const hasBase = !!material.getBaseColorTexture();
    const hasNormal = !!material.getNormalTexture();
    if (hasBase && hasNormal) continue;
    const set = ensure(which);
    if (!hasBase) material.setBaseColorTexture(set.albedo);
    if (!hasNormal) material.setNormalTexture(set.normal);
    if (!material.getMetallicRoughnessTexture()) material.setMetallicRoughnessTexture(set.orm);
    applied++;
    console.log(`${gap.key.padEnd(32)} ${name.padEnd(26)} <- ${which}`);
  }
  if (!applied) continue;
  if (!DRY) await io.write(path.join(ROOT, input), doc);
  touched++;
}
console.log(`\n${DRY ? 'would texture' : 'textured'} ${touched} source asset(s)`);
