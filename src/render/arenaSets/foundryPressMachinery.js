// Purposeful industrial silhouettes and moving toothed jaws for every live Foundry press.
// Pure row and geometry builders sharing the hall's existing steel sheet, lamp lens and
// stored-light materials: zero extra textures, zero new shader programs, bounded instancing.
import * as THREE from 'three';
import { FOUNDRY_FLOOR_TOP_Y, FOUNDRY_OBSTACLE_KINDS } from '../../data/foundryHall.js';
import { FOUNDRY_PRESS_BED_GAPS, LEVEL_COLORS } from './foundryLevelArchitecture.js';
import { STEEL, steelSheetUv } from './foundrySteelSheet.js';

const PRESS_HALF_X = 46;
const PRESS_HALF_Z = 38;
const RAM_WIDTH = PRESS_HALF_X * 2; // 92 WU along throat width
const RAM_HALF_DEPTH = 19; // 38 WU along throat corridor
const RAM_HALF_HEIGHT = 3; // 6 WU thick rim

/** Column-mounted press warning beacon scale (fits inside the 16 x 76 column top). */
export const PRESS_BEACON_SCALE_ALONG_Z = Object.freeze([10, 2.6, 22]);
export const PRESS_BEACON_SCALE_ALONG_X = Object.freeze([22, 2.6, 10]);

/**
 * Transform a press-local box `[lx, ly, lz, w, h, d, hex, topSteel, sideSteel]` into a hall-local
 * steelBlocks row. `yaw % 2 === 1` rotates +90 degrees around Y (matching foundryHall.js).
 */
function pressBoxRow(press, lx, ly, lz, w, h, d, hex, topSteel = STEEL.rolled, sideSteel = STEEL.rolled) {
  const rot90 = press.yaw % 2 === 1;
  return [
    press.local.x + (rot90 ? -lz : lx),
    ly,
    press.local.z + (rot90 ? lx : lz),
    rot90 ? d : w,
    h,
    rot90 ? w : d,
    hex,
    0,
    topSteel,
    sideSteel,
  ];
}

/**
 * Static industrial superstructure for each live press (collars grounding the guide rods,
 * overhead side yoke beams, hazard end caps, beacon plinths, throat bolster lips and slide
 * guide rails). Stays strictly outside the open throat so flying hulls are never occluded.
 */
export function buildPressFrameRows(layouts) {
  const rows = [];
  const floor = FOUNDRY_FLOOR_TOP_Y;
  const top = FOUNDRY_OBSTACLE_KINDS.press.top;
  const height = top - floor;
  const colX = PRESS_HALF_X + 8; // 54 WU, centre of each 16 x 76 column
  for (const { press } of layouts) {
    const crusher = press.yaw % 2 === 1;
    for (const side of [-1, 1]) {
      // Overhead yoke tying the column's twin piston rods into a single C-frame cheek.
      rows.push(pressBoxRow(press, side * colX, top + 17.5, 0, 11, 5, 70, LEVEL_COLORS.pressTop, STEEL.flange, STEEL.rail));
      // Raised steel cradle beneath the enlarged column beacon bar.
      rows.push(pressBoxRow(press, side * colX, top + 0.4, 0, 13.5, 0.8, 26, 0x2c3238, STEEL.flange, STEEL.rail));
      // Machined bolster lip along the column foot, anchoring the column onto the slatted bed.
      rows.push(pressBoxRow(press, side * (PRESS_HALF_X - 1.2), floor + 1.8, 0, 2.6, 3.6, 74, 0x3c434b, STEEL.foot, STEEL.foot));
      for (const end of [-1, 1]) {
        // Hydraulic guide collars grounding the vertical rods into the column cap.
        rows.push(pressBoxRow(press, side * colX, top + 1.6, end * 29, 12.5, 3.2, 12.5, 0x454c54, STEEL.flange, STEEL.rail));
        // Hazard end-caps on the overhead yoke corners, marking live press silhouette.
        rows.push(pressBoxRow(press, side * colX, top + 17.6, end * 32, 12.2, 5.4, 5.5, LEVEL_COLORS.hazard, STEEL.strap, STEEL.strap));
        // Vertical slide guide channels flanking the open throat corridor.
        // The crusher ram shifts east toward the anvil, so only its west mouth rails stand inside the corridor.
        if (crusher && end < 0) continue;
        rows.push(pressBoxRow(press, side * (PRESS_HALF_X - 0.8), floor + height / 2, end * 31, 3.0, height, 6.5, 0x3b424b, STEEL.column, STEEL.column));
      }
    }
  }
  return rows;
}

/**
 * Four corner tell-light bars per live press, seated directly on the overhead yoke hazard caps
 * so every live press mouth reads as amber standby / red warning even from across the bay.
 */
export function buildPressTellBarRows(layouts) {
  const rows = [];
  const top = FOUNDRY_OBSTACLE_KINDS.press.top;
  const colX = PRESS_HALF_X + 8;
  for (const { press } of layouts) {
    for (const side of [-1, 1]) {
      for (const end of [-1, 1]) {
        rows.push(pressBoxRow(press, side * colX, top + 20.8, end * 32, 10, 1.6, 5, null));
      }
    }
  }
  return rows;
}

/**
 * Moving toothed jaw assembly in ram-local coordinates (Y=0 sits at ramY; bottom meets
 * FOUNDRY_DECK_Y when dropped 30 WU). Six bevelled steel fangs on each edge align exactly
 * over FOUNDRY_PRESS_BED_GAPS, angled outward so the overhead camera sees the bright cutting
 * bevels while leaving the open frame's centre window completely unobstructed.
 */
export function buildPressJawGeometry() {
  const positions = [];
  const normals = [];
  const trim = [];
  const index = [];
  const pitch = RAM_WIDTH / FOUNDRY_PRESS_BED_GAPS;

  const pushVertex = (p, n, uv, ao) => {
    positions.push(p[0], p[1], p[2]);
    normals.push(n[0], n[1], n[2]);
    trim.push(uv[0], uv[1], ao, 0);
    return positions.length / 3 - 1;
  };

  // Emit a quad whose winding is guaranteed to face `expectedNormal`.
  const quad = (c0, c1, c2, c3, expectedNormal) => {
    const e1 = [c1[0][0] - c0[0][0], c1[0][1] - c0[0][1], c1[0][2] - c0[0][2]];
    const e2 = [c3[0][0] - c0[0][0], c3[0][1] - c0[0][1], c3[0][2] - c0[0][2]];
    const nx = e1[1] * e2[2] - e1[2] * e2[1];
    const ny = e1[2] * e2[0] - e1[0] * e2[2];
    const nz = e1[0] * e2[1] - e1[1] * e2[0];
    const len = Math.hypot(nx, ny, nz) || 1;
    const dot = nx * expectedNormal[0] + ny * expectedNormal[1] + nz * expectedNormal[2];
    const flip = dot < 0;
    const n = flip ? [-nx / len, -ny / len, -nz / len] : [nx / len, ny / len, nz / len];
    const i0 = pushVertex(c0[0], n, c0[1], c0[2]);
    const i1 = pushVertex(c1[0], n, c1[1], c1[2]);
    const i2 = pushVertex(c2[0], n, c2[1], c2[2]);
    const i3 = pushVertex(c3[0], n, c3[1], c3[2]);
    if (flip) index.push(i0, i3, i2, i0, i2, i1);
    else index.push(i0, i1, i2, i0, i2, i3);
  };

  // Twelve forged crusher fangs: 6 along the +z jaw rail, 6 along the -z jaw rail.
  const yTop = 2.85;
  const yBot = -RAM_HALF_HEIGHT; // lands flush on FOUNDRY_DECK_Y at dropWu = 30
  const halfTopX = 4.2;
  const halfTipX = 2.6;
  const zInner = RAM_HALF_DEPTH - 0.4; // tucks cleanly into the rim, clear of the proof-load stripe
  const zOuterTop = RAM_HALF_DEPTH + 4.0;
  const zOuterTip = RAM_HALF_DEPTH + 6.2; // slopes outward-and-downward so the blade bevel faces the sky

  for (const side of [-1, 1]) {
    const zB = side * zInner;
    const zT = side * zOuterTop;
    const zE = side * zOuterTip;
    for (let j = 0; j < FOUNDRY_PRESS_BED_GAPS; j++) {
      const cx = -PRESS_HALF_X + (j + 0.5) * pitch;
      const island = j === 0 || j === FOUNDRY_PRESS_BED_GAPS - 1 ? STEEL.toothOchre : STEEL.tooth;
      const uv = (u, down) => steelSheetUv(island, u, down);
      const tL = [cx - halfTopX, yTop, zT];
      const tR = [cx + halfTopX, yTop, zT];
      const bL = [cx - halfTopX, yTop, zB];
      const bR = [cx + halfTopX, yTop, zB];
      const eL = [cx - halfTipX, yBot, zE];
      const eR = [cx + halfTipX, yBot, zE];
      const kL = [cx - halfTipX, yBot, zB];
      const kR = [cx + halfTipX, yBot, zB];
      // Machined top shoulder
      quad([bL, uv(0, 0.2), 0.92], [tL, uv(0, 0.55), 1.0], [tR, uv(1, 0.55), 1.0], [bR, uv(1, 0.2), 0.92], [0, 1, 0]);
      // Upward-facing sloped cutting bevel catching the overhead sodium light
      quad([tL, uv(0, 0.55), 0.98], [eL, uv(0.15, 0.98), 0.85], [eR, uv(0.85, 0.98), 0.85], [tR, uv(1, 0.55), 0.98], [0, 0.36, side]);
      // Tapered left and right forged cheeks
      quad([bL, uv(0, 0.2), 0.62], [kL, uv(0.1, 0.95), 0.38], [eL, uv(0.8, 0.95), 0.6], [tL, uv(0.95, 0.2), 0.72], [-1, 0, 0]);
      quad([bR, uv(0, 0.2), 0.62], [tR, uv(0.95, 0.2), 0.72], [eR, uv(0.8, 0.95), 0.6], [kR, uv(0.1, 0.95), 0.38], [1, 0, 0]);
    }
  }

  // Twin side cheek guide sleeves clamping the moving jaw onto the columns' slide ways.
  const sHalfZ = 21.5;
  const sYTop = 3.4;
  const sYBot = -3.2;
  const sUv = (u, down) => steelSheetUv(STEEL.strap, u, down);
  for (const side of [-1, 1]) {
    const xIn = side * (PRESS_HALF_X - 2.6);
    const xOut = side * (PRESS_HALF_X + 1.0);
    const loX = Math.min(xIn, xOut);
    const hiX = Math.max(xIn, xOut);
    // Top cap
    quad([[loX, sYTop, -sHalfZ], sUv(0, 0.1), 0.9], [[loX, sYTop, sHalfZ], sUv(1, 0.1), 0.9],
      [[hiX, sYTop, sHalfZ], sUv(1, 0.9), 0.9], [[hiX, sYTop, -sHalfZ], sUv(0, 0.9), 0.9], [0, 1, 0]);
    // Outer and inner vertical walls
    quad([[xOut, sYTop, -sHalfZ], sUv(0, 0.1), 0.72], [[xOut, sYBot, -sHalfZ], sUv(0, 0.9), 0.42],
      [[xOut, sYBot, sHalfZ], sUv(1, 0.9), 0.42], [[xOut, sYTop, sHalfZ], sUv(1, 0.1), 0.72], [side, 0, 0]);
    quad([[xIn, sYTop, -sHalfZ], sUv(0, 0.1), 0.68], [[xIn, sYTop, sHalfZ], sUv(1, 0.1), 0.68],
      [[xIn, sYBot, sHalfZ], sUv(1, 0.9), 0.4], [[xIn, sYBot, -sHalfZ], sUv(0, 0.9), 0.4], [-side, 0, 0]);
    // Front and rear end caps
    for (const end of [-1, 1]) {
      const z = end * sHalfZ;
      quad([[loX, sYTop, z], sUv(0, 0.1), 0.75], [[loX, sYBot, z], sUv(0, 0.9), 0.45],
        [[hiX, sYBot, z], sUv(1, 0.9), 0.45], [[hiX, sYTop, z], sUv(1, 0.1), 0.75], [0, 0, end]);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('foundryIsland', new THREE.Float32BufferAttribute(trim, 4));
  geometry.setIndex(index);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.name = 'sf-foundry-press-jaws';
  return geometry;
}
