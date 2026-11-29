import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Accessor, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

// The original armor tiles its panel image so densely that the walls read as
// flat at the preview camera. Keep the image and geometry, but size its UVs for
// the walls and lift the dark armor factor enough to reveal that existing work.
export async function textureDockWalls(input, output = input) {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS), doc = await io.read(input);
  const material = doc.getRoot().listMaterials().find((item) => item.getName() === 'Material_Armor');
  const node = doc.getRoot().listNodes().find((item) => item.getName() === 'LOD0_Armor');
  if (!material || !node?.getMesh()) throw new Error('Missing dock armor surface');
  if (material.getExtras().spacefaceDockPanelScale === 1) throw new Error('Dock wall treatment already applied');
  let count = 0;
  for (const primitive of node.getMesh().listPrimitives()) {
    if (primitive.getMaterial() !== material) continue;
    const uv = primitive.getAttribute('TEXCOORD_0');
    if (!uv) throw new Error('Dock armor has no UVs');
    const data = new Float32Array(uv.getArray());
    for (let i = 0; i < data.length; i++) data[i] /= 4;
    primitive.setAttribute('TEXCOORD_0', doc.createAccessor().setType(Accessor.Type.VEC2)
      .setArray(data).setBuffer(doc.getRoot().listBuffers()[0]));
    count++;
  }
  if (!count) throw new Error('No main dock armor primitives found');
  const color = material.getBaseColorFactor();
  material.setBaseColorFactor([Math.min(1, color[0] * 5), Math.min(1, color[1] * 5), Math.min(1, color[2] * 5), color[3]]);
  material.setExtras({ ...material.getExtras(), spacefaceDockPanelScale: 1 });
  await io.write(output, doc);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2] || process.argv.length > 4) throw new Error('Usage: node scripts/texture-dock-walls.mjs input.glb [output.glb]');
  await textureDockWalls(resolve(process.argv[2]), resolve(process.argv[3] || process.argv[2]));
}
