import { Box3, Plane, Vector3 } from 'three';

// Only closed, opaque beams built in the same local frame can hide a face.
// All three corners must lie well inside the SAME convex member. Leave
// coplanar joints and anything close enough for compression to expose.
export function sealedInteriors(clearance = .025) {
  const solids = [];
  function onClosedBeam(left, right) {
    const points = left.concat(right);
    const bounds = new Box3().setFromPoints(points);
    const center = bounds.getCenter(new Vector3());
    const planes = [];
    function side(a, b, c, rest) {
      const plane = new Plane().setFromCoplanarPoints(a, b, c);
      if (plane.distanceToPoint(center) > 0) plane.negate();
      if (!(plane.distanceToPoint(center) < -1e-5)
          || rest.some(v => Math.abs(plane.distanceToPoint(v)) > 1e-5)
          || points.some(v => plane.distanceToPoint(v) > 1e-5)) return false;
      planes.push(plane);
      return true;
    }
    for (const rim of [left, right]) {
      if (!side(rim[0], rim[1], rim[2], rim.slice(3))) return;
    }
    for (let i = 0; i < left.length; i++) {
      const j = (i + 1) % left.length;
      if (!side(left[i], left[j], right[j], [right[i]])) return;
    }
    solids.push({ bounds, planes });
  }

  function buried(a, b, c) {
    return solids.some(({ bounds, planes }) =>
      bounds.containsPoint(a) && bounds.containsPoint(b) && bounds.containsPoint(c)
      && planes.every(p => p.distanceToPoint(a) < -clearance
        && p.distanceToPoint(b) < -clearance && p.distanceToPoint(c) < -clearance));
  }

  function trim(sections) {
    const a = new Vector3(), b = new Vector3(), c = new Vector3();
    for (const { p, n, t, uv, ix } of sections) {
      const index = new Int32Array(p.length / 3).fill(-1);
      let next = 0;
      for (let i = 0; i < ix.length; i += 3) {
        a.fromArray(p, 3 * ix[i]);
        b.fromArray(p, 3 * ix[i + 1]);
        c.fromArray(p, 3 * ix[i + 2]);
        if (buried(a, b, c)) continue;
        for (let j = 0; j < 3; j++) {
          const src = ix[i + j];
          ix[next++] = src;
          index[src] = 0;
        }
      }
      ix.length = next;
      let count = 0;
      for (let i = 0; i < index.length; i++) if (index[i] === 0) index[i] = count++;
      for (const [attr, stride] of [[p, 3], [n, 3], [t, 4], [uv, 2]]) {
        for (let i = 0; i < index.length; i++) {
          if (index[i] < 0 || i === index[i]) continue;
          attr.copyWithin(index[i] * stride, i * stride, (i + 1) * stride);
        }
        attr.length = count * stride;
      }
      for (let i = 0; i < ix.length; i++) ix[i] = index[ix[i]];
    }
  }

  return { onClosedBeam, trim };
}
