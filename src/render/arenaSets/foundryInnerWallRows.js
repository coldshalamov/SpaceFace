// The staged Foundry's inner walls (src/data/foundryHall.js, foundryInnerWalls), drawn. A pilot has to tell
// three kinds apart from the play camera, which looks nearly straight down, so most of what it sees of a wall
// is its top:
//   solid    the hall's own wall kit: one flat, closed cap
//   asleep   a gate: two rails with a dark trough between them, and locking bars across the trough
//   live     the same gate with its bars drawn back and light in the trough, at its seams, under its foot,
//            round its ends and out over the deck
// A gate that opens but that no pilot can break keeps its bars across while it is lit.
//
// Every row carries a tag that says when it shows. foundryInnerWalls.js reads the tags and the simulation's word.
// Rows are hall-local, as in foundryLevelArchitecture.js.
import * as THREE from 'three';
import { FOUNDRY_FLOOR_TOP_Y, FOUNDRY_WALL_HALF_DEPTH, FOUNDRY_WEIGHBRIDGE_SHUTTER, foundryInnerWalls } from '../../data/foundryHall.js';
import { FOUNDRY_WALLS } from '../../data/foundryStages.js';
import { STEEL } from './foundrySteelSheet.js';
import { LEVEL_COLORS, wallRows } from './foundryLevelArchitecture.js';

const FLOOR = FOUNDRY_FLOOR_TOP_Y;
const D = FOUNDRY_WALL_HALF_DEPTH;
const DOOR = 'west_freight';

// Fire stands behind the fuel store and the Maw's own entrance. The others have a headlamp behind them.
const FIRE = 0xff7a2e;
const LAMP = 0xc8dcff;
const GLOW = { fuel_wall: FIRE, west_middle: FIRE };
const AMBER = 0xb0702a;
const RECESS = 0x15181a;
const STRAP = 0xa9742c;
const SCRATCH = 0xa8a294;

/** One stretch of a gate between two locking bars, WU. */
const PITCH = 45;
/** Where the freight door's straps cross it, along the wall from its middle, in the order they are numbered. */
export const FOUNDRY_DOOR_STRAPS = Object.freeze([-62, 0, 62]);
/** How far a live gate's light reaches over the deck. */
const SPILL_WU = 54;

function buildRows() {
  const steel = [], lights = [], fans = [];
  // One tag a row: the wall it belongs to (null: it stands as long as the level does) and what shows it.
  const steelTags = [], lightTags = [], fanTags = [];
  /** S10 tips the door's own rows: { name: [first steel row, end) }. */
  const parts = {};

  function gate(id, x, z, half, top) {
    const door = id === DOOR;
    const glow = GLOW[id] ?? LAMP;
    const put = (rows, tags, show, a, y, c, along, height, across, hex, yaw, topSteel, sideSteel, strap) => {
      rows.push([x + c, y, z + a, across, height, along, hex, yaw, topSteel, sideSteel]);
      tags.push({ wall: id, show, strap });
    };
    const bar = (show, a, y, c, along, height, across, hex, topSteel = 0, sideSteel = 0, yaw = 0, strap = -1) =>
      put(steel, steelTags, show, a, y, c, along, height, across, hex, yaw, topSteel, sideSteel, strap);
    const light = (show, a, y, c, along, height, across, strap = -1, hot = false) => {
      put(lights, lightTags, show, a, y, c, along, height, across, glow, 0, 0, 0, strap);
      if (hot) lightTags[lightTags.length - 1].gain = HOT;
    };
    const spill = (show, a, side, width, spread, strength, strap = -1) => {
      fans.push({ x: x + side * (D + 1), z: z + a, side, width, spread, hex: glow, strength });
      fanTags.push({ wall: id, show, strap });
    };
    const leaf = (from, to) => {
      const mid = (from + to) / 2, length = to - from;
      // The core fills the solid. Everything on it is a plate, a rail or a light.
      bar('stands', mid, (FLOOR - 6 + top - 10.5) / 2, 0, length, top - 10.5 - FLOOR + 6, 2 * D - 3.2, RECESS);
      const count = Math.max(1, Math.round(length / PITCH));
      const pitch = length / count;
      for (const side of [-1, 1]) {
        bar('stands', mid, top - 2.5, side * (D - 3.5), length - 5, 5, 11, LEVEL_COLORS.cap);
        bar('stands', mid, FLOOR + 7.5, side * (D + 0.4), length - 4, 3, 2.4, LEVEL_COLORS.wallDark, STEEL.flange, STEEL.rail);
        for (let i = 0; i < count; i++) {
          bar('stands', from + (i + 0.5) * pitch, (FLOOR + 6 + top - 4) / 2, side * (D - 0.8), pitch - 5, top - 10 - FLOOR, 1.6,
            LEVEL_COLORS.wallDark, STEEL.rolled, STEEL.shutter);
          spill('lit', from + (i + 0.5) * pitch, side, pitch - 8, 4, 0.48);
        }
      }
      for (const end of [from + 7.5, to - 7.5]) bar('stands', end, top - 3, 0, 8, 7, 2 * D - 1, LEVEL_COLORS.rib, STEEL.flange, STEEL.rail);
      for (let i = 0; i < count; i++) {
        light('lit', from + (i + 0.5) * pitch, top - 9.6, 0, pitch - 9, 2, 13);
        if (i === 0) continue;
        const seam = from + i * pitch;
        light('lit', seam, (FLOOR + 6 + top - 6) / 2, 0, 2.6, top - 12 - FLOOR, 2 * D - 1.4);
        bar('locked', seam, top - 3.4, 0, 8, 5, 2 * D - 12, LEVEL_COLORS.rib, STEEL.strap, STEEL.rail);
        bar('locked', seam, top - 0.4, 0, 14, 2.6, 14, LEVEL_COLORS.buttress, STEEL.hub, STEEL.rail);
      }
      light('lit', mid, FLOOR + 2.6, 0, length - 2, 3, 2 * D + 4);
    };

    if (door) {
      // Two leaves that meet at a crack over the rails. Each leaf ends 2.5 short of the middle.
      for (const [name, from, to] of [['leaf_low', -half, -2.5], ['leaf_high', 2.5, half]]) {
        const start = steel.length;
        leaf(from, to);
        parts[name] = [start, steel.length];
      }
      bar('stands', 0, (FLOOR - 6 + top - 4) / 2, 0, 5, top + 2 - FLOOR, 2 * D - 3.6, RECESS);
      light('lit', 0, (FLOOR + top + 0.6) / 2, 0, 3, top + 0.6 - FLOOR, 2 * D - 1, -1, true);
      for (const side of [-1, 1]) spill('lit', 0, side, 7, 17, 1.2);
      FOUNDRY_DOOR_STRAPS.forEach((a, k) => {
        // Whole: a broad band over the top and down both faces, bolted at the edges.
        let start = steel.length;
        bar('held', a, top + 1.2, 0, 15, 2.4, 2 * D + 5, STRAP, STEEL.strap, STEEL.rail, 0, k);
        const foot = k === 1 ? 16 : FLOOR + 12;
        for (const side of [-1, 1]) {
          bar('held', a, (foot + top + 2) / 2, side * (D + 1.2), 15, top + 2 - foot, 2.6, STRAP, STEEL.strap, STEEL.toothOchre, 0, k);
          bar('held', a, top + 3.4, side * (D - 7), 19, 2.2, 7, LEVEL_COLORS.buttress, STEEL.hub, STEEL.rail, 0, k);
        }
        parts[`strap_${k}`] = [start, steel.length];
        // Snapped: two torn ends twisted out of line, and the slot the band covered stands open.
        start = steel.length;
        for (const side of [-1, 1]) {
          const twist = side * (k === 1 ? -0.55 : 0.5);
          bar('snapped', a + side * 5, top + 1.6, side * (D - 6), 12, 2.4, 13, STRAP, STEEL.strap, STEEL.rail, twist, k);
          bar('snapped', a + side * 9, top + 4, side * (D - 11), 6, 2.2, 9, STRAP, 0, STEEL.rail, twist * 2, k);
          bar('snapped', a - side * 3, FLOOR + 22, side * (D + 0.4), 13, 18, 2.6, STRAP, STEEL.strap, STEEL.toothOchre, side * 0.12, k);
        }
        bar('snapped', a, top + 0.1, 0, 11, 0.8, 2 * D - 1.6, RECESS, 0, 0, 0, k);
        parts[`stub_${k}`] = [start, steel.length];
        light('snappedLit', a, (FLOOR + 8 + top + 1.3) / 2, 0, 6, top - 6.7 - FLOOR, 2 * D + 0.4, k, true);
        for (const side of [-1, 1]) spill('snappedLit', a, side, 14, 14, 1.2, k);
      });
    } else leaf(-half, half);
    // Light leaks round both ends of a live gate, where it meets the hall.
    for (const end of [-1, 1]) light('lit', end * (half - 1.1), (FLOOR + top + 0.5) / 2, 0, 1.8, top + 0.5 - FLOOR, 2 * D - 0.6);
  }

  const gates = new Map();
  const solid = piece => {
    const start = steel.length;
    wallRows(piece, steel, true);
    // The hall marks its solid walls with small amber lamps. So do these.
    if (Math.max(piece.halfX, piece.halfZ) > 60 && piece.side !== 'partition_w' && piece.side !== 'partition_e') {
      const { x, z } = piece.local;
      const alongX = piece.halfX > piece.halfZ;
      steel.push([x, piece.top + 0.7, z, alongX ? 21 : 8, 1.4, alongX ? 8 : 21, LEVEL_COLORS.wallDark, 0, 0, 0]);
      lights.push([x, piece.top + 1.6, z, alongX ? 16 : 3.4, 1.4, alongX ? 3.4 : 16, AMBER, 0, 0, 0]);
      lightTags.push({ wall: piece.wallId, show: 'stands', strap: -1 });
    }
    while (steelTags.length < steel.length) steelTags.push({ wall: piece.wallId, show: 'stands', strap: -1 });
    parts[piece.id] = [start, steel.length];
  };
  const opens = new Set([FOUNDRY_WEIGHBRIDGE_SHUTTER, ...FOUNDRY_WALLS.filter(wall => wall.stage != null).map(wall => wall.id)]);
  for (const piece of foundryInnerWalls()) {
    if (!opens.has(piece.wallId)) { solid(piece); continue; }
    if (!gates.has(piece.wallId)) gates.set(piece.wallId, []);
    gates.get(piece.wallId).push(piece);
  }
  for (const [id, pieces] of gates) {
    // Between the jambs: a plate's solid runs a hair into the wall beside it, its picture does not.
    const from = Math.min(...pieces.map(piece => piece.local.z - piece.halfZ)) + 2;
    const to = Math.max(...pieces.map(piece => piece.local.z + piece.halfZ)) - 2;
    const start = steel.length;
    gate(id, pieces[0].local.x, (from + to) / 2, (to - from) / 2, pieces[0].top);
    parts[id] = [start, steel.length];
  }

  // The Weighbridge's scratches: the crews before him counted something here. Fours and a stroke across,
  // on the top of the long wall, down its face, on the plates in front of it. Whoever did the last one stopped at two.
  const start = steel.length;
  const wall = foundryInnerWalls().find(piece => piece.id === 'foundry_inner_weighbridge_high_1');
  const face = wall.local.z - D;
  const stroke = (x, y, z, w, h, d, yaw = 0) => steel.push([x, y, z, w, h, d, SCRATCH, yaw, 0, 0]);
  const tally = (x, z, y, length, count = 5) => {
    const pitch = length * 0.3;
    for (let i = 0; i < Math.min(4, count); i++) {
      const lean = ((i * 7 + Math.round(x)) % 5 - 2) * 0.045;
      stroke(x - (i - 1.5) * pitch, y, z + ((i * 5 + Math.round(x)) % 3 - 1), length * 0.09, 0.5, length, lean);
    }
    if (count === 5) stroke(x, y + 0.2, z, length * 0.09, 0.5, length * 1.35, 1.02);
  };
  [-1190, -1232, -1302, -1342, -1382, -1420, -1488].forEach((x, i) => tally(x, face + 25 + (i % 2) * 3, wall.top + 0.1, 25, i === 6 ? 2 : 5));
  [-1206, -1240, -1276].forEach(x => tally(x, face - 24, FLOOR + 0.2, 17));
  for (let i = 0; i < 9; i++) if (i !== 4) stroke(-1330 - i * 5.5, 0 - (i % 3), face - 3.6, 1.7, 13, 0.8);
  while (steelTags.length < steel.length) steelTags.push({ wall: null, show: 'stands', strap: -1 });
  parts.tallies = [start, steel.length];
  return { steel, steelTags, lights, lightTags, fans, fanTags, parts };
}

let built = null;
/** Every row the staged level can ask for, in every state, built once and shared. Read only. */
export function foundryInnerWallRows() { return built ??= buildRows(); }

const inGap = (row, wall, reach) => Math.abs(row[0] - (Math.abs(wall.x) > 2000 ? wall.x + Math.sign(wall.x) * D : wall.x)) < reach
  && Math.abs(row[2] - wall.z) < wall.half;
/**
 * What the plain hall leaves in a gap that a wall of the level fills: `lamp` says so of an amber lamp hung in a
 * gap that will open (amber marks a solid wall), `tape` of threshold tape before a plate that never does.
 */
export const foundryGapMark = {
  lamp: row => row[1] > 40 && FOUNDRY_WALLS.some(wall => wall.stage != null && inGap(row, wall, D)),
  tape: row => row[3] === 10 && FOUNDRY_WALLS.some(wall => wall.stage == null && inGap(row, wall, 2 * D)),
};

/**
 * How bright the light in a live gate is. The hall blooms from 1.0, so a long strip stays a hair under it. Only the
 * freight door's crack and the slots its straps leave go over (HOT).
 */
const LIGHT_GAIN = 1.15;
const HOT = 1.5;

/** The light strips' own box: no underside, a bright top and dimmer sides. */
export function buildInnerLightBox(simpleBox) {
  const geometry = simpleBox.clone();
  const { normal } = geometry.attributes;
  const colors = new Float32Array(normal.count * 3);
  for (let i = 0; i < normal.count; i++) colors.fill(LIGHT_GAIN * (normal.getY(i) > 0.5 ? 1 : 0.75), i * 3, i * 3 + 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.name = 'sf-foundry-inner-light';
  return geometry;
}

// Across a fan: at the wall, a third of the way out, and where it dies. [reach, share of its spread, strength]
// The fans of one gate only just meet at their far edge, so they never cross into brighter wedges.
export const INNER_FAN = [[0, 0, 0.6], [0.34, 0.34, 0.2], [1, 1, 0]];
export const INNER_FAN_VERTS = INNER_FAN.length * 2;
/** Light on the deck in front of a live gate: one geometry, a fan for every seam and strap, dark until lit. */
export function buildInnerSpillGeometry() {
  const { fans } = foundryInnerWallRows();
  const positions = new Float32Array(fans.length * INNER_FAN_VERTS * 3);
  const colors = new Float32Array(fans.length * INNER_FAN_VERTS * 4);
  const index = [];
  const color = new THREE.Color();
  fans.forEach((fan, i) => {
    color.setHex(fan.hex);
    INNER_FAN.forEach(([reach, wider], k) => [-1, 1].forEach((end, e) => {
      const v = i * INNER_FAN_VERTS + k * 2 + e;
      positions.set([fan.x + fan.side * reach * SPILL_WU, FLOOR + 1.3, fan.z + end * (fan.width / 2 + wider * fan.spread)], v * 3);
      colors.set([color.r, color.g, color.b, 0], v * 4);
    }));
    for (let k = 0; k < INNER_FAN.length - 1; k++) {
      const a = i * INNER_FAN_VERTS + k * 2;
      index.push(...(fan.side > 0 ? [a, a + 1, a + 2, a + 1, a + 3, a + 2] : [a, a + 2, a + 1, a + 1, a + 2, a + 3]));
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4).setUsage(THREE.DynamicDrawUsage));
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  geometry.name = 'sf-foundry-inner-spill';
  return geometry;
}
