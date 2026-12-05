#!/usr/bin/env node
// Restore tangents on release GLB primitives that carry a normal map but lost TANGENT
// (build-sg04-release-assets' shading repair drops tangents and nothing regenerates them).
//   node scripts/fix-release-glb-tangents.mjs assets/ships/release/parts/wholeships/apron_shuttle.glb
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { meshopt, tangents } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { generateTangents, ready } from 'three/addons/libs/mikktspace.module.js';
import { RELEASE_MESHOPT_OPTIONS } from './lib/releaseMeshoptProfile.mjs';

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder,
});
// mikktspace needs unwelded primitives; unweld only the primitives that need tangents.
function unweldPrimitive(p) {
  const idx = p.getIndices();
  if (!idx) return;
  const ia = idx.getArray();
  for (const sem of p.listSemantics()) {
    const acc = p.getAttribute(sem);
    const out = acc.clone().setArray(new (acc.getArray().constructor)(ia.length * acc.getElementSize()));
    const el = [];
    for (let i = 0; i < ia.length; i++) out.setElement(i, acc.getElement(ia[i], el));
    p.setAttribute(sem, out);
  }
  p.setIndices(null);
}

for (const file of process.argv.slice(2)) {
  const doc = await io.read(file);
  let n = 0;
  for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) {
    if (p.getMaterial()?.getNormalTexture() && !p.getAttribute('TANGENT') && !/^COLLISION_/.test(mesh.getName())) n++;
  }
  const targets = [];
  for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) {
    if (p.getMaterial()?.getNormalTexture() && !p.getAttribute('TANGENT') && !/^COLLISION_/.test(mesh.getName())) targets.push(p);
  }
  targets.forEach(unweldPrimitive);
  if (!n) { console.log(`${file}: nothing to fix`); continue; }
  await doc.transform(tangents({ generateTangents, overwrite: false }),
    meshopt({ encoder: MeshoptEncoder, ...RELEASE_MESHOPT_OPTIONS }));
  await io.write(file, doc);
  console.log(`${file}: tangents restored on ${n} primitive(s)`);
}
