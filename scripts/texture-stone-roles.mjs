// Apply the Forge stone surface (albedo + normal + ORM) to rock roles on a source GLB that has no
// Forge authoring hook. Used for donor/hand-authored bodies whose rock faces would otherwise ship
// as a flat colour factor.
//
//   node scripts/texture-stone-roles.mjs <source.glb> [--dry-run]
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const ROOT = process.cwd();
const TILE = 'tools/blender/forge/textures/forge_stone';
const STONE_ROLES = new Set([
  'Material_Stone', 'Material_Stone_deep', 'Material_Stone_strata', 'Material_Stone_quarry',
  'Material_Stone_vein', 'Material_Stone_moss', 'Material_Stone_mossDeep', 'esk_ore_raw',
]);

const input = process.argv[2];
const DRY = process.argv.includes('--dry-run');
if (!input) throw new Error('usage: node scripts/texture-stone-roles.mjs <source.glb> [--dry-run]');
const abs = path.resolve(ROOT, input);

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(abs);
const root = doc.getRoot();

const isOurs = (tex) => !!tex && tex.getName() === 'forge_stone_albedo';
let cleaned = 0;
for (const material of root.listMaterials()) {
  if (isOurs(material.getBaseColorTexture())) { material.setBaseColorTexture(null); cleaned++; }
  if (material.getNormalTexture()?.getName() === 'forge_stone_normal') material.setNormalTexture(null);
  if (material.getMetallicRoughnessTexture()?.getName() === 'forge_stone_orm') material.setMetallicRoughnessTexture(null);
}
for (const tex of root.listTextures()) if (/^forge_stone_/.test(tex.getName() || '')) tex.dispose();

let made = false;
const tex = {};
const ensure = () => {
  if (made) return;
  for (const kind of ['albedo', 'normal', 'orm']) {
    tex[kind] = doc.createTexture(`forge_stone_${kind}`).setMimeType('image/png')
      .setImage(fs.readFileSync(path.join(ROOT, `${TILE}_${kind}.png`)));
    tex[kind].setURI('');
  }
  made = true;
};

let applied = 0;
for (const material of root.listMaterials()) {
  const name = material.getName() || '';
  if (!STONE_ROLES.has(name)) continue;
  ensure();
  material.setBaseColorTexture(tex.albedo);
  material.setNormalTexture(tex.normal);
  material.setMetallicRoughnessTexture(tex.orm);
  applied++;
}

if (!applied) console.log(`${input}: no stone roles found (cleaned ${cleaned})`);
else if (!DRY) {
  await io.write(abs, doc);
  console.log(`${input}: stone surface applied to ${applied} role(s); cleaned ${cleaned}`);
} else console.log(`${input}: would apply to ${applied} role(s)`);
