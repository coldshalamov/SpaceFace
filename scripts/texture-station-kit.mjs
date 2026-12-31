import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Accessor, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

// Station shells span hundreds of meters. Their shared four-meter panel tiles were too small to
// read at normal framing; keep the same maps while making the primary painted surfaces legible.
export async function textureStationKit(input, output = input, previous = null) {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS), doc = await io.read(input);
  const buffer = doc.getRoot().listBuffers()[0];
  const materials = doc.getRoot().listMaterials().filter((m) => ['Material_Armor', 'Material_Hull'].includes(m.getName()));
  if (materials.length !== 2) throw new Error('Expected the two station shell materials');
  const pending = new Set(materials.filter((m) => m.getExtras()?.spacefaceStationSurfaceV1 !== true));
  for (const material of pending) {
    const factor = material.getBaseColorFactor();
    material.setBaseColorFactor([Math.min(1, factor[0] * 2), Math.min(1, factor[1] * 2), Math.min(1, factor[2] * 2), factor[3]]);
    material.setExtras({ ...material.getExtras(), spacefaceStationSurfaceV1: true });
  }
  let changed = 0;
  for (const node of doc.getRoot().listNodes()) for (const primitive of node.getMesh()?.listPrimitives() || []) {
    if (!pending.has(primitive.getMaterial())) continue;
    const original = primitive.getAttribute('TEXCOORD_0');
    if (!original) throw new Error(`Missing UVs: ${node.getName()}`);
    const uv = new Float32Array(original.getCount() * 2), value = [];
    for (let i = 0; i < original.getCount(); i++) {
      original.getElement(i, value);
      uv[i * 2] = value[0] / 4;
      uv[i * 2 + 1] = value[1] / 4;
    }
    primitive.setAttribute('TEXCOORD_0', doc.createAccessor().setType(Accessor.Type.VEC2).setArray(uv).setBuffer(buffer));
    changed++;
  }
  if (pending.size && !changed) throw new Error('No station shell meshes');
  if (!previous) return io.write(output, doc);

  // Geometry-only rebuilds keep the released paint and shared images.
  // In particular, Understory's mapped stone was fitted after forging.
  // Use the original document as the shell so sampler and socket extras
  // survive too. Reject any change of mesh identity or primitive layout.
  const shell = await io.readBinary(previous);
  const meshes = root => root.listNodes().filter(n => n.getMesh());
  const original = meshes(shell.getRoot());
  const fresh = new Map(meshes(doc.getRoot()).map(n => [n.getName(), n]));
  if (original.length !== fresh.size) throw new Error('Station mesh count changed');
  const oldAccessors = new Set();
  for (const node of original) {
    const other = fresh.get(node.getName());
    const [target] = node.getMesh().listPrimitives();
    const [source] = other?.getMesh().listPrimitives() ?? [];
    if (!source || node.getMesh().listPrimitives().length !== 1 || other.getMesh().listPrimitives().length !== 1
        || source.getMaterial().getName() !== target.getMaterial().getName()
        || node.getWorldMatrix().some((v, i) => v !== other.getWorldMatrix()[i])
        || source.listSemantics().sort().join() !== target.listSemantics().sort().join()) {
      throw new Error('Station surface changed at ' + node.getName());
    }
    const copy = a => shell.createAccessor().setType(a.getType()).setNormalized(a.getNormalized())
      .setArray(a.getArray()).setBuffer(shell.getRoot().listBuffers()[0]);
    oldAccessors.add(target.getIndices());
    target.setIndices(copy(source.getIndices()));
    for (const semantic of source.listSemantics()) {
      oldAccessors.add(target.getAttribute(semantic));
      target.setAttribute(semantic, copy(source.getAttribute(semantic)));
    }
  }
  for (const accessor of oldAccessors) accessor.dispose();
  await io.write(output, shell);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2] || process.argv.length > 4) throw new Error('Usage: node scripts/texture-station-kit.mjs input.glb [output.glb]');
  await textureStationKit(resolve(process.argv[2]), resolve(process.argv[3] || process.argv[2]));
}
