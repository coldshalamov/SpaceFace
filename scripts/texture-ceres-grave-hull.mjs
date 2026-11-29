import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const rootPath = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export async function textureCeresGraveHull(input, output = input) {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const doc = await io.read(input), root = doc.getRoot();
  const material = root.listMaterials().find(item => item.getName() === 'Material_Hull');
  if (!material) throw new Error('Missing Ceres grave hull material');
  if (material.getExtras().spacefaceCeresGraveHull === 1) throw new Error('Ceres grave hull treatment already applied');
  const image = await sharp(resolve(rootPath, 'assets/incubator/wreck_aftermath_pack/maps/liner_damaged_bulkhead_v1.png'))
    .resize(256, 256).removeAlpha().png().toBuffer();
  material.setBaseColorTexture(doc.createTexture('liner_damaged_bulkhead').setImage(image).setMimeType('image/png'));
  material.setBaseColorFactor([0.28, 0.28, 0.28, 1]);
  material.setNormalTexture(null);
  material.setExtras({ ...material.getExtras(), spacefaceCeresGraveHull: 1 });
  let count = 0;
  for (const node of root.listNodes().filter(item => /^LOD[012]_deadmetal$/.test(item.getName()))) {
    if (!node.getMesh()) throw new Error(`Missing mesh on ${node.getName()}`);
    for (const primitive of node.getMesh().listPrimitives()) {
      if (primitive.getMaterial() !== material) continue;
      const uv = primitive.getAttribute('TEXCOORD_0');
      if (!uv) throw new Error(`Missing UVs on ${node.getName()}`);
      const data = Float32Array.from(uv.getArray(), value => value * 0.35);
      primitive.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2')
        .setArray(data).setBuffer(root.listBuffers()[0]));
      count++;
    }
  }
  if (count !== 3) throw new Error(`Expected three Ceres grave hull LODs, found ${count}`);
  await io.write(output, doc);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2] || process.argv.length > 4) throw new Error('Usage: node scripts/texture-ceres-grave-hull.mjs input.glb [output.glb]');
  await textureCeresGraveHull(resolve(process.argv[2]), resolve(process.argv[3] || process.argv[2]));
}

