// The lift locks like a pair of opposing vices. The face, its two winding
// drums and the brake shoes are one casting on the machines' steel sheet.
import * as THREE from 'three';
import { FOUNDRY_FLOOR_TOP_Y, FOUNDRY_GATEHOUSE, FOUNDRY_GATE_FACE_X } from '../../data/foundryHall.js';
import { STEEL, steelSheetUv } from './foundrySteelSheet.js';

const { doorHalfWidth: clear, z: centre, top, dir } = FOUNDRY_GATEHOUSE;
const foot = FOUNDRY_FLOOR_TOP_Y + 0.2;
const axis = clear + 8;
const high = top - 9;
const SLOTS = 6;
const slotX = i => 9.8 + i * 8.25;
const facePoint = (out, across, y) => [FOUNDRY_GATE_FACE_X - dir * out, y, centre + across];
const disc = (z, y, r, n) => Array.from({ length: n }, (_, i) => {
  const a = i * (2 * Math.PI / n);
  return [z + Math.cos(a) * r, y + Math.sin(a) * r];
});

export function buildGateCasting() {
  const position = [], trim = [], index = [];
  // Each outline runs across the door and up, with the nose towards the
  // court. Caps keep their own grain and a soot line runs into the return.
  function relief(shape, rear, nose, island, gain = 1, side = 1, base = island) {
    let lo = Infinity, hi = -Infinity, low = Infinity, high = -Infinity, area = 0;
    for (let i = 0; i < shape.length; i++) {
      const [u, v] = shape[i], b = shape[(i + 1) % shape.length];
      lo = Math.min(lo, u); hi = Math.max(hi, u);
      low = Math.min(low, v); high = Math.max(high, v);
      area += u * b[1] - v * b[0];
    }
    if (area * side * -dir > 0) shape = shape.slice().reverse();
    const start = position.length / 3;
    const points = shape.length;
    for (const [u, v] of shape) {
      position.push(...facePoint(nose, side * u, v));
      trim.push(...steelSheetUv(island, (hi - u) / (hi - lo), (high - v) / (high - low)), gain, 0);
    }
    for (let i = 2; i < points; i++) index.push(start, start + i - 1, start + i);
    if (rear === nose) return;
    const back = position.length / 3;
    for (const [u, v] of shape) {
      position.push(...facePoint(rear, side * u, v));
      trim.push(...steelSheetUv(base, (hi - u) / (hi - lo), (high - v) / (high - low)), gain * 0.37, 0);
    }
    for (let i = 2; i < points; i++) index.push(back, back + i, back + i - 1);
    for (let i = 0; i < points; i++) {
      const a = shape[i], b = shape[(i + 1) % points], j = position.length / 3;
      for (const [p, d, u, v] of [[a, nose, 0, 0], [a, rear, 0, 1], [b, rear, 1, 1], [b, nose, 1, 0]]) {
        position.push(...facePoint(d, side * p[0], p[1]));
        const light = 0.44 + 0.75 * (1 - v) + (b[0] - a[0] > 1 ? 0.35 : 0);
        trim.push(...steelSheetUv(STEEL.flange, u, v), gain * light, 0);
      }
      index.push(j, j + 1, j + 2, j, j + 2, j + 3);
    }
  }
  for (const s of [-1, 1]) {
    const plate = (shape, back, front, face, ao = 1) => relief(shape, back, front, face, ao, s);
    // Recess the slide behind the ram. The moving crash strip clears the
    // sleeve at 6.1 WU. Keep the full 144 WU clear at flight height.
    plate([[clear, foot], [89, foot], [89, top], [clear, top]], 6.3, 8.6, STEEL.column, 1.2);
    plate([[72.1, foot], [89, foot], [89, foot + 17], [85, foot + 25], [74, foot + 21], [72.1, foot + 15]],
      8.5, 12.5, STEEL.foot);
    plate([[76, foot + 18], [85, foot + 19], [85, 39], [76, 38]], 8.4, 10.3, STEEL.column, 1.4);
    plate([[85, foot + 12], [88.6, foot + 16], [88.6, 41], [85, 37]], 9, 11.4, STEEL.rail);
    plate([[72.1, foot + 8], [76, foot + 12], [77, 38], [72.1, 41]], 8.6, 11.8, STEEL.toothOchre, 1.45);
    for (let i = 0; i < 3; i++) {
      const v = foot + 4 + 3.7 * i;
      plate([[74, v], [86.7, v + 2.5], [86.7, v + 4.6], [74, v + 2.1]], 12.4, 13.6, STEEL.spoke, 1.15);
    }
    // Sloping shoulders and three step-cut teeth. A diagonal chipped yellow
    // edge is still visible when the roof is cut away to show the Wasps.
    plate([[0.2, top - 7.6], [55, top - 7.6], [72, top + 0.2], [7, top + 0.2]], 7.9, 9.6, STEEL.rail);
    plate([[42, top + 1], [84, top + 5], [90, top + 1], [89, top - 11], [75, top - 16], [57, top - 10]],
      6.45, 10.2, STEEL.flange, 1.33);
    // Mirroring swaps the first and last fan anchors. Both must see past
    // the notch at [69, 25] or the last triangle folds over the cheek.
    plate([[80, 20], [73, 15], [69, 25], [51, top - 3], [70, top - 6]], 7.4, 11.8, STEEL.cheek, 1.4);
    plate([[78, 22], [86, 7], [89.6, 14], [89.6, top + 1], [81, top + 2]], 8.8, 12.6, STEEL.cheekSide, 1.42);
    for (let i = 0; i < 3; i++) {
      const u = 43 + i * 6.8;
      plate([[u, top - 1], [u + 4.7, top - .55], [u + 10, top - 6.8], [u + 5, top - 6.8]],
        10.27, 10.85, STEEL.toothOchre, 1.45);
    }
    // The reductions are physical steps. The rivets and retaining rings
    // live in the hub island so these read at nose range without tiny studs.
    plate(disc(axis, high, 10.1, 12), 9.8, 13.35, STEEL.hub, 0.84);
    plate(disc(axis, high, 7.25, 16), 13.34, 14.5, STEEL.hub, 1.9);
    plate(disc(axis, high, 2.7, 6), 14.49, 15.8, STEEL.rolled, 1.22);
    for (let i = 0; i < 7; i++) {
      const a = (i + .5) * Math.PI / 7 + Math.PI * .5;
      const point = (r, d) => [axis + r * Math.cos(a + d), high + r * Math.sin(a + d)];
      plate([point(8.1, -.14), point(10.8, -.11), point(10.8, .11), point(8.1, .14)], 13.3, 14.1,
        i % 2 ? STEEL.tooth : STEEL.toothOchre, 1.54);
    }
  }
  relief([[-9, top], [-4, top + 2], [4, top + 2], [9, top], [3, top - 9], [-3, top - 9]],
    7.8, 10.6, STEEL.tooth);
  relief([[-5, top], [5, top], [0, top - 6.5]], 10.6, 11, STEEL.toothOchre, 1.85);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('foundryIsland', new THREE.Float32BufferAttribute(trim, 4));
  g.setIndex(index);
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  g.name = 'sf-foundry-gate-casting';
  return g;
}

// The sign is a mechanical position indicator. One chevron for every
// half-stroke of a ratchet, on the hall's existing unlit hearth draw.
export function addGateLenses(rows) {
  const first = rows.length;
  for (let i = 0; i <= SLOTS; i++) {
    const positions = [], index = [], gains = [];
    for (const s of [-1, 1]) {
      const pane = (points, power = 1) => {
        const j = gains.length;
        for (const [u, y, d] of points) {
          positions.push(...facePoint(d, s * u, y));
          gains.push(power);
        }
        if (s * -dir === 1) index.push(j, j+1, j+2, j, j+2, j+3);
        else index.push(j, j+2, j+1, j, j+3, j+2);
      };
      if (i === SLOTS) {
        // Guarded strip lights on the inner edges of the slides.
        for (let k = 0; k < 4; k++) {
          const y = 0.8 + 6.1 * k;
          pane([[77.6, y, 10.44], [77.6, y+4.2, 10.44], [79.1, y+4.45, 10.44], [79.1, y+.25, 10.44]], k === 0 ? .5 : 1);
        }
      } else {
        const u = slotX(i), h = top - 4.1;
        const d = i > 3 ? 10.91 : 9.73;
        pane([[u, h+2, d], [u+3.3, h+2, d], [u+6, h, d], [u+2.7, h, d]]);
        pane([[u+2.7, h, d], [u+6, h, d], [u+3.3, h-2, d], [u, h-2, d]], .78);
        pane([[u+1, top+.89, 3], [u+4.3, top+.89, 3], [u+6, top+.89, 7.9], [u+2.7, top+.89, 7.9]], .65);
      }
    }
    rows.push({ positions, index, gains });
  }
  return first;
}

export function gateLensDrive(heat, first) {
  const tint = new THREE.Color();
  let last = -1;
  return door => {
    const opening = door?.target === 1;
    const count = Math.floor(SLOTS * (door?.aperture ?? 0) + .00001);
    const key = count + (opening ? 8 : 0);
    if (last === key) return;
    last = key;
    for (let i = 0; i < SLOTS; i++) {
      if (i < count) tint.setRGB(2.25, 1.09, .28);
      else if (opening) tint.setRGB(2.45, .09, .013);
      else tint.setRGB(.32, .037, .006);
      heat.setRow(first + i, tint);
    }
    heat.setRow(first + SLOTS, tint.setRGB(1.35, 1.98, 2.23).multiplyScalar(opening || count ? 1 : .38));
  };
}
