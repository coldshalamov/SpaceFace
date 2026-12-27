// The Escapement's iron: twelve shouldered teeth on one bearing ring, three through spokes and a hex locknut, cut as one
// mesh so the gaps are in the outline. Wheel-local, Y up from the deck; the faces wear the steel sheet's own islands.
import * as THREE from 'three';
import { FOUNDRY_ESCAPEMENT } from '../../data/environmentalMachinery.js';
import { STEEL, steelSheetUv } from './foundrySteelSheet.js';

const RING = Object.freeze({ inner: 36, outer: 46, top: 8, segments: 48 });
const TOOTH = Object.freeze({ root: 44, tip: 60, top: 10, bevel: 1.25 });
const NUT = Object.freeze({ radius: 9, top: 12 });
const SPOKE = Object.freeze({ half: 3, top: 6 });
// One tooth from above: [across, out from the hub]. The wheel turns toward -across, so that side is the bite: its two
// corners are ground back and it carries the wear.
const TOOTH_OUTLINE = Object.freeze([
  [-8, TOOTH.root], [-8, 51.2], [-7.6, 53], [-5.6, 58.8], [-4.3, 59.8], [5.5, 59.7], [8, 52], [8, TOOTH.root],
]);

export function createFoundryEscapementGeometry() {
  const positions = [], normals = [], trim = [], index = [];
  const vertex = (p, n, uv, ao) => {
    positions.push(...p);
    normals.push(...n);
    trim.push(uv[0], uv[1], ao, 0);
    return positions.length / 3 - 1;
  };
  /** One flat quad a b c d (counter-clockwise from outside), each corner [point, uv, occlusion]. */
  const quad = (...corners) => {
    const [a, b, , d] = corners.map(c => c[0]);
    const e = [0, 1, 2].map(i => b[i] - a[i]), g = [0, 1, 2].map(i => d[i] - a[i]);
    const n = [e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]];
    const l = Math.hypot(...n) || 1;
    const [i, j, k, m] = corners.map(([p, uv, ao]) => vertex(p, n.map(v => v / l), uv, ao));
    index.push(i, j, k, i, k, m);
  };
  const polar = (radius, angle, y) => [Math.sin(angle) * radius, y, Math.cos(angle) * radius];

  /** A prism standing on the deck from an outline [[x, z] ...] that runs clockwise seen from above. */
  const prism = (outline, top, bevel, uvAt, footAo, sideIsland) => {
    const cx = outline.reduce((s, p) => s + p[0], 0) / outline.length;
    const cz = outline.reduce((s, p) => s + p[1], 0) / outline.length;
    const inner = outline.map(([x, z]) => {
      const l = Math.hypot(x - cx, z - cz) || 1;
      return [x - (x - cx) / l * bevel, z - (z - cz) / l * bevel];
    });
    const shoulder = top - bevel * 0.8;
    outline.forEach((p, i) => {
      const j = (i + 1) % outline.length;
      const q = outline[j];
      // Unfold each flank in edge-length × height. The top projection has
      // no Y component and collapses the entire wall into one line of paint.
      const width = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const margin = 0.5 * Math.max(0, 1 - width / shoulder);
      const side = (u, down) => steelSheetUv(sideIsland, u, down);
      quad([[p[0], 0, p[1]], side(margin, 1), footAo], [[q[0], 0, q[1]], side(1 - margin, 1), footAo],
        [[q[0], shoulder, q[1]], side(1 - margin, 0), 0.72], [[p[0], shoulder, p[1]], side(margin, 0), 0.72]);
      quad([[p[0], shoulder, p[1]], uvAt(p), 1], [[q[0], shoulder, q[1]], uvAt(q), 1],
        [[inner[j][0], top, inner[j][1]], uvAt(inner[j]), 1], [[inner[i][0], top, inner[i][1]], uvAt(inner[i]), 1]);
    });
    const face = inner.map(p => vertex([p[0], top, p[1]], [0, 1, 0], uvAt(p), 1));
    for (let i = 1; i < face.length - 1; i++) index.push(face[0], face[i], face[i + 1]);
  };

  // The bearing ring: a flat top, its two walls, and a ground outer edge.
  for (let s = 0; s < RING.segments; s++) {
    const a = s * Math.PI * 2 / RING.segments, b = (s + 1) * Math.PI * 2 / RING.segments;
    const u0 = (s % 4) / 4, u1 = u0 + 0.25;
    const uv = (u, down) => steelSheetUv(STEEL.ring, u, down);
    const edge = RING.outer - 1, lip = RING.top - 0.8;
    quad([polar(RING.inner, a, RING.top), uv(u0, 1), 0.86], [polar(edge, a, RING.top), uv(u0, 0.1), 1],
      [polar(edge, b, RING.top), uv(u1, 0.1), 1], [polar(RING.inner, b, RING.top), uv(u1, 1), 0.86]);
    quad([polar(edge, a, RING.top), uv(u0, 0.1), 1], [polar(RING.outer, a, lip), uv(u0, 0), 1],
      [polar(RING.outer, b, lip), uv(u1, 0), 1], [polar(edge, b, RING.top), uv(u1, 0.1), 1]);
    const flange = (u, down) => steelSheetUv(STEEL.flange, u, down);
    quad([polar(RING.outer, a, lip), flange(u0, 0), 0.7], [polar(RING.outer, a, 0), flange(u0, 1), 0.25],
      [polar(RING.outer, b, 0), flange(u1, 1), 0.25], [polar(RING.outer, b, lip), flange(u1, 0), 0.7]);
    quad([polar(RING.inner, a, 0), uv(u0, 1), 0.25], [polar(RING.inner, a, RING.top), uv(u0, 0), 0.7],
      [polar(RING.inner, b, RING.top), uv(u1, 0), 0.7], [polar(RING.inner, b, 0), uv(u1, 1), 0.25]);
  }

  for (let t = 0; t < FOUNDRY_ESCAPEMENT.teeth; t++) {
    const a = t * Math.PI * 2 / FOUNDRY_ESCAPEMENT.teeth;
    const sin = Math.sin(a), cos = Math.cos(a);
    const turned = ([across, out]) => [across * cos + out * sin, -across * sin + out * cos];
    const island = t % 3 ? STEEL.tooth : STEEL.toothOchre; // every third shoulder is the painted one: the CLACK
    prism(TOOTH_OUTLINE.map(turned), TOOTH.top, TOOTH.bevel, ([x, z]) => steelSheetUv(island,
      (x * cos - z * sin + 8) / 16, (TOOTH.tip - (x * sin + z * cos)) / (TOOTH.tip - TOOTH.root)), 0.3, island);
  }

  // Three bars through the hub: six spokes, each half wearing the island from the nut outward.
  for (let s = 0; s < 6; s++) {
    const a = s * Math.PI / 3 + Math.PI / 6;
    const at = (side, out, y) => {
      const p = polar(out, a, y);
      return [p[0] + Math.cos(a) * side, y, p[2] - Math.sin(a) * side];
    };
    const w = SPOKE.half, r0 = 5, r1 = RING.inner + 1, uv = (u, down) => steelSheetUv(STEEL.spoke, u, down);
    quad([at(-w, r0, SPOKE.top), uv(0, 0), 0.7], [at(-w, r1, SPOKE.top), uv(1, 0), 0.8],
      [at(w, r1, SPOKE.top), uv(1, 1), 0.8], [at(w, r0, SPOKE.top), uv(0, 1), 0.7]);
    for (const side of [-1, 1]) {
      const ends = side < 0 ? [r1, r0] : [r0, r1];
      quad([at(side * w, ends[0], 0), uv(0, 1), 0.2], [at(side * w, ends[0], SPOKE.top), uv(0, 0), 0.7],
        [at(side * w, ends[1], SPOKE.top), uv(1, 0), 0.7], [at(side * w, ends[1], 0), uv(1, 1), 0.2]);
    }
  }

  prism(Array.from({ length: 6 }, (_, i) => polar(NUT.radius, i * Math.PI / 3, 0)).map(p => [p[0], p[2]]), NUT.top, 1.1,
    ([x, z]) => steelSheetUv(STEEL.hub, 0.5 - x / 20, 0.5 - z / 20), 0.4, STEEL.tooth);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('foundryIsland', new THREE.Float32BufferAttribute(trim, 4));
  geometry.setIndex(index);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.name = 'sf-foundry-escapement';
  return geometry;
}
