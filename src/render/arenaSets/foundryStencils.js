// Punk stencils and spray tags on the Foundry hall's floor: bay numbers, lane arrows, hazard triangles,
// KEEP CLEAR, and the X-eyed spray smiley (the game's logo mark) left on the deck beside pillars and
// door mouths, the way a worker would. Presentation only: one static mesh, one draw, one worn white
// atlas (assets/background/foundry-stencils-v1.png, tools/art/foundry_stencil_atlas.py) tinted per
// decal by vertex colour. Never touches the hall's shape, gravity or colliders: the marks are flat
// quads a hair above the paint layers, placed only where no solid stands.
import * as THREE from 'three';
import {
  FOUNDRY_FLOOR_TOP_Y, FOUNDRY_BAYS, FOUNDRY_CRUSHER_PRESS, FOUNDRY_START_PRESS_ID, FOUNDRY_GATEHOUSE,
  FOUNDRY_HALL_START, FOUNDRY_WALL_HALF_DEPTH, FOUNDRY_WALL_TOP_Y,
} from '../../data/foundryHall.js';
import { FOUNDRY_CRUSHER_ANVIL_WU, FOUNDRY_SHOP_PRESS_IDS } from '../../data/foundryArenaPlan.js';
import { hash32 } from '../../core/rng.js';
import { FOUNDRY_BAY_EXTENTS, LEVEL_COLORS } from './foundryLevelArchitecture.js';
import { foundryFloorPlan, foundryOverChannel } from './foundryUnderfloor.js';
import { SMILEY_CELL } from '../smileyMark.js';
import { WEAR, foundryWearRows } from './foundryWear.js';

export const FOUNDRY_LIVE_PRESS_IDS = Object.freeze(new Set([
  FOUNDRY_START_PRESS_ID, FOUNDRY_CRUSHER_PRESS.id, ...FOUNDRY_SHOP_PRESS_IDS,
]));

export const FOUNDRY_STENCIL_TEXTURE_PATH = 'assets/background/foundry-stencils-v1.png';
/** Atlas cells, row-major from the top-left of a 4 x 4 sheet. Digits are cells 0-9; from 16 on, strips along its foot. */
export const STENCIL_CELL = Object.freeze({ bay: 10, arrow: 11, smiley: SMILEY_CELL, triangle: 13, keepClear: 14, smileyFlip: 15, solid: 16, band: 17, arm: 18, armAlt: 19 });
const ATLAS_PX = 1024;
const atlasUv = (x, y, w, h) => Object.freeze({ u0: x / ATLAS_PX, u1: (x + w) / ATLAS_PX, v0: 1 - (y + h) / ATLAS_PX, v1: 1 - y / ATLAS_PX });
/**
 * The danger paint: a worn swatch for the striped press faces, the black band (machine edge up, traffic edge down) and two
 * chevron arms (traffic end left). Rows of these kinds carry their own four `corners` instead of a centre, size and heading.
 */
const PAINT_UV = Object.freeze({
  [STENCIL_CELL.solid]: atlasUv(964, 900, 56, 120),
  [STENCIL_CELL.band]: atlasUv(2, 896, 508, 128),
  [STENCIL_CELL.arm]: atlasUv(514, 896, 220, 128),
  [STENCIL_CELL.armAlt]: atlasUv(738, 896, 220, 128),
  [WEAR.race]: atlasUv(772, 676, 120, 120),
  [WEAR.pan]: atlasUv(900, 676, 120, 120),
  [WEAR.score]: atlasUv(772, 804, 248, 48),
  [WEAR.tally]: atlasUv(772, 860, 248, 32),
});
const HAZARD_BLACK = 0x1c1812;
const HAZARD_YELLOW = 0x87551f;
/** Just above the highest paint layer (slats top out at floor + 0.9). */
export const STENCIL_Y = FOUNDRY_FLOOR_TOP_Y + 1.05;

// Worn paint: bone-white stencil, safety yellow, and a magenta spray for the tags (the hall's own
// sodium light stays warm; the pink is the slight punk drift).
// The deck's own response (a worn, dim floor) would sink paint to mud; the tint is lifted past 1 so a stencil
// reads as paint on steel in the same light the grey lane dashes get. The tints themselves stay worn: with the
// gain they land about three times the plate, legible lettering that a lit hull still outshines.
const STENCIL_GAIN = 2.2;
const BONE = 0x706b60;
const YELLOW = 0x765a2c;
/** Two tags on the deck beside pillars; the third mark of the hall is the one big wall tag (WALL_TAG_*). */
export const MAX_SMILEY_TAGS = 2;
/**
 * The crews' big tag on the wall above the gate: the gatehouse's camera-facing wall (the near face the chase camera
 * looks at, the only wall within a screen of round one's start). A vertical quad flush with that face, centred 45%
 * up its visible height and hash-jittered along it. Sized to fit the 76 WU wall.
 */
export const WALL_TAG_SIZE = 72;
export const WALL_TAG_HEIGHT_FRAC = 0.45;
const WALL_TAG_STANDOFF = 1.5;
const SPRAY = [0xd22f78, BONE, 0x2fb7c9];

export function stencilCellUv(cell) {
  if (cell === STENCIL_CELL.smileyFlip) {
    const uv = stencilCellUv(STENCIL_CELL.smiley);
    return { ...uv, u0: uv.u1, u1: uv.u0 };
  }
  // Each glyph fills the 208 px square in the middle of its 256 x 224 cell.
  return PAINT_UV[cell] ?? atlasUv((cell % 4) * 256 + 24, Math.floor(cell / 4) * 224 + 8, 208, 208);
}

function bayExtents(bay) {
  const e = FOUNDRY_BAY_EXTENTS[bay.stamp] || FOUNDRY_BAY_EXTENTS.Y;
  return bay.yaw % 2 ? { hx: e.hz, hz: e.hx } : e;
}


const HAZARD_GAP = 10; // plate left bare between the machine and its paint
// The smelter's floor grate runs to solid z + 102 while its mouth footprint ends at z + 76: the band starts past the grate.
const SMELTER_HAZARD_GAP = 26;
const HAZARD_BAND = 22; // width of a chevron band
const CHEVRON_PITCH = 38;
const CHEVRON_ARM = 9;

/**
 * Every machine that can take a body, at the footprint the hall plan authors for it (the same numbers the
 * simulation's kill zones read), hall-local: { id, kind, x, z, halfX, halfZ, open }, where `open` lists the unit
 * normals of the sides a body can enter from. Live presses are open at
 * the throat ends only; the hearth is open all round; a smelter is open on its mouth side only, past the floor
 * grate.
 */
export function machineFootprints(plan) {
  const out = [];
  for (const press of plan.presses) {
    if (!FOUNDRY_LIVE_PRESS_IDS.has(press.id)) continue;
    out.push({
      id: press.id, kind: 'press', x: press.local.x, z: press.local.z, halfX: press.halfX, halfZ: press.halfZ,
      open: press.yaw % 2 === 0 ? [[0, 1], [0, -1]] : [[1, 0], [-1, 0]],
    });
  }
  for (const m of plan.machines) {
    if (m.kind === 'hearth') {
      out.push({ id: m.id, kind: 'hearth', x: m.x, z: m.z, halfX: m.halfX, halfZ: m.halfZ, open: [[0, 1], [0, -1], [1, 0], [-1, 0]] });
    } else if (m.kind === 'smelter') {
      out.push({ id: m.id, kind: 'smelter', x: m.x, z: m.z, halfX: m.halfX, halfZ: m.halfZ, gap: SMELTER_HAZARD_GAP, open: [[0, 1]] });
    }
  }
  return out;
}

/**
 * The danger paint at each machine: a black band cut with yellow chevrons that point at the machine, one band on
 * every open side, worn through to the plate where traffic crosses it, and a KEEP CLEAR stencil beyond the
 * first clear side. A band that would run into a wall piece is left off whole, never half painted.
 * Returns { strips, keepClear, boxes }: flat strip rows, KEEP CLEAR rows to place, and the boxes the bands cover.
 */
function hazardRows(plan, blockers) {
  const strips = [];
  const keepClear = [];
  const boxes = [];
  for (const fp of machineFootprints(plan)) {
    // The hearth has four bands of inward chevrons. Match the worn sill
    // on both the chevrons and their backing. The heat has its own live colour.
    const backing = fp.kind === 'hearth' ? LEVEL_COLORS.wornSteel : HAZARD_BLACK;
    const chevron = fp.kind === 'hearth' ? LEVEL_COLORS.wornOchre : HAZARD_YELLOW;
    const lettering = fp.kind === 'hearth' ? LEVEL_COLORS.wornOchre : YELLOW;
    const shop = FOUNDRY_SHOP_PRESS_IDS.includes(fp.id);
    const labels = [];
    fp.open.forEach(([nx, nz], side) => {
      const ex = -nz;
      const ez = nx; // along the band
      const length = nx !== 0 ? fp.halfZ * 2 : fp.halfX * 2;
      const reach = nx !== 0 ? fp.halfX : fp.halfZ;
      const ox = fp.x + nx * (reach + (fp.gap ?? HAZARD_GAP)); // band origin: the machine-side edge, centred along it
      const oz = fp.z + nz * (reach + (fp.gap ?? HAZARD_GAP));
      const count = Math.max(1, Math.floor(length / CHEVRON_PITCH));
      const centers = [];
      for (let i = 0; i < count; i++) centers.push((i - (count - 1) / 2) * CHEVRON_PITCH);
      const mx = ox + nx * HAZARD_BAND * 0.5;
      const mz = oz + nz * HAZARD_BAND * 0.5;
      if (!centers.every(c => blockers(mx + ex * c, mz + ez * c, 10))) return;
      // (a, d): along the band, out from the machine.
      const at = (pa, pd) => [ox + ex * pa + nx * pd, oz + ez * pa + nz * pd];
      const half = length / 2;
      const hash = hash32(Math.round(fp.x), Math.round(fp.z), side + 31);
      const dirt = h => 0.72 + 0.28 * (((h >>> 3) % 100) / 100);
      strips.push({ cell: STENCIL_CELL.band, hex: backing, k: dirt(hash),
        corners: [at(-half, 0), at(half, 0), at(half, HAZARD_BAND), at(-half, HAZARD_BAND)] });
      centers.forEach((c, i) => {
        const seed = hash32(i, hash, 9);
        const w = CHEVRON_PITCH * 0.5 - 1;
        const t = CHEVRON_ARM;
        // Each chevron is two arms that meet on the machine-side edge: the point faces the machine.
        for (const sign of [-1, 1]) {
          const torn = seed >>> (sign + 5);
          strips.push({ cell: torn & 1 ? STENCIL_CELL.arm : STENCIL_CELL.armAlt, lengthwise: true, flip: (torn & 4) !== 0, hex: chevron, k: dirt(seed),
            corners: [at(c + sign * w, HAZARD_BAND), at(c + sign * (w - t), HAZARD_BAND), at(c - sign * t * 0.5, 0), at(c + sign * t * 0.5, 0)] });
        }
      });
      boxes.push([mx, mz, nx !== 0 ? HAZARD_BAND * 0.5 : half, nx !== 0 ? half : HAZARD_BAND * 0.5]);
      // Paired shop presses have room for both bands in the aisle but not the lettering.
      // Try the outer end as well, keeping the words upright on either side.
      if (!labels.length || shop) {
        const dist = HAZARD_BAND + 48;
        const [ux, uz] = fp.open[shop ? 0 : side];
        labels.push([STENCIL_CELL.keepClear, ox + nx * dist, oz + nz * dist, 64, ux, uz, lettering]);
      }
    });
    if (labels.length) keepClear.push(labels);
  }
  return { strips, keepClear, boxes };
}

/** Width of the proof-load and receiving-notch stripes on a live press face. */
const PRESS_FACE_STRIPE_WU = 5;
/** Paint margin kept inside the die-bed edges, so stripes sit on the bed steel, never over its threshold paint. */
const PRESS_FACE_INSET_WU = 3;

function pressTravelDir(press, alongZ) {
  if (press.id === FOUNDRY_CRUSHER_PRESS.id) {
    // The crusher's mouth sits west of its anvil in the plan (FOUNDRY_CRUSHER_MOUTH_WU < ANVIL_WU):
    // travel runs mouth -> anvil, toward the anvil's authored offset.
    return FOUNDRY_CRUSHER_ANVIL_WU >= press.local.x ? [1, 0] : [-1, 0];
  }
  // The start press's stroke reads from the hall start toward the press (the same sign its crusher
  // toy carries in the arena plan): the pilot approaches from the start side, so the mouth is -dir.
  if (alongZ) return [0, press.local.z >= FOUNDRY_HALL_START.z ? 1 : -1];
  return [press.local.x >= FOUNDRY_HALL_START.x ? 1 : -1, 0];
}

// The steel ram and its paint must agree, including the crusher's offset anvil.
export function foundryRamFootprint(press) {
  const alongZ = press.yaw % 2 === 0;
  return {
    x: press.id === FOUNDRY_CRUSHER_PRESS.id ? FOUNDRY_CRUSHER_ANVIL_WU : press.local.x,
    z: press.local.z,
    width: press.halfX * (alongZ ? 2 : 1), depth: press.halfZ * (alongZ ? 1 : 2),
  };
}

function pressFaceStencilRows(plan) {
  const rows = [];
  const W = PRESS_FACE_STRIPE_WU;
  const inset = PRESS_FACE_INSET_WU;
  for (const press of plan.presses) {
    if (!FOUNDRY_LIVE_PRESS_IDS.has(press.id)) continue;
    const alongZ = press.yaw % 2 === 0; // corridor through the throat runs along z; throat width across x
    const throatHalf = alongZ ? press.halfX : press.halfZ;
    const corridorHalf = alongZ ? press.halfZ : press.halfX;
    const { x: cx, z: cz } = press.local;
    const [dx, dz] = pressTravelDir(press, alongZ); // corridor unit, mouth -> anvil
    const [tx, tz] = [-dz, dx]; // throat unit
    const at = (throatOff, corridorOff) => [cx + tx * throatOff + dx * corridorOff, cz + tz * throatOff + dz * corridorOff];
    const wear = (seed) => 0.55 + 0.45 * (((hash32(Math.round(cx), Math.round(cz), seed) >>> 3) % 100) / 100);
    const run = (from, to, perp, role, face, seedBase) => {
      const [ax, az] = from;
      const [bx, bz] = to;
      const len = Math.hypot(bx - ax, bz - az);
      const n = Math.max(3, Math.round(len / 24));
      const hw = W / 2;
      for (let i = 0; i < n; i++) {
        const a = [ax + (bx - ax) * (i / n), az + (bz - az) * (i / n)];
        const b = [ax + (bx - ax) * ((i + 1) / n), az + (bz - az) * ((i + 1) / n)];
        rows.push({
          cell: STENCIL_CELL.solid, role, face, pressId: press.id,
          corners: [[a[0] - perp[0] * hw, a[1] - perp[1] * hw], [b[0] - perp[0] * hw, b[1] - perp[1] * hw],
            [b[0] + perp[0] * hw, b[1] + perp[1] * hw], [a[0] + perp[0] * hw, a[1] + perp[1] * hw]],
          hex: i % 2 ? HAZARD_BLACK : HAZARD_YELLOW, k: wear(seedBase + i),
        });
      }
    };
    // Fixed face: the blunt receiving notch on the die bed. Its side rails sit with their outer
    // edges flush on the throat clearance the columns leave (throatHalf from the press centre),
    // and its back rail closes the notch inside the far bed edge. Square ends, no chevron points:
    // it frames where a body is received, where the hazard bands warn.
    for (const side of [-1, 1]) {
      const throatOff = side * (throatHalf - W / 2);
      run(at(throatOff, -(corridorHalf - inset)), at(throatOff, corridorHalf - W - inset), [tx, tz], 'receivingNotch', 'fixed', side < 0 ? 11 : 23);
    }
    run(at(-(throatHalf - W), corridorHalf - inset - W / 2), at(throatHalf - W, corridorHalf - inset - W / 2),
      [dx, dz], 'receivingNotch', 'fixed', 37);
    // The leading rail is six units wide even in the open pose.
    const ram = foundryRamFootprint(press);
    const center = (ram.x - cx) * dx + (ram.z - cz) * dz;
    const length = alongZ ? ram.depth : ram.width;
    const lip = center - length / 2 + W / 2 + 0.5;
    run(at(-throatHalf, lip), at(throatHalf, lip),
      [dx, dz], 'proofLoad', 'moving', 53);
    const arrowSize = Math.min(throatHalf, length - 14);
    const [arrowX, arrowZ] = at(0, center);
    rows.push({
      cell: STENCIL_CELL.arrow, role: 'hook', face: 'moving', pressId: press.id,
      x: arrowX, z: arrowZ, size: arrowSize, ux: dx, uz: dz, hex: YELLOW,
    });
  }
  return rows;
}

// Keep all rams on the deck's one atlas draw. Each strip and hook occupy consecutive
// quads. Only a changed pose uploads those few vertices.
export function bindFoundryRamPaint(geometry, rows, id, topY) {
  const first = rows.findIndex(row => row.pressId === id && row.role === 'proofLoad');
  const hook = rows.findIndex(row => row.pressId === id && row.role === 'hook');
  const { position, color } = geometry.attributes;
  const start = first * 4, end = (hook + 1) * 4;
  const paint = color.array.slice(start * 3, (end - 4) * 3);
  position.setUsage(THREE.DynamicDrawUsage);
  color.setUsage(THREE.DynamicDrawUsage);
  let prevY, prevClosed, prevLight = 0;
  return function poseRamPaint(frame) {
    const y = topY - frame.dropWu;
    if (y !== prevY || frame.fullFace !== prevClosed) {
      // With the center panel absent the hook shows through the aperture, on the bed.
      for (let i = start; i < end; i++) {
        position.setY(i, !frame.fullFace && i >= end - 4 ? STENCIL_Y : y);
      }
      position.addUpdateRange(start * 3, (end - start) * 3);
      position.needsUpdate = true;
      prevY = y;
      prevClosed = frame.fullFace;
    }
    const light = frame.returnGlint;
    if (light === prevLight) return;
    for (let i = 0; i < paint.length; i += 3) {
      color.setXYZ(start + i / 3, paint[i] + 0.12 * light, paint[i + 1] + 0.34 * light,
        paint[i + 2] + 0.55 * light);
    }
    color.addUpdateRange(start * 3, paint.length);
    color.needsUpdate = true;
    prevLight = light;
  };
}

/**
 * The stencil rows for a hall plan: { cell, x, z, size, ux, uz, hex }, where (ux, uz) is the unit
 * vector the decal's top points along (hall-local, floor plane). Deterministic: hash32 of the plan.
 */
export function foundryStencilRows(plan) {
  const rows = foundryWearRows(plan);
  const solids = [];
  for (const s of plan.solids) {
    if (s.hallPiece === 'obstacle' || s.hallPiece === 'gatehouse') {
      solids.push([s.local.x, s.local.z, s.halfX + 8, s.halfZ + 8]);
    }
  }
  // Danger paint first, while only walls are in the way: it is cut to the machines' own footprints.
  const hazards = hazardRows(plan, (x, z, r) => {
    for (const [sx, sz, hx, hz] of solids) if (Math.abs(x - sx) < hx + r && Math.abs(z - sz) < hz + r) return false;
    return true;
  });
  rows.push(...hazards.strips);
  // Live-press faces next, while the hazard boxes still guard the press footprints: proof-load
  // stripe and hook on the mouth side, receiving notch on the bed, all cut to those footprints.
  rows.push(...pressFaceStencilRows(plan));
  solids.push(...hazards.boxes);
  for (const m of plan.machines) solids.push([m.x, m.z, (m.halfX ?? 20) + 8, (m.halfZ ?? 20) + 8]);
  const clear = (x, z, r) => {
    for (const [sx, sz, hx, hz] of solids) {
      if (Math.abs(x - sx) < hx + r && Math.abs(z - sz) < hz + r) return false;
    }
    return true;
  };
  const add = (cell, x, z, size, ux, uz, hex) => {
    if (!clear(x, z, size * 0.5)) return false;
    rows.push({ cell, x, z, size, ux, uz, hex });
    solids.push([x, z, size * 0.3, size * 0.3]);
    return true;
  };
  // Letters need a plate to lie on, so the open channels are taken ground too; only a live machine's warning may cross one.
  for (const labels of hazards.keepClear) {
    if (labels.some(args => foundryOverChannel(args[1], args[2], args[3] / 2, 14) < 0.1 && add(...args))) continue;
    labels.some(args => add(...args));
  }
  for (const channel of foundryFloorPlan().channels) solids.push([channel.x, channel.z, channel.halfX - 20, channel.halfZ - 8]);
  const rot = (yaw) => [Math.sin(yaw), Math.cos(yaw)]; // yaw 0 = top of the decal points +z (screen-up in the gameplay camera)

  // Door mouths: a lane arrow pointing in, KEEP CLEAR further out on every other door, and a
  // smiley tag low on the jamb of a few.
  plan.doors.forEach((door, i) => {
    const nx = door.normal.x;
    const nz = door.normal.z;
    const px = door.local.x;
    const pz = door.local.z;
    // The first pack crosses this arrow: old ochre worn close to the plate, so the broad arrowhead
    // doesn't read as a second bow beside the pilot.
    const arrowPaint = door.opening ? 0x58442e : BONE;
    add(STENCIL_CELL.arrow, px + nx * 134, pz + nz * 134, 68, nx, nz, arrowPaint);
    if (hash32(i, 5) % 2 === 0) add(STENCIL_CELL.keepClear, px + nx * 210, pz + nz * 210, 84, nx, nx === 0 ? 1 : 0, YELLOW);
  });

  // Bay numbers: "BAY 07" lettered in every working bay: the first free corner, or the first free plate inward of one.
  FOUNDRY_BAYS.forEach((bay, i) => {
    const { hx, hz } = bayExtents(bay);
    const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
    const start = hash32(bay.x, bay.z) % 4;
    for (let k = 0; k < 24; k++) {
      const [cx, cz] = corners[(start + k) % 4];
      const x = bay.x + cx * (hx - 126) * (1 - 0.3 * (k >> 3));
      const z = bay.z + cz * (hz - 64) * (1 - 0.35 * ((k >> 2) % 2));
      const n = i + 1;
      const tens = Math.floor(n / 10);
      // The whole label reads toward -x (screen-right in the gameplay camera): BAY, then the two digits.
      const probe = [[x + 120, z], [x + 72, z], [x + 24, z], [x - 4, z], [x - 30, z]];
      if (!probe.every(([px, pz]) => clear(px, pz, 28))) continue;
      rows.push({ cell: STENCIL_CELL.bay, x: x + 72, z, size: 96, ux: 0, uz: 1, hex: BONE },
        { cell: tens, x: x + 4, z, size: 56, ux: 0, uz: 1, hex: BONE },
        { cell: n % 10, x: x - 30, z, size: 56, ux: 0, uz: 1, hex: BONE });
      solids.push([x + 45, z, 80, 30]);
      return;
    }
  });

  // Pillar bases: two smiley tags on the deck (the mark is rationed, never wallpaper; the wall tag is the third),
  // on the pillars with the lowest hash, on the side a worker would stand.
  const pillars = plan.solids.filter(piece => piece.obstacle === 'pillar')
    .map(piece => ({ piece, h: hash32(piece.local.x, piece.local.z, 77) })).sort((a, b) => a.h - b.h);
  // The nearest bay's number, stencilled in each sawn column's hollow, read the same way as the BAY labels.
  for (const { piece } of pillars) {
    const { x, z } = piece.local;
    let n = 0, near = Infinity;
    FOUNDRY_BAYS.forEach((bay, i) => {
      const d = (bay.x - x) ** 2 + (bay.z - z) ** 2;
      if (d < near) { near = d; n = i + 1; }
    });
    const cap = { z, y: piece.top + 0.7, size: 20, ux: 0, uz: 1, hex: BONE };
    rows.push({ ...cap, cell: Math.floor(n / 10), x: x + 6 }, { ...cap, cell: n % 10, x: x - 6 });
  }
  let tags = 0;
  for (const { piece, h } of pillars) {
    if (tags >= MAX_SMILEY_TAGS) break;
    const size = 40 + (h >> 4) % 12;
    const side = (h >> 8) % 4;
    const x = piece.local.x + [1, -1, 0, 0][side] * (piece.halfX + size * 0.5 + 8);
    const z = piece.local.z + [0, 0, 1, -1][side] * (piece.halfZ + size * 0.5 + 8);
    const [ux, uz] = rot(((h >> 12) % 100 / 100 - 0.5) * 0.8);
    const before = rows.length;
    add(tags % 2 ? STENCIL_CELL.smileyFlip : STENCIL_CELL.smiley, x, z, size, ux, uz, SPRAY[tags % 2 ? 1 : 0]);
    tags += rows.length - before;
  }

  // The wall tag: the same smiley cell, sprayed on the gatehouse's camera-facing wall.
  const wallBottom = FOUNDRY_FLOOR_TOP_Y;
  const wallTop = FOUNDRY_GATEHOUSE.top;
  rows.push({
    cell: STENCIL_CELL.smiley, wall: true, size: WALL_TAG_SIZE, hex: SPRAY[0],
    x: FOUNDRY_GATEHOUSE.x + (hash32(5, 9, 41) % 41) - 20,
    z: FOUNDRY_GATEHOUSE.z - FOUNDRY_GATEHOUSE.hz - WALL_TAG_STANDOFF,
    y: wallBottom + (wallTop - wallBottom) * WALL_TAG_HEIGHT_FRAC,
  });

  // Smelter mouths: a hazard triangle on the floor beside each.
  for (const piece of plan.solids) {
    if (piece.obstacle !== 'smelter') continue;
    for (const [dx, dz] of [[1, 1], [-1, 1], [1, 0], [-1, 0]]) {
      const before = rows.length;
      add(STENCIL_CELL.triangle, piece.local.x + dx * (piece.halfX + 40), piece.local.z + dz * 46, 44, 0, 1, YELLOW);
      if (rows.length > before) break;
    }
  }
  return rows;
}

/** One static geometry for every row: world-flat quads (and the one upright wall tag) with the atlas UVs and a tint per vertex. */
export function buildFoundryStencilGeometry(rows) {
  const positions = new Float32Array(rows.length * 12);
  const normals = new Float32Array(rows.length * 12);
  const uvs = new Float32Array(rows.length * 8);
  const colors = new Float32Array(rows.length * 12);
  const indices = new Uint32Array(rows.length * 6);
  const color = new THREE.Color();
  rows.forEach((row, i) => {
    const { cell, x, z, size, ux, uz, hex } = row;
    if (row.wall) {
      // Upright on a wall face: screen right is -x, the face looks toward -z, the camera.
      const h = size / 2;
      const wall = [[x + h, row.y + h], [x - h, row.y + h], [x - h, row.y - h], [x + h, row.y - h]];
      const wuv = stencilCellUv(cell);
      const wuvs = [[wuv.u0, wuv.v1], [wuv.u1, wuv.v1], [wuv.u1, wuv.v0], [wuv.u0, wuv.v0]];
      color.setHex(hex).multiplyScalar(STENCIL_GAIN * (row.k ?? 1));
      wall.forEach(([wx, wy], k) => {
        const o = i * 12 + k * 3;
        positions[o] = wx; positions[o + 1] = wy; positions[o + 2] = z;
        normals[o + 2] = -1;
        colors[o] = color.r; colors[o + 1] = color.g; colors[o + 2] = color.b;
        uvs[i * 8 + k * 2] = wuvs[k][0]; uvs[i * 8 + k * 2 + 1] = wuvs[k][1];
      });
      const wb = i * 4;
      indices.set([wb, wb + 2, wb + 1, wb, wb + 3, wb + 2], i * 6); // faces -z
      return;
    }
    const rx = -uz;
    const rz = ux; // decal right: top (0, 1) puts right at (-1, 0), a half turn from the north-up case
    const half = size / 2;
    const halfHeight = (row.height ?? size) / 2;
    // top-left, top-right, bottom-right, bottom-left
    const corners = row.corners
      || [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([r, u]) => [x + rx * r * half + ux * u * halfHeight, z + rz * r * half + uz * u * halfHeight]);
    let { u0, u1, v0, v1 } = stencilCellUv(cell);
    if (row.crop) {
      const [left, bottom, width, height] = row.crop;
      const du = u1 - u0, dv = v1 - v0;
      u0 += left * du; u1 = u0 + width * du;
      v0 += bottom * dv; v1 = v0 + height * dv;
    }
    const [top, foot] = row.flip ? [v0, v1] : [v1, v0];
    // A chevron arm wears its strip lengthwise: its first two corners are the traffic end.
    const uv = row.lengthwise ? [[u0, top], [u0, foot], [u1, foot], [u1, top]] : [[u0, top], [u1, top], [u1, foot], [u0, foot]];
    color.setHex(hex).multiplyScalar(STENCIL_GAIN * (row.k ?? 1));
    corners.forEach(([cx, cz], k) => {
      const o = i * 12 + k * 3;
      positions[o] = cx; positions[o + 1] = row.y ?? STENCIL_Y; positions[o + 2] = cz;
      normals[o + 1] = 1;
      colors[o] = color.r; colors[o + 1] = color.g; colors[o + 2] = color.b;
      uvs[i * 8 + k * 2] = uv[k][0]; uvs[i * 8 + k * 2 + 1] = uv[k][1];
    });
    const b = i * 4;
    // Wind the quad so its face points up whichever way the decal is turned.
    const e1 = [corners[1][0] - corners[0][0], corners[1][1] - corners[0][1]];
    const e2 = [corners[2][0] - corners[0][0], corners[2][1] - corners[0][1]];
    const up = e1[1] * e2[0] - e1[0] * e2[1] > 0; // (e2 x e1).y of the (x, z) edges: +y facing for 0,1,2
    indices.set(up ? [b, b + 1, b + 2, b, b + 2, b + 3] : [b, b + 2, b + 1, b, b + 3, b + 2], i * 6);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.name = 'sf-foundry-stencils';
  return geometry;
}

/** The distant works past the far wall: an upright greyscale cutout (base on its bottom row, 8:1), tinted by the round. */
export const FOUNDRY_FAR_WORKS_TEXTURE_PATH = 'assets/background/foundry-far-works-x3.png';
export const FOUNDRY_CLERESTORY = 'assets/background/foundry-clerestory.webp';
const FAR_WORKS_ASPECT = 8;
/**
 * fh2-x-foundry-art-2: the far works is a band the flight camera actually meets. It stands on the top (south) wall's cap,
 * just behind the cap's room-side edge: the chase camera looks up-screen at 60 degrees, so anything seated past the wall's
 * outer face only shows when the camera is pulled far back, while a band rising from the cap fills the top of the frame
 * whenever the pilot runs at the top wall or a fight opens the frame. One skyline repeat is this wide (WU); the band is
 * one repeat tall at the image's 8:1. Sized to the strip of cap the camera sees: parked at the wall, the cranes and
 * stacks rise from the cap to the top of the frame; at cruise the whole skyline, stack tops included, stands in it.
 * Small against the 76 WU wall, so it reads as far off. Mirrored repeats: every seam meets its own mirror, and the
 * cranes face both ways down the wall.
 */
export const FOUNDRY_FAR_WORKS_TILE_WU = 200;
const FAR_WORKS_TALL = FOUNDRY_FAR_WORKS_TILE_WU / FAR_WORKS_ASPECT;
/** The band's seat: on the cap (y = the south wall top), this far behind the wall's inner face. */
export const FOUNDRY_FAR_WORKS_SEAT_INSET_WU = 6;
// The image's bottom rows fade out; this much of the band sits under its seat, where the cap strip in front hides it.
const FAR_WORKS_SINK = 0.05;
// The stack glow is the band's backlight: the works' own furnace light on the sky, so the cranes read as silhouettes.
// It is solid sky up to the skyline's top (the band is painted over the cap's top face, so a see-through sky would show
// the cap and its amber markers through it), then fades out over the rest of its height.
const STACK_GLOW_OVER = 1.6;
const STACK_GLOW_TALL = FAR_WORKS_TALL * STACK_GLOW_OVER;
const STACK_GLOW_SOLID = (1 - FAR_WORKS_SINK) / STACK_GLOW_OVER;
// The band ends where the top wall ends (corner to corner over the side walls), so no skyline hangs past a corner. Its
// skyline slides along it by this share of the camera's travel: it lags the wall it stands on, so it reads as far off.
const FAR_WORKS_PARALLAX = 0.3;
// Where the image's twin stacks stand (u in one repeat): seated on the hall's centre line.
export const FOUNDRY_FAR_WORKS_STACKS_U = 0.635;

// Distant shift silhouettes. The far works band (the painted crane-and-chimney skyline) rises from the top wall's cap in
// front of its stack glow; the freight span stamps the actual gantry seats into a small unlit map once per hall, out
// past the wall. Three sprites share Three's built-in quad and never add a light or a moving shadow caster.
// `loadTexture(path)` resolves the skyline image (null: no image loader, the far works band stays off).
export function createFoundryBackdrop(root, own, gantries, halfX, halfZ, loadTexture = null) {
  const width = 512, height = 64, span = halfX * 2 + 1000;
  function print(columns, draw, rows = 1) {
    const pixels = new Uint8Array(columns * height * rows * 4);
    const ink = new Uint32Array(pixels.buffer);
    // The art uses greyscale ink. The room palette supplies the light.
    function bar(x, y, w, h, tone, alpha = 255) {
      const value = (alpha << 24) | (tone * 0x010101);
      for (let i = y; i < y + h; ++i) ink.fill(value, i * columns + x, i * columns + x + w);
    }
    for (let row = 0; row < rows; row++) {
      draw((x, y, w, h, tone, alpha) => bar(x, row * height + y, w, h, tone, alpha), row);
    }
    const map = own(new THREE.DataTexture(pixels, columns, height * rows));
    map.repeat.y = 1 / rows;
    map.colorSpace = THREE.SRGBColorSpace;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.magFilter = THREE.LinearFilter;
    map.generateMipmaps = map.needsUpdate = true;
    return map;
  }

  const haze = print(1, bar => {
    for (let y = 0; y < height; ++y) {
      const fade = Math.max(0, (y + .5) / height - STACK_GLOW_SOLID) / (1 - STACK_GLOW_SOLID);
      bar(0, y, 1, 1, 255, Math.round(255 * (1 - fade) ** 1.7));
    }
  });
  const rail = print(width, (bar, withHook) => {
      for (const seat of gantries) {
        const x = Math.round(width * (.5 + seat.x / span));
        const b = withHook ? x - 28 : x;
        const y = withHook ? 51 : 33;
        bar(b - 26, 0, 5, y, 20);
        bar(b + 21, 0, 5, y, 20);
        bar(b - 35, y, 104, 3, 20);
        bar(b - 35, y + 8, 104, 1, 24);
        for (let i = 0; i < 104; i++) bar(b - 35 + i, y + 2 + Math.abs(6 - i % 12), 1, 2, 32);
        bar(b - 37, y - 4, 18, 12, 25);
        bar(b - 33, y + 1, 7, 2, 172);
        if (withHook) {
          bar(b + 41, y - 2, 15, 5, 25);
          bar(b + 45, y - 26, 1, 24, 26);
          bar(b + 50, y - 26, 1, 24, 26);
          bar(b + 37, y - 37, 22, 12, 18);
          bar(b + 39, y - 38, 18, 2, 152);
        }
      }
  }, 2);
  function layer(name, map, y, z, tall, order, sink = 0) {
    const material = own(new THREE.SpriteMaterial({ map, depthWrite: false, fog: false }));
    const sprite = new THREE.Sprite(material);
    sprite.name = name;
    sprite.center.set(.5, sink);
    sprite.position.set(0, y, z);
    sprite.scale.set(span, tall, 1);
    sprite.renderOrder = order;
    root.add(sprite);
    return sprite;
  }
  const capY = FOUNDRY_WALL_TOP_Y.south;
  const seatZ = halfZ + FOUNDRY_FAR_WORKS_SEAT_INSET_WU;
  const wallSpan = 2 * (halfX + 2 * FOUNDRY_WALL_HALF_DEPTH);
  const repeats = wallSpan / FOUNDRY_FAR_WORKS_TILE_WU;
  // The hall's centre line falls in an even (unmirrored) repeat, at the stacks: a mirrored repeat would seat its
  // buildings there instead.
  const stacksOnCentre = 2 * Math.floor(repeats / 4) + FOUNDRY_FAR_WORKS_STACKS_U - repeats / 2;
  // Drawn back to front: the freight span out past the wall, then the works' glow and the skyline band on the cap.
  const near = layer('Foundry freight span', rail, FOUNDRY_FLOOR_TOP_Y, halfZ + 260, 640, -23);
  const sky = layer('Foundry stack glow', haze, capY, seatZ, STACK_GLOW_TALL, -22);
  sky.scale.x = wallSpan;
  // Hidden until its skyline lands: a sprite with no map would draw a solid slab.
  const far = layer('Foundry far works', null, capY, seatZ, FAR_WORKS_TALL, -21, FAR_WORKS_SINK);
  far.scale.x = wallSpan;
  far.visible = false;
  // Looking out from the cockpit, the hall used to end at the tops of the
  // crates. Seat the upper mill beyond the walls, fixed in hall space. It
  // turns with the room and recedes as you fly, even in a continuous camera
  // switch. It can never lie between the overhead camera and the deck.
  const radius = Math.hypot(halfX, halfZ) + 3500;
  const millRepeats = 6;
  const heightWu = Math.PI * 2 * radius / (millRepeats * 3);
  const shell = own(new THREE.CylinderGeometry(radius, radius, heightWu, 72, 1, true));
  // Reverse the winding rather than asking the renderer for another program.
  shell.scale(-1, 1, 1);
  const mill = new THREE.Mesh(shell, own(new THREE.MeshBasicMaterial({
    color: 0xffffff, fog: false, depthWrite: false, toneMapped: false,
  })));
  mill.name = 'Foundry upper mill';
  mill.position.y = heightWu * 0.40;
  mill.visible = false;
  mill.renderOrder = 10;
  root.add(mill);
  const millReady = loadTexture ? Promise.resolve().then(() => loadTexture(FOUNDRY_CLERESTORY)).then(map => {
    if (!map?.isTexture) return;
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = THREE.MirroredRepeatWrapping;
    map.repeat.set(millRepeats, 1);
    map.offset.x = 0.31;
    map.generateMipmaps = true;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    mill.material.map = own(map);
    mill.material.needsUpdate = true;
  }, () => {}) : Promise.resolve();
  const worksReady = loadTexture ? Promise.resolve().then(() => loadTexture(FOUNDRY_FAR_WORKS_TEXTURE_PATH)).then(map => {
    if (map?.isTexture !== true) return;
    // Mirrored along the wall (every seam meets its own mirror), clamped top and bottom, full mip chain, trilinear.
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = THREE.MirroredRepeatWrapping;
    map.wrapT = THREE.ClampToEdgeWrapping;
    map.repeat.set(repeats, 1);
    map.offset.set(stacksOnCentre, 0);
    map.generateMipmaps = true;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.magFilter = THREE.LinearFilter;
    far.material.map = own(map);
    far.material.needsUpdate = true;
    far.visible = sky.visible;
  }, () => {}) : Promise.resolve();
  const rim = new THREE.Color();
  // The engine's default sprite sphere is as wide as the hall. Cull each strip with the same frustum the adjacent
  // conveyor already uses: the freight span past the wall, and the cap band (its box holds the band whatever way
  // the camera's up leans it).
  const outside = new THREE.Box3(new THREE.Vector3(-span * .55, -40, halfZ + 250),
    new THREE.Vector3(span * .55, 900, halfZ + 1200));
  const cap = new THREE.Box3(new THREE.Vector3(-wallSpan / 2, capY - 10, halfZ - 10),
    new THREE.Vector3(wallSpan / 2, capY + STACK_GLOW_TALL + 10, seatZ + STACK_GLOW_TALL + 10));
  return {
    rim,
    ready: Promise.all([worksReady, millReady]),
    cull(frustum, worldBounds, camera) {
      // Sprites turn to face the lens. Painted for the overhead view, which never turns; in the chase view a strip
      // wider than the hall swings round and cuts straight across it, so there they stay off.
      const view = camera.matrixWorldInverse.elements;
      const overhead = Math.abs(view[0]) > 0.995 && view[5] < 0.8;
      mill.visible = !!mill.material.map && view[5] > 0.72;
      near.visible = overhead && frustum.intersectsBox(worldBounds.copy(outside).applyMatrix4(root.matrixWorld));
      sky.visible = overhead && frustum.intersectsBox(worldBounds.copy(cap).applyMatrix4(root.matrixWorld));
      far.visible = sky.visible && far.material.map !== null;
    },
    set(view) {
      sky.material.color.setHex(view.horizon);
      far.material.color.setHex(view.works);
      rail.offset.y = view.crane ? .5 : 0;
      rim.setHex(view.rim);
    },
    frame(cameraX) {
      if (far.material.map) far.material.map.offset.x = stacksOnCentre - cameraX * FAR_WORKS_PARALLAX / FOUNDRY_FAR_WORKS_TILE_WU;
      near.position.x = cameraX * .1;
    },
  };
}
