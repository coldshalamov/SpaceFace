import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { Accessor, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const rootPath = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Apply the authored damaged bulkhead image to the exposed scorch face.
export async function textureLinerBoatbayCut(input, output = input) {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const doc = await io.read(input), root = doc.getRoot();
  const material = root.listMaterials().find(item => item.getName() === 'Forge_massline_express_liner_wk_scorch');
  if (!material) throw new Error('Missing liner scorch material');
  if (material.getExtras().spacefaceLinerBoatbayCut === 1) throw new Error('Liner boatbay cut treatment already applied');
  const image = await sharp(resolve(rootPath, 'assets/incubator/wreck_aftermath_pack/maps/liner_damaged_bulkhead_v1.png'))
    .resize(256, 256).removeAlpha().png().toBuffer();
  material.setBaseColorTexture(doc.createTexture('liner_damaged_bulkhead').setImage(image).setMimeType('image/png'));
  material.setBaseColorFactor([1, 1, 1, 1]);
  material.setNormalTexture(null);
  material.setExtras({ ...material.getExtras(), spacefaceLinerBoatbayCut: 1 });
  const node = root.listNodes().find(item => item.getName() === 'Drum');
  if (!node?.getMesh()) throw new Error('Missing liner boatbay drum');
  let count = 0;
  for (const primitive of node.getMesh().listPrimitives()) {
    if (primitive.getMaterial() !== material) continue;
    const uv = primitive.getAttribute('TEXCOORD_0');
    if (!uv) throw new Error('Liner boatbay scorch face has no UVs');
    const data = new Float32Array(uv.getCount() * 2), value = [];
    for (let i = 0; i < uv.getCount(); i++) {
      uv.getElement(i, value);
      data[i * 2] = value[0] * 0.15;
      data[i * 2 + 1] = value[1] * 0.15;
    }
    primitive.setAttribute('TEXCOORD_0', doc.createAccessor().setType(Accessor.Type.VEC2)
      .setArray(data).setBuffer(root.listBuffers()[0]));
    count++;
  }
  if (count !== 1) throw new Error(`Expected one liner boatbay scorch primitive, found ${count}`);
  await io.write(output, doc);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2] || process.argv.length > 4) throw new Error('Usage: node scripts/texture-liner-boatbay-cut.mjs input.glb [output.glb]');
  await textureLinerBoatbayCut(resolve(process.argv[2]), resolve(process.argv[3] || process.argv[2]));
}
