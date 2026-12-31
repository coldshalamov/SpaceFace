// The Foundry's fire: one merged, indexed mesh whose rows (hearth lanes, furnace mouths, press beds, the Escapement's
// pit) keep their own baked falloff and take a live colour per row, so a phase change rewrites that row's vertices only.
import * as THREE from 'three';
import { FOUNDRY_HALL_HALF_X, FOUNDRY_HALL_HALF_Z } from '../../data/foundryHall.js';

// A narrow molten seam between two banks of dark clinker. Keep the hot
// core at full value for the furnace swell. Cooler shoulders separate
// the pilot's yellow wings from the orange bed at flight distance.
const LANE_ACROSS = Object.freeze([0.11, 0.52, 1, 0.61, 0.10]);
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
    // Only the ridge wanders. Both edges still meet the steel exactly.
    const ridge = width * 0.12 * Math.sin(j * 0.72 + lane * 2.1);
    for (let i = 0; i < cols; i++) {
      positions.push(x + (i / (cols - 1) - 0.5) * width + (i === 2 ? ridge : 0),
        y, (j / (LANE_STEPS - 1) - 0.5) * length);
      gains.push(LANE_ACROSS[i] * laneAlong(j) * coals(lane, j) * HEARTH_LANE_GAINS[lane]);
      if (i && j) {
        const c = j * cols + i;
        index.push(c - cols - 1, c - 1, c, c - cols - 1, c, c - cols);
      }
    }
  }
  return { positions, index, gains, melt: true };
}

/** One recessed sector of the Escapement's pit: dark at the hub, hot through the middle, sooty under the ring, a bed of separate coals. */
export function heatFan(angle, sweep, inner, outer, y, steps = 12, bands = 10) {
  const rings = Array.from({ length: bands + 1 }, (_, r) => [inner + (outer - inner) * r / bands, 0.2 + 0.8 * Math.sin(Math.PI * r / bands)]);
  const positions = [], gains = [], index = [];
  rings.forEach(([radius, gain], r) => {
    for (let i = 0; i <= steps; i++) {
      const a = angle + sweep * (i / steps - 0.5);
      positions.push(Math.sin(a) * radius, y, Math.cos(a) * radius);
      const coal = Math.abs(Math.sin(a * 12.9898 + r * 78.233) * 43758.5453) % 1;
      gains.push(gain * (0.3 + 0.8 * coal * coal));
      if (r && i) {
        const c = r * (steps + 1) + i;
        index.push(c - steps - 2, c - 1, c, c - steps - 2, c, c - steps - 1);
      }
    }
  });
  return { positions, index, gains };
}

/** A crusted melt seen from above: sooty at the rim, veined through the middle, never one flat card. */
export function heatCrust(x, y, z, width, depth, seed, steps = 6) {
  const positions = [], gains = [], index = [];
  for (let j = 0; j <= steps; j++) {
    for (let i = 0; i <= steps; i++) {
      const u = i / steps, v = j / steps;
      const rim = Math.min(1, 6 * Math.min(u, 1 - u, v, 1 - v));
      const vein = Math.abs(Math.sin(u * 7.3 + 2.1 * Math.sin(v * 5.7 + seed) + seed * 1.7));
      positions.push(x + (u - 0.5) * width, y, z + (v - 0.5) * depth);
      gains.push((0.1 + 0.9 * rim) * (0.2 + 0.8 * (1 - vein) ** 1.6));
      if (i && j) {
        const c = j * (steps + 1) + i;
        index.push(c - steps - 2, c - 1, c, c - steps - 2, c, c - steps - 1);
      }
    }
  }
  return { positions, index, gains, melt: true };
}

/** Four shutter bays behind the lift. Each blade has slipped by a different
 * amount. Backlight falls into soot at the jambs and catches the torn lips. */
export function heatTears(x, y, z, width, height, face) {
  const positions = [], gains = [], index = [];
  const bays = [[0.67, 1, 0.12], [1, 0.51, 0.24], [0.88, 0.87, 0.66], [0.49, 0.12, 0.06]];
  const columns = 12;
  for (let b = 0; b < bays.length; b++) {
    for (let band = 0; band < 3; band++) {
      const open = bays[b][band];
      const seed = b * 3 + band;
      for (let i = 0; i <= columns; i++) {
        const u = i / columns;
        const across = z + width * ((b + u) / bays.length - 0.5);
        const rim = Math.min(1, 4 * Math.min(u, 1 - u));
        const slip = (u - 0.5) * Math.sin(seed * 3.5 + 1.0);
        const torn = 0.65 * Math.sin(i * 2.1 + seed) + 0.35 * Math.sin(i * 4.4 - seed);
        const lip = band * 0.33 + 0.085 + 0.043 * slip;
        const gap = 0.023 + open * (0.17 + 0.081 * slip + 0.046 * torn);
        const fire = (0.14 + 0.86 * rim) * (0.29 + 0.71 * open) * (1.05 + 0.43 * torn);
        for (const [v, gain] of [[0, 0.08], [0.19, 1.9], [0.73, 0.77], [1, 0.045]]) {
          const c = gains.length;
          positions.push(x, y + height * (lip + gap * v), across);
          gains.push(gain * fire);
          if (!i || !v) continue;
          if (face > 0) index.push(c - 5, c - 4, c, c - 5, c, c - 1);
          else index.push(c - 5, c, c - 4, c - 5, c - 1, c);
        }
      }
    }
  }
  return { positions, index, gains, furnace: true };
}

// Pack *indices* by proximity, leaving the live colour streams in machine
// order. Each of the 6 x 5 sectors owns complete beds, even across a cell
// edge. Its visibility box encloses the actual coals, not the grid square.
function groupHeatRows(rows, spans, index) {
  const cells = new Map();
  const bounds = new THREE.Box3();
  const center = new THREE.Vector3();
  for (let i = 0; i < rows.length; ++i) {
    bounds.setFromArray(rows[i].positions).getCenter(center);
    const x = THREE.MathUtils.clamp(Math.floor((1 + center.x / FOUNDRY_HALL_HALF_X) * 3), 0, 5);
    const z = THREE.MathUtils.clamp(Math.floor((1 + center.z / FOUNDRY_HALL_HALF_Z) * 2.5), 0, 4);
    const key = x + 6 * z;
    if (!cells.has(key)) cells.set(key, { bounds: new THREE.Box3(), rows: [] });
    const cell = cells.get(key);
    cell.bounds.union(bounds);
    cell.rows.push(i);
  }
  const ranges = [];
  for (const cell of cells.values()) {
    const start = index.length;
    for (const i of cell.rows) {
      const first = spans[i][0];
      for (const j of rows[i].index) index.push(first + j);
    }
    ranges.push({ bounds: cell.bounds.expandByScalar(.1), count: index.length - start });
  }
  return ranges;
}

/** Joins the rows. `setRow(row, color)` repaints one row through its baked gains and uploads only that span. */
export function createFoundryHeatGeometry(rows, name, splitHall = false) {
  const positions = [], index = [], gains = [], spans = [], uv = [];
  for (const row of rows) {
    const first = gains.length;
    if (!splitHall) for (const i of row.index) index.push(first + i);
    for (const p of row.positions) positions.push(p);
    // Project the repeating crust through all eleven lanes in one hall
    // coordinate system. Reserve the unit UV tile for ordinary lamp faces.
    for (let i = 0; i < row.gains.length; i++) {
      gains.push(row.gains[i]);
      if (row.melt) uv.push(32 + row.positions[3*i] / 96, row.positions[3*i+2] / 96);
      else if (row.furnace) uv.push(32 + row.positions[3*i+1] / 48, row.positions[3*i+2] / 70);
      else uv.push(0, 0);
    }
    spans.push([first, row.gains.length]);
  }
  const ranges = splitHall ? groupHeatRows(rows, spans, index) : null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const colors = new THREE.Float32BufferAttribute(new Float32Array(positions.length), 3).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('color', colors);
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  geometry.name = name;
  return {
    geometry, ranges,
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
