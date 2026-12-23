// A measured ship skin, refitted to a packaged body: the renderer recentres a packaged hull on its box and
// scales the longest side to 2R, so its collision takes the same recentre and scale. One convex hull when
// the census approves one; otherwise the measured outline as convex parts, with its concavities kept open.
import { modelTruthSkinHull, modelTruthSkinPolygon } from './modelTruth.js';
import { mergeConvexPlanarFan } from '../core/convexPlanarFan.js';

/** @returns null when the row cannot be fitted, else {outline, centroid, inertiaPerMassRadiusSquared, primitives, geometry}. */
export function packagedSkinFit(row, measured) {
  const hull = modelTruthSkinHull(row), polygon = hull || modelTruthSkinPolygon(row);
  const reference = row.gameplay?.entityRadius || row.shell?.silhouetteRadius;
  const envelope = Math.max(...(row.worldSize || []));
  if (!polygon || !(reference > 0) || !(envelope > 0)
    || !row.bounds?.center?.every(Number.isFinite) || !Number.isFinite(row.drawScale)) return null;
  const scale = 2 * reference / envelope;
  const ox = row.bounds.center[0] * row.drawScale / reference;
  const oz = row.bounds.center[2] * row.drawScale / reference;
  const point = p => ({ x: (p.x - ox) * scale, z: (p.z - oz) * scale });
  const primitives = measured.primitives.map(p => {
    if (p.kind === 'capsule') return { ...p,
      ax: (p.ax - ox) * scale, az: (p.az - oz) * scale,
      bx: (p.bx - ox) * scale, bz: (p.bz - oz) * scale, r: p.r * scale };
    return { ...p, ...point(p), ...(p.kind === 'circle' ? { r: p.r * scale }
      : { hx: p.hx * scale, hz: p.hz * scale }) };
  });
  const outline = polygon.map(point);
  let area2 = 0, polar12 = 0, cx6 = 0, cz6 = 0;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i], b = outline[(i + 1) % outline.length];
    const cross = a.x * b.z - b.x * a.z;
    area2 += cross;
    cx6 += (a.x + b.x) * cross; cz6 += (a.z + b.z) * cross;
    polar12 += cross * (a.x*a.x + a.x*b.x + b.x*b.x + a.z*a.z + a.z*b.z + b.z*b.z);
  }
  const inertiaPerMassRadiusSquared = polar12 / (6 * area2);
  if (!(inertiaPerMassRadiusSquared > 0) || !Number.isFinite(inertiaPerMassRadiusSquared)) return null;
  // Decompose about the ORIGINAL radial origin before translating to packaged fit.
  // Transform its fan origin too; do not fill a concavity with a new convex union.
  const geometry = hull ? { compactHull: outline } : { convexParts:
    mergeConvexPlanarFan(polygon).map((part, i) => ({ id: `skin-${i}`, points: part.map(point) })) };
  return { outline, centroid: { x: cx6 / (3 * area2), z: cz6 / (3 * area2) },
    inertiaPerMassRadiusSquared, primitives, geometry };
}
