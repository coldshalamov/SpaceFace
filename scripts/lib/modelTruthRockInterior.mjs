// These solids are built in code, so measure their actual mounted triangles
// instead of copying a radial approximation of the previous collider.
import { Vector3 } from 'three';
import { buildFallbackPlaceProp } from '../../src/render/proceduralPlaces.js';
import {
  OUTLINE_BINS, boundsOfPoints, flightPlaneToleranceWu, radialGap, roundWu, scaleProxyPrimitives,
} from '../../src/data/modelTruthMath.js';

const REFERENCE = 10;
const arm = (ax, az, bx, bz, r) => ({ kind: 'capsule', ax, az, bx, bz, r });
const ball = (r, z) => ({ kind: 'circle', x: 0, z, r });
const box = (x, z, hx, hz) => ({ kind: 'obb', x, z, hx, hz, angleDeg: 0 });

// Width belongs to the two feet. Between them only the louvres, lamps or
// shoring steel stop the pilot. All dimensions are fractions of entity radius.
function span(x, footZ, hx, hz, back, front) {
  return [box(-x, footZ, hx, hz), box(x, footZ, hx, hz), box(0, (front + back) / 2, x, (front - back) / 2)];
}

const FOOTPRINTS = {
  baffle_wall: span(.98, .05, .17, .30, -.083, .128),
  lamp_row: span(1.05, 0, .15, .15, -.085, .088),
  support_rib: span(.95, 0, .225, .35, -.25, .25),
  bay_frame: [arm(-.78, -.4, -.78, .4, .26), arm(.78, -.4, .78, .4, .26), arm(-.8, 0, .8, 0, .35)],
  conduit_run: [arm(-1.2, 0, 1.2, 0, .25)],
  crusher_bay: [ball(.85, -.05)],
  cut_face: [arm(-1, -.07, 1, -.07, .42)],
  rail_run: [arm(-1.25, 0, 1.25, 0, .3)],
  scaffold_deck: [arm(-.85, 0, .85, 0, .4)],
  shaft_collar: [ball(.9, 0)],
};

export function measureRockInteriorGeometry(id, radius, bins = OUTLINE_BINS) {
  const root = buildFallbackPlaceProp({ radius, data: { placeId: id } });
  root.updateMatrixWorld(true);
  const points = [];
  const rays = Array.from({ length: bins }, (_, i) => {
    const angle = -Math.PI + (i + .5) / bins * Math.PI * 2;
    return { x: Math.cos(angle), z: Math.sin(angle), far: 0 };
  });
  // The same bin centres as radialGap. A thin plate often spans many rays
  // without owning a vertex in any of their bins. Intersect its projected edges.
  root.traverseVisible(mesh => {
    if (!mesh.isMesh) return;
    const { index, attributes: { position } } = mesh.geometry;
    const base = points.length;
    for (let i = 0; i < position.count; i++) {
      points.push(new Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld));
    }
    const point = i => points[base + (index ? index.getX(i) : i)];
    for (let i = 0; i < (index?.count ?? position.count); i++) {
      const a = point(i), b = point(i % 3 === 2 ? i - 2 : i + 1);
      for (const ray of rays) {
        const da = a.x * ray.z - a.z * ray.x, db = b.x * ray.z - b.z * ray.x;
        if (da * db > 0 || da === db) continue;
        const t = da / (da - db);
        const r = (a.x + t * (b.x - a.x)) * ray.x + (a.z + t * (b.z - a.z)) * ray.z;
        ray.far = Math.max(ray.far, r);
      }
    }
  });
  if (!points.length || rays.some(ray => !ray.far)) throw new Error(`Incomplete rock interior: ${id}`);
  return {
    bounds: boundsOfPoints(points),
    silhouetteRadius: Math.max(...points.map(p => Math.hypot(p.x, p.z))),
    outline: rays.map(ray => roundWu(ray.far)),
  };
}

export function measureRockInteriorRow({ id, stem }) {
  const { bounds, silhouetteRadius, outline } = measureRockInteriorGeometry(id, REFERENCE);
  const primitives = FOOTPRINTS[stem].map((p, i) => ({
    ...p, id: `${p.kind === 'circle' ? 'ball' : 'arm'}-${i}`,
  }));
  const toleranceWu = flightPlaneToleranceWu(silhouetteRadius);
  const { coverageWu, stickWu, gapWu } = radialGap(outline, scaleProxyPrimitives(primitives, REFERENCE), toleranceWu);
  if (gapWu > 2.5) throw new Error(`${id}: rock interior footprint gap ${gapWu}`);
  return {
    id, family: 'place', url: null, solid: true, status: 'green', reasons: [], bounds,
    note: 'Procedural rock interior. Projected triangle edges at bin centres, with the full vertex radius for camera clearance.',
    gameplay: { entityRadius: REFERENCE, colliderKind: 'proxy', colliderId: `skin:${id}`,
      ballFactor: null, dockRadius: null, proportions: null, sizes: null },
    shell: { silhouetteRadius, sliceY: 0 },
    collider: { kind: 'proxy', id: `skin:${id}`, outline, coverageWu, stickWu, gapWu, toleranceWu,
      overTolerance: false, throatSealed: false, worstSize: null },
    proposedSkin: { adopted: true, capped: false, cellWu: toleranceWu, gapWu, mouthBearingDeg: null,
      primitiveCount: primitives.length, primitives },
  };
}
