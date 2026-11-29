// Give fin_wedge real relief instead of a 4x4 neutral placeholder.
//
// The authored fin binds `spaceface_neutral_normal_4` (a 4x4 PNG, 83 bytes) as its normal map on
// Material_Hull and Material_Mechanical, with normal scale 0. That is a constant in a relief slot:
// it perturbs no pixel, yet it costs a texture unit, a KTX2 decode and a mip chain, and it is why
// the fin carried an "albedo but no relief" defect at the same time as shipping a normal map.
//
// The sibling fins (fin_delta, fin_radiator_grid, fin_stabilator, fin_swept_smuggler) all bind the
// shared Forge machinery normal. Using the same tile here keeps the family's relief identical (rule
// 8: texel density and surface language must match across an object and its siblings) and adds no
// new asset - it is the image the Forge fleet already ships.
//
// Material_Accent is left as authored: it is the trim/emissive accent, and the runtime keeps its
// procedural fallback (its neutral maps are the documented source defaults).
//
//   node scripts/texture-fin-relief.mjs [--dry-run]
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const ROOT = process.cwd();
const DRY = process.argv.includes('--dry-run');
const FILE = path.join(ROOT, 'assets/ships/parts/fins/fin_wedge.glb');
const NORMAL = path.join(ROOT, 'tools/blender/forge/textures/forge_machinery_normal.png');
const TARGETS = ['Material_Hull', 'Material_Mechanical'];

if (!fs.existsSync(NORMAL)) throw new Error(`missing shared relief tile ${NORMAL}`);

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(FILE);
const root = doc.getRoot();

let relief = root.listTextures().find((texture) => /^forge_machinery_normal$/i.test(texture.getName() || ''));
if (!relief) {
  relief = doc.createTexture('forge_machinery_normal')
    .setMimeType('image/png')
    .setImage(fs.readFileSync(NORMAL));
}

let changed = 0;
for (const name of TARGETS) {
  const material = root.listMaterials().find((entry) => entry.getName() === name);
  if (!material) throw new Error(`fin_wedge: missing ${name}`);
  const current = material.getNormalTexture();
  const currentName = current?.getName() || '';
  if (/^forge_machinery_normal$/i.test(currentName)) continue;
  material.setNormalTexture(relief);
  material.setNormalScale(1);
  // The placeholder is recorded as an authored default; that fact stops being true once the slot
  // carries real relief, and leaving it would make the compiler strip the map again.
  const extras = { ...(material.getExtras() || {}) };
  if (Array.isArray(extras.spacefaceFinWedgeSourceDefaults)) {
    extras.spacefaceFinWedgeSourceDefaults = extras.spacefaceFinWedgeSourceDefaults.filter((slot) => slot !== 'normal');
  }
  material.setExtras(extras);
  changed++;
  console.log(`  ${name}: ${currentName || '(none)'} -> forge_machinery_normal (scale 1)`);
}

// Drop the placeholder image only if nothing references it.
const stillUsed = new Set(root.listMaterials().map((material) => material.getNormalTexture()).filter(Boolean));
for (const texture of root.listTextures()) {
  if (!/neutral_normal/i.test(texture.getName() || '')) continue;
  if (stillUsed.has(texture)) continue;
  if (/neutral_normal/i.test(texture.getName() || '')) {
    texture.dispose();
    console.log(`  removed unused placeholder texture ${texture.getName()}`);
  }
}

if (!changed) {
  console.log('fin_wedge already carries real relief; nothing to do');
} else if (DRY) {
  console.log(`(dry run) would rebind relief on ${changed} material(s)`);
} else {
  await io.write(FILE, doc);
  console.log(`fin_wedge: rebound relief on ${changed} material(s)`);
}
