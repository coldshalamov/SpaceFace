// The staged Foundry's inner walls (src/data/foundryHall.js, foundryInnerWalls), drawn. A pilot has to tell
// three kinds apart from the play camera, which looks nearly straight down, so most of what it sees of a wall
// is its top:
//   solid    the hall's own wall kit: one flat, closed cap
//   asleep   a gate: two rails with a dark trough between them, and locking bars across the trough
//   live     the same gate with its bars drawn back and light from deep inside it: hot along the bottom of the
//            trough and dark toward its steel, at its seams, round its ends, on the rims beside it, and out over the deck
// A gate that opens but that no pilot can break keeps its bars across while it is lit.
// The Weighbridge's shutter moves, so it is foundryShutter.js' to draw.
//
// Every row carries a tag that says when it shows. foundryInnerWalls.js reads the tags and the simulation's word.
// Rows are hall-local, as in foundryLevelArchitecture.js.
import * as THREE from 'three';
import { FOUNDRY_FLOOR_TOP_Y, FOUNDRY_WALL_HALF_DEPTH, FOUNDRY_WEIGHBRIDGE_SHUTTER, foundryInnerWalls } from '../../data/foundryHall.js';
import { FOUNDRY_WALLS } from '../../data/foundryStages.js';
import { foundryDeckLampFrames } from './foundryDeckLamps.js';
import { STEEL } from './foundrySteelSheet.js';
import { LEVEL_COLORS, wallRows } from './foundryLevelArchitecture.js';

const FLOOR = FOUNDRY_FLOOR_TOP_Y;
const D = FOUNDRY_WALL_HALF_DEPTH;
const DOOR = 'west_freight';

// Fire stands behind the fuel store and the Maw's own entrance. The others have a headlamp behind them.
const FIRE = 0xff7a2e;
const LAMP = 0xc8dcff;
const GLOW = { fuel_wall: FIRE, west_middle: FIRE };
/**
 * The colour of light that is `heat` strong. It is nowhere one flat colour: the core runs to white, and what is left
 * at the edge is deep red from a fire and cold blue from a lamp.
 */
export function fireLight(heat, out, i) {
  out[i] = 1.5 * heat;
  out[i + 1] = 0.6 * heat ** 1.45;
  out[i + 2] = 0.13 * heat ** 2.3;
}
export function lampLight(heat, out, i) {
  out[i] = 0.8 * heat ** 1.25;
  out[i + 1] = heat ** 1.12;
  out[i + 2] = 1.25 * heat;
}
/** Uneven, and always the same: 0 to 1 for the `i`th thing of its kind. */
const uneven = i => { const v = Math.sin(i * 127.1 + 11.7) * 43758.5453; return v - Math.floor(v); };
const AMBER = 0xb0702a;
const RECESS = 0x15181a;
const STRAP = 0xa9742c;
const SCRATCH = 0xa8a294;

/** One stretch of a gate between two locking bars, WU. */
const PITCH = 45;
/** Where the freight door's straps cross it, along the wall from its middle, in the order they are numbered. */
export const FOUNDRY_DOOR_STRAPS = Object.freeze([-62, 0, 62]);
/** How lamplight dies away in the trough on both sides of the gap it comes through: [WU from it, strength]. */
const GAP = [[-19, 0.04], [-7, 0.3], [0, 0.85], [7, 0.3], [19, 0.04]];
/** How far a live gate's light reaches over the deck, and how it dies away: [share of the reach, strength]. */
const SPILL_WU = 54;
const SPILL = [[0, 1], [0.2, 0.5], [0.52, 0.14], [1, 0]];
/** Over the rails, which stand 3 high, so they are lit with the deck. */
const SPILL_Y = FLOOR + 3.3;

function buildRows() {
  const steel = [], lights = [];
  // One tag a row: the wall it belongs to (null: it stands as long as the level does) and what shows it.
  const steelTags = [], lightTags = [];
  // The soft light: sheets of vertices, each with a tag of its own. `lit` is their colour while they show.
  const glow = { position: [], lit: [], uv: [], index: [], tags: [] };
  /** S10 tips the door's own rows: { name: [first steel row, end) }. */
  const parts = {};

  function gate(id, x, z, half, top) {
    const door = id === DOOR;
    const hue = GLOW[id] ?? LAMP, colour = hue === FIRE ? fireLight : lampLight;
    const put = (rows, tags, show, a, y, c, along, height, across, hex, yaw, topSteel, sideSteel, strap) => {
      rows.push([x + c, y, z + a, across, height, along, hex, yaw, topSteel, sideSteel]);
      tags.push({ wall: id, show, strap });
    };
    const bar = (show, a, y, c, along, height, across, hex, topSteel = 0, sideSteel = 0, yaw = 0, strap = -1) =>
      put(steel, steelTags, show, a, y, c, along, height, across, hex, yaw, topSteel, sideSteel, strap);
    const light = (show, a, y, c, along, height, across, gain = 0.55 + 0.45 * uneven(lights.length), strap = -1) => {
      put(lights, lightTags, show, a, y, c, along, height, across, hue, 0, 0, 0, strap);
      lightTags[lightTags.length - 1].gain = gain;
    };
    /**
     * A sheet of light `rows` by `cols`. `at(r, c)` is one corner: [across, height, along, lift, heat], where `lift` is
     * how much brighter it makes the steel under it and `heat` the light it adds of its own.
     */
    const sheet = (show, rows, cols, at, { strap = -1, molten = false } = {}) => {
      const first = glow.position.length / 3, corners = [];
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const [across, y, along, lift, heat] = at(r, c);
        corners.push([across, y, along]);
        glow.position.push(x + across, y, z + along);
        colour(heat, glow.lit, glow.lit.length);
        glow.lit.push(1 + lift);
        // Behind the fire walls the hearth's own molten texture moves in the light (foundrySet.js, useLampTint),
        // drawn out along the trough.
        glow.uv.push(molten && hue === FIRE ? 8 + across / 34 : 0, molten && hue === FIRE ? (z + along) / 130 : 0);
      }
      // It faces up, or out from the wall's face it hangs on.
      const [o, p, q] = [corners[0], corners[1], corners[cols]].map(corner => new THREE.Vector3(...corner));
      const normal = p.sub(o).cross(q.sub(o));
      const turned = Math.abs(normal.y) > 1e-6 ? normal.y < 0 : normal.x * o.x < 0;
      for (let r = 1; r < rows; r++) for (let c = 1; c < cols; c++) {
        const v = first + r * cols + c, a = v - cols - 1;
        glow.index.push(...(turned ? [a, v - 1, a + 1, a + 1, v - 1, v] : [a, a + 1, v - 1, a + 1, v, v - 1]));
      }
      glow.tags.push({ wall: id, show, strap, first, end: glow.position.length / 3 });
    };
    /** Light on the deck out of one hole at `a`, as wide as `wide` at its foot, soft on both sides. */
    const pool = (show, a, side, wide, strength, strap = -1) => sheet(show, SPILL.length, 5, (r, c) => {
      const [reach, left] = SPILL[r], across = (c - 2) / 2, power = strength * left * [0, 0.55, 1, 0.55, 0][c];
      return [side * (D + 1 + reach * SPILL_WU), SPILL_Y, a + across * (wide + reach * 22), 2.8 * power, 0.22 * power];
    }, { strap });
    /**
     * What lies on the top steel beside a slot that is open right through the door. It lies on the steel and under everything
     * bolted over it: a strap that holds stays ochre, and a slot's own light keeps its hot middle.
     */
    const rim = (show, a, strap = -1) => sheet(show, 3, 3, (r, c) => {
      const power = r === 1 ? [0.45, 1, 0.45][c] : 0;
      return [(c - 1) * D, top + 0.9, a + (r - 1) * 13, 1.6 * power, 0.34 * power];
    }, { strap });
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
        }
      }
      for (const end of [from + 7.5, to - 7.5]) bar('stands', end, top - 3, 0, 8, 7, 2 * D - 1, LEVEL_COLORS.rib, STEEL.flange, STEEL.rail);
      // The charging ram is visible through the broken guard. Its
      // crossheads interrupt the moving fire underneath the feed grate.
      if (id === 'fuel_wall') {
        for (let i = 1; i < count; i++) {
          const seam = from + i * pitch;
          bar('lit', seam, top - 4, 0, 11, 9, 42, RECESS, STEEL.flange, STEEL.rail);
          bar('lit', seam, top + 1, -6, 6, 3, 31, STRAP, STEEL.strap, STEEL.rail);
          bar('lit', seam, top + 3, -15, 14, 4, 12, SCRATCH, STEEL.hub, STEEL.rail);
          bar('lit', seam + 11, top - 6, -26, 20, 6, 5, SCRATCH, STEEL.rail, STEEL.rail);
          light('lit', seam + 16, top - 6, -31, 16, 4, 4);
        }
      }
      const salt = Math.round(x + z + mid);
      // Deep in the trough, dead before the ends of it. A fire stands under all of it: hot along the bottom, stronger here
      // and weaker there. A lamp is in the next room, and comes in only where a seam lets it: hard at the gap, across the
      // whole trough, and gone well before the next one.
      const strength = i => (hue === FIRE ? 0.3 : 0.62) * (0.5 + uneven(salt + i));
      const bays = hue === FIRE
        ? [[from + 4, 0], ...Array.from({ length: count }, (_, i) => [from + (i + 0.5) * pitch, strength(i + 1)]), [to - 4, 0]]
        : [[from + 4, 0], ...Array.from({ length: count - 1 }, (_, i) => GAP.map(([off, left]) => [from + (i + 1) * pitch + off, left * strength(i + 1)])).flat(), [to - 4, 0]];
      const across = hue === FIRE ? [[-12, 0], [-1, 1], [5, 0.45], [12, 0]] : [[-16, 0.3], [-5, 0.8], [5, 0.8], [16, 0.3]];
      sheet('lit', bays.length, 4, (r, c) => {
        const [along, power] = bays[r], [out, share] = across[c];
        const sway = hue === FIRE && c % 3 ? 3 * uneven(salt + r + 40) - 2.5 : 0, heat = power * share;
        return [out + sway, top - 10.3, along, 2 * heat, heat];
      }, { molten: true });
      // The trough's two rims catch it.
      for (const side of [-1, 1]) sheet('lit', bays.length, 2, (r, c) =>
        [side * (c ? 22 : 15), top + 0.15, bays[r][0], c ? 0 : 1.4 * Math.min(1, 2 * bays[r][1]), c ? 0 : 0.2 * Math.min(1, 2 * bays[r][1])]);
      // On the deck: one sheet along the whole leaf, brighter in front of some seams than of others.
      for (const side of [-1, 1]) sheet('lit', count + 3, SPILL.length, (r, c) => {
        const [reach, left] = SPILL[c], end = r === 0 || r === count + 2;
        const power = end ? 0 : left * (0.5 + 0.5 * uneven(salt + r + side * 9));
        return [side * (D + 1 + reach * SPILL_WU), SPILL_Y, end ? (r ? to + 14 : from - 14) : from + (r - 1) * pitch, 2.8 * power, 0.18 * power];
      });
      for (let i = 1; i < count; i++) {
        const seam = from + i * pitch;
        light('lit', seam, (FLOOR + 6 + top - 6) / 2, 0, 1.8, top - 12 - FLOOR, 2 * D - 1.4);
        // The plates on both sides of a seam catch its light.
        for (const side of [-1, 1]) sheet('lit', 2, 3, (r, c) =>
          [side * (D + 0.3), r ? top - 5 : FLOOR + 9, seam + (c - 1) * 9, c === 1 ? 2 * (r ? 1 : 0.5) : 0, c === 1 ? 0.12 * (r ? 1 : 0.5) : 0]);
        bar('locked', seam, top - 3.4, 0, 8, 5, 2 * D - 12, LEVEL_COLORS.rib, STEEL.strap, STEEL.rail);
        bar('locked', seam, top - 0.4, 0, 14, 2.6, 14, LEVEL_COLORS.buttress, STEEL.hub, STEEL.rail);
      }
      light('lit', mid, FLOOR + 2, 0, length - 2, 1.4, 2 * D + 3.4, 0.6);
    };

    if (door) {
      // Two leaves that meet at a crack over the rails. Each leaf ends 2.5 short of the middle.
      for (const [name, from, to] of [['leaf_low', -half, -2.5], ['leaf_high', 2.5, half]]) {
        const start = steel.length;
        leaf(from, to);
        parts[name] = [start, steel.length];
      }
      bar('stands', 0, (FLOOR - 6 + top - 4) / 2, 0, 5, top + 2 - FLOOR, 2 * D - 3.6, RECESS);
      light('lit', 0, (FLOOR + top + 0.6) / 2, 0, 2.4, top + 0.6 - FLOOR, 2 * D - 1, HOT);
      rim('lit', 0);
      for (const side of [-1, 1]) pool('lit', 0, side, 16, 1);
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
        light('snappedLit', a, (FLOOR + 8 + top + 1.3) / 2, 0, 4, top - 6.7 - FLOOR, 2 * D + 0.4, SLOT, k);
        rim('snappedLit', a, k);
        for (const side of [-1, 1]) pool('snappedLit', a, side, 18, 1.1, k);
      });
    } else leaf(-half, half);
    // Light leaks round both ends of a live gate, where it meets the hall.
    for (const end of [-1, 1]) light('lit', end * (half - 1.1), (FLOOR + top + 0.5) / 2, 0, 1.4, top + 0.5 - FLOOR, 2 * D - 0.6);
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
      lightTags.push({ wall: piece.wallId, show: 'stands', strap: -1, gain: 2.6 });
    }
    while (steelTags.length < steel.length) steelTags.push({ wall: piece.wallId, show: 'stands', strap: -1 });
    parts[piece.id] = [start, steel.length];
  };
  const opens = new Set(FOUNDRY_WALLS.filter(wall => wall.stage != null).map(wall => wall.id));
  for (const piece of foundryInnerWalls()) {
    if (piece.wallId === FOUNDRY_WEIGHBRIDGE_SHUTTER) continue;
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
  // The seats of the warning lamps in the deck.
  steel.push(...foundryDeckLampFrames());
  while (steelTags.length < steel.length) steelTags.push({ wall: null, show: 'stands', strap: -1 });
  return { steel, steelTags, lights, lightTags, glow, parts };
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
 * How bright a light strip is. The steel beside it is lit by the sheets over it, and they lift the strip as well. The
 * hall blooms from 1.0: only the freight door's crack goes over (HOT).
 */
const LIGHT_GAIN = 1.15;
const HOT = 1.3;
/** A slot has no sheet over it to lift it. Its middle stands just under the bloom and it is steel-blue at both faces. */
const SLOT = 1.9;

/**
 * The light strips' own box, seen from above and from both faces of its wall. It is shaded as light from deep inside:
 * hot in the middle of the wall and dying toward the two faces, and on a face bright at the top of a slit and dim at its
 * foot. Along its length it is brightest down its middle line and soft at both sides, as a gap is and a strip is not.
 */
export function buildInnerLightBox() {
  const positions = [], colors = [], index = [];
  const strip = (corners, faceUp) => corners.forEach(([x, y, level], i) => {
    for (const [z, share] of [[-0.5, 0.12], [0, 1], [0.5, 0.12]]) {
      const gain = LIGHT_GAIN * level * share;
      positions.push(x, y, z);
      colors.push(gain, gain, gain);
    }
    if (!i) return;
    for (const v of [positions.length / 3 - 6, positions.length / 3 - 5]) {
      index.push(...(faceUp ? [v, v + 1, v + 3, v + 1, v + 4, v + 3] : [v, v + 3, v + 1, v + 1, v + 3, v + 4]));
    }
  });
  strip([[-0.5, 0.5, 0.05], [0.02, 0.5, 0.42], [0.5, 0.5, 0.05]], true);
  strip([[0.5, 0.5, 0.42], [0.5, -0.5, 0.05]], true);
  strip([[-0.5, 0.5, 0.42], [-0.5, -0.5, 0.05]], false);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(index);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.name = 'sf-foundry-inner-light';
  return geometry;
}

/**
 * The soft light of every live gate, in its trough, on the steel beside it and on the deck: one geometry, clear until
 * foundryInnerWalls.js writes the part that shows. Its material (foundrySet.js) draws colour + deck x alpha, so a
 * vertex of 0, 0, 0, 1 leaves the picture as it was.
 */
export function buildInnerSpillGeometry() {
  const { glow } = foundryInnerWallRows();
  const colors = new Float32Array(glow.lit.length);
  for (let i = 3; i < colors.length; i += 4) colors[i] = 1;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(glow.position, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(glow.uv, 2));
  geometry.setIndex(glow.index);
  geometry.computeBoundingSphere();
  geometry.name = 'sf-foundry-inner-spill';
  return geometry;
}
