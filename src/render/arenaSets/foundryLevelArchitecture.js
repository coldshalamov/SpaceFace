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
  FOUNDRY_BAYS, FOUNDRY_GATEHOUSE, FOUNDRY_GATE_BACK_X, FOUNDRY_GATE_FACE_X, FOUNDRY_HALL_SIDES, FOUNDRY_OBSTACLE_KINDS, FOUNDRY_PARTITION_GAPS, FOUNDRY_PARTITION_X,
  FOUNDRY_RACK_PITCH, FOUNDRY_TUNNEL_DEPTH, FOUNDRY_WALL_HALF_DEPTH, FOUNDRY_WALL_TOP_Y, planFoundryHall,
} from '../../data/foundryHall.js';

const FLOOR = FOUNDRY_FLOOR_TOP_Y;
const HX = FOUNDRY_HALL_HALF_X;
const HZ = FOUNDRY_HALL_HALF_Z;
const D = FOUNDRY_WALL_HALF_DEPTH;

// Structural steel sits dark (the floor plates' worn-steel map reads about albedo 0.02, and a wall
// several times brighter than the floor reads as white plastic under the hall's exposure); hazard
// paint and ingots keep their colour and are the bright accents.
export const LEVEL_COLORS = Object.freeze({
  wall: 0x25282b,
  wallDark: 0x1b1d20,
  cap: 0x34373a,
  rib: 0x2a2d30,
  hazard: 0xc98a2c,
  hazardDark: 0x161616,
  opening: 0x050505,
  leaf: 0x343a40,
  // Machines sit a step above the perimeter's dark steel (about twice its albedo, the dark-mid
  // band) with worn bright edges, so they read as machinery in the sodium light, not as holes.
  pressBase: 0x2f3337,
  pressTop: 0x525961,
  piston: 0x6f767d,
  concrete: 0x52534f,
  rust: 0x523a2b,
  smelterTop: 0x3e3632,
  stack: 0x33363a,
  pillarCap: 0x3c4044,
  hearthRim: 0x3c4044,
  bed: 0x373e43,
  roller: 0x565d62,
  edge: 0x6a7075,
  ingot: 0x8e6a45,
  ingotDark: 0x6f4f33,
  pipe: 0x2f3438,
  buttress: 0x222528,
  tank: 0x272b2f,
  rail: 0x6d7378,
  sleeper: 0x2a2623,
  grate: 0x1a1d20,
  paint: 0x5c4620,
  paintPale: 0x3f3c35,
});

/** Authored prop heights in the level (WU): racks and gantries are squat enough to fly beside. */
export const FOUNDRY_PROP_HEIGHT = Object.freeze({ rack: 50, gantry: 40, truss: 20 });
/** One authored conveyor truss section per this many WU of a conveyor run. */
const TRUSS_SECTIONS = 3;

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
  const h = top - FLOOR + 6 - 0.35; // the cap stands proud of the body top (no shared plane)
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

// A machine's worn top edge: a thin bright-steel lip round the outer rim of a top face at `y`,
// standing proud of it (its own top plane), so the box's silhouette catches the light.
const EDGE_RIM_W = 2.5;
const EDGE_RIM_H = 1.2;
function edgeRim(rows, x, y, z, hx, hz) {
  const cy = y + EDGE_RIM_H / 2;
  for (const s of [-1, 1]) {
    rows.push([x, cy, z + s * (hz - EDGE_RIM_W / 2), hx * 2, EDGE_RIM_H, EDGE_RIM_W, LEVEL_COLORS.edge]);
    rows.push([x + s * (hx - EDGE_RIM_W / 2), cy, z, EDGE_RIM_W, EDGE_RIM_H, hz * 2 - EDGE_RIM_W * 2, LEVEL_COLORS.edge]);
  }
}

function obstacleRows(o, rows, hot, lamps, props) {
  const { x, z } = o.local;
  const hx = o.halfX;
  const hz = o.halfZ;
  const top = o.top;
  const h = top - FLOOR;
  switch (o.obstacle) {
    case 'press': {
      rows.push([x, FLOOR + (h - 10) / 2, z, hx * 2, h - 10, hz * 2, LEVEL_COLORS.pressBase]);
      rows.push([x, top - 5, z, hx * 2 - 10, 10, hz * 2 - 10, LEVEL_COLORS.pressTop]);
      edgeRim(rows, x, top - 10, z, hx, hz);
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
      rows.push([x, top - 3, z, hx * 2 + 8, 6, hz * 2 + 8, LEVEL_COLORS.pillarCap]);
      break;
    }
    case 'smelter': {
      rows.push([x, FLOOR + (h - 6) / 2, z, hx * 2, h - 6, hz * 2, LEVEL_COLORS.rust]);
      rows.push([x, top - 3, z, hx * 2 - 6, 6, hz * 2 - 6, LEVEL_COLORS.smelterTop]);
      edgeRim(rows, x, top - 6, z, hx, hz);
      rows.push([x + hx * 0.45, top + 12, z - hz * 0.4, 16, 30, 16, LEVEL_COLORS.stack]);
      // The camera-facing (south) mouth glows: this is the light the room is lit by.
      hot.push([x, FLOOR + 14, z + hz + 0.6, hx * 1.1, 10, 1.4]);
      hot.push([x, top + 0.4, z, hx * 0.8, 0.8, hz * 0.8]);
      break;
    }
    case 'bed': {
      rows.push([x, FLOOR + h / 2, z, hx * 2, h, hz * 2, LEVEL_COLORS.bed]);
      const alongX = hx >= hz;
      // Worn rails along the bed's long edges, outside the rollers.
      for (const s of [-1, 1]) {
        rows.push(alongX
          ? [x, top + EDGE_RIM_H / 2, z + s * (hz - EDGE_RIM_W / 2), hx * 2, EDGE_RIM_H, EDGE_RIM_W, LEVEL_COLORS.edge]
          : [x + s * (hx - EDGE_RIM_W / 2), top + EDGE_RIM_H / 2, z, EDGE_RIM_W, EDGE_RIM_H, hz * 2, LEVEL_COLORS.edge]);
      }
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
    case 'rack2':
    case 'rack3': {
      // A row of authored racks along the collider's long axis, a lit lamp at each end.
      const alongX = hx >= hz;
      const len = Math.max(hx, hz) * 2;
      const n = Math.max(1, Math.round(len / FOUNDRY_RACK_PITCH));
      for (let i = 0; i < n; i++) {
        const t = (-(n - 1) / 2 + i) * (len / n);
        props.racks.push({ x: alongX ? x + t : x, z: alongX ? z : z + t, yaw: alongX ? 0 : Math.PI / 2,
          fit: len / n - 1, height: FOUNDRY_PROP_HEIGHT.rack });
      }
      for (const s of [-1, 1]) {
        lamps.push(alongX
          ? [x + s * (hx - 4), FLOOR + FOUNDRY_PROP_HEIGHT.rack + 1.1, z, 5, 1.2, 6]
          : [x, FLOOR + FOUNDRY_PROP_HEIGHT.rack + 1.1, z + s * (hz - 4), 6, 1.2, 5]);
      }
      break;
    }
    case 'gantry': {
      // The authored maintenance gantry (its long axis along the collider's), a lamp on its beam.
      const alongX = hx >= hz;
      props.gantries.push({ x, z, yaw: alongX ? Math.PI / 2 : 0, fit: Math.max(hx, hz) * 2,
        height: FOUNDRY_PROP_HEIGHT.gantry });
      lamps.push([x, FLOOR + FOUNDRY_PROP_HEIGHT.gantry + 1.1, z, alongX ? 8 : 5, 1.2, alongX ? 5 : 8]);
      break;
    }
    case 'conveyor': {
      // Authored truss sections carrying a line of cargo pods; the pods stand proud of the belt.
      const alongX = hx >= hz;
      const len = Math.max(hx, hz) * 2;
      const section = len / TRUSS_SECTIONS;
      for (let i = 0; i < TRUSS_SECTIONS; i++) {
        const t = (-(TRUSS_SECTIONS - 1) / 2 + i) * section;
        props.trusses.push({ x: alongX ? x + t : x, z: alongX ? z : z + t, yaw: alongX ? 0 : Math.PI / 2,
          fit: section, height: FOUNDRY_PROP_HEIGHT.truss });
      }
      // The cargo is the authored pod the wings' belts carry (place_cargo_pod_standard), not a
      // flat coloured box: a code-painted slab on the belt read as a debug marker at this size.
      // The gaps in the line are what make the belt read as moving.
      const belt = FLOOR + FOUNDRY_PROP_HEIGHT.truss;
      const pods = Math.floor(len / 46);
      for (let i = 0; i < pods; i++) {
        if ((i * 7 + Math.round(x + z)) % 5 === 0) continue;
        const t = -len / 2 + 23 + i * 46;
        props.cargo.push({
          x: alongX ? x + t : x, z: alongX ? z : z + t, y: belt + 0.4,
          yaw: alongX ? 0 : Math.PI / 2, fit: 13 + ((i * 3) % 3) * 2,
        });
      }
      lamps.push(alongX ? [x - hx + 3, belt + 1.1, z, 4, 1.2, 4] : [x, belt + 1.1, z - hz + 3, 4, 1.2, 4]);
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

/**
 * The gatehouse: a roofed lift house with its walls, a striped roof edge, a lit sign over the door
 * and a hot lift shaft glow at the back (seen only when the door stands open).
 */
function gatehouseRows(rows, lamps, hot, roof) {
  const g = FOUNDRY_GATEHOUSE;
  const top = g.top;
  const h = top - FLOOR - 0.35;
  const cy = FLOOR + h / 2;
  const w = g.wall;
  const out = -g.dir; // the door's outward normal (x)
  // Outer walls (the two long sides and the back) and the two jambs either side of the door.
  rows.push([g.x, cy, g.z - g.hz + w / 2, g.hx * 2, h, w, LEVEL_COLORS.wall]);
  rows.push([g.x, cy, g.z + g.hz - w / 2, g.hx * 2, h, w, LEVEL_COLORS.wall]);
  rows.push([FOUNDRY_GATE_BACK_X - g.dir * w / 2, cy, g.z, w, h, g.hz * 2 - 2 * w, LEVEL_COLORS.wall]);
  const jamb = g.hz - g.doorHalfWidth;
  for (const s of [-1, 1]) {
    // A hair lower than the walls they butt against (no shared top plane where they meet).
    rows.push([FOUNDRY_GATE_FACE_X + g.dir * w / 2, cy - 0.15, g.z + s * (g.doorHalfWidth + jamb / 2), w, h - 0.3, jamb, LEVEL_COLORS.wallDark]);
  }
  // The roof (proud of the wall tops), its hazard edge and ribs: the bay below stays hidden.
  // (Its own batch: the set hides it while the pilot is inside the bay.)
  roof.push([g.x, top + 1.6, g.z, g.hx * 2 + 6, 3, g.hz * 2 + 6, LEVEL_COLORS.wallDark]);
  roof.push([FOUNDRY_GATE_FACE_X + out * 1.5, top + 1.9, g.z, 4, 3.2, g.hz * 2 + 8, LEVEL_COLORS.hazard]);
  for (let t = -g.hz + 20; t <= g.hz - 20; t += 40) roof.push([g.x - out * 6, top + 3.6, g.z + t, g.hx * 2 - 24, 1.2, 6, LEVEL_COLORS.rib]);
  // Buttresses on the back corners and a hazard kick band round the walls.
  for (const sz of [-1, 1]) {
    rows.push([FOUNDRY_GATE_BACK_X + g.dir * 3, FLOOR + (top + 6 - FLOOR) / 2, g.z + sz * (g.hz - 12), 8, top + 6 - FLOOR, 18, LEVEL_COLORS.buttress]);
  }
  rows.push([g.x, FLOOR + 4, g.z - g.hz - 1.5, g.hx * 2, 8, 3, LEVEL_COLORS.hazard]);
  rows.push([g.x, FLOOR + 4, g.z + g.hz + 1.5, g.hx * 2, 8, 3, LEVEL_COLORS.hazard]);
  // The lift sign over the door and lamps along the roof edge.
  lamps.push([FOUNDRY_GATE_FACE_X + out * 3, top + 4.2, g.z, 3, 3, g.doorHalfWidth * 1.4]);
  for (const sz of [-1, 1]) lamps.push([FOUNDRY_GATE_FACE_X + out * 2, top + 2.2, g.z + sz * (g.hz - 6), 5, 2, 5]);
  // The lift shaft's glow at the back of the bay (under the roof; seen through the open door).
  hot.push([FOUNDRY_GATE_BACK_X - g.dir * (w + 1), FLOOR + 10, g.z, 1.2, 18, g.doorHalfWidth * 1.4]);
}

/** Door rows: posts and a striped lintel (static); the dark opening; leaf and lamp seats (dynamic). */
function doorRows(door, rows, openings) {
  const side = FOUNDRY_HALL_SIDES[door.side];
  const top = side ? FOUNDRY_WALL_TOP_Y[side.top] ?? 44 : FOUNDRY_GATEHOUSE.top;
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
  // Posts and lintel stand proud of the wall cap (posts 0.4, lintel 0.8): no two faces share a plane.
  for (const s of [-1, 1]) box(s * (w + 5), FLOOR + (h + 0.4) / 2, 4, 10, h + 0.4, 8, LEVEL_COLORS.wallDark);
  box(0, top - 3.6, 4, w * 2 + 20, 8.8, 9, LEVEL_COLORS.hazard);
  for (let i = -3; i <= 3; i++) box(i * (w * 2 + 20) / 7, top - 3.6, 8.8, 6, 8.2, 0.6, LEVEL_COLORS.hazardDark);
  if (door.opening === true) return;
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
  // South: the far wall the camera looks at (+z is screen up) — tall structure behind it.
  for (let x = -HX; x <= HX; x += 260) {
    rows.push([x, FLOOR + 75, south + 30, 40, 150, 60, LEVEL_COLORS.buttress]);
    rows.push([x, FLOOR + 152, south + 30, 52, 6, 70, LEVEL_COLORS.wallDark]);
  }
  rows.push([0, FLOOR + 58, south + 72, 2 * HX + 200, 9, 9, LEVEL_COLORS.pipe]);
  rows.push([0, FLOOR + 80, south + 84, 2 * HX + 200, 12, 12, LEVEL_COLORS.pipe]);
  rows.push([0, FOUNDRY_WALL_TOP_Y.south + 14, south - D, 2 * HX + 2 * D, 3, 26, LEVEL_COLORS.grate]);
  for (let x = -HX; x <= HX; x += 90) rows.push([x, FOUNDRY_WALL_TOP_Y.south + 20, south - D - 12, 2, 12, 2, LEVEL_COLORS.rail]);
  rows.push([0, FOUNDRY_WALL_TOP_Y.south + 26, south - D - 12, 2 * HX + 2 * D, 2, 2, LEVEL_COLORS.rail]);
  rows.push([0, FLOOR + 170, south + 150, 2 * HX + 600, 14, 22, LEVEL_COLORS.wallDark]);
  rows.push([0, FLOOR + 170, south + 230, 2 * HX + 600, 14, 22, LEVEL_COLORS.wallDark]);
  for (const x of [-1500, 400, 1900]) {
    rows.push([x, FLOOR + 160, south + 190, 70, 18, 110, LEVEL_COLORS.hazard]);
    lamps.push([x, FLOOR + 150, south + 190, 30, 2, 8]);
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
  // North (camera side): only a low gutter past the bulwark; tall tanks well beyond it.
  rows.push([0, FLOOR + 1, north - 40, 2 * HX + 400, 2, 50, LEVEL_COLORS.grate]);
  for (let x = -HX + 200; x <= HX - 200; x += 600) {
    rows.push([x, FLOOR + 50, north - 260, 120, 100, 120, LEVEL_COLORS.tank]);
    rows.push([x, FLOOR + 102, north - 260, 100, 4, 100, LEVEL_COLORS.cap]);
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
  rows.push([0, FLOOR + 2, -r, 2 * r + 16, 4, 16, LEVEL_COLORS.hearthRim]);
  rows.push([0, FLOOR + 2, r, 2 * r + 16, 4, 16, LEVEL_COLORS.hearthRim]);
  rows.push([-r, FLOOR + 2, 0, 16, 4, 2 * r, LEVEL_COLORS.hearthRim]);
  rows.push([r, FLOOR + 2, 0, 16, 4, 2 * r, LEVEL_COLORS.hearthRim]);
  for (let i = -5; i <= 5; i++) {
    hot.push([i * 12, FLOOR + 0.6, 0, 5, 1, 2 * r - 12]);
    rows.push([i * 12 + 6, FLOOR + 1.2, 0, 3, 1.4, 2 * r - 12, LEVEL_COLORS.grate]);
  }
}

// ---- floor zones and light pools ---------------------------------------------------------------
//
// The floor reads as a working shop, not one tile repeated: painted bay outlines, lane lines
// between the bays, chevrons in every door mouth and across every partition gap, grates in front
// of the smelters. All are flat paint rows a fraction of a WU proud of the plates (never sharing
// the plate plane), drawn in their own instanced batch.

const PAINT_Y = FLOOR + 0.15;
const PAINT_H = 0.3;
// Each paint class lies on its own layer, so crossing marks never share a plane.
const LAYER = Object.freeze({ outline: 0, lane: 0.12, chevron: 0.24, threshold: 0.36, grate: 0.48, slat: 0.6 });
/** Height of the decal pools above the floor: above every paint layer and the freight stripes. */
export const FOUNDRY_POOL_Y = FLOOR + 1.25;

/** Bay footprints (half extents before the bay's quarter turn), for outlines and light pools. */
export const FOUNDRY_BAY_EXTENTS = Object.freeze({
  P: Object.freeze({ hx: 340, hz: 245 }),
  F: Object.freeze({ hx: 225, hz: 225 }),
  R: Object.freeze({ hx: 260, hz: 150 }),
  C: Object.freeze({ hx: 330, hz: 180 }),
  G: Object.freeze({ hx: 345, hz: 180 }),
  Y: Object.freeze({ hx: 240, hz: 200 }),
});

function bayExtents(bay) {
  const e = FOUNDRY_BAY_EXTENTS[bay.stamp] || FOUNDRY_BAY_EXTENTS.Y;
  return bay.yaw % 2 ? { hx: e.hz, hz: e.hx } : e;
}

/** A dashed straight line of paint from (x0, z0) to (x1, z1), axis-aligned. */
function dashedLine(rows, layer, x0, z0, x1, z1, width, dash, gap, hexA, hexB = hexA) {
  const alongX = Math.abs(x1 - x0) >= Math.abs(z1 - z0);
  const len = alongX ? Math.abs(x1 - x0) : Math.abs(z1 - z0);
  const sign = alongX ? Math.sign(x1 - x0) || 1 : Math.sign(z1 - z0) || 1;
  let i = 0;
  for (let t = 0; t + dash <= len; t += dash + gap, i++) {
    const c = t + dash / 2;
    const hex = i % 2 ? hexB : hexA;
    rows.push(alongX
      ? [x0 + sign * c, PAINT_Y + layer, z0, dash, PAINT_H, width, hex]
      : [x0, PAINT_Y + layer, z0 + sign * c, width, PAINT_H, dash, hex]);
  }
}

function floorZoneRows(plan) {
  const rows = [];
  // Bay outlines: a dashed hazard border round each working bay.
  for (const bay of FOUNDRY_BAYS) {
    const { hx, hz } = bayExtents(bay);
    const x0 = bay.x - hx;
    const x1 = bay.x + hx;
    const z0 = bay.z - hz;
    const z1 = bay.z + hz;
    // Sides along x on the outline layer, sides along z a hair above (their corners cross).
    dashedLine(rows, LAYER.outline, x0, z0, x1, z0, 4, 30, 34, LEVEL_COLORS.paint);
    dashedLine(rows, LAYER.outline, x0, z1, x1, z1, 4, 30, 34, LEVEL_COLORS.paint);
    dashedLine(rows, LAYER.outline + 0.06, x0, z0, x0, z1, 4, 30, 34, LEVEL_COLORS.paint);
    dashedLine(rows, LAYER.outline + 0.06, x1, z0, x1, z1, 4, 30, 34, LEVEL_COLORS.paint);
  }
  // No lane lines across the open floor: the bays, the pools and the doors carry the routes.
  // Door mouths: chevron bands across the mouth, out from the wall face.
  for (const door of plan.doors) {
    const alongX = Math.abs(door.along.x) > 0.5;
    const w = door.halfWidth * 2 + 20;
    for (let k = 0; k < 5; k++) {
      const out = 12 + k * 16;
      const px = door.local.x + door.normal.x * out;
      const pz = door.local.z + door.normal.z * out;
      const hex = k % 2 ? LEVEL_COLORS.hazardDark : LEVEL_COLORS.paint;
      const y = PAINT_Y + LAYER.chevron;
      rows.push(alongX ? [px, y, pz, w, PAINT_H, 10, hex] : [px, y, pz, 10, PAINT_H, w, hex]);
    }
  }
  // Partition gaps: a striped threshold across each opening on both faces.
  for (const gap of FOUNDRY_PARTITION_GAPS) {
    if (gap.c === FOUNDRY_FREIGHT_LANE_Z) continue;
    for (const sx of [-1, 1]) {
      for (const face of [-1, 1]) {
        const x = sx * FOUNDRY_PARTITION_X + face * (D + 22);
        let i = 0;
        for (let t = -gap.h + 10; t < gap.h - 10; t += 26, i++) {
          rows.push([x, PAINT_Y + LAYER.threshold, gap.c + t + 7, 14, PAINT_H, 14, i % 2 ? LEVEL_COLORS.hazardDark : LEVEL_COLORS.paint]);
        }
      }
    }
  }
  // Grates in front of every smelter mouth (south face), slats proud of the grate.
  for (const piece of plan.solids) {
    if (piece.obstacle !== 'smelter') continue;
    const { x, z } = piece.local;
    const gz = z + piece.halfZ + 34;
    rows.push([x, PAINT_Y + LAYER.grate, gz, piece.halfX * 2, PAINT_H, 44, LEVEL_COLORS.grate]);
    for (let t = -piece.halfX + 6; t <= piece.halfX - 6; t += 9) {
      rows.push([x + t, PAINT_Y + LAYER.slat, gz, 2.4, PAINT_H, 40, LEVEL_COLORS.rib]);
    }
  }
  return rows;
}

/**
 * Light pools on the floor (hall-local): warm sodium under each bay's lamps, hot pools at the
 * smelter mouths and the hearth, dimmer pools on the open floors and in every door mouth. The set
 * draws them as one additive decal batch; the practical-light budget does not change.
 */
export const FOUNDRY_LEVEL_LIGHT_POOLS = Object.freeze((() => {
  const pools = [{ x: 0, z: 0, r: 400, tone: 'furnace', k: 0.75 }];
  for (const bay of FOUNDRY_BAYS) {
    const { hx, hz } = bayExtents(bay);
    pools.push({ x: bay.x, z: bay.z, r: Math.max(hx, hz) * 1.05, tone: 'sodium', k: 0.62 });
  }
  for (const piece of FOUNDRY_LEVEL_PLAN.solids) {
    if (piece.obstacle === 'smelter') {
      pools.push({ x: piece.local.x, z: piece.local.z + piece.halfZ + 30, r: 190, tone: 'furnace', k: 0.9 });
    }
  }
  for (const door of FOUNDRY_LEVEL_PLAN.doors) {
    pools.push({ x: door.local.x + door.normal.x * 80, z: door.local.z + door.normal.z * 80, r: 170, tone: 'sodium', k: 0.5 });
  }
  // The open floors between the bays keep a dim pool so a pilot always reads the floor.
  for (const [x, z] of [[0, -1560], [0, -560], [0, 440], [0, 1360], [-1525, -60], [1525, -60], [-2225, 940], [2225, -1060]]) {
    pools.push({ x, z, r: 300, tone: 'sodium', k: 0.38 });
  }
  return pools.map((p) => Object.freeze(p));
})());

/** Scorch on the floor round the hearth and each smelter (a dark decal, same batch shape). */
export const FOUNDRY_LEVEL_SCORCH = Object.freeze((() => {
  const out = [{ x: 0, z: 0, r: 300 }];
  for (const piece of FOUNDRY_LEVEL_PLAN.solids) {
    if (piece.obstacle === 'smelter') out.push({ x: piece.local.x, z: piece.local.z + 10, r: 150 });
  }
  return out.map((p) => Object.freeze(p));
})());

/**
 * Build every static row of the level once. `doors` returns the dynamic seats the set animates
 * (leaf rows and lamp rows per door, hall-local).
 */
export function buildFoundryLevelRows(plan = FOUNDRY_LEVEL_PLAN) {
  const blocks = [];
  const hot = [];
  const lamps = [];
  const openings = [];
  const props = { racks: [], gantries: [], trusses: [], cargo: [] };
  for (const piece of plan.solids) {
    if (piece.hallPiece === 'obstacle') obstacleRows(piece, blocks, hot, lamps, props);
    else if (piece.hallPiece !== 'gatehouse') wallRows(piece, blocks);
  }
  const roof = [];
  gatehouseRows(blocks, lamps, hot, roof);
  for (const door of plan.doors) doorRows(door, blocks, openings);
  outsideRows(blocks, lamps);
  freightRows(blocks);
  hearthRows(blocks, hot);
  // Wall lamps over the main floor and wings: lit fixtures every 300 along the far (south) wall top.
  for (let x = -HX + 150; x < HX; x += 300) lamps.push([x, FOUNDRY_WALL_TOP_Y.south + 1, HZ + D, 18, 2, 5]);
  for (const sx of [-1, 1]) for (let z = -HZ + 250; z < HZ; z += 500) {
    lamps.push([sx * (HX + D), FOUNDRY_WALL_TOP_Y.east + 1, z, 5, 2, 18]);
    lamps.push([sx * FOUNDRY_PARTITION_X, FOUNDRY_WALL_TOP_Y.partition + 1, z, 5, 2, 18]);
  }
  const paint = floorZoneRows(plan);
  // Every lit lens gets a dark housing under it, in the same machinery batch: a bare emissive card
  // on a machine top or the floor read as a coloured marker, not as a lamp. Its top laps 0.1 into
  // the lens (hidden by it) and stands 0.1 off any surface plane, so no two faces share a plane.
  for (const [x, y, z, w, h, d] of lamps) {
    blocks.push([x, y - h / 2 - 1.1, z, w + 3.2, 2.4, d + 3.2, LEVEL_COLORS.wallDark]);
  }
  return { blocks, hot, lamps, openings, props, paint, roof };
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
  // The plates carry the shade between pools (dark steel); the pools themselves are the set's
  // additive decal layer, so only a faint warm cast from the light spots is baked here.
  const outside = Math.max(0, Math.abs(x) - HX, Math.abs(z) - HZ);
  let k = outside > 0 ? Math.max(0.08, 0.46 - outside / 900) : 0.56;
  let warm = 0;
  if (outside <= 0) {
    for (const spot of FOUNDRY_LEVEL_LIGHT_SPOTS) {
      const d = Math.hypot(x - spot.x, z - spot.z);
      const R = spot.kind === 'furnace' ? 520 : 460;
      if (d < R) warm += (1 - d / R) ** 2 * (spot.kind === 'furnace' ? 0.5 : 0.25);
    }
  }
  out.r = k * (1 + warm * 1.15);
  out.g = k * (1 + warm * 0.78);
  out.b = k * (1 + warm * 0.42);
  return out;
}
