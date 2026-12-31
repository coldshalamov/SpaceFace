// The Weighbridge's shutter, and the dead enemy door in the same room, drawn. Only a run with the staged level mounts
// this, with the hall and behind the loading veil, in the hall's own steel and lamp programs.
//
// The shutter is two leaves. Up, they stand on the wall's ends beside the doorway. Down, they have toppled in and met.
// The camera looks nearly straight down, so a slab hung over the doorway would look shut while it is open.
//
// The simulation says when it is solid, from one tick to the next, and the picture has to catch up without lying:
//   it comes down in FOUNDRY_SHUTTER_FALL_S, and sooner if the pilot comes at it: the way that is left to fall shrinks
//   with the way he has left to fly, so it has seated when he is at the steel, however he got there.
//   it goes up in FOUNDRY_SHUTTER_LIFT_S, and sooner in the same way, so it is clear when his hull is in the doorway.
// Lamps: red on the leaves while it is anything but clear, blue in the sill once it is. Shut leaves lie on the sill's.
import * as THREE from 'three';
import { FOUNDRY_FLOOR_TOP_Y, FOUNDRY_WALL_HALF_DEPTH, FOUNDRY_WEIGHBRIDGE_SHUTTER, foundryInnerWalls } from '../../data/foundryHall.js';
import { FOUNDRY_SAFE_ROOMS, FOUNDRY_WALLS } from '../../data/foundryStages.js';
import { FOUNDRY_SHUTTER_FALL_S, FOUNDRY_SHUTTER_LIFT_S, foundryDeadDoorBack } from '../../data/foundryShutter.js';
import { STEEL } from './foundrySteelSheet.js';
import { FOUNDRY_LEVEL_PLAN, LEVEL_COLORS, foundryDoorTop } from './foundryLevelArchitecture.js';
import { dust, sparks } from './foundryOpeningLight.js';

const FLOOR = FOUNDRY_FLOOR_TOP_Y;
const D = FOUNDRY_WALL_HALF_DEPTH;
const { half: HALF, z: Z } = FOUNDRY_WALLS.find(wall => wall.id === 'west_freight');
const BOX = FOUNDRY_SAFE_ROOMS.weighbridge;
const X = BOX.shutter - D;
const HEIGHT = foundryInnerWalls().find(piece => piece.wallId === FOUNDRY_WEIGHBRIDGE_SHUTTER).top - FLOOR;
/** His hull may be this far in between the leaves while they are still going up, WU. */
const NOSE_WU = 6;
/** Its weight takes it down: slow off the hinge, fastest as it seats. It is thrown up the other way about. */
const FALL_POWER = 2.4, LIFT_POWER = 2;
/** How the dead door's plate slides into the deck and out of it, and how late a landing still throws dust. */
const PLATE_S = 0.5, PLATE_DROP = 76, SPRAY_WINDOW_S = 0.2;

/** The one enemy door whose doorstep is in the room. */
export const FOUNDRY_DEAD_DOOR = FOUNDRY_LEVEL_PLAN.doors.find(({ local, normal }) => {
  const x = local.x + normal.x * 40, z = local.z + normal.z * 40;
  return x > BOX.x0 && x < BOX.x1 && z > BOX.z0 && z < BOX.z1;
});
/** The threshold paint in front of it, which says ships come out here. */
export const foundryDeadDoorPaint = ([x, , z, wide], { local, normal, halfWidth } = FOUNDRY_DEAD_DOOR) => wide === 10
  && Math.abs(z - local.z) <= halfWidth + 10 && (x - local.x) * normal.x > 0 && Math.abs(x - local.x) < 32;

/** Leaf rows, measured from the hinge: `a` toward the middle of the doorway, `y` up from the deck, `c` across the wall. */
function leafRows(side) {
  const rows = [], lamps = [];
  const length = HALF;
  const bar = (a, y, c, along, height, across, hex, top = 0, sides = 0) => rows.push([c, y, -side * a, across, height, along, hex, 0, top, sides]);
  const { cap, wallDark, rib, buttress, hazard, hazardDark } = LEVEL_COLORS;
  // The bottom keeps 1.5 back from the end of the wall it is laid up against.
  bar(length / 2, (HEIGHT - 9) / 2, 0, length, HEIGHT - 12, 2 * D - 3.2, 0x15181a);
  for (const c of [-1, 1]) {
    bar(length / 2, HEIGHT - 2.5, c * (D - 4.4), length - 1, 5, 10.8, cap);
    bar(length / 2, 7.5, c * (D + 0.1), length - 3, 3, 2.4, wallDark, STEEL.flange, STEEL.rail);
    for (const a of [0.25, 0.75]) bar(a * length, HEIGHT / 2 + 1, c * (D - 1.2), length / 2 - 5, HEIGHT - 10, 1.6, wallDark, STEEL.rolled, STEEL.shutter);
  }
  bar(6.5, HEIGHT - 3, 0, 8, 7, 2 * D - 1.4, rib, STEEL.flange, STEEL.rail);
  // The locking bar across the trough, as on every gate that is asleep.
  bar(length / 2, HEIGHT - 3.4, 0, 8, 5, 2 * D - 12, rib, STEEL.strap, STEEL.rail);
  bar(length / 2, HEIGHT - 0.4, 0, 14, 2.6, 14, buttress, STEEL.hub, STEEL.rail);
  // The edge that meets the other leaf. Up, this is what the camera sees of the leaf.
  bar(length - 4.6, HEIGHT / 2 + 1, 0, 8, HEIGHT - 3, 2 * D - 2, rib, STEEL.flange, STEEL.rail);
  bar(length - 4.6, HEIGHT + 0.4, 0, 7, 1.6, 2 * D - 3, hazard, STEEL.rail, STEEL.rail);
  for (const y of [12, HEIGHT - 12]) bar(length - 0.4, y, 0, 0.8, 9, 2 * D - 6, hazard);
  bar(length - 0.4, HEIGHT / 2, 0, 0.8, 9, 2 * D - 6, hazardDark);
  for (const a of [0.27, 0.73]) lamps.push([0, HEIGHT - 7.6, -side * a * length, 13, 5, 30]);
  return { side, rows, lamps };
}

/** A plate over the whole of the dead door, its sign and its lintel, with three straps over the top and two bars across it. Hall-local. */
function plateRows() {
  const { local: { x, z }, normal, halfWidth } = FOUNDRY_DEAD_DOOR;
  const top = foundryDoorTop(FOUNDRY_DEAD_DOOR), wide = 2 * halfWidth + 22;
  const box = (out, y, along, deep, height, across, hex, lid = 0, sides = 0) => [x + normal.x * out, y, z + along, deep, height, across, hex, 0, lid, sides];
  const { wallDark, cap, rib, buttress } = LEVEL_COLORS;
  return [
    box(5, (FLOOR + top) / 2, 0, 10, top - FLOOR, wide, wallDark, STEEL.rolled, STEEL.shutter),
    box(5.3, top + 1.4, 0, 10.6, 2.8, wide + 0.5, cap),
    ...[-44, 0, 44].map(along => box(5.4, top + 3.2, along, 11.4, 1.6, 12, buttress, STEEL.strap, STEEL.rail)),
    ...[FLOOR + 22, FLOOR + 50].map(y => box(10.8, y, 0, 1.6, 7, wide - 6, rib, STEEL.strap, STEEL.strap)),
    // The door's own two lamps, dead in their seats.
    ...[-1, 1].map(end => box(6, top + 3.4, end * (halfWidth + 5), 6, 2, 6, buttress)),
  ];
}

/** Between the rails and the tape, and outside them: the pilot sees about 150 of the doorway at once. */
const SILL_ROWS = [[-65, 20], [-27, 14], [27, 14], [65, 20]].map(([along, wide]) => [X, FLOOR + 1.2, Z + along, 34, 2, wide]);

/**
 * The hall's lamp lens for a lamp this large: the same corners and colours, cut from its middle to all four corners. The
 * plain lens is cut the same way across each quarter, which shows as a crease when it is stretched this far.
 */
export function buildShutterLens(lens) {
  const geometry = lens.clone();
  const rim = [0, 3, 6, 7, 8, 5, 2, 1];
  geometry.setIndex(rim.flatMap((v, i) => [4, v, rim[(i + 1) % rim.length]]));
  geometry.name = 'sf-foundry-shutter-lens';
  return geometry;
}

let built = null;
/** Every piece, built once and shared: `steel` and `lamps` are one row a box, in the order they are written. */
export function foundryShutterPieces() {
  if (built) return built;
  const leaves = [leafRows(-1), leafRows(1)];
  const plate = plateRows();
  const steel = [...leaves.flatMap(leaf => leaf.rows), ...plate];
  const lamps = [...leaves.flatMap(leaf => leaf.lamps), ...SILL_ROWS].map(row => [...row, 0xffffff]);
  return built = { leaves, plate, steel, lamps };
}

// The middle of a lens is 2.85 times this. Red stays red and does not wash out to pink. The sill's blue is deeper and darker
// than the pilot's pointer, which has to be found at once while it crosses them.
export const RED = new THREE.Color(0.46, 0.02, 0.012), BLUE = new THREE.Color(0.03, 0.13, 0.4);
const DARK = new THREE.Color(0.02, 0.02, 0.02);
const clamp01 = v => Math.max(0, Math.min(1, v));
/** How far up the leaves are, 0 shut to 1 clear, when a move is `done` of the way. */
const upAt = (shut, done) => (shut ? 1 - done ** FALL_POWER : 1 - (1 - done) ** LIFT_POWER);
/** The same the other way round, to turn back in the middle of a move without a jump. */
const doneAt = (shut, up) => (shut ? (1 - up) ** (1 / FALL_POWER) : 1 - (1 - up) ** (1 / LIFT_POWER));

/** `steel` and `lamps` are batches of foundryShutterPieces()' rows. `door` is the dead door's entry in the hall's door motion. */
export function createFoundryShutter({ steel, lamps, door }) {
  const { leaves, plate } = foundryShutterPieces();
  const pose = new THREE.Object3D(), part = new THREE.Object3D(), placed = new THREE.Matrix4();
  const seat = ([x, y, z, w, h, d]) => {
    part.position.set(x, y, z);
    part.scale.set(w, h, d);
    part.updateMatrix();
    return part.matrix.clone();
  };
  const parts = leaves.map(leaf => ({ side: leaf.side, steel: leaf.rows.map(seat), lamps: leaf.lamps.map(seat) }));
  const plateSeats = plate.map(seat), sillFirst = lamps.count - SILL_ROWS.length;
  // Everything that either can ever cover.
  steel.boundingSphere = lamps.boundingSphere = new THREE.Sphere(new THREE.Vector3((X + BOX.x1) / 2, 20, 750), 340);
  for (const mesh of [steel, lamps]) mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  let walls = null, on = false, warming = false, seen = false;
  let shut = false, at = -Infinity, from = 1, done = 1, sprayed = true;
  let pilot = null, gap = Infinity, back = false, plateAt = -Infinity;
  let drawnUp = NaN, drawnPlate = NaN, drawnClear = null;

  function paint(clear) {
    if (clear === drawnClear) return;
    drawnClear = clear;
    for (let i = 0; i < lamps.count; i++) lamps.setColorAt(i, !clear ? RED : i < sillFirst ? DARK : BLUE);
    lamps.instanceColor.needsUpdate = true;
  }

  function write(sunk) {
    const up = upAt(shut, done);
    paint(!shut && done === 1);
    if (up === drawnUp && sunk === drawnPlate) return;
    drawnUp = up;
    drawnPlate = sunk;
    let i = 0, j = 0;
    for (const leaf of parts) {
      pose.position.set(X, FLOOR, Z + leaf.side * HALF);
      pose.rotation.x = leaf.side * up * Math.PI / 2;
      pose.updateMatrix();
      for (const box of leaf.steel) steel.setMatrixAt(i++, placed.multiplyMatrices(pose.matrix, box));
      for (const box of leaf.lamps) lamps.setMatrixAt(j++, placed.multiplyMatrices(pose.matrix, box));
    }
    for (const box of plateSeats) {
      placed.copy(box).elements[13] -= sunk;
      steel.setMatrixAt(i++, placed);
    }
    steel.instanceMatrix.needsUpdate = lamps.instanceMatrix.needsUpdate = true;
  }

  /** From his hull to the shutter's box, less than 0 inside it. */
  function reach(center) {
    if (!pilot) return Infinity;
    const x = Math.abs(pilot.pos.x - center.x - X) - D, z = Math.abs(pilot.pos.z - center.z - Z) - HALF;
    return (x > 0 || z > 0 ? Math.hypot(Math.max(0, x), Math.max(0, z)) : Math.max(x, z)) - (pilot.radius || 0);
  }

  /** What he has flown toward it since the last frame, as a share of what was left, is what the leaves move on by at least. */
  function hurry(now, center) {
    const last = gap;
    gap = reach(center);
    if (done >= 1) return;
    const time = from + (now - at) / (shut ? FOUNDRY_SHUTTER_FALL_S : FOUNDRY_SHUTTER_LIFT_S);
    const left = gap + (shut ? -1 : NOSE_WU), closing = Number.isFinite(last) ? Math.max(0, last - gap) : 0;
    const flown = left <= closing ? 1 : done + (1 - done) * closing / left;
    done = Number.isFinite(now) ? Math.max(done, time, flown) : 1;
    // Sums of steps end a hair short of the seat.
    if (done > 1 - 1e-6) done = 1;
  }

  /** Both ends of a hard landing: dust out from under each face, and a few sparks where the leaves meet. */
  function spray(pool, now, local, share) {
    if (sprayed || done < 1) return;
    sprayed = true;
    if (!pool || !(now - at < FOUNDRY_SHUTTER_FALL_S + SPRAY_WINDOW_S)) return;
    sparks(pool, 14 * share, 'shutter', local.x + X, FLOOR + HEIGHT, local.z + Z, 2 * D, 4, 0, 0, 60, 34);
    for (const face of [-1, 1]) dust(pool, 6, `shutter${face}`, local.x + X + face * (D + 3), local.z + Z, 2 * HALF, face * 60, 24);
  }

  /** What stands to be seen, and what the hall's own door motion is to make of the dead door. */
  function present() {
    steel.visible = lamps.visible = warming || on;
    door.sealed = on && !back;
    door.lampHeld = on && back;
  }
  /** How much of its half second the plate has had. */
  const slidAt = now => (Number.isFinite(now) ? clamp01((now - plateAt) / PLATE_S) : 1);

  write(0);
  present();
  return {
    /** The hall as it stands now, null for a hall without the level: nothing here is on its way. */
    set(states) {
      walls = states ? { ...states } : null;
      on = walls !== null;
      shut = on && (walls[FOUNDRY_WEIGHBRIDGE_SHUTTER] ?? 'open') !== 'open';
      [at, plateAt, gap] = [-Infinity, -Infinity, Infinity];
      from = done = 1;
      sprayed = true;
      back = false;
      write(0);
      present();
    },
    /** One wall has changed at sim time `t`, and the picture has reached that. */
    change(wallId, to, t) {
      if (!on) return;
      walls[wallId] = to;
      if (wallId !== FOUNDRY_WEIGHBRIDGE_SHUTTER || shut === (to !== 'open')) return;
      from = done = doneAt(!shut, upAt(shut, done));
      shut = !shut;
      at = t;
      sprayed = !shut;
    },
    /** The pilot as this frame's bodies give him, null when he is not there. */
    observe(entity) { pilot = entity; },
    /** `drawnNow` is the sim time this frame's bodies are drawn at. True when the dead door has changed. */
    frame(drawnNow, center, local, pool, { flashReduce = false } = {}) {
      if (!on) return false;
      hurry(drawnNow, center);
      spray(pool, drawnNow, local, flashReduce ? 0.4 : 1);
      const given = pilot !== null && foundryDeadDoorBack(walls, pilot.pos.x - center.x, pilot.pos.z - center.z);
      const changed = given !== back;
      if (changed) {
        // From wherever it has got to, if it is still on its way.
        plateAt = drawnNow - (1 - slidAt(drawnNow)) * PLATE_S;
        back = given;
        present();
      }
      write(PLATE_DROP * (back ? slidAt(drawnNow) : 1 - slidAt(drawnNow)) ** 2);
      return changed;
    },
    /** A null camera is the covered draw behind the loading veil: it takes every buffer once. */
    publish(camera) {
      if (seen || warming === !camera) return;
      warming = !camera;
      seen = !warming;
      present();
    },
    /** `sealed`: the dead door is under its plate. `up`: 0 shut to 1 clear, as drawn. */
    get sealed() { return on && !back; },
    get up() { return drawnUp; },
  };
}
