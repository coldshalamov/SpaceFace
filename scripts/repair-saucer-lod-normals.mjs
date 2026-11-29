import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Transfer the authored close-detail shell normals onto its simplified sibling.
// Keep its indices, positions, UVs, materials and separate motion pieces intact.
export async function repairSaucerLodNormals(donorPath, inputPath, outputPath) {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const [reference, target] = await Promise.all([io.read(donorPath), io.read(inputPath)]);
  const shell = doc => {
    const matches = doc.getRoot().listNodes().filter(n => n.getMesh()?.getName().includes('HULL_CORE_Hull'));
    if (matches.length !== 1 || matches[0].getMesh().listPrimitives().length !== 1) throw new Error('Expected one saucer shell primitive');
    const node = matches[0];
    const matrix = node.getWorldMatrix();
    if (matrix.some((v, i) => Math.abs(v - (i % 5 === 0 ? 1 : 0)) > 1e-6)) throw new Error('Unexpected shell transform');
    return node.getMesh().listPrimitives()[0];
  };
  const donor = shell(reference), dest = shell(target);
  const dp = donor.getAttribute('POSITION'), dn = donor.getAttribute('NORMAL');
  const pos = dest.getAttribute('POSITION'), normal = dest.getAttribute('NORMAL');
  if (!dp || !dn || !pos || !normal || dp.getCount() !== dn.getCount() || pos.getCount() !== normal.getCount()) throw new Error('Missing shell attributes');
  const donors = [], p = [], n = [];
  for (let i = 0; i < dp.getCount(); i++) { dp.getElement(i, p); dn.getElement(i, n); donors.push([...p, ...n]); }
  const normals = new Float32Array(normal.getCount() * 3); let touched = 0;
  for (let i = 0; i < pos.getCount(); i++) {
    pos.getElement(i, p); normal.getElement(i, n);
    let sx = 0, sy = 0, sz = 0, weight = 0;
    for (const d of donors) {
      if (d[3]*n[0] + d[4]*n[1] + d[5]*n[2] < 0.1) continue;
      const x=d[0]-p[0], y=d[1]-p[1], z=d[2]-p[2], distance=x*x+y*y+z*z;
      if (distance < 0.36) { const w=1/(distance+0.01); sx+=w*d[3]; sy+=w*d[4]; sz+=w*d[5]; weight+=w; }
    }
    if (weight) { const length=Math.hypot(sx,sy,sz); if (!(length > 1e-8)) throw new Error('Degenerate transferred normal'); normals.set([sx/length,sy/length,sz/length],3*i); touched++; }
    else normals.set(n,3*i);
  }
  if (touched < pos.getCount()*0.9) throw new Error(`Too few matching normals: ${touched}/${pos.getCount()}`);
  normal.setArray(normals);
  await io.write(outputPath, target);
  return { vertices: pos.getCount(), transferred: touched, indices: dest.getIndices()?.getCount() ?? null };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 5) throw new Error('Usage: node scripts/repair-saucer-lod-normals.mjs donor.glb input.glb output.glb');
  console.log(await repairSaucerLodNormals(...process.argv.slice(2).map(path => resolve(path))));
}
