import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Accessor, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

// The panel texture is already present. Reduce its repeat rate on the hull and
// lift the two nearly black material factors so those panels remain readable.
export async function textureDeadHulk(input, output = input) {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const doc = await io.read(input), root = doc.getRoot();
  for (const name of ['Material_Hull', 'Material_Hull_deep']) {
    const material = root.listMaterials().find(item => item.getName() === name);
    if (!material?.getBaseColorTexture()) throw new Error(`Missing dead-hulk surface ${name}`);
    if (material.getExtras().spacefaceDeadHulkPanels === 1) throw new Error('Dead-hulk surface treatment already applied');
    const color = material.getBaseColorFactor();
    material.setBaseColorFactor(color.map((value, i) => i === 3 ? value : Math.min(1, value * 20)));
    material.setExtras({ ...material.getExtras(), spacefaceDeadHulkPanels: 1 });
  }
  let count = 0;
  for (const node of root.listNodes()) {
    if (!/^LOD[012]_deadmetal/.test(node.getName())) continue;
    for (const primitive of node.getMesh().listPrimitives()) {
      const uv = primitive.getAttribute('TEXCOORD_0');
      if (!uv) throw new Error(`${node.getName()} has no UVs`);
      const data = new Float32Array(uv.getCount() * 2), value = [];
      for (let i = 0; i < uv.getCount(); i++) {
        uv.getElement(i, value);
        data[i * 2] = value[0] * 0.2;
        data[i * 2 + 1] = value[1] * 0.2;
      }
      primitive.setAttribute('TEXCOORD_0', doc.createAccessor().setType(Accessor.Type.VEC2)
        .setArray(data).setBuffer(root.listBuffers()[0]));
      count++;
    }
  }
  if (count !== 12) throw new Error(`Expected 12 dead-hulk hull primitives, found ${count}`);
  await io.write(output, doc);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2] || process.argv.length > 4) throw new Error('Usage: node scripts/texture-dead-hulk.mjs input.glb [output.glb]');
  await textureDeadHulk(resolve(process.argv[2]), resolve(process.argv[3] || process.argv[2]));
}
