// FOUNDRY-HALL-1 — the Foundry level's static picture, as instance rows.
//
// The sim's solids (src/data/foundryHall.js) carry no per-entity meshes (`_noMesh`): a level of a
// few hundred wall pieces and machines drawn one mesh each would cost a draw call per piece and a
// pipeline admission per piece. Instead this module turns the SAME pure plan into instance rows
// for the set's existing shared instanced meshes (steel blocks, lamp lenses), so the
// whole level is a handful of draws on programs the loading shell has already compiled. Rows are
// hall-local: [x, y, z, width, height, depth, hex, yaw]. No state, no allocation after build.

import { STEEL } from './foundrySteelSheet.js';
import {
  FOUNDRY_FLOOR_TOP_Y, FOUNDRY_FREIGHT_LANE_Z, FOUNDRY_FREIGHT_STRIP_HALF, FOUNDRY_HALL_HALF_X, FOUNDRY_HALL_HALF_Z,
  FOUNDRY_BAYS, FOUNDRY_GATEHOUSE, FOUNDRY_GATE_BACK_X, FOUNDRY_GATE_FACE_X, FOUNDRY_HALL_SIDES, FOUNDRY_OBSTACLE_KINDS, FOUNDRY_PARTITION_GAPS, FOUNDRY_PARTITION_X,
  FOUNDRY_RACK_PITCH, FOUNDRY_TUNNEL_DEPTH, FOUNDRY_WALL_HALF_DEPTH, FOUNDRY_WALL_TOP_Y, planFoundryHall,
} from '../../data/foundryHall.js';
import { foundryOverChannel } from './foundryUnderfloor.js';

const FLOOR = FOUNDRY_FLOOR_TOP_Y;
const HX = FOUNDRY_HALL_HALF_X;
const HZ = FOUNDRY_HALL_HALF_Z;
const D = FOUNDRY_WALL_HALF_DEPTH;

// Structure the pilot steers around is worn mid steel: a clear step above the cool deck (about 0.11
// linear), because a standing face takes less of the stored light than the floor does. Darker and
// the gate columns vanish into the plate; brighter and the scenery outshines the ships. All standing
// steel sits in one narrow band (about 0.12 to 0.18 linear) so the hulls own the contrast. Hazard
// paint tops that band by hue. Only the works past the walls and true recesses stay dark.
export const LEVEL_COLORS = Object.freeze({
  wall: 0x5e656d,
  wallDark: 0x5c636b,
  cap: 0x656c74,
  rib: 0x636a73,
  hazard: 0x9a6f35,
  hazardDark: 0x161616,
  // Worn safety stripes at the opening gate and around the nearby hearth.
  wornOchre: 0x806d49,
  wornSteel: 0x465361,
  opening: 0x050505,
  leaf: 0x626a72,
  // Machines sit a small step above the perimeter's steel, so they read as machinery in the sodium
  // light, not as holes. Their worn edges close the band; they never stroke a bright outline.
  pressBase: 0x666e77,
  pressTop: 0x6b737c,
  piston: 0x6e767e,
  concrete: 0x696a65,
  rust: 0x7d5c4a,
  smelterTop: 0x6f6662,
  stack: 0x62686f,
  pillarCap: 0x6a7179,
  hearthRim: 0x393633,
  edge: 0x6f767e,
  pipe: 0x2f3438,
  buttress: 0x222528,
  tank: 0x272b2f,
  rail: 0x5c6166,
  sleeper: 0x2a2623,
  grate: 0x2b2a29,
  paint: 0x6b5734,
  paintPale: 0x3f3c35,
});

// A bank is an anvil on a long shock absorber. X and Z are in half-extents,
// Y runs from the floor to the underside of the live plate. Each load shoe
// and trunnion stands out from the rail, inside the actual collision outline.
// Keep this order for the moving matrices and their permanent UV islands.
export const BANK_CASTINGS = [
  [0, 0.5, 0, 1.69, 1, 1.66, 0x484d51, 0, STEEL.foot, STEEL.rail],
  ...[-1, 1].flatMap(s => [
    [s * 0.91, 0.49, 0, 0.18, 0.98, 2, 0x4c5154, 0, STEEL.foot, STEEL.column],
    // The through-deck and side-service builds use the same hardware.
    [0, 0.51, s * 0.90, 0.35, 0.76, 0.20, 0x626364, 0, s < 0 ? STEEL.ring : STEEL.hub, STEEL.hub],
    ...[-1, 1].map(end => [end * 0.62, 0.50, s * 0.89, 0.245, 0.93, 0.22,
      0x85602f, 0, STEEL.strap, STEEL.toothOchre]),
  ]),
];

/** Authored prop heights in the level (WU): racks and gantries are squat enough to fly beside. */
export const FOUNDRY_PROP_HEIGHT = Object.freeze({ rack: 50, gantry: 40, truss: 20 });
/** One authored conveyor truss section per this many WU of a conveyor run. */
const TRUSS_SECTIONS = 3;

/**
 * Footprints of permanent walls and machines that rise above the flight plane, hall-local:
 * [x, z, halfX, halfZ, yaw]. They stop light pools and put a contact shadow on the deck beside them.
 */
export function foundryOccupancyBoxes(plan = FOUNDRY_LEVEL_PLAN) {
  const boxes = [];
  for (const piece of plan.solids) {
    if (piece.breach) continue; // The fracture owner publishes these with the bank plates.
    const { x, z } = piece.local;
    if (piece.hallPiece === 'obstacle' || piece.hallPiece === 'gatehouse') {
      if (piece.top > FLIGHT_PLANE_Y) boxes.push([x, z, piece.halfX, piece.halfZ, 0]);
    } else if (wallTop(piece) > FLIGHT_PLANE_Y) {
      const alongX = Math.abs(piece.normal.z) > 0.5;
      boxes.push(alongX ? [x, z, piece.halfWidth, piece.halfDepth, 0] : [x, z, piece.halfDepth, piece.halfWidth, 0]);
    }
  }
  return boxes;
}

/** One plan at the origin: every row below is hall-local, so the set only moves its root. */
export const FOUNDRY_LEVEL_PLAN = planFoundryHall({ at: { x: 0, z: 0 } });

function wallTop(piece) {
  const side = FOUNDRY_HALL_SIDES[piece.side];
  if (piece.hallPiece === 'tunnel' || piece.hallPiece === 'cap') return 24;
  return FOUNDRY_WALL_TOP_Y[side ? side.top : 'north'] ?? 44;
}

/**
 * Box rows for one wall-line piece: body, cap lip, bolted kick rail and ribs on its room faces. `inner` is a
 * wall of the staged level: it stands in the open, so it is dressed on both faces, up to its own `top`.
 */
export function wallRows(piece, rows, inner = false) {
  const top = inner ? piece.top : wallTop(piece);
  const alongX = Math.abs(piece.normal.z) > 0.5; // the piece runs along x
  const len = piece.halfWidth * 2;
  const thick = piece.halfDepth * 2;
  const h = top - FLOOR + 6 - 0.35; // the cap stands proud of the body top (no shared plane)
  const cy = FLOOR - 6 + h / 2;
  const { x, z } = piece.local;
  const box = (dx, y, dz, along, height, across, hex, topSteel = 0, sideSteel = 0) => {
    rows.push(alongX ? [x + dx, y, z + dz, along, height, across, hex, 0, topSteel, sideSteel]
      : [x + dz, y, z + dx, across, height, along, hex, 0, topSteel, sideSteel]);
  };
  const partition = inner || piece.side === 'partition_w' || piece.side === 'partition_e';
  box(0, cy, 0, len, h, thick, partition ? LEVEL_COLORS.wallDark : LEVEL_COLORS.wall, STEEL.rolled, STEEL.shutter);
  // A partition is seen mostly from above, and one of its caps fills a fifth of the picture, so it is bolted plate. A
  // staged wall that shuts a gap in one wears the same cap. The rooms' own walls stay plain: one carries scratched tallies.
  // Butted plates, not the flange: its groove runs end to end, and a dark trough along the top is how a gate looks.
  const bolted = piece.side === 'partition_w' || piece.side === 'partition_e';
  box(0, top - 2.5, 0, len + 0.5, 5, thick + 4, LEVEL_COLORS.cap, bolted ? STEEL.foot : 0);
  // Room faces: an outer wall has one (its normal), a partition has both.
  const n = alongX ? piece.normal.z : piece.normal.x;
  const faces = partition ? [1, -1] : [Math.sign(n) || 1];
  for (const f of faces) {
    const face = f * (piece.halfDepth + 1.5);
    box(0, FLOOR + 4, face, len, 8, 3, LEVEL_COLORS.wallDark, STEEL.flange, STEEL.rail);
    box(0, FLOOR + 9.5, face, len, 3, 3.2, LEVEL_COLORS.hazardDark);
    // A worn edge where the face meets the flight plane (y 0): walls keep their heights, and the plane
    // the ships fly in reads as a quiet step along every wall, never a stroke brighter than a hull.
    if (top > 4) box(0, FLIGHT_PLANE_Y, face, len, EDGE_BAND_H, 3.4, LEVEL_COLORS.edge);
    // The wall meets the deck with a dark foot: a skirt laid on the deck along the base, and a lit strip
    // along the cap's room-side edge, so the wall reads as a form with depth and the light has a shape to stop at.
    if (top > 20) {
      box(0, FLOOR + WALL_FOOT_H / 2, f * (piece.halfDepth + 3 + WALL_FOOT_W / 2), len, WALL_FOOT_H, WALL_FOOT_W, LEVEL_COLORS.wallDark, STEEL.foot, STEEL.foot);
      box(0, top + WALL_EDGE_H / 2, f * (piece.halfDepth + 2 - WALL_EDGE_W / 2), len + 0.5, WALL_EDGE_H, WALL_EDGE_W, LEVEL_COLORS.edge);
    }
    if (top > 20) {
      const ribs = Math.max(1, Math.floor(len / 64));
      for (let i = 0; i < ribs; i++) {
        const along = -piece.halfWidth + (i + 0.5) * (len / ribs);
        box(along, (FLOOR + top - 6) / 2, face + f * 2, 6, top - 6 - FLOOR, 4, LEVEL_COLORS.rib, STEEL.rolled, STEEL.column);
      }
    }
  }
}

// A machine's worn top edge: a thin bright-steel lip round the outer rim of a top face at `y`,
// standing proud of it (its own top plane), so the box's silhouette catches the light.
const FLIGHT_PLANE_Y = 0;
const EDGE_BAND_H = 3;
/** The dark foot skirt at a wall base (1.2 WU wide) and the lit strip on the cap's room edge (0.6 WU), in WU. */
export const FOUNDRY_WALL_FOOT_W = 1.2;
export const FOUNDRY_WALL_FOOT_H = 0.5;
export const FOUNDRY_WALL_EDGE_W = 0.6;
export const FOUNDRY_WALL_EDGE_H = 0.6;
const WALL_FOOT_W = FOUNDRY_WALL_FOOT_W;
const WALL_FOOT_H = FOUNDRY_WALL_FOOT_H;
const WALL_EDGE_W = FOUNDRY_WALL_EDGE_W;
const WALL_EDGE_H = FOUNDRY_WALL_EDGE_H;
const EDGE_RIM_W = 2.5;
const EDGE_RIM_H = 1.2;
function edgeRim(rows, x, y, z, hx, hz) {
  const cy = y + EDGE_RIM_H / 2;
  for (const s of [-1, 1]) {
    rows.push([x, cy, z + s * (hz - EDGE_RIM_W / 2), hx * 2, EDGE_RIM_H, EDGE_RIM_W, LEVEL_COLORS.edge]);
    rows.push([x + s * (hx - EDGE_RIM_W / 2), cy, z, EDGE_RIM_W, EDGE_RIM_H, hz * 2 - EDGE_RIM_W * 2, LEVEL_COLORS.edge]);
  }
}

// A sawn column that has cracked right through: two drums with a rusted break between them, held by
// two straps. The drums topple. The cladding, foot and collar burst off them.
function crackedColumnRows(o, rows) {
  const { x, z } = o.local, w = o.halfX * 2, h = o.top - FLOOR, drum = h / 2 - 1.8;
  for (const s of [-1, 1]) {
    const y = FLOOR + h / 2 + s * (h / 4 + 0.6);
    // Panelled on every face: once it is over, any of them can be the one on top.
    rows.push([x, y, z, w, drum, w, LEVEL_COLORS.concrete, 0, STEEL.column, STEEL.column]);
    rows.push([x, y - s * (drum / 2 - 1.6), z, w + 1.6, 4, w + 1.6, 0x803829, 0, STEEL.strap, STEEL.tooth]);
  }
  rows.push([x, FLOOR + h / 2, z, w - 5, 3.4, w - 5, 0x3a211c, 0, STEEL.column, STEEL.tooth]);
  rows.push([x, FLOOR + 5, z, w + 10, 10, w + 10, LEVEL_COLORS.hazard, 0, STEEL.foot, STEEL.rail]);
  rows.push([x, o.top - 3, z, w + 8, 6, w + 8, LEVEL_COLORS.pillarCap, 0, STEEL.hub, STEEL.flange]);
  for (const s of [-1, 1]) {
    rows.push([x, FLOOR + h / 2, z + s * (w / 2 + 1.2), 5, h * 0.5, 2.4, 0x3d3f41, 0, STEEL.strap, STEEL.strap]);
    rows.push([x + s * (w / 2 + 1.2), FLOOR + h / 2, z, 2.4, h * 0.5, 5, 0x3d3f41, 0, STEEL.strap, STEEL.strap]);
  }
  // Seen from above it wears the same strap cross as every other thing in the hall that gives.
  for (const s of [-1, 1]) rows.push([x, o.top + s * 0.7 + 1, z, w * 1.5, 1.3, 5.6, 0x3d3f41, s * 0.71, STEEL.strap]);
}

// The two rusted cheeks are the pieces the pilot can throw. The saddles,
// infill and steel cross tumble out of the same instance slots on impact.
function patchedSteelRows(o, rows) {
  const { alongX, radius: r, offset } = o.breach;
  const length = Math.max(o.halfX, o.halfZ);
  const depth = Math.min(o.halfX, o.halfZ);
  const h = o.top - FLOOR;
  const pallet = o.obstacle === 'ingots';
  function add(t, across, y, w, height, d, color, angle = 0, top = 0, side = 0) {
    rows.push([o.local.x + (alongX ? t : across), y, o.local.z + (alongX ? across : t),
      w, height, d, color, angle + (alongX ? 0 : -Math.PI * 0.5), top, side]);
  }
  for (const s of [-1, 1]) {
    // Seen from the fight camera +x runs left, so the -1 cheek is the right-hand one. It carries the crew's grin.
    const height = pallet ? r * 1.6 : h;
    add(s * offset, 0, o.top - height / 2, r * (pallet ? 1.56 : 1.96), height, r * 1.72,
      0x803829, 0, s < 0 ? STEEL.cheekTagged : STEEL.cheek, STEEL.cheekSide);
    add(s * offset, pallet ? r * .32 : s * (r * .86 - 2.8), o.top + .85,
      r * (pallet ? 1.58 : 1.98), 1.7, pallet ? 4 : 5, 0x2c2b2b, 0, STEEL.strap);
  }
  const mid = offset - r;
  const end = length - offset - r;
  for (const s of [-1, 1]) {
    if (pallet) {
      // Two exposed red cells in a fork cradle. They keep their loose
      // dimensions on the pallet. Only the black shoes and rails fly off.
      const shoe = h - 1.6 * r;
      add(s * length * .5, 0, FLOOR + shoe / 2, length - .6, shoe, depth * 1.98,
        0x3a211c, 0, STEEL.column, STEEL.spoke);
      add(0, s * depth * .69, FLOOR + shoe + 4.2, length * 2, 8.6, depth * .49,
        0x85602f, 0, STEEL.flange, STEEL.rail);
    } else {
      add(s * (length - end / 2), 0, FLOOR + h * .46, end - .5, h * .92, depth * 1.85,
        0x3a211c, 0, STEEL.column, STEEL.tooth);
      add(0, s * depth * .47, FLOOR + h * .47, mid * 2 - .5, h * .94, depth * .87,
        0x64291d, 0, STEEL.flange, STEEL.rail);
    }
    add(0, 0, o.top + (s + 1) * 0.72 + 1, Math.min(length * 1.23, 54), 1.3, 5.6, 0x3d3f41, s * 0.71, STEEL.strap);
  }
}

function obstacleRows(o, rows, lamps, props) {
  const { x, z } = o.local;
  const hx = o.halfX;
  const hz = o.halfZ;
  const top = o.top;
  const h = top - FLOOR;
  // The same bright band round a machine's body where it meets the flight plane.
  if (top > 4 && (o.obstacle === 'press' || o.obstacle === 'smelter')) {
    rows.push([x, FLIGHT_PLANE_Y, z, hx * 2 + 1, EDGE_BAND_H, hz * 2 + 1, LEVEL_COLORS.edge]);
  }
  switch (o.obstacle) {
    case 'press': {
      rows.push([x, FLOOR + (h - 10) / 2, z, hx * 2, h - 10, hz * 2, LEVEL_COLORS.pressBase, 0, STEEL.flange, STEEL.column]);
      rows.push([x, top - 5, z, hx * 2 - 2, 10, hz * 2 - 2, LEVEL_COLORS.pressTop, 0, STEEL.flange, STEEL.rail]);
      edgeRim(rows, x, top - 10, z, hx, hz);
      const alongX = hx > hz;
      for (const sign of [-1, 1]) {
        const offset = sign * (Math.max(hx, hz) - 9);
        rows.push([
          alongX ? x + offset : x, top + 6, alongX ? z : z + offset,
          7, 22, 7, LEVEL_COLORS.piston,
        ]);
      }
      lamps.push([x, top + 1, z, 5, 1.2, 5]);
      break;
    }
    case 'smelter': {
      rows.push([x, FLOOR + (h - 6) / 2, z, hx * 2, h - 6, hz * 2, LEVEL_COLORS.rust, 0, 0, STEEL.column]);
      rows.push([x, top - 3, z, hx * 2 - 6, 6, hz * 2 - 6, LEVEL_COLORS.smelterTop]);
      edgeRim(rows, x, top - 6, z, hx, hz);
      rows.push([x + hx * 0.45, top + 12, z - hz * 0.4, 16, 30, 16, LEVEL_COLORS.stack]);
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
  }
}

/**
 * The gatehouse: a roofed lift house with its walls, a striped roof edge and a lit sign over the door.
 */
function gatehouseRows(rows, lamps, roof) {
  const g = FOUNDRY_GATEHOUSE;
  const top = g.top;
  const h = top - FLOOR - 0.35;
  const cy = FLOOR + h / 2;
  const w = g.wall;
  const out = -g.dir; // the door's outward normal (x)
  // Outer walls (the two long sides and the back) and the two jambs either side of the door.
  for (const side of [-1, 1]) {
    rows.push([g.x, cy, g.z + side * (g.hz - w / 2), g.hx * 2, h, w, LEVEL_COLORS.wall, 0, STEEL.rolled, STEEL.shutter]);
  }
  rows.push([FOUNDRY_GATE_BACK_X + out * w / 2, cy, g.z, w, h, g.hz * 2 - 2 * w, LEVEL_COLORS.wallDark, 0, STEEL.rolled, STEEL.shutter]);
  // Recess the fire behind a line of iron mullions. All the steel stays in
  // the static batch, just inside the existing impact surface of the wall.
  const span = g.doorHalfWidth * 1.8;
  const face = FOUNDRY_GATE_BACK_X + out * (w + 0.95);
  for (let i = -2; i <= 2; i++) {
    rows.push([face, cy, g.z + i * span * 0.25, 1.88, h - 0.5, i ? 4.1 : 7, LEVEL_COLORS.rib, 0, STEEL.flange, STEEL.column]);
  }
  rows.push([face, FLOOR + 28, g.z, 2.3, 3.4, span + 6, LEVEL_COLORS.rib, 0, STEEL.flange, STEEL.rail]);
  // Shielded work lights above the two lift rails.
  for (const s of [-1, 1]) {
    lamps.push([face + out * 1.8, top - 5, g.z + s * span * 0.25, 1.6, 1.15, 13]);
  }
  const jamb = g.hz - g.doorHalfWidth;
  for (const s of [-1, 1]) {
    // A hair lower than the walls they butt against (no shared top plane where they meet).
    rows.push([FOUNDRY_GATE_FACE_X + g.dir * w / 2, cy - 0.15, g.z + s * (g.doorHalfWidth + jamb / 2), w, h - 0.3, jamb, LEVEL_COLORS.rib, 0, STEEL.flange, STEEL.column]);
  }
  // The roof (proud of the wall tops), its hazard edge and ribs: the bay below stays hidden.
  // (Its own batch: the set hides it while the pilot is inside the bay.)
  roof.push([g.x, top + 1.6, g.z, g.hx * 2 + 6, 3, g.hz * 2 + 6, LEVEL_COLORS.wallDark]);
  roof.push([FOUNDRY_GATE_FACE_X + out * 1.5, top + 1.9, g.z, 4, 3.2, g.hz * 2 + 8, LEVEL_COLORS.wornOchre]);
  for (let t = -g.hz + 20; t <= g.hz - 20; t += 40) roof.push([g.x - out * 6, top + 3.6, g.z + t, g.hx * 2 - 24, 1.2, 6, LEVEL_COLORS.rib]);
  // Buttresses on the back corners and a bolted kick rail round the walls: the cutaway leaves it standing, so it is plate, not a yellow line.
  for (const sz of [-1, 1]) {
    rows.push([FOUNDRY_GATE_BACK_X + g.dir * 3, FLOOR + (top + 6 - FLOOR) / 2, g.z + sz * (g.hz - 12), 8, top + 6 - FLOOR, 18, LEVEL_COLORS.wallDark]);
  }
  // Cutting away a wall must leave its collision line legible. The lift's
  // bolted track sits below the ship, directly under all three solid faces.
  // Replaceable orange strike plates mark the stops. Keep the doorway bare.
  function bufferRail(x, z, length, across) {
    const depth = w + 2;
    rows.push([x, FLOOR + 4, z, across ? length : depth, 8, across ? depth : length,
      LEVEL_COLORS.rib, 0, STEEL.rail, STEEL.flange]);
    for (const t of [-length / 2 + 9, -7, 7, length / 2 - 9]) {
      rows.push([x + (across ? t : 0), FLOOR + 8.4, z + (across ? 0 : t),
        across ? 8 : depth, 1.2, across ? depth : 8, LEVEL_COLORS.hazard, 0, STEEL.toothOchre, STEEL.foot]);
    }
  }
  for (const side of [-1, 1]) bufferRail(g.x, g.z + side * (g.hz - w / 2), g.hx * 2, true);
  bufferRail(FOUNDRY_GATE_BACK_X + out * w / 2, g.z, 2 * (g.hz - w - 1), false);
  // Lamps along the roof edge frame the tally board.
  for (const sz of [-1, 1]) lamps.push([FOUNDRY_GATE_FACE_X + out * 2, top + 2.2, g.z + sz * (g.hz - 6), 5, 2, 5]);
}

// The housing and its moving leaves must share this datum. The freestanding
// gatehouse doesn't belong to a perimeter wall.
export function foundryDoorTop(door) {
  const side = FOUNDRY_HALL_SIDES[door.side];
  return side ? FOUNDRY_WALL_TOP_Y[side.top] ?? 44 : FOUNDRY_GATEHOUSE.top;
}

/** Door rows: posts and a striped lintel (static); the dark opening; leaf and lamp seats (dynamic). */
function doorRows(door, rows, openings) {
  const top = foundryDoorTop(door);
  const alongX = Math.abs(door.along.x) > 0.5;
  const { x, z } = door.local;
  const nx = door.normal.x;
  const nz = door.normal.z;
  const box = (along, y, out, a, height, n, hex, topSteel = 0) => {
    const px = x + door.along.x * along + nx * out;
    const pz = z + door.along.z * along + nz * out;
    rows.push(alongX ? [px, y, pz, a, height, n, hex, 0, topSteel] : [px, y, pz, n, height, a, hex, 0, topSteel]);
  };
  const w = door.halfWidth;
  const h = top - FLOOR;
  // Posts and lintel stand proud of the wall cap (posts 0.4, lintel 0.8): no two faces share a plane.
  for (const s of [-1, 1]) box(s * (w + 5), FLOOR + (h + 0.4) / 2, 4, 10, h + 0.4, 8, LEVEL_COLORS.wallDark);
  // The fixed lintel still crosses the pack in projection when the roof cuts away.
  // The lift has its own wound drums and position lights over this beam.
  box(0, top - 3.6, 4, w * 2 + 20, 8.8, 9, door.opening ? LEVEL_COLORS.wallDark : LEVEL_COLORS.hazard,
    door.opening ? 0 : STEEL.rail);
  if (door.opening === true) return;
  // The stripes are strike plates that lap over the beam: black on its face, ochre and bolted on its top, as on the
  // gatehouse's buffer rails. A stripe on the face alone leaves the top one bare yellow line from the play camera.
  for (let i = -3; i <= 3; i++) box(i * (w * 2 + 20) / 7, top - 3.2, 4.5, 6, 9.2, 9.2, LEVEL_COLORS.hazardDark, STEEL.toothOchre);
  openings.push(alongX
    ? [x + nx * 1.2, FLOOR + (h - 8) / 2, z + nz * 1.2, w * 2, h - 8, 1.6, LEVEL_COLORS.opening]
    : [x + nx * 1.2, FLOOR + (h - 8) / 2, z + nz * 1.2, 1.6, h - 8, w * 2, LEVEL_COLORS.opening]);
}

/** Structure past the walls: buttresses, pipe runs, gantry rails, tanks; fades to dark. */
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
  // The top wall's cap carries the far works skyline (foundryStencils): nothing stands on the cap in front of it.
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
  // North: the returns from the quench line, well beyond the bulwark. In
  // chase this is the silhouette against the mill windows. Carry the header
  // along the back of the bank, with a riser and a vent on each receiver.
  rows.push([0, FLOOR + 1, north - 40, 2 * HX + 400, 2, 50, LEVEL_COLORS.grate]);
  const z = north - 260;
  rows.push([0, FLOOR + 59, z - 86, 2 * HX, 14, 14, LEVEL_COLORS.pipe, 0, STEEL.rail]);
  for (let x = -HX + 200, i = 0; x <= HX - 200; x += 600, i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const h = [100, 139, 87, 116, 162][i % 5];
    const shell = i % 3 === 1 ? LEVEL_COLORS.wornSteel : LEVEL_COLORS.tank;
    // Two intersecting pressings leave stepped shoulders and a narrow crown.
    rows.push([x, FLOOR + h * 0.5, z, 114, h, 76, shell, 0, STEEL.shutter, STEEL.cheekSide]);
    rows.push([x, FLOOR + (h - 16) * 0.5, z, 78, h - 16, 110, LEVEL_COLORS.stack, 0, STEEL.cheek]);
    rows.push([x, FLOOR + h - 16, z, 122, 8, 118, LEVEL_COLORS.rust, 0, STEEL.flange]);
    rows.push([x, FLOOR + h + 6, z, 74, 12, 64, LEVEL_COLORS.pipe, 0, STEEL.ring]);
    const vent = x - side * 19;
    const rise = i % 3 === 2 ? 68 : 24;
    rows.push([vent, FLOOR + h + 12 + rise / 2, z, 21, rise, 21, LEVEL_COLORS.pipe, 0, STEEL.column]);
    rows.push([vent, FLOOR + h + 15 + rise, z, 29, 6, 29, LEVEL_COLORS.wornSteel, 0, STEEL.flange]);
    rows.push([x + side * 71, FLOOR + 59, z - 25, 15, 14, 128, LEVEL_COLORS.pipe, 0, STEEL.rail]);
    rows.push([x + side * 71, FLOOR + (h + 52) / 2, z + 34, 15, h - 52, 15, LEVEL_COLORS.rust, 0, STEEL.column]);
    rows.push([x + side * 58, FLOOR + h - 3, z + 34, 42, 10, 16, LEVEL_COLORS.rust, 0, STEEL.flange]);
    // An occasional inspection slot, tied to the same breaker as the works.
    if (i % 3 !== 0) lamps.push([x, FLOOR + h - 27, z + 56, 31, 3.5, 2.5]);
  }
}

/** The freight line: rails and sleepers from tunnel to tunnel (its edges are tape: floorZoneRows). */
function freightRows(rows) {
  const half = HX + 2 * D + FOUNDRY_TUNNEL_DEPTH;
  const z = FOUNDRY_FREIGHT_LANE_Z;
  for (const s of [-1, 1]) rows.push([0, FLOOR + 1.5, z + s * 13, 2 * half, 3, 4, LEVEL_COLORS.rail]);
  for (let x = -half; x <= half; x += 34) rows.push([x, FLOOR + 0.5, z, 8, 1, 40, LEVEL_COLORS.sleeper]);
}

/** The hearth's fire slots: eleven lanes along Z on this pitch, dark ribs standing between them. */
export const FOUNDRY_HEARTH_LANES = Object.freeze({ count: 11, pitch: 12, width: 5.5, length: 124, lift: 0.65 });

/** The furnace hearth at the hall's centre: a heavy flange round a barred pit, the fire set below the bars. */
function hearthRows(rows) {
  const r = 70;
  const { hearthRim } = LEVEL_COLORS;
  rows.push([0, FLOOR + 2, -r, 2 * r + 16, 4, 16, hearthRim, 0, STEEL.flange, STEEL.rail]);
  rows.push([0, FLOOR + 2, r, 2 * r + 16, 4, 16, hearthRim, 0, STEEL.flange, STEEL.rail]);
  rows.push([-r, FLOOR + 2, 0, 16, 4, 2 * r, hearthRim, 0, STEEL.flange, STEEL.rail]);
  rows.push([r, FLOOR + 2, 0, 16, 4, 2 * r, hearthRim, 0, STEEL.flange, STEEL.rail]);
  const { count, pitch, length } = FOUNDRY_HEARTH_LANES;
  for (let i = 1; i < count; i++) {
    rows.push([(i - count / 2) * pitch, FLOOR + 1.7, 0, 6.5, 1.4, length, LEVEL_COLORS.grate, 0, STEEL.flange]);
  }
}

// ---- floor zones and light pools ---------------------------------------------------------------
//
// Paint on the floor is continuous or tape: a bracket at each bay's corners, a dark band and a tape strip at every door
// mouth, tape across the partition gaps and down the freight strip. Never a dashed road line. All flat rows a fraction
// of a WU proud of the plates (never sharing the plate plane), drawn in their own instanced batch.

const PAINT_Y = FLOOR + 0.15;
const PAINT_H = 0.3;
// Each paint class lies on its own layer, so crossing marks never share a plane.
const LAYER = Object.freeze({ outline: 0, lane: 0.12, chevron: 0.24, threshold: 0.36, grate: 0.48, slat: 0.6 });

// Two paints in turn with no bare deck between them: hazard tape. A dash with deck showing reads as a road.
const TAPE = 12;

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

/** The top of every slat grate (die beds and smelter mouth grates): the old grate paint layer's face. */
export const FOUNDRY_GRATE_TOP_Y = PAINT_Y + LAYER.grate + PAINT_H / 2;
/** A press die bed's slat pitch: six open gaps across the throat, one under each tooth of the ram. */
export const FOUNDRY_PRESS_BED_GAPS = 6;
/** A smelter mouth grate's slat pitch, WU. */
const SMELTER_GRATE_PITCH_WU = 92 / 9;

/**
 * The slat grates, hall-local: { kind, id, x, z, alongX, length, depth, gaps }. Slats repeat along `length`
 * (x when alongX), each running across `depth`, with `gaps` real openings between them: a press's die bed across
 * its throat (the ram's teeth come down into its gaps) and the grate in front of every smelter mouth.
 */
function grateRows(plan) {
  const grates = [];
  for (const press of plan.presses) {
    const { x, z } = press.local;
    const alongX = press.yaw % 2 === 0; // the throat (between the columns) runs along x
    grates.push({
      kind: 'press', id: press.id, x, z, alongX,
      length: 2 * (alongX ? press.halfX : press.halfZ), depth: 2 * (alongX ? press.halfZ : press.halfX),
      gaps: FOUNDRY_PRESS_BED_GAPS,
    });
  }
  for (const piece of plan.solids) {
    if (piece.obstacle !== 'smelter') continue;
    const length = piece.halfX * 2;
    grates.push({
      kind: 'smelter', id: piece.id, x: piece.local.x, z: piece.local.z + piece.halfZ + 34, alongX: true,
      length, depth: 44, gaps: Math.round(length / SMELTER_GRATE_PITCH_WU),
    });
  }
  return grates;
}

function floorZoneRows(plan) {
  const rows = [];
  // Striped thresholds show where a body can pass between the two ends of each press, across the ends
  // of its slatted die bed (grateRows).
  for (const press of plan.presses) {
    const { x, z } = press.local;
    const { halfX: hx, halfZ: hz } = press;
    const alongX = hx > hz;
    const tile = 2 * Math.max(hx, hz) / 8;
    for (const side of [-1, 1]) {
      for (let i = 0; i < 8; i++) {
        const t = (i - 3.5) * tile;
        const color = i % 2 ? LEVEL_COLORS.hazardDark : LEVEL_COLORS.hazard;
        rows.push(alongX
          ? [x + t, PAINT_Y + LAYER.slat, z + side * (hz - 2), tile, PAINT_H, 4, color]
          : [x + side * (hx - 2), PAINT_Y + LAYER.slat, z + t, 4, PAINT_H, tile, color]);
      }
    }
  }
  // Bay corners: a bracket at each corner of a working bay.
  for (const bay of FOUNDRY_BAYS) {
    const { hx, hz } = bayExtents(bay);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const cx = bay.x + sx * hx;
      const cz = bay.z + sz * hz;
      rows.push([cx - sx * 30, PAINT_Y + LAYER.outline, cz - sz * 2.5, 60, PAINT_H, 5, LEVEL_COLORS.paint]);
      rows.push([cx - sx * 2.5, PAINT_Y + LAYER.outline + 0.06, cz - sz * 30, 5, PAINT_H, 60, LEVEL_COLORS.paint]);
    }
  }
  // No lane lines across the open floor: the bays, the pools and the doors carry the routes.
  // Door mouths: one solid band at the sill and a strip of tape beyond it.
  for (const door of plan.doors) {
    const alongX = Math.abs(door.along.x) > 0.5;
    const w = door.halfWidth * 2 + 20;
    const y = PAINT_Y + LAYER.chevron;
    const band = door.opening ? LEVEL_COLORS.wornSteel : LEVEL_COLORS.hazardDark;
    const tapeA = door.opening ? LEVEL_COLORS.wornOchre : LEVEL_COLORS.hazard;
    const tapeB = door.opening ? LEVEL_COLORS.wornSteel : LEVEL_COLORS.hazardDark;
    const px = door.local.x + door.normal.x * 12;
    const pz = door.local.z + door.normal.z * 12;
    rows.push(alongX ? [px, y, pz, w, PAINT_H, 10, band] : [px, y, pz, 10, PAINT_H, w, band]);
    const n = Math.floor(w / TAPE);
    for (let k = 0; k < n; k++) {
      const t = (k - (n - 1) / 2) * TAPE;
      const tx = door.local.x + door.normal.x * 28 + door.along.x * t;
      const tz = door.local.z + door.normal.z * 28 + door.along.z * t;
      const hex = k % 2 ? tapeB : tapeA;
      rows.push(alongX ? [tx, y, tz, TAPE, PAINT_H, 10, hex] : [tx, y, tz, 10, PAINT_H, TAPE, hex]);
    }
  }
  // Partition gaps: tape across each opening on both faces.
  for (const gap of FOUNDRY_PARTITION_GAPS) {
    if (gap.c === FOUNDRY_FREIGHT_LANE_Z) continue;
    for (const sx of [-1, 1]) {
      for (const face of [-1, 1]) {
        const x = sx * FOUNDRY_PARTITION_X + face * (D + 22);
        let i = 0;
        for (let t = -gap.h + 10; t + TAPE <= gap.h - 10; t += TAPE, i++) {
          rows.push([x, PAINT_Y + LAYER.threshold, gap.c + t + TAPE / 2, 10, PAINT_H, TAPE, i % 2 ? LEVEL_COLORS.hazardDark : LEVEL_COLORS.paint]);
        }
      }
    }
  }
  // The freight strip's two edges.
  for (let x = -HX + 36, i = 0; x <= HX - 36; x += TAPE, i++) {
    for (const s of [-1, 1]) {
      rows.push([x, PAINT_Y + LAYER.threshold, FOUNDRY_FREIGHT_LANE_Z + s * (FOUNDRY_FREIGHT_STRIP_HALF + 6), TAPE, PAINT_H, 5,
        i % 2 ? LEVEL_COLORS.hazardDark : LEVEL_COLORS.hazard]);
    }
  }
  for (const machine of plan.machines) {
    if (machine.kind === 'press') continue;
    const { x, z, halfX: hx, halfZ: hz } = machine;
    const stripe = machine.kind === 'hearth' ? LEVEL_COLORS.wornOchre : LEVEL_COLORS.hazard;
    const dark = machine.kind === 'hearth' ? LEVEL_COLORS.wornSteel : LEVEL_COLORS.hazardDark;
    for (const side of [-1, 1]) {
      dashedLine(rows, 0.72, x - hx, z + side * hz, x + hx, z + side * hz, 5, 7, 0, stripe, dark);
      dashedLine(rows, 0.74, x + side * hx, z - hz + 3, x + side * hx, z + hz - 3, 5, 7, 0, stripe, dark);
    }
  }
  // Paint needs a plate to lie on: none of it hangs over an open channel.
  return rows.filter(([x, , z, w, , d]) => foundryOverChannel(x, z, w / 2, d / 2) < 0.25);
}

/** Where the two bars of a lamp's cage cross it, as shares of its length. Its middle stays clear. */
export const FOUNDRY_LAMP_CAGE = [0.27, 0.73];

/**
 * Build every static row of the level once. `doors` returns the dynamic seats the set animates
 * (leaf rows and lamp rows per door, hall-local).
 */
export function buildFoundryLevelRows(plan = FOUNDRY_LEVEL_PLAN) {
  const blocks = [];
  const lamps = [];
  const openings = [];
  const billetRanges = [];
  const breaches = [];
  const props = { racks: [], gantries: [], trusses: [], cargo: [] };
  for (const piece of plan.solids) {
    if (piece.hallPiece === 'obstacle') {
      const start = blocks.length;
      if (piece.breach) {
        (piece.breach.column ? crackedColumnRows : patchedSteelRows)(piece, blocks);
        breaches.push({ piece, start, end: blocks.length });
      } else obstacleRows(piece, blocks, lamps, props);
      if (piece.breach) billetRanges.push([start, blocks.length]);
    } else if (piece.hallPiece !== 'gatehouse') wallRows(piece, blocks);
  }
  const roof = [];
  gatehouseRows(blocks, lamps, roof);
  for (const door of plan.doors) doorRows(door, blocks, openings);
  outsideRows(blocks, lamps);
  freightRows(blocks);
  hearthRows(blocks);
  // Amber markers along the side and partition walls (the top wall's cap is under the far works skyline's sky).
  for (const sx of [-1, 1]) for (let z = -HZ + 80; z < HZ; z += 160) {
    lamps.push([sx * (HX + D), FOUNDRY_WALL_TOP_Y.east + 1, z, 5, 2, 18]);
    lamps.push([sx * FOUNDRY_PARTITION_X, FOUNDRY_WALL_TOP_Y.partition + 1, z, 5, 2, 18]);
  }
  const paint = floorZoneRows(plan);
  const grates = grateRows(plan);
  // Every lit lens gets a dark housing under it, in the same machinery batch: a bare emissive card
  // on a machine top or the floor read as a coloured marker, not as a lamp. Its top laps 0.1 into
  // the lens (hidden by it) and stands 0.1 off any surface plane, so no two faces share a plane.
  // One on a partition's cap sits in a bolted pan under two bars, like the lamps in the deck: its housing alone was flush
  // with the cap, which left a bare card on the plate. In a gap between partitions there is no cap to bolt it to.
  const seated = new Set(lamps.filter(([x, , z, , , d]) => plan.solids.some(({ side, local, halfWidth }) => (
    side === 'partition_w' || side === 'partition_e') && local.x === x && Math.abs(z - local.z) + d / 2 <= halfWidth)));
  for (const [x, y, z, w, h, d] of seated) {
    for (const share of FOUNDRY_LAMP_CAGE) blocks.push([x, y + h / 2 + 0.05, z + (share - 0.5) * d, w + 4, 0.7, 1.6,
      LEVEL_COLORS.buttress, 0, STEEL.rail, STEEL.rail]);
  }
  for (const lamp of lamps) {
    const [x, y, z, w, h, d] = lamp;
    if (seated.has(lamp)) blocks.push([x, y - h / 2 + 0.2, z, w + 7, 1.4, d + 8, LEVEL_COLORS.wallDark, 0, STEEL.flange, STEEL.rail]);
    else blocks.push([x, y - h / 2 - 1.1, z, w + 3.2, 2.4, d + 3.2, LEVEL_COLORS.wallDark]);
  }
  return { blocks, lamps, openings, props, paint, grates, roof, billetRanges, breaches };
}
