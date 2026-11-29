import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Accessor, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const root = fileURLToPath(new URL('../', import.meta.url));
export async function textureWeaponHousing(input, output = input) {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS), doc = await io.read(input);
  const material = doc.getRoot().listMaterials().find((m) => m.getName() === 'Material_Hull_VitreousCeramic');
  if (!material) throw new Error('Missing weapon housing material');
  const texture = doc.createTexture('weapon_housing_panels').setMimeType('image/png')
    .setImage(await readFile(resolve(root, 'assets/ships/parts/textures/weapon_housing_panels.png')));
  material.setBaseColorTexture(texture);
  const buffer = doc.getRoot().listBuffers()[0];
  let count = 0;
  for (const node of doc.getRoot().listNodes()) for (const primitive of node.getMesh()?.listPrimitives() || []) {
    if (primitive.getMaterial() !== material) continue;
    const position = primitive.getAttribute('POSITION'), normal = primitive.getAttribute('NORMAL');
    if (!position || !normal) throw new Error(`Missing geometry: ${node.getName()}`);
    const min = position.getMin([]), max = position.getMax([]), uv = new Float32Array(position.getCount() * 2), p = [], n = [];
    for (let i = 0; i < position.getCount(); i++) {
      position.getElement(i, p); normal.getElement(i, n);
      const axes = Math.abs(n[1]) >= Math.max(Math.abs(n[0]), Math.abs(n[2])) ? [0, 2]
        : Math.abs(n[0]) >= Math.abs(n[2]) ? [2, 1] : [0, 1];
      for (let j = 0; j < 2; j++) {
        const axis = axes[j], range = max[axis] - min[axis];
        uv[2 * i + j] = range > 0 ? (p[axis] - min[axis]) / range : 0.5;
      }
    }
    primitive.setAttribute('TEXCOORD_0', doc.createAccessor().setType(Accessor.Type.VEC2).setArray(uv).setBuffer(buffer));
    count++;
  }
  if (!count) throw new Error('No weapon housing meshes');
  await io.write(output, doc);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2] || process.argv.length > 4) throw new Error('Usage: node scripts/texture-weapon-housings.mjs input.glb [output.glb]');
  await textureWeaponHousing(resolve(process.argv[2]), resolve(process.argv[3] || process.argv[2]));
}
