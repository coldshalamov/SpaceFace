import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Accessor, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

export async function smoothHabitatHull(input, output = input) {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS), doc = await io.read(input);
  const buffer = doc.getRoot().listBuffers()[0];
  const found = new Set();
  for (const node of doc.getRoot().listNodes()) for (const primitive of node.getMesh()?.listPrimitives() || []) {
    const name = node.getName();
    if (!['hull_domea', 'hull_domef', 'hull_shell'].includes(name)) continue;
    const position = primitive.getAttribute('POSITION'), original = primitive.getAttribute('NORMAL');
    if (!position || !original) throw new Error(`Missing habitat geometry: ${name}`);
    const normals = new Float32Array(position.getCount() * 3), p = [], n = [];
    for (let i = 0; i < position.getCount(); i++) {
      position.getElement(i, p); original.getElement(i, n);
      let x = p[0], y = p[1], z = p[2];
      if (name === 'hull_shell') {
        if (Math.abs(n[1]) > 0.9) { x = 0; y = Math.sign(n[1]); z = 0; }
        else y = 0;
      }
      const length = Math.hypot(x, y, z);
      if (length < 1e-6) [x, y, z] = n;
      else { x /= length; y /= length; z /= length; }
      normals.set([x, y, z], i * 3);
    }
    primitive.setAttribute('NORMAL', doc.createAccessor().setType(Accessor.Type.VEC3).setArray(normals).setBuffer(buffer));
    found.add(name);
  }
  if (found.size !== 3) throw new Error(`Expected three habitat hull pieces; found ${[...found].join(', ')}`);
  await io.write(output, doc);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2] || process.argv.length > 4) throw new Error('Usage: node scripts/smooth-habitat-hull.mjs input.glb [output.glb]');
  await smoothHabitatHull(resolve(process.argv[2]), resolve(process.argv[3] || process.argv[2]));
}
