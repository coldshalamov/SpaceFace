import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Accessor, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const root = fileURLToPath(new URL('../', import.meta.url));
export async function textureOreContainer(input, output = input) {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS), doc = await io.read(input);
  const buffer = doc.getRoot().listBuffers()[0];
  const hull = doc.getRoot().listMaterials().find((material) => material.getName() === 'Material_Hull');
  if (!hull) throw new Error('Missing ore-container hull material');
  const texture = doc.createTexture('ore_container_panels').setMimeType('image/png')
    .setImage(await readFile(resolve(root, 'assets/incubator/everyday_space_kit/textures/ore_container_panels.png')));
  hull.setBaseColorTexture(texture).setNormalTexture(null).setMetallicRoughnessTexture(null).setOcclusionTexture(null);
  // glTF factors are linear; this is sRGB #a09078, keeping the brown paint while making its
  // corrugated surface readable under the game's lighting.
  hull.setBaseColorFactor([0.3515326, 0.2788943, 0.1878208, 1]);
  hull.setExtras({ ...hull.getExtras(), spacefaceUseScalarPbr: true });
  let mapped = 0, walls = 0;
  for (const node of doc.getRoot().listNodes()) for (const primitive of node.getMesh()?.listPrimitives() || []) {
    const material = primitive.getMaterial();
    if (!material?.getBaseColorTexture() || primitive.getAttribute('TEXCOORD_0')) continue;
    const position = primitive.getAttribute('POSITION'), normal = primitive.getAttribute('NORMAL');
    if (!position || !normal) throw new Error(`Missing geometry: ${node.getName()}`);
    const min = position.getMin([]), max = position.getMax([]), p = [], n = [];
    const isWall = material === hull;
    const uv = new Float32Array(position.getCount() * 2);
    for (let i = 0; i < position.getCount(); i++) {
      position.getElement(i, p); normal.getElement(i, n);
      const axes = Math.abs(n[1]) >= Math.max(Math.abs(n[0]), Math.abs(n[2])) ? [0, 2]
        : Math.abs(n[0]) >= Math.abs(n[2]) ? [2, 1] : [0, 1];
      for (let j = 0; j < 2; j++) {
        const axis = axes[j];
        uv[i * 2 + j] = isWall ? (p[axis] - min[axis]) / (max[axis] - min[axis]) : p[axis] / 3;
      }
    }
    primitive.setAttribute('TEXCOORD_0', doc.createAccessor().setType(Accessor.Type.VEC2).setArray(uv).setBuffer(buffer));
    mapped++;
    if (isWall) walls++;
  }
  if (walls !== 4 || mapped < 5) throw new Error(`Expected four walls and mechanical UVs; found ${walls} walls, ${mapped} total`);
  await io.write(output, doc);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2] || process.argv.length > 4) throw new Error('Usage: node scripts/texture-ore-container.mjs input.glb [output.glb]');
  await textureOreContainer(resolve(process.argv[2]), resolve(process.argv[3] || process.argv[2]));
}
