import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Accessor, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
const root = fileURLToPath(new URL('../', import.meta.url));
export async function textureMaintenanceDeck(input, output = input) {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const doc = await io.read(input), buffer = doc.getRoot().listBuffers()[0];
  const texture = doc.createTexture('maintenance_grate').setMimeType('image/png')
    .setImage(await readFile(resolve(root, 'assets/incubator/everyday_space_kit/textures/maintenance_grate.png')));
  let count = 0;
  for (const node of doc.getRoot().listNodes()) for (const primitive of node.getMesh()?.listPrimitives() || []) {
    const material = primitive.getMaterial();
    if (material?.getName() !== 'esk_deck_grate') continue;
    const position = primitive.getAttribute('POSITION');
    const min = position.getMin([]), max = position.getMax([]);
    if (!(max[0] > min[0] && max[2] > min[2])) throw new Error(`invalid deck bounds: ${node.getName()}`);
    const uv = new Float32Array(position.getCount() * 2), p = [];
    for (let i = 0; i < position.getCount(); i++) {
      position.getElement(i, p);
      uv[i*2] = (p[0] - min[0]) / (max[0] - min[0]);
      uv[i*2+1] = (p[2] - min[2]) / (max[2] - min[2]);
    }
    primitive.setAttribute('TEXCOORD_0', doc.createAccessor().setType(Accessor.Type.VEC2).setArray(uv).setBuffer(buffer));
    material.setBaseColorTexture(texture).setBaseColorFactor([1, 1, 1, 1]);
    material.setExtras({ ...material.getExtras(), spacefaceUseScalarPbr: true });
    count++;
  }
  if (!count) throw new Error('No maintenance deck surfaces found');
  await io.write(output, doc);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2] || process.argv.length > 4) throw new Error('Usage: node scripts/texture-maintenance-deck.mjs input.glb [output.glb]');
  await textureMaintenanceDeck(resolve(process.argv[2]), resolve(process.argv[3] || process.argv[2]));
}
