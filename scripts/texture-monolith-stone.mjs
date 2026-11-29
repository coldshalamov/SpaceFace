import { readFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Accessor, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const root = fileURLToPath(new URL('../', import.meta.url));
const targets = {
  place_orcus_signal_plinth: ['PlinthStone', 'SignalLamp'],
  place_triton_aperture_monolith: ['MonolithStone', 'ApertureLamp'],
};

export async function textureMonolithStone(input, output = input, asset = basename(input, '.glb')) {
  const roles = targets[asset];
  if (!roles) throw new Error(`Unsupported monolith: ${asset}`);
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS), doc = await io.read(input);
  const image = doc.createTexture('monolith_carved_stone').setMimeType('image/png').setImage(await readFile(resolve(root,
    'assets/ships/parts/textures/monolith_carved_stone.png')));
  let count = 0;
  for (const node of doc.getRoot().listNodes()) for (const primitive of node.getMesh()?.listPrimitives() || []) {
    const material = primitive.getMaterial();
    if (material?.getName() !== roles[0]) continue;
    const position = primitive.getAttribute('POSITION'), normal = primitive.getAttribute('NORMAL');
    if (!position || !normal) throw new Error(`Missing monolith geometry: ${node.getName()}`);
    const min = position.getMin([]), max = position.getMax([]), extent = Math.max(...max.map((v, i) => v - min[i]));
    if (!(extent > 0)) throw new Error(`Invalid monolith bounds: ${node.getName()}`);
    const center = min.map((v, i) => (v + max[i]) / 2), uv = new Float32Array(position.getCount() * 2), p = [], n = [];
    for (let i = 0; i < position.getCount(); i++) {
      position.getElement(i, p); normal.getElement(i, n);
      const axes = Math.abs(n[1]) >= Math.max(Math.abs(n[0]), Math.abs(n[2])) ? [0, 2]
        : Math.abs(n[0]) >= Math.abs(n[2]) ? [2, 1] : [0, 1];
      uv[i * 2] = 0.5 + (p[axes[0]] - center[axes[0]]) / extent;
      uv[i * 2 + 1] = 0.5 + (p[axes[1]] - center[axes[1]]) / extent;
    }
    primitive.setAttribute('TEXCOORD_0', doc.createAccessor().setType(Accessor.Type.VEC2).setArray(uv)
      .setBuffer(doc.getRoot().listBuffers()[0]));
    material.setBaseColorTexture(image).setBaseColorFactor([1, 1, 1, 1]);
    material.setExtras({ ...material.getExtras(), spacefaceUseScalarPbr: true });
    count++;
  }
  if (!count) throw new Error(`Missing stone material: ${roles[0]}`);
  const rootNode = doc.getRoot().listNodes().find((node) => node.getName() === asset);
  if (!rootNode) throw new Error(`Missing landmark root: ${asset}`);
  const contract = { ...doc.getRoot().getAsset().extras?.spacefaceAsset, contractVersion: 1,
    assetId: asset, partId: asset, slot: 'place', category: 'places', forward: '+X', up: '+Y', starboard: '+Z',
    unit: 'metre', normalConvention: 'OpenGL', ormChannels: 'R=AO,G=Roughness,B=Metallic',
    textureCompression: 'PNG-source', legacyPart: true, factorOnlyMaterials: [roles[1]] };
  doc.getRoot().getAsset().extras = { ...doc.getRoot().getAsset().extras, spacefaceAsset: contract };
  for (const scene of doc.getRoot().listScenes()) scene.setExtras({ ...scene.getExtras(), spacefaceAsset: contract });
  rootNode.setExtras({ ...rootNode.getExtras(), spacefaceAsset: contract });
  await io.write(output, doc);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2] || process.argv.length > 4) throw new Error('Usage: node scripts/texture-monolith-stone.mjs input.glb [output.glb]');
  await textureMonolithStone(resolve(process.argv[2]), resolve(process.argv[3] || process.argv[2]));
}
