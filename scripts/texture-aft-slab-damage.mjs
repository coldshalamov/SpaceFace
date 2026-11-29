import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const rootPath = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export async function addWreckDamageTexture(input, output, materialName, marker) {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const doc = await io.read(input);
  const material = doc.getRoot().listMaterials().find(item => item.getName() === materialName);
  if (!material) throw new Error(`Missing ${materialName} material`);
  if (material.getExtras()[marker] === 1) throw new Error(`${materialName} treatment already applied`);
  const image = await sharp(resolve(rootPath, 'assets/incubator/wreck_aftermath_pack/maps/liner_damaged_bulkhead_v1.png'))
    .resize(256, 256).removeAlpha().png().toBuffer();
  material.setBaseColorTexture(doc.createTexture('liner_damaged_bulkhead').setImage(image).setMimeType('image/png'));
  material.setBaseColorFactor([1, 1, 1, 1]);
  material.setNormalTexture(null);
  material.setExtras({ ...material.getExtras(), [marker]: 1 });
  await io.write(output, doc);
}

export function textureAftSlabDamage(input, output = input) {
  return addWreckDamageTexture(input, output, 'Forge_bastion_paint__dead', 'spacefaceAftSlabDamage');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2] || process.argv.length > 4) throw new Error('Usage: node scripts/texture-aft-slab-damage.mjs input.glb [output.glb]');
  await textureAftSlabDamage(resolve(process.argv[2]), resolve(process.argv[3] || process.argv[2]));
}
