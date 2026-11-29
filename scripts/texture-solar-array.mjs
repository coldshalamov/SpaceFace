import { readFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Accessor, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
const root = fileURLToPath(new URL('../', import.meta.url));
export async function textureSolarArray(input, output = input) {
  const expected = { habitat_pod: 2, habitat_pod_derelict: 3 }[basename(input, '.glb')] ?? 8;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const doc = await io.read(input);
  const buffer = doc.getRoot().listBuffers()[0];
  const texture = doc.createTexture('solar_cells').setMimeType('image/png')
    .setImage(await readFile(resolve(root, 'assets/incubator/everyday_space_kit/textures/solar_cells.png')));
  let count = 0;
  for (const node of doc.getRoot().listNodes()) {
    for (const primitive of node.getMesh()?.listPrimitives() || []) {
      const material = primitive.getMaterial();
      if (material?.getName() !== 'esk_solar_cell') continue;
      const positions = primitive.getAttribute('POSITION');
      const min = positions.getMin([]), max = positions.getMax([]);
      if (!(max[0] > min[0] && max[2] > min[2])) throw new Error(`invalid panel bounds: ${node.getName()}`);
      const uv = new Float32Array(positions.getCount() * 2), p = [];
      for (let i = 0; i < positions.getCount(); i++) {
        positions.getElement(i, p);
        uv[2*i] = (p[0] - min[0]) / (max[0] - min[0]);
        uv[2*i+1] = (p[2] - min[2]) / (max[2] - min[2]);
      }
      primitive.setAttribute('TEXCOORD_0', doc.createAccessor().setType(Accessor.Type.VEC2).setArray(uv).setBuffer(buffer));
      material.setBaseColorTexture(texture).setBaseColorFactor([1, 1, 1, 1]);
      material.setExtras({ ...material.getExtras(), spacefaceUseScalarPbr: true });
      count++;
    }
  }
  if (count !== expected) throw new Error(`expected ${expected} solar panels, got ${count}`);
  await io.write(output, doc);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2] || process.argv.length > 4) throw new Error('Usage: node scripts/texture-solar-array.mjs input.glb [output.glb]');
  await textureSolarArray(resolve(process.argv[2]), resolve(process.argv[3] || process.argv[2]));
}
