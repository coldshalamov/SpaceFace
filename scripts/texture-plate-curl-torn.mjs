import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const rootPath = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Reuse the liner's damaged metal image for the plain torn pieces of the curl fragment.
export async function textureWreckMaterial(input, output, materialName, marker) {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const doc = await io.read(input);
  const material = doc.getRoot().listMaterials().find(item => item.getName() === materialName);
  if (!material?.getBaseColorTexture()) throw new Error(`Missing ${materialName} material or base color`);
  if (material.getExtras()[marker] === 1) throw new Error(`${materialName} treatment already applied`);
  const image = await sharp(resolve(rootPath, 'assets/incubator/wreck_aftermath_pack/maps/liner_damaged_bulkhead_v1.png'))
    .resize(256, 256).removeAlpha().png().toBuffer();
  material.getBaseColorTexture().setImage(image).setMimeType('image/png');
  material.setBaseColorFactor([1, 1, 1, 1]);
  material.setNormalTexture(null);
  material.setExtras({ ...material.getExtras(), [marker]: 1 });
  await io.write(output, doc);
}

export function texturePlateCurlTorn(input, output = input) {
  return textureWreckMaterial(input, output, 'Forge_ore_barge_wk_torn', 'spacefacePlateCurlTorn');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2] || process.argv.length > 4) throw new Error('Usage: node scripts/texture-plate-curl-torn.mjs input.glb [output.glb]');
  await texturePlateCurlTorn(resolve(process.argv[2]), resolve(process.argv[3] || process.argv[2]));
}
