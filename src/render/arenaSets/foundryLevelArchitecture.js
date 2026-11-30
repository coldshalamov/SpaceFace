// FOUNDRY-HALL-1 — the Foundry level's static picture, as instance rows.
//
// The sim's solids (src/data/foundryHall.js) carry no per-entity meshes (`_noMesh`): a level of a
// few hundred wall pieces and machines drawn one mesh each would cost a draw call per piece and a
// pipeline admission per piece. Instead this module turns the SAME pure plan into instance rows
// for the set's existing shared instanced meshes (steel blocks, hot cores, lamp lenses), so the
// whole level is a handful of draws on programs the loading shell has already compiled. Rows are
// hall-local: [x, y, z, width, height, depth, hex, yaw]. No state, no allocation after build.

import {
  FOUNDRY_FLOOR_TOP_Y, FOUNDRY_FREIGHT_LANE_Z, FOUNDRY_FREIGHT_STRIP_HALF, FOUNDRY_HALL_HALF_X, FOUNDRY_HALL_HALF_Z,
  FOUNDRY_HALL_SIDES, FOUNDRY_OBSTACLE_KINDS, FOUNDRY_PARTITION_X, FOUNDRY_TUNNEL_DEPTH, FOUNDRY_WALL_HALF_DEPTH,
  FOUNDRY_WALL_TOP_Y, planFoundryHall,
} from '../../data/foundryHall.js';

const FLOOR = FOUNDRY_FLOOR_TOP_Y;
const HX = FOUNDRY_HALL_HALF_X;
const HZ = FOUNDRY_HALL_HALF_Z;
const D = FOUNDRY_WALL_HALF_DEPTH;

export const LEVEL_COLORS = Object.freeze({
  wall: 0x3a3f44,
  wallDark: 0x24282c,
  cap: 0x8a8f94,
  rib: 0x4b5156,
  hazard: 0xc98a2c,
  hazardDark: 0x161616,
  opening: 0x050505,
  leaf: 0x56606a,
  pressBase: 0x2c3136,
  pressTop: 0x6d757c,
  piston: 0xa7adb2,
  concrete: 0x5e5f5b,
  rust: 0x4c3426,
  smelterTop: 0x2b2522,
  bed: 0x262b2f,
  roller: 0x5b6166,
  ingot: 0x8e6a45,
  ingotDark: 0x6f4f33,
  pipe: 0x4f565c,
  buttress: 0x30353a,
  tank: 0x3b4146,
  rail: 0x9da3a8,
  sleeper: 0x2a2623,
  grate: 0x1a1d20,
});

/** One plan at the origin: every row below is hall-local, so the set only moves its root. */
export const FOUNDRY_LEVEL_PLAN = planFoundryHall({ at: { x: 0, z: 0 } });

function wallTop(piece) {
  const side = FOUNDRY_HALL_SIDES[piece.side];
  if (piece.hallPiece === 'tunnel' || piece.hallPiece === 'cap') return 24;
  return FOUNDRY_WALL_TOP_Y[side ? side.top : 'north'] ?? 44;
}

/** Box rows for one wall-line piece: body, cap lip, hazard kick band and ribs on its room faces. */
function wallRows(piece, rows) {
  const top = wallTop(piece);
  const alongX = Math.abs(piece.normal.z) > 0.5; // the piece runs along x
  const len = piece.halfWidth * 2;
  const thick = piece.halfDepth * 2;
  const h = top - FLOOR + 6;
  const cy = FLOOR - 6 + h / 2;
  const { x, z } = piece.local;
  const box = (dx, y, dz, along, height, across, hex) => {
    rows.push(alongX ? [x + dx, y, z + dz, along, height, across, hex] : [x + dz, y, z + dx, across, height, along, hex]);
  };
  const partition = piece.side === 'partition_w' || piece.side === 'partition_e';
  box(0, cy, 0, len, h, thick, partition ? LEVEL_COLORS.wallDark : LEVEL_COLORS.wall);
  box(0, top - 2.5, 0, len + 0.5, 5, thick + 4, LEVEL_COLORS.cap);
  // Room faces: an outer wall has one (its normal), a partition has both.
  const n = alongX ? piece.normal.z : piece.normal.x;
  const faces = partition ? [1, -1] : [Math.sign(n) || 1];
  for (const f of faces) {
    const face = f * (piece.halfDepth + 1.5);
    box(0, FLOOR + 4, face, len, 8, 3, LEVEL_COLORS.hazard);
    box(0, FLOOR + 9.5, face, len, 3, 3.2, LEVEL_COLORS.hazardDark);
    if (top > 20) {
      const ribs = Math.max(1, Math.floor(len / 64));
      for (let i = 0; i < ribs; i++) {
        const along = -piece.halfWidth + (i + 0.5) * (len / ribs);
        box(along, (FLOOR + top - 6) / 2, face + f * 2, 6, top - 6 - FLOOR, 4, LEVEL_COLORS.rib);
      }
    }
  }
}

function obstacleRows(o, rows, hot, lamps) {
  const { x, z } = o.local;
  const hx = o.halfX;
  const hz = o.halfZ;
  const top = o.top;
  const h = top - FLOOR;
  switch (o.obstacle) {
    case 'press': {
      rows.push([x, FLOOR + (h - 10) / 2, z, hx * 2, h - 10, hz * 2, LEVEL_COLORS.pressBase]);
      rows.push([x, top - 5, z, hx * 2 - 10, 10, hz * 2 - 10, LEVEL_COLORS.pressTop]);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        rows.push([x + sx * (hx - 9), top + 6, z + sz * (hz - 9), 7, 22, 7, LEVEL_COLORS.piston]);
      }
      rows.push([x, top - 13, z, hx * 2 + 1, 3, hz * 2 + 1, LEVEL_COLORS.hazard]);
      lamps.push([x + hx - 6, top + 1, z + hz - 4, 6, 1.2, 3]);
      break;
    }
    case 'pillar': {
      rows.push([x, FLOOR + (h - 0.35) / 2, z, hx * 2, h - 0.35, hz * 2, LEVEL_COLORS.concrete]);
      rows.push([x, FLOOR + 5, z, hx * 2 + 10, 10, hz * 2 + 10, LEVEL_COLORS.hazard]);
      rows.push([x, FLOOR + 11, z, hx * 2 + 11, 2, hz * 2 + 11, LEVEL_COLORS.hazardDark]);
      rows.push([x, top - 3, z, hx * 2 + 8, 6, hz * 2 + 8, LEVEL_COLORS.wallDark]);
      break;
    }
    case 'smelter': {
      rows.push([x, FLOOR + (h - 6) / 2, z, hx * 2, h - 6, hz * 2, LEVEL_COLORS.rust]);
      rows.push([x, top - 3, z, hx * 2 - 6, 6, hz * 2 - 6, LEVEL_COLORS.smelterTop]);
      rows.push([x + hx * 0.45, top + 12, z - hz * 0.4, 16, 30, 16, LEVEL_COLORS.wallDark]);
      // The camera-facing (south) mouth glows: this is the light the room is lit by.
      hot.push([x, FLOOR + 14, z + hz + 0.6, hx * 1.1, 10, 1.4]);
      hot.push([x, top + 0.4, z, hx * 0.8, 0.8, hz * 0.8]);
      break;
    }
    case 'bed': {
      rows.push([x, FLOOR + h / 2, z, hx * 2, h, hz * 2, LEVEL_COLORS.bed]);
      const alongX = hx >= hz;
      const len = Math.max(hx, hz) * 2;
      const n = Math.floor(len / 14);
      for (let i = 0; i < n; i++) {
        const t = -len / 2 + (i + 0.5) * (len / n);
        rows.push(alongX
          ? [x + t, top + 1.2, z, 5, 2.4, hz * 2 - 6, LEVEL_COLORS.roller]
          : [x, top + 1.2, z + t, hx * 2 - 6, 2.4, 5, LEVEL_COLORS.roller]);
      }
      break;
    }
    case 'ingots':
    default: {
      for (let layer = 0; layer < 3; layer++) {
        const y = FLOOR + 5 + layer * 9;
        const crossX = layer % 2 === 0;
        for (let i = -1; i <= 1; i++) {
          const color = (i + layer) % 2 === 0 ? LEVEL_COLORS.ingot : LEVEL_COLORS.ingotDark;
          rows.push(crossX
            ? [x, y, z + i * (hz * 2 / 3), hx * 2, 8, hz * 2 / 3 - 2, color]
            : [x + i * (hx * 2 / 3), y, z, hx * 2 / 3 - 2, 8, hz * 2, color]);
        }
      }
      break;
    }
  }
}

/** Door rows: posts and a striped lintel (static); the dark opening; leaf and lamp seats (dynamic). */
function doorRows(door, rows, openings) {
  const side = FOUNDRY_HALL_SIDES[door.side];
  const top = FOUNDRY_WALL_TOP_Y[side.top] ?? 44;
  const alongX = Math.abs(door.along.x) > 0.5;
  const { x, z } = door.local;
  const nx = door.normal.x;
  const nz = door.normal.z;
  const box = (along, y, out, a, height, n, hex) => {
    const px = x + door.along.x * along + nx * out;
    const pz = z + door.along.z * along + nz * out;
    rows.push(alongX ? [px, y, pz, a, height, n, hex] : [px, y, pz, n, height, a, hex]);
  };
  const w = door.halfWidth;
  const h = top - FLOOR;
  for (const s of [-1, 1]) box(s * (w + 5), FLOOR + h / 2, 4, 10, h, 8, LEVEL_COLORS.wallDark);
  box(0, top - 4, 4, w * 2 + 20, 8, 9, LEVEL_COLORS.hazard);
  for (let i = -3; i <= 3; i++) box(i * (w * 2 + 20) / 7, top - 4, 8.8, 6, 8.2, 0.6, LEVEL_COLORS.hazardDark);
  openings.push(alongX
    ? [x + nx * 1.2, FLOOR + (h - 8) / 2, z + nz * 1.2, w * 2, h - 8, 1.6, LEVEL_COLORS.opening]
    : [x + nx * 1.2, FLOOR + (h - 8) / 2, z + nz * 1.2, 1.6, h - 8, w * 2, LEVEL_COLORS.opening]);
}

/** Structure past the walls: buttresses, pipe runs, catwalk, gantry rails, tanks; fades to dark. */
function outsideRows(rows, lamps) {
  const north = -(HZ + 2 * D);
  const south = HZ + 2 * D;
  const west = -(HX + 2 * D);
  const east = HX + 2 * D;
  // North: the far wall the camera looks at — tall structure behind it.
  for (let x = -HX; x <= HX; x += 260) {
    rows.push([x, FLOOR + 75, north - 30, 40, 150, 60, LEVEL_COLORS.buttress]);
    rows.push([x, FLOOR + 152, north - 30, 52, 6, 70, LEVEL_COLORS.wallDark]);
  }
  rows.push([0, FLOOR + 58, north - 72, 2 * HX + 200, 9, 9, LEVEL_COLORS.pipe]);
  rows.push([0, FLOOR + 80, north - 84, 2 * HX + 200, 12, 12, LEVEL_COLORS.pipe]);
  rows.push([0, FOUNDRY_WALL_TOP_Y.north + 14, north + D, 2 * HX + 2 * D, 3, 26, LEVEL_COLORS.grate]);
  for (let x = -HX; x <= HX; x += 90) rows.push([x, FOUNDRY_WALL_TOP_Y.north + 20, north + D + 12, 2, 12, 2, LEVEL_COLORS.rail]);
  rows.push([0, FOUNDRY_WALL_TOP_Y.north + 26, north + D + 12, 2 * HX + 2 * D, 2, 2, LEVEL_COLORS.rail]);
  rows.push([0, FLOOR + 170, north - 150, 2 * HX + 600, 14, 22, LEVEL_COLORS.wallDark]);
  rows.push([0, FLOOR + 170, north - 230, 2 * HX + 600, 14, 22, LEVEL_COLORS.wallDark]);
  for (const x of [-1500, 400, 1900]) {
    rows.push([x, FLOOR + 160, north - 190, 70, 18, 110, LEVEL_COLORS.hazard]);
    lamps.push([x, FLOOR + 150, north - 190, 30, 2, 8]);
  }
  // Sides: buttresses and a pipe run along each long wall.
  for (const sx of [west, east]) {
    const dir = Math.sign(sx);
    for (let z = -HZ; z <= HZ; z += 260) {
      if (Math.abs(z - FOUNDRY_FREIGHT_LANE_Z) < 160) continue;
      rows.push([sx + dir * 30, FLOOR + 60, z, 60, 120, 40, LEVEL_COLORS.buttress]);
    }
    rows.push([sx + dir * 70, FLOOR + 46, 0, 9, 9, 2 * HZ + 200, LEVEL_COLORS.pipe]);
    rows.push([sx + dir * 90, FLOOR + 62, 0, 12, 12, 2 * HZ + 200, LEVEL_COLORS.pipe]);
  }
  // South (camera side): only a low gutter near the bulwark; tall tanks well beyond it.
  rows.push([0, FLOOR + 1, south + 40, 2 * HX + 400, 2, 50, LEVEL_COLORS.grate]);
  for (let x = -HX + 200; x <= HX - 200; x += 600) {
    rows.push([x, FLOOR + 50, south + 260, 120, 100, 120, LEVEL_COLORS.tank]);
    rows.push([x, FLOOR + 102, south + 260, 100, 4, 100, LEVEL_COLORS.cap]);
  }
}

/** The freight line: rails and sleepers from tunnel to tunnel, with its strip striped. */
function freightRows(rows) {
  const half = HX + 2 * D + FOUNDRY_TUNNEL_DEPTH;
  const z = FOUNDRY_FREIGHT_LANE_Z;
  for (const s of [-1, 1]) rows.push([0, FLOOR + 1.5, z + s * 13, 2 * half, 3, 4, LEVEL_COLORS.rail]);
  for (let x = -half; x <= half; x += 34) rows.push([x, FLOOR + 0.5, z, 8, 1, 40, LEVEL_COLORS.sleeper]);
  for (let x = -HX + 30; x <= HX - 30; x += 60) {
    for (const s of [-1, 1]) rows.push([x, FLOOR + 0.3, z + s * (FOUNDRY_FREIGHT_STRIP_HALF + 6), 30, 0.6, 5, LEVEL_COLORS.hazard]);
  }
}

/** The furnace hearth at the hall's centre: a pit rim and a glowing grate flush with the floor. */
function hearthRows(rows, hot) {
  const r = 70;
  rows.push([0, FLOOR + 2, -r, 2 * r + 16, 4, 16, LEVEL_COLORS.wallDark]);
  rows.push([0, FLOOR + 2, r, 2 * r + 16, 4, 16, LEVEL_COLORS.wallDark]);
  rows.push([-r, FLOOR + 2, 0, 16, 4, 2 * r, LEVEL_COLORS.wallDark]);
  rows.push([r, FLOOR + 2, 0, 16, 4, 2 * r, LEVEL_COLORS.wallDark]);
  for (let i = -5; i <= 5; i++) {
    hot.push([i * 12, FLOOR + 0.6, 0, 5, 1, 2 * r - 12]);
    rows.push([i * 12 + 6, FLOOR + 1.2, 0, 3, 1.4, 2 * r - 12, LEVEL_COLORS.grate]);
  }
}

/**
 * Build every static row of the level once. `doors` returns the dynamic seats the set animates
 * (leaf rows and lamp rows per door, hall-local).
 */
export function buildFoundryLevelRows(plan = FOUNDRY_LEVEL_PLAN) {
  const blocks = [];
  const hot = [];
  const lamps = [];
  const openings = [];
  for (const piece of plan.solids) {
    if (piece.hallPiece === 'obstacle') obstacleRows(piece, blocks, hot, lamps);
    else wallRows(piece, blocks);
  }
  for (const door of plan.doors) doorRows(door, blocks, openings);
  outsideRows(blocks, lamps);
  freightRows(blocks);
  hearthRows(blocks, hot);
  // Wall lamps over the main floor and wings: lit fixtures every 300 along the north wall top.
  for (let x = -HX + 150; x < HX; x += 300) lamps.push([x, FOUNDRY_WALL_TOP_Y.north + 1, -(HZ + D), 18, 2, 5]);
  for (const sx of [-1, 1]) for (let z = -HZ + 250; z < HZ; z += 500) {
    lamps.push([sx * (HX + D), FOUNDRY_WALL_TOP_Y.east + 1, z, 5, 2, 18]);
    lamps.push([sx * FOUNDRY_PARTITION_X, FOUNDRY_WALL_TOP_Y.partition + 1, z, 5, 2, 18]);
  }
  return { blocks, hot, lamps, openings };
}

/** Light spots per area of the level (hall-local); the floor bakes a pool under each. */
export const FOUNDRY_LEVEL_LIGHT_SPOTS = Object.freeze([
  Object.freeze({ x: 0, z: 0, kind: 'furnace' }),
  Object.freeze({ x: -620, z: -1150, kind: 'sodium' }),
  Object.freeze({ x: 620, z: -1150, kind: 'sodium' }),
  Object.freeze({ x: -620, z: 1000, kind: 'sodium' }),
  Object.freeze({ x: 620, z: 1000, kind: 'sodium' }),
  Object.freeze({ x: -1870, z: -1250, kind: 'sodium' }),
  Object.freeze({ x: -1870, z: 0, kind: 'sodium' }),
  Object.freeze({ x: -1870, z: 1150, kind: 'sodium' }),
  Object.freeze({ x: 1870, z: -1250, kind: 'sodium' }),
  Object.freeze({ x: 1870, z: 0, kind: 'sodium' }),
  Object.freeze({ x: 1870, z: 1150, kind: 'sodium' }),
]);

/** Floor tint for a plate at hall-local (x, z): baked sodium pools inside, fading to dark outside. */
export function foundryFloorLight(x, z, out) {
  const outside = Math.max(0, Math.abs(x) - HX, Math.abs(z) - HZ);
  let k = outside > 0 ? Math.max(0.1, 0.62 - outside / 900) : 0.78;
  let warm = 0;
  if (outside <= 0) {
    for (const spot of FOUNDRY_LEVEL_LIGHT_SPOTS) {
      const d = Math.hypot(x - spot.x, z - spot.z);
      const R = spot.kind === 'furnace' ? 520 : 460;
      if (d < R) warm += (1 - d / R) ** 2 * (spot.kind === 'furnace' ? 0.9 : 0.7);
    }
  }
  out.r = k * (1 + warm * 1.15);
  out.g = k * (1 + warm * 0.78);
  out.b = k * (1 + warm * 0.42);
  return out;
}
