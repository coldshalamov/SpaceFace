// Offline Forge stock. Each surface is folded back into its existing textured material.
import { Vector3 } from 'three';

export const flat = (x, y, z, a, b, c = 0) => c ? [
  [x-a,y,z-b+c], [x-a,y,z+b-c], [x-a+c,y,z+b], [x+a-c,y,z+b],
  [x+a,y,z+b-c], [x+a,y,z-b+c], [x+a-c,y,z-b], [x-a+c,y,z-b],
] : [[x-a,y,z-b], [x-a,y,z+b], [x+a,y,z+b], [x+a,y,z-b]];

// Plane coordinates at the Forge panel scale. Project the same reference
// axis over adjoining plates and carry the exact tangent frame into glTF.
export function fabrication() {
  const stock = {};
  function face(m, points, shared) {
    const part = stock[m] ??= { POSITION: [], NORMAL: [], TEXCOORD_0: [], TANGENT: [], indices: [] };
    const p = new Vector3().fromArray(points[0]);
    const n = new Vector3().fromArray(points[1]).sub(p)
      .cross(new Vector3().fromArray(points[2]).sub(p)).normalize();
    const v = (Math.abs(n.x) > .8 ? new Vector3(0,0,1) : new Vector3(1,0,0)).cross(n).normalize();
    const u = new Vector3().crossVectors(n, v);
    const ids = points.map(point => {
      if (shared?.has(point)) return shared.get(point);
      p.fromArray(point);
      const id = part.POSITION.length / 3;
      shared?.set(point, id);
      part.POSITION.push(p.x, p.y, p.z);
      part.NORMAL.push(n.x, n.y, n.z);
      part.TEXCOORD_0.push(p.dot(u) / 3.6, 1 + p.dot(v) / 3.6);
      part.TANGENT.push(u.x, u.y, u.z, -1);
      return id;
    });
    for (let i = 2; i < ids.length; i++) part.indices.push(ids[0], ids[i-1], ids[i]);
  }
  function join(m, a, b, coplanar = false) {
    const shared = coplanar ? new Map() : null;
    for (let i = 0; i < a.length; i++) {
      const j = (i + 1) % a.length;
      face(m, [a[i], a[j], b[j], b[i]], shared);
    }
  }
  function slab(m, x, y, z, w, h, d, bevel = 0) {
    const low = flat(x, y-h/2, z, w/2, d/2, bevel);
    const high = flat(x, y+h/2, z, w/2, d/2, bevel);
    join(m, low, high);
    face(m, low.reverse());
    face(m, high);
  }
  // Cut ends are seated inside the receiving castings.
  function bar(m, a, b, width, depth = width) {
    const axis = new Vector3().fromArray(b).sub(new Vector3().fromArray(a)).normalize();
    const u = (Math.abs(axis.z) > .9 ? new Vector3(1,0,0) : new Vector3(0,0,1)).cross(axis).normalize();
    const v = new Vector3().crossVectors(axis, u).multiplyScalar(depth / 2);
    u.multiplyScalar(width / 2);
    const section = p => [[-1,-1], [1,-1], [1,1], [-1,1]].map(([i,j]) =>
      new Vector3().fromArray(p).addScaledVector(u,i).addScaledVector(v,j).toArray());
    join(m, section(a), section(b));
  }
  return { stock, face, join, slab, bar };
}

// Forge groups separate parts by material. Preserve the original vertices
// and attribute seams on triangles wholly within the retained parts.
export function retain(prim, target, keep) {
  const attrs = prim.listSemantics().map(k => [target[k], prim.getAttribute(k)]);
  const pos = prim.getAttribute('POSITION'), idx = prim.getIndices().getArray();
  const remap = new Map(), xyz = [];
  const inside = i => {
    const [x, y, z] = pos.getElement(i, xyz);
    return keep(Math.abs(x), y, Math.abs(z));
  };
  for (let i = 0; i < idx.length; i += 3) {
    if (!inside(idx[i]) || !inside(idx[i+1]) || !inside(idx[i+2])) continue;
    for (let j = i; j < i + 3; j++) {
      const k = idx[j];
      if (!remap.has(k)) {
        remap.set(k, target.POSITION.length / 3);
        for (const [dst, src] of attrs) dst.push(...src.getElement(k, []));
      }
      target.indices.push(remap.get(k));
    }
  }
}

export function writeStock(doc, part, stock) {
  // Forge can intern identical accessors. In particular the old warning belt
  // shares its index buffer with LOD2. Preserve every unrelated reader.
  const own = (a, prim) => a.listParents().some(p => p !== doc.getRoot() && p !== prim) ? a.clone() : a;
  for (const [name, data] of Object.entries(stock)) {
    const prim = part(name);
    for (const key of ['POSITION', 'NORMAL', 'TEXCOORD_0', 'TANGENT']) {
      prim.setAttribute(key, own(prim.getAttribute(key), prim).setArray(new Float32Array(data[key])));
    }
    prim.setIndices(own(prim.getIndices(), prim).setArray(new Uint16Array(data.indices)));
  }
}
