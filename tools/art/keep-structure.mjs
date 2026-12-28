// Preserve approved contact geometry when re-plating a released model. The
// flight-plane sampler visits indexed points at a fixed stride per primitive.
// Keep their order, transforms, quantization and sockets. Never run weld,
// simplify, generate LODs or re-quantize an existing release here.
//
// node tools/art/keep-structure.mjs <approved release GLB> <new structural GLB>
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { Logger, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const [, , source, output] = process.argv;
if (!source || !output || !/^place_[a-z0-9_]+\.glb$/.test(basename(source))) {
  throw new Error('Expected a released place GLB and a new output path');
}
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const bytes = await readFile(source);
const doc = await io.readBinary(new Uint8Array(bytes));
doc.setLogger(new Logger(Logger.Verbosity.ERROR));
const root = doc.getRoot();
if (root.listAnimations().length || root.listSkins().length) throw new Error('Only static solids can supply a fixed shell');
const retained = new Set();
for (const mesh of root.listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    if (prim.listTargets().length) throw new Error('Morphing shell');
    prim.setMaterial(null);
    for (const attribute of prim.listSemantics()) {
      if (attribute !== 'POSITION') prim.setAttribute(attribute, null);
    }
    retained.add(prim.getIndices());
    retained.add(prim.getAttribute('POSITION'));
  }
}
for (const a of root.listAccessors()) if (!retained.has(a)) a.dispose();
for (const m of root.listMaterials()) m.dispose();
for (const t of root.listTextures()) t.dispose();
for (const ext of root.listExtensionsUsed()) {
  if (!['EXT_meshopt_compression','KHR_mesh_quantization'].includes(ext.extensionName)) ext.dispose();
}
root.getAsset().extras = {
  structuralDonor: {
    file: basename(source),
    sha256: createHash('sha256').update(bytes).digest('hex'),
  },
};
const packed = await io.writeBinary(doc);
await writeFile(output, packed, { flag: 'wx' });
console.log(basename(source), bytes.length, '->', packed.length);
