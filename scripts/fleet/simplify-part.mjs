#!/usr/bin/env node
// Waste removal for small bolt-on parts (gear, greebles): welds, simplifies each mesh by a ratio
// within a tight error bound, and drops the unused second UV set. Edits the release GLB in place.
//   node scripts/fleet/simplify-part.mjs <release.glb> [--ratio=0.4] [--error=0.01] [--keep-uv1]
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, simplify, prune, dedup } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const [file, ...flags] = process.argv.slice(2);
const opt = Object.fromEntries(flags.map((f) => f.replace(/^--/, '').split('=')));
await MeshoptSimplifier.ready;
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(file);
const count = () => doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).reduce((n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0);
const before = count();
await doc.transform(
  weld({ tolerance: 1e-5 }),
  simplify({ simplifier: MeshoptSimplifier, ratio: Number(opt.ratio ?? 0.4), error: Number(opt.error ?? 0.01), lockBorder: false }),
  prune({ keepAttributes: true }), dedup(),
);
if (!('keep-uv1' in opt)) {
  for (const prim of doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives())) {
    const uv1 = prim.getAttribute('TEXCOORD_1');
    if (!uv1) continue;
    const used = doc.getRoot().listMaterials().some((m) => prim.getMaterial() === m && [m.getBaseColorTextureInfo(), m.getNormalTextureInfo(), m.getOcclusionTextureInfo(), m.getMetallicRoughnessTextureInfo(), m.getEmissiveTextureInfo()].some((i) => i && i.getTexCoord() === 1));
    if (!used) prim.setAttribute('TEXCOORD_1', null);
  }
}
await io.write(file, doc);
console.log(file, 'tris', before, '->', count());
