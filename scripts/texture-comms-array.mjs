import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Accessor, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const root = fileURLToPath(new URL('../', import.meta.url));
export async function textureCommsArray(input, output = input) {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const doc = await io.read(input), buffer = doc.getRoot().listBuffers()[0];
  const image = async (name, file) => doc.createTexture(name).setMimeType('image/png')
    .setImage(await readFile(resolve(root, `assets/incubator/everyday_space_kit/textures/${file}`)));
  const atlas = await image('comms_atlas', 'comms_atlas.png');
  const civic = doc.getRoot().listMaterials().find((m) => m.getName() === 'esk_paint_civic_bone');
  if (!civic) throw new Error('Missing civic material');
  civic.setBaseColorTexture(atlas).setExtras({ ...civic.getExtras(), spacefaceUseScalarPbr: true });
  const found = new Set();
  for (const node of doc.getRoot().listNodes()) for (const primitive of node.getMesh()?.listPrimitives() || []) {
    const name = node.getName();
    const isDish = ['main_dish', 'sub_a_dish', 'sub_b_dish'].includes(name);
    const isPanel = ['cab_body', 'yoke', 'pedestal'].includes(name);
    if (!isDish && !isPanel) continue;
    const position = primitive.getAttribute('POSITION'), normal = primitive.getAttribute('NORMAL');
    if (!position || !normal) throw new Error(`Missing geometry: ${name}`);
    const uv = new Float32Array(position.getCount() * 2), p = [], n = [];
    const min = position.getMin([]), max = position.getMax([]);
    const radius = name === 'main_dish' ? 3 : 1;
    for (let i = 0; i < position.getCount(); i++) {
      position.getElement(i, p); normal.getElement(i, n);
      let u, v;
      if (isDish) [u, v] = [0.5 + p[0] / (2 * radius), 0.5 + p[2] / (2 * radius)];
      else {
        const xyz = p.map((value, axis) => (value - min[axis]) / (max[axis] - min[axis]));
        if (Math.abs(n[1]) >= Math.max(Math.abs(n[0]), Math.abs(n[2]))) [u, v] = [xyz[0], xyz[2]];
        else if (Math.abs(n[0]) >= Math.abs(n[2])) [u, v] = [xyz[2], xyz[1]];
        else [u, v] = [xyz[0], xyz[1]];
      }
      uv[2 * i] = (isDish ? 0 : 0.5) + (1 + u * 254) / 512;
      uv[2 * i + 1] = (1 + v * 254) / 256;
    }
    primitive.setAttribute('TEXCOORD_0', doc.createAccessor().setType(Accessor.Type.VEC2).setArray(uv).setBuffer(buffer));
    primitive.setMaterial(civic);
    found.add(name);
  }
  if (found.size !== 6) throw new Error(`Expected six comms surfaces; found ${[...found].join(', ')}`);
  await io.write(output, doc);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2] || process.argv.length > 4) throw new Error('Usage: node scripts/texture-comms-array.mjs input.glb [output.glb]');
  await textureCommsArray(resolve(process.argv[2]), resolve(process.argv[3] || process.argv[2]));
}
