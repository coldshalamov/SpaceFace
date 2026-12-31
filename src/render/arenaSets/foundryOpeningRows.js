// What the staged Foundry's two breaks leave behind, as steel: the fuel wall's plates, the freight door's two leaves
// and its three straps. foundryOpenings.js throws them. Nothing here is solid, so everything comes to rest flat:
// lower than the keel of a ship in flight, off the rail and clear of the hall's own steel.
//
// A piece is a few boxes that move as one. Its own frame is the one it rests in: y 0 is the deck, x 0 the edge it
// falls over, and what faces up at rest is what the pilot sees for the rest of the level. Hall-local, as everywhere.
import * as THREE from 'three';
import { FOUNDRY_FLOOR_TOP_Y, FOUNDRY_WALL_HALF_DEPTH } from '../../data/foundryHall.js';
import { FOUNDRY_WALLS } from '../../data/foundryStages.js';
import { FOUNDRY_DOOR_STRAPS } from './foundryInnerWallRows.js';
import { LEVEL_COLORS } from './foundryLevelArchitecture.js';
import { STEEL } from './foundrySteelSheet.js';

const FLOOR = FOUNDRY_FLOOR_TOP_Y;
const D = FOUNDRY_WALL_HALF_DEPTH;
const FUEL = FOUNDRY_WALLS.find(wall => wall.id === 'fuel_wall');
const DOOR = FOUNDRY_WALLS.find(wall => wall.id === 'west_freight');
const UPRIGHT = Math.PI / 2;
const OCHRE = 0xa9742c;

// [x, y, z, w, h, d, hex, top island, side island, yaw, bend, fold]. The rolled island is laid in hall space and
// would swim over moving steel, so no box here wears it. `fold`: how far the casing stood open before it fell.
// `grow`: this one spans the casing, and folds down with it.
const box = (x, y, z, w, h, d, hex, top, side = STEEL.flange, yaw = 0, bend = 0, fold = 0) =>
  ({ x, y, z, w, h, d, hex, top, side, yaw, bend, fold });

/** One length of the fuel wall's skin: a plate with its ribs, its top bent over, and one end torn into teeth. */
function plate(width, torn) {
  const { wallDark, cap, rib, edge } = LEVEL_COLORS;
  const parts = [
    box(-22, 4, 0, 44, 3.6, width, wallDark, STEEL.shutter),
    box(-54, 5, 0, 22, 3.4, width - 3, wallDark, STEEL.flange, STEEL.flange, 0, -0.1),
    box(-64, 6.4, 0, 6, 6, width - 7, cap, STEEL.rail, STEEL.rail),
    box(-4, 6.6, 0, 7, 2.4, width - 2, cap, STEEL.rail, STEEL.rail),
  ];
  for (const side of [-1, 1]) parts.push(box(-27, 6.6, side * width * 0.27, 40, 2.4, 5, rib, STEEL.column));
  // A square plate set corner out: half of it shows, as one clean tooth.
  [[-9, 13], [-24, 9], [-42, 15]].forEach(([x, size]) =>
    parts.push(box(x, 4, torn * (width / 2 - 0.5), size, 3.2, size, edge, STEEL.flange, STEEL.rail, Math.PI / 4)));
  return parts;
}

// Where the eight lengths come to rest: [x of the foot, z, yaw]. The two that stood over the rail go to its sides.
const PLATES = [
  [-690, 486, 0.1], [-764, 548, -0.22], [-694, 618, 0.17], [-776, 640, -0.4],
  [-706, 708, -0.1], [-782, 890, 0.2], [-692, 886, -0.08], [-872, 908, -0.16],
];
// The skin on the far side goes to pieces: [x, z, yaw, length, width] at rest.
const SHARDS = [
  [-824, 492, 0.7, 26, 15], [-858, 562, 2.1, 17, 22], [-866, 600, 1.2, 14, 10], [-884, 528, 0.2, 30, 12],
  [-866, 662, 2.6, 24, 18], [-912, 612, 1.5, 15, 12], [-818, 714, 0.5, 16, 11], [-940, 690, 0.9, 27, 13],
  [-884, 740, 2.9, 13, 9], [-958, 856, 1.1, 14, 10], [-972, 906, 0.3, 28, 16], [-1008, 940, 2.2, 17, 13],
  [-956, 954, 1.7, 22, 12], [-748, 954, 0.6, 15, 11],
];

function fuelPieces() {
  const length = 2 * FUEL.half / PLATES.length;
  const pieces = PLATES.map(([x, z, yaw], i) => ({
    boxes: plate(length - 4, i % 2 ? 1 : -1),
    from: { x: FUEL.x + D - 8, y: FLOOR, z: FUEL.z - FUEL.half + (i + 0.5) * length, tilt: -UPRIGHT, yaw: 0 },
    to: { x, z, yaw }, skid: 16, flight: 0.5 + (i % 3) * 0.03, hop: 7 + (i % 3) * 5, spin: 0, bite: 1.6,
  }));
  SHARDS.forEach(([x, z, yaw, long, wide], i) => pieces.push({
    boxes: [
      box(0, 3.8, 0, long, 2.6, wide, LEVEL_COLORS.wallDark, i % 3 ? STEEL.flange : STEEL.shutter),
      box(long / 2, 3.8, wide * 0.1, wide * 0.6, 2.4, wide * 0.6, LEVEL_COLORS.edge, STEEL.flange, STEEL.rail, Math.PI / 4),
    ],
    from: { x: FUEL.x - D + 2, y: FLOOR + 14 + (i * 23) % 46, z: Math.min(FUEL.z + FUEL.half - 14, Math.max(FUEL.z - FUEL.half + 14, z + (z - DOOR.z) * -0.12)),
      tilt: -UPRIGHT, yaw: 0 },
    to: { x, z, yaw }, skid: 22, flight: 0.46 + (i % 5) * 0.06, hop: 22 + (i * 11) % 25, spin: -(1 + i % 2), bite: 1,
  }));
  return pieces;
}

/** Height of a leaf, and half its width: the headlamp's shadows are cast by these. */
export const FOUNDRY_LEAF = Object.freeze({ height: 68, half: 43 });

/** One leaf of the freight door. It falls on its face, so its back is what stays in sight. */
function leaf(side) {
  const { half, height } = FOUNDRY_LEAF;
  const fold = 2 * D - 10;
  const { leaf: skin, cap, buttress } = LEVEL_COLORS;
  const mid = height / 2;
  const back = (x, y, z, w, h, d, hex, top, sides) => box(x, y, z, w, h, d, hex, top, sides, 0, 0, fold);
  const parts = [
    box(mid, 1.5, 0, height, 3, 2 * half, skin, STEEL.shutter, STEEL.rail),
    back(mid, 4.4, 0, height - 2, 2.8, 2 * half - 2, skin, STEEL.shutter, STEEL.rail),
    back(12, 6, 0, 8, 1, 2 * half - 14, OCHRE, STEEL.toothOchre, STEEL.toothOchre),
    // The casing's top and its inner edge, so that until it falls it is one thick leaf and not two skins.
    { ...box(height - 2, 3, 0, 3.4, 5, 2 * half - 0.4, cap, STEEL.rail, STEEL.rail), grow: fold },
    { ...box(mid, 3, -side * (half - 1.6), height - 6, 5, 3, cap, STEEL.rail, STEEL.rail), grow: fold },
    // What is left of a strap, still bolted on.
    back(height - 12, 7.2, side * 17, 24, 1.8, 15, OCHRE, STEEL.strap, STEEL.rail),
  ];
  for (const end of [-1, 1]) {
    parts.push(back(mid, 6.4, end * (half - 4), height - 3, 2, 6, cap, STEEL.rail, STEEL.rail));
    parts.push(back(mid + end * (mid - 4), 6.5, 0, 6, 2, 2 * half - 3, cap, STEEL.rail, STEEL.rail));
    for (const z of [-1, 1]) parts.push(back(mid + end * (mid - 5), 7.6, z * (half - 5), 9, 1.8, 9, buttress, STEEL.hub, STEEL.rail));
  }
  return parts;
}

const leafPiece = side => ({
  side, boxes: leaf(side),
  from: { x: DOOR.x + D, y: FLOOR, z: DOOR.z + side * (FOUNDRY_LEAF.half + 3.2), tilt: UPRIGHT, yaw: 0 },
  // Thrown apart by the stamp, so the rail lies clear between them.
  to: { x: DOOR.x + D + 14, z: DOOR.z + side * (FOUNDRY_LEAF.half + 42), yaw: side * -0.05 },
});

// Each strap's band tears in two: one half flies into the yard, the other back over the empty berth. [x, z, yaw]
const BANDS = [
  [[-1012, 718, 0.8], [-1240, 668, 2.2]],
  [[-996, 744, 2.4], [-1222, 730, 0.5]],
  [[-1012, 858, 1.3], [-1236, 860, 2.8]],
];
const bandPieces = k => BANDS[k].map(([x, z, yaw], i) => {
  const way = i ? -1 : 1;
  return {
    boxes: [
      box(0, 3.6, 0, 24, 2.4, 14, OCHRE, STEEL.strap, STEEL.rail),
      box(way * 15, 5.4, 0, 12, 2.2, 13, OCHRE, STEEL.strap, STEEL.rail, 0, way * 0.42),
    ],
    from: { x: DOOR.x + way * 13, y: FLOOR + 69, z: DOOR.z + FOUNDRY_DOOR_STRAPS[k], tilt: 0, yaw: 0 },
    to: { x, z, yaw }, skid: 18, flight: 0.52 + k * 0.04, hop: 26, spin: -way * (1 + i), bite: 1,
  };
});

/** The hall's plain box with its underside left on, for steel that turns over in the air. */
export function buildTumblingBox() {
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  geometry.deleteAttribute('uv');
  geometry.computeBoundingBox();
  geometry.name = 'sf-foundry-tumbling-box';
  return geometry;
}

let built = null;
/**
 * Every piece, built once and shared: { fuel, leaves, straps: [k] }, and `rows`, one for each box in the order the
 * pieces are listed. Every piece knows its first row and how far it goes at the most.
 */
export function foundryOpeningPieces() {
  if (built) return built;
  const fuel = fuelPieces(), leaves = [leafPiece(-1), leafPiece(1)], straps = FOUNDRY_DOOR_STRAPS.map((_, k) => bandPieces(k));
  const rows = [];
  for (const piece of [...fuel, ...leaves, ...straps.flat()]) {
    piece.first = rows.length;
    for (const { hex, top, side } of piece.boxes) rows.push([0, 0, 0, 1, 1, 1, hex, 0, top, side]);
  }
  return built = { fuel, leaves, straps, rows };
}
