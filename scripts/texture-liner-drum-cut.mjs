import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Accessor, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

// Expose the existing machinery texture on the two large scorch faces.
export async function textureLinerDrumCut(input, output = input) {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const doc = await io.read(input), root = doc.getRoot();
  const material = root.listMaterials().find(item => /^Forge_massline_express_liner_wk_scorch(?:__dead)?$/.test(item.getName()));
  if (!material?.getBaseColorTexture()) throw new Error('Missing liner scorch texture');
  if (material.getExtras().spacefaceLinerDrumCut === 1) throw new Error('Liner drum cut treatment already applied');
  const color = material.getBaseColorFactor();
  const lift = material.getName().endsWith('__dead') ? 24 : 12;
  material.setBaseColorFactor(color.map((value, i) => i === 3 ? value : Math.min(1, value * lift)));
  material.setExtras({ ...material.getExtras(), spacefaceLinerDrumCut: 1 });
  let count = 0;
  for (const node of root.listNodes()) {
    if (!/^Drum(\.001)?$/.test(node.getName()) || !node.getMesh()) continue;
    for (const primitive of node.getMesh().listPrimitives()) {
      if (primitive.getMaterial() !== material) continue;
      const uv = primitive.getAttribute('TEXCOORD_0');
      if (!uv) throw new Error(`${node.getName()} scorch face has no UVs`);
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
  }
  if (count !== 2) throw new Error(`Expected two liner drum scorch primitives, found ${count}`);
  await io.write(output, doc);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2] || process.argv.length > 4) throw new Error('Usage: node scripts/texture-liner-drum-cut.mjs input.glb [output.glb]');
  await textureLinerDrumCut(resolve(process.argv[2]), resolve(process.argv[3] || process.argv[2]));
}
