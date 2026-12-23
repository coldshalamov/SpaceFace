// The Foundry's fire: one merged, indexed mesh whose rows (hearth lanes, furnace mouths, press beds, the Escapement's
// pit) keep their own baked falloff and take a live colour per row, so a phase change rewrites that row's vertices only.
import * as THREE from 'three';

// Heat across a hearth lane: soot at the lips, the seam white-hot just off centre.
const LANE_ACROSS = Object.freeze([0.16, 0.61, 1, 0.69, 0.14]);
const LANE_STEPS = 25;
// Two crossbeams run under the grate and the fire dies at both rims.
const LANE_BEAMS = Object.freeze([7, 17]);
// No two lanes of a coke bed burn alike.
export const HEARTH_LANE_GAINS = Object.freeze([0.58, 0.85, 0.64, 0.94, 0.73, 1, 0.82, 0.54, 0.91, 0.71, 0.60]);

function laneAlong(step) {
  if (step < 2 || step >= LANE_STEPS - 2) return 0.30;
  if (LANE_BEAMS.includes(step)) return 0.18;
  return LANE_BEAMS.some(beam => Math.abs(beam - step) === 1) ? 0.62 : 1;
}

/** Slow coals: a steady 0.72 to 1.12 along the lane, different in every lane. */
const coals = (lane, step) => 0.92 + 0.13 * Math.sin(step * 1.31 + lane * 2.4) + 0.07 * Math.sin(step * 2.9 + lane * 5.1);

/** A box row `[x, y, z, w, h, d]` without its underside, one flat gain. */
export function heatBox([x, y, z, w, h, d]) {
  const box = new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  const positions = [...box.attributes.position.array];
  const index = [...box.index.array].filter((_, i) => Math.floor(i / 6) !== 3); // face 3 looks down
  box.dispose();
  return { positions, index, gains: new Array(positions.length / 3).fill(1) };
}

/** One hearth lane lying along Z: a 5 x 25 grid whose vertices hold the falloff, the crossbeam shadows and the coals. */
export function heatLane(x, y, width, length, lane) {
  const positions = [], gains = [], index = [];
  const cols = LANE_ACROSS.length;
  for (let j = 0; j < LANE_STEPS; j++) {
    for (let i = 0; i < cols; i++) {
      positions.push(x + (i / (cols - 1) - 0.5) * width, y, (j / (LANE_STEPS - 1) - 0.5) * length);
      gains.push(LANE_ACROSS[i] * laneAlong(j) * coals(lane, j) * HEARTH_LANE_GAINS[lane]);
      if (i && j) {
        const c = j * cols + i;
        index.push(c - cols - 1, c - 1, c, c - cols - 1, c, c - cols);
      }
    }
  }
  return { positions, index, gains };
}

/** One recessed sector of the Escapement's pit: dark at the hub, hot through the middle, sooty under the ring, crusted unevenly. */
export function heatFan(angle, sweep, inner, outer, y, steps = 5) {
  const rings = [[0, 0.18], [0.27, 0.72], [0.52, 1], [0.78, 0.66], [1, 0.24]].map(([t, gain]) => [inner + (outer - inner) * t, gain]);
  const positions = [], gains = [], index = [];
  rings.forEach(([radius, gain], r) => {
    for (let i = 0; i <= steps; i++) {
      const a = angle + sweep * (i / steps - 0.5);
      positions.push(Math.sin(a) * radius, y, Math.cos(a) * radius);
      gains.push(gain * (0.68 + 0.32 * Math.sin(a * 7 + r * 2.4) * Math.cos(a * 4 - r * 3.1)));
      if (r && i) {
        const c = r * (steps + 1) + i;
        index.push(c - steps - 2, c - 1, c, c - steps - 2, c, c - steps - 1);
      }
    }
  });
  return { positions, index, gains };
}

/** Joins the rows. `setRow(row, color)` repaints one row through its baked gains and uploads only that span. */
export function createFoundryHeatGeometry(rows, name) {
  const positions = [], index = [], gains = [], spans = [];
  for (const row of rows) {
    const first = gains.length;
    for (const i of row.index) index.push(first + i);
    for (const p of row.positions) positions.push(p);
    for (const g of row.gains) gains.push(g);
    spans.push([first, row.gains.length]);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const colors = new THREE.Float32BufferAttribute(new Float32Array(positions.length), 3).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('color', colors);
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  geometry.name = name;
  return {
    geometry,
    setRow(row, color) {
      const [first, count] = spans[row];
      for (let i = first; i < first + count; i++) {
        colors.setXYZ(i, color.r * gains[i], color.g * gains[i], color.b * gains[i]);
      }
      colors.addUpdateRange(first * 3, count * 3);
      colors.needsUpdate = true;
    },
  };
}
