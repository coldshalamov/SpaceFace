// Share the offline sampler between the Forge package compiler and the hull
// library. Call once per rigid assembly and tier. No world-space key light
// or occlusion from an animated neighbour is baked into a moving part.
import { BufferAttribute, BufferGeometry, DoubleSide, Matrix3, Matrix4, Ray, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { CAVITY_DIGITS, cavityKey } from '../../src/render/hullCavity.js';

const samples = Array.from({ length: 32 }, (_, j) => {
  const a = j * 2.399963229728653, r = Math.sqrt((j + .5) / 32);
  return [Math.cos(a) * r, Math.sin(a) * r, Math.sqrt(1 - r * r)];
});
const attr = a => new BufferAttribute(a.getArray(), a.getElementSize(), a.getNormalized());

export function traceCavities(parts, { span, reach = span * .14, gain = 8, prior = {}, histogram, attach }) {
  const mesh = new BufferGeometry();
  const xyz = [], faces = [], receivers = [];
  const point = new Vector3();
  for (const { part, matrix, casts } of parts) {
    const position = attr(part.getAttribute('POSITION'));
    const fit = new Matrix4().fromArray(matrix);
    const first = xyz.length / 3;
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i).applyMatrix4(fit).toArray(xyz, xyz.length);
    }
    if (casts) for (const j of part.getIndices().getArray()) faces.push(first + j);
    receivers.push({ part, key: cavityKey(position, fit), first, count: position.count,
      normal: attr(part.getAttribute('NORMAL')), transform: new Matrix3().getNormalMatrix(fit) });
  }
  if (!faces.length) return prior;
  mesh.setAttribute('position', new BufferAttribute(new Float32Array(xyz), 3));
  mesh.setIndex(faces);
  const bvh = new MeshBVH(mesh);
  const ray = new Ray(), n = new Vector3(), u = new Vector3(), v = new Vector3();
  const bias = span * .00062;
  for (const { part, key, first, count, normal, transform } of receivers) {
    // A fitting reused verbatim at lower tiers keeps its best sample.
    if (prior[key]) {
      attach?.(part, prior[key]);
      continue;
    }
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
      const value = Math.min(7, Math.round(blocked * gain / samples.length));
      if (histogram) histogram[value]++;
      pair |= value << (3 * (i & 1));
      if (i & 1 || i === count - 1) {
        encoded += CAVITY_DIGITS[pair];
        pair = 0;
      }
    }
    prior[key] = encoded;
    attach?.(part, encoded);
  }
  return prior;
}
