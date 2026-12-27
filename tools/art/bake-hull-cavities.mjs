// node --max-old-space-size=1024 tools/art/bake-hull-cavities.mjs
// Use the actual quantized flight meshes. Only neighbours in the same LOD
// can block the hemisphere, and moving fittings never leave a fixed shadow.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { BufferAttribute, BufferGeometry, DoubleSide, Matrix3, Matrix4, Ray, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { readFileSync, writeFileSync } from 'node:fs';
import { CAVITY_DIGITS, cavityKey } from '../../src/render/hullCavity.js';

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const table = {};
const samples = Array.from({ length: 32 }, (_, j) => {
  // Cosine-weighted fibonacci disk. The pole is each vertex's own normal.
  const a = j * 2.399963229728653, r = Math.sqrt((j + .5) / 32);
  return [Math.cos(a) * r, Math.sin(a) * r, Math.sqrt(1 - r * r)];
});
const attr = a => new BufferAttribute(a.getArray(), a.getElementSize(), a.getNormalized());

async function bake(name) {
  const dir = 'assets/ships/release/render-packages/' + name + '/';
  const { runtime } = JSON.parse(readFileSync(dir + 'render-package.json'));
  const scene = (await io.read(dir + 'render.glb')).getRoot().getDefaultScene();
  const nodes = [null];
  scene.traverse(n => nodes.push(n));
  if (nodes.length !== runtime.nodeCount) throw new Error(name + ' plan mismatch');
  const id = scene.getExtras().spacefaceAsset.assetId;
  const result = table[id] ??= {};
  const span = Math.max(...runtime.bounds.size);
  const histogram = new Uint32Array(8);
  const assemblies = new Map();
  for (const p of runtime.primitives) {
    let parent = nodes[p.planIndex].getParentNode();
    while (parent && !parent.getName().startsWith('MOTION_')) parent = parent.getParentNode();
    const group = p.tags.lod + '/' + (parent?.getName() || 'fixed');
    if (!assemblies.has(group)) assemblies.set(group, []);
    assemblies.get(group).push(p);
  }
  for (const group of [...assemblies.keys()].sort()) {
    const mesh = new BufferGeometry();
    const xyz = [], faces = [], parts = [];
    for (const p of assemblies.get(group)) {
      const primitives = nodes[p.planIndex].getMesh().listPrimitives();
      if (primitives.length !== 1) throw new Error(name + ': split primitive');
      const part = primitives[0];
      const position = attr(part.getAttribute('POSITION'));
      const matrix = new Matrix4().fromArray(p.matrix);
      const key = cavityKey(position, matrix);
      const first = xyz.length / 3;
      const v = new Vector3();
      for (let i = 0; i < position.count; i++) {
        v.fromBufferAttribute(position, i).applyMatrix4(matrix).toArray(xyz, xyz.length);
      }
      if (!/Lights_|Beacon_|Livery/.test(p.name)) {
        for (const j of part.getIndices().getArray()) faces.push(first + j);
      }
      parts.push({ key, first, count: position.count, normal: attr(part.getAttribute('NORMAL')),
        transform: new Matrix3().getNormalMatrix(matrix) });
    }
    if (!faces.length) continue;
    mesh.setAttribute('position', new BufferAttribute(new Float32Array(xyz), 3));
    mesh.setIndex(faces);
    const bvh = new MeshBVH(mesh);
    const ray = new Ray(), n = new Vector3(), u = new Vector3(), v = new Vector3();
    const reach = span * .14, bias = span * .00062;
    for (const { key, first, count, normal, transform } of parts) {
      // A fitting reused verbatim at lower tiers keeps its best sample.
      if (result[key]) continue;
      let encoded = '', pair = 0;
      for (let i = 0; i < count; i++) {
        n.fromBufferAttribute(normal, i).applyNormalMatrix(transform);
        if (Math.abs(n.y) < .94) u.set(0, 1, 0);
        else u.set(1, 0, 0);
        u.cross(n).normalize();
        v.crossVectors(n, u);
        ray.origin.fromArray(xyz, (first + i) * 3).addScaledVector(n, bias);
        let blocked = 0;
        for (const [a, b, c] of samples) {
          ray.direction.copy(u).multiplyScalar(a).addScaledVector(v, b).addScaledVector(n, c);
          const hit = bvh.raycastFirst(ray, DoubleSide, bias, reach);
          if (hit) blocked += 1 - hit.distance / reach;
        }
        const value = Math.min(7, Math.round(blocked * 8 / samples.length));
        histogram[value]++;
        pair |= value << (3 * (i & 1));
        if (i & 1 || i === count - 1) {
          encoded += CAVITY_DIGITS[pair];
          pair = 0;
        }
      }
      result[key] = encoded;
    }
  }
  console.log(name, [...histogram].join(' '));
}
if (process.argv.includes('--places-only')) {
  const { HULL_CAVITIES } = await import('../../src/render/hullCavities.generated.js');
  for (const [id, data] of Object.entries(HULL_CAVITIES)) if (!id.startsWith('place_')) table[id] = data;
} else {
  for (const family of ['kestrel', 'wasp-production-v1', 'mule-production-v1', 'saucer-production-v1']) {
    await bake(family === 'wasp-production-v1' ? 'wasp' : family);
    await bake(family + '-lod1');
    await bake(family + '-lod2');
  }
  await bake('ashline-rig');
}
await bake('dead-hulk');
const rows = Object.entries(table).map(([id, parts]) => '  ' + id + ': ' + JSON.stringify(parts));
writeFileSync('src/render/hullCavities.generated.js',
  '// Generated by tools/art/bake-hull-cavities.mjs\nexport const HULL_CAVITIES = {\n' + rows.join(',\n') + '\n};\n');
