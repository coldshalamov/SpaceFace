// Replace the fleet hulls' constant "neutral" normal with real relief.
//
// All ten hull parts bind an image named `<hull>_neutral_normal`: a 256x256 PNG whose pixels are a
// uniform (128, 128, 255). That is the identity normal - it tilts nothing. It is a placeholder in a
// relief slot (rule 3): it costs a texture unit, a KTX2 decode and a mip chain per hull, and it makes
// the largest surfaces on every player hull read as flat paint beside detailed parts (rule 2).
//
// The replacement is the shared Forge panel normal, the same tile the Forge fleet paints panel work
// with. One existing image, no new asset, and it keeps texel density and surface language consistent
// with the parts these hulls carry (rule 8).
//
//   node scripts/texture-hull-relief.mjs [--dry-run]
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const ROOT = process.cwd();
const DRY = process.argv.includes('--dry-run');
const HULLS = ['hull_capital', 'hull_corvette', 'hull_fighter', 'hull_freighter', 'hull_frigate',
  'hull_gunship', 'hull_interceptor', 'hull_miner', 'hull_multirole', 'hull_starter'];
// Other structural parts that still bind a neutral placeholder normal in a live slot. The cockpit's
// accent is emissive and its glass is transmission, so both are legitimately flat and untouched here.
const OTHER_PARTS = [
  { file: 'cockpits/cockpit_recessed.glb', tile: 'forge_panel_normal' },
];
const NORMAL = path.join(ROOT, 'tools/blender/forge/textures/forge_panel_normal.png');
if (!fs.existsSync(NORMAL)) throw new Error(`missing shared relief tile ${NORMAL}`);
const normalBytes = fs.readFileSync(NORMAL);

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
let totalMaterials = 0;

const targets = [
  ...HULLS.map((hull) => ({ file: `hulls/${hull}.glb`, tile: 'forge_panel_normal', label: hull })),
  ...OTHER_PARTS.map((part) => ({ ...part, label: path.basename(part.file, '.glb') })),
];

for (const target of targets) {
  const hull = target.label;
  const file = path.join(ROOT, 'assets/ships/parts', target.file);
  if (!fs.existsSync(file)) { console.log(`${hull}: MISSING`); continue; }
  const doc = await io.read(file);
  const root = doc.getRoot();

  const placeholder = root.listTextures().find((texture) => /neutral_normal/i.test(texture.getName() || ''));
  if (!placeholder) { console.log(`${hull}: no placeholder normal; already treated`); continue; }

  // Reuse an existing panel normal in this document if the hull already carries one; otherwise
  // create it from the shared tile.
  let relief = root.listTextures().find((texture) => new RegExp(`^${target.tile}$`, 'i').test(texture.getName() || ''));
  if (!relief) {
    relief = doc.createTexture(target.tile).setMimeType('image/png').setImage(normalBytes);
  }

  let rebound = 0;
  for (const material of root.listMaterials()) {
    if (material.getNormalTexture() !== placeholder) continue;
    material.setNormalTexture(relief);
    if (!(material.getNormalScale() > 0)) material.setNormalScale(1);
    rebound++;
  }

  // Drop the placeholder only when nothing else references it.
  const stillUsed = root.listMaterials().some((material) => material.getNormalTexture() === placeholder);
  if (!stillUsed) placeholder.dispose();

  console.log(`${hull}: rebound ${rebound} material(s) to ${target.tile}${stillUsed ? ' (placeholder still shared)' : ''}`);
  totalMaterials += rebound;
  if (!DRY && rebound) await io.write(file, doc);
}

console.log(`${DRY ? '(dry run) ' : ''}${totalMaterials} material(s) now carry real relief`);
