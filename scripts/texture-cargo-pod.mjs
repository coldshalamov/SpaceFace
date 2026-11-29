import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Accessor, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
const root = fileURLToPath(new URL('../', import.meta.url));
export async function textureCargoPod(input, output = input) {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS), doc = await io.read(input);
  const buffer = doc.getRoot().listBuffers()[0];
  const texture = doc.createTexture('cargo_corrugation').setMimeType('image/png')
    .setImage(await readFile(resolve(root, 'assets/incubator/everyday_space_kit/textures/cargo_corrugation.png')));
  const nodes = doc.getRoot().listNodes().filter((n) => ['pod_body', 'pod_enda', 'pod_endf'].includes(n.getName()));
  if (nodes.length !== 3 || nodes.some((node) => !node.getMesh())) throw new Error('cargo shell nodes not found');
  let count = 0;
  for (const node of nodes) for (const primitive of node.getMesh().listPrimitives()) {
    const position = primitive.getAttribute('POSITION'), normal = primitive.getAttribute('NORMAL');
    const min = position.getMin([]), max = position.getMax([]), p = [], n = [];
    if (min.some((v, i) => max[i] <= v)) throw new Error('cargo body has degenerate dimensions');
    const uv = new Float32Array(position.getCount() * 2);
    for (let i = 0; i < position.getCount(); i++) {
      position.getElement(i, p); normal.getElement(i, n);
      const x = (p[0] - min[0]) / (max[0] - min[0]);
      const y = (p[1] - min[1]) / (max[1] - min[1]);
      const z = (p[2] - min[2]) / (max[2] - min[2]);
      const axes = Math.abs(n[1]) > Math.max(Math.abs(n[0]), Math.abs(n[2])) ? [x, z]
        : Math.abs(n[0]) > Math.abs(n[2]) ? [z, y] : [x, y];
      uv[2*i] = axes[0]; uv[2*i+1] = axes[1];
    }
    primitive.setAttribute('TEXCOORD_0', doc.createAccessor().setType(Accessor.Type.VEC2).setArray(uv).setBuffer(buffer));
    const material = primitive.getMaterial();
    if (!['esk_tank_shell', 'esk_paint_logistics_teal', 'esk_struct_alloy'].includes(material?.getName())) throw new Error('unexpected cargo body material');
    material.setBaseColorTexture(texture);
    material.setExtras({ ...material.getExtras(), spacefaceUseScalarPbr: true });
    count++;
  }
  if (count !== 3) throw new Error(`expected three cargo shell parts, got ${count}`);
  await io.write(output, doc);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2] || process.argv.length > 4) throw new Error('Usage: node scripts/texture-cargo-pod.mjs input.glb [output.glb]');
  await textureCargoPod(resolve(process.argv[2]), resolve(process.argv[3] || process.argv[2]));
}
