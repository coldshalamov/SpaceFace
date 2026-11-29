import { readFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Accessor, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const root = fileURLToPath(new URL('../', import.meta.url));
const rolesByAsset = {
  place_io_reach_wreck: ['NaveHull', 'TranseptStub'],
  place_nyx_false_gate: ['GateRing'],
};

export async function textureLandmarkPanels(input, output = input, asset = basename(input, '.glb')) {
  const roles = rolesByAsset[asset];
  if (!roles) throw new Error(`Unsupported landmark: ${asset}`);
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS), doc = await io.read(input);
  const image = doc.createTexture('authority_panels').setMimeType('image/png').setImage(await readFile(resolve(root,
    'assets/incubator/everyday_space_kit/textures/authority_panels.png')));
  const found = new Set();
  for (const node of doc.getRoot().listNodes()) for (const primitive of node.getMesh()?.listPrimitives() || []) {
    const material = primitive.getMaterial();
    if (!roles.includes(material?.getName())) continue;
    const position = primitive.getAttribute('POSITION'), normal = primitive.getAttribute('NORMAL');
    if (!position || !normal) throw new Error(`Missing landmark geometry: ${node.getName()}`);
    const uv = new Float32Array(position.getCount() * 2), p = [], n = [];
    for (let i = 0; i < position.getCount(); i++) {
      position.getElement(i, p); normal.getElement(i, n);
      const axes = Math.abs(n[1]) >= Math.max(Math.abs(n[0]), Math.abs(n[2])) ? [0, 2]
        : Math.abs(n[0]) >= Math.abs(n[2]) ? [2, 1] : [0, 1];
      uv[i * 2] = 0.5 + p[axes[0]] / 2;
      uv[i * 2 + 1] = 0.5 + p[axes[1]] / 2;
    }
    primitive.setAttribute('TEXCOORD_0', doc.createAccessor().setType(Accessor.Type.VEC2).setArray(uv)
      .setBuffer(doc.getRoot().listBuffers()[0]));
    material.setBaseColorTexture(image);
    material.setExtras({ ...material.getExtras(), spacefaceUseScalarPbr: true });
    found.add(material.getName());
  }
  if (roles.some((role) => !found.has(role))) throw new Error(`Missing landmark materials: ${roles.filter((role) => !found.has(role))}`);
  // These legacy landmarks predate the source-release contract. Preserve their
  // identity and coordinate convention while declaring their new PNG map.
  const rootNode = doc.getRoot().listNodes().find((node) => node.getName() === asset);
  if (!rootNode) throw new Error(`Missing landmark root: ${asset}`);
  const contract = {
    ...doc.getRoot().getAsset().extras?.spacefaceAsset,
    contractVersion: 1, assetId: asset, partId: asset, slot: 'place', category: 'places',
    forward: '+X', up: '+Y', starboard: '+Z', unit: 'metre', normalConvention: 'OpenGL',
    ormChannels: 'R=AO,G=Roughness,B=Metallic', textureCompression: 'PNG-source',
    legacyPart: true, factorOnlyMaterials: asset === 'place_nyx_false_gate' ? ['WeldBar'] : [],
  };
  const assetExtras = doc.getRoot().getAsset().extras || {};
  doc.getRoot().getAsset().extras = { ...assetExtras, spacefaceAsset: contract };
  for (const scene of doc.getRoot().listScenes()) scene.setExtras({ ...scene.getExtras(), spacefaceAsset: contract });
  rootNode.setExtras({ ...rootNode.getExtras(), spacefaceAsset: contract });
  await io.write(output, doc);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2] || process.argv.length > 4) throw new Error('Usage: node scripts/texture-landmark-panels.mjs input.glb [output.glb]');
  await textureLandmarkPanels(resolve(process.argv[2]), resolve(process.argv[3] || process.argv[2]));
}
