// Punk stencils and spray tags on the Foundry hall's floor: bay numbers, lane arrows, hazard triangles,
// KEEP CLEAR, and the X-eyed spray smiley (the game's logo mark) left on the deck beside pillars and
// door mouths, the way a worker would. Presentation only: one static mesh, one draw, one worn white
// atlas (assets/background/foundry-stencils-v1.png, tools/art/foundry_stencil_atlas.py) tinted per
// decal by vertex colour. Never touches the hall's shape, gravity or colliders: the marks are flat
// quads a hair above the paint layers, placed only where no solid stands.
import * as THREE from 'three';
import { FOUNDRY_FLOOR_TOP_Y, FOUNDRY_BAYS } from '../../data/foundryHall.js';
import { hash32 } from '../../core/rng.js';
import { FOUNDRY_BAY_EXTENTS } from './foundryLevelArchitecture.js';

export const FOUNDRY_STENCIL_TEXTURE_PATH = 'assets/background/foundry-stencils-v1.png';
/** Atlas cells, row-major from the top-left of a 4 x 4 sheet. Digits are cells 0-9. */
export const STENCIL_CELL = Object.freeze({ bay: 10, arrow: 11, smiley: 12, triangle: 13, keepClear: 14, smileyFlip: 15 });
/** Just above the highest paint layer (slats top out at floor + 0.9). */
export const STENCIL_Y = FOUNDRY_FLOOR_TOP_Y + 1.05;

// Worn paint: bone-white stencil, safety yellow, and a magenta spray for the tags (the hall's own
// sodium light stays warm; the pink is the slight punk drift).
// The deck's own response (a worn, dim floor) would sink paint to mud; the tint is lifted past 1 so a stencil
// reads as paint on steel in the same light the grey lane dashes get.
const STENCIL_GAIN = 2.2;
const BONE = 0xcfc6ac;
const YELLOW = 0xc98a2c;
export const MAX_SMILEY_TAGS = 3;
const SPRAY = [0xd22f78, 0xcfc6ac, 0x2fb7c9];

export function stencilCellUv(cell) {
  const col = cell % 4;
  const row = Math.floor(cell / 4);
  return { u0: col / 4, u1: (col + 1) / 4, v0: 1 - (row + 1) / 4, v1: 1 - row / 4 };
}

function bayExtents(bay) {
  const e = FOUNDRY_BAY_EXTENTS[bay.stamp] || FOUNDRY_BAY_EXTENTS.Y;
  return bay.yaw % 2 ? { hx: e.hz, hz: e.hx } : e;
}

/**
 * The stencil rows for a hall plan: { cell, x, z, size, ux, uz, hex }, where (ux, uz) is the unit
 * vector the decal's top points along (hall-local, floor plane). Deterministic: hash32 of the plan.
 */
export function foundryStencilRows(plan) {
  const rows = [];
  const solids = [];
  for (const s of plan.solids) {
    if (s.hallPiece === 'obstacle' || s.hallPiece === 'gatehouse') {
      solids.push([s.local.x, s.local.z, s.halfX + 8, s.halfZ + 8]);
    }
  }
  for (const m of plan.machines) solids.push([m.x, m.z, (m.halfX ?? 20) + 8, (m.halfZ ?? 20) + 8]);
  const clear = (x, z, r) => {
    for (const [sx, sz, hx, hz] of solids) {
      if (Math.abs(x - sx) < hx + r && Math.abs(z - sz) < hz + r) return false;
    }
    return true;
  };
  const add = (cell, x, z, size, ux, uz, hex) => {
    if (!clear(x, z, size * 0.5)) return rows;
    rows.push({ cell, x, z, size, ux, uz, hex });
    solids.push([x, z, size * 0.3, size * 0.3]);
    return rows;
  };
  const rot = (yaw) => [Math.sin(yaw), Math.cos(yaw)]; // yaw 0 = top of the decal points +z (screen-up in the gameplay camera)

  // Door mouths: a lane arrow pointing in, KEEP CLEAR further out on every other door, and a
  // smiley tag low on the jamb of a few.
  plan.doors.forEach((door, i) => {
    const nx = door.normal.x;
    const nz = door.normal.z;
    const px = door.local.x;
    const pz = door.local.z;
    add(STENCIL_CELL.arrow, px + nx * 134, pz + nz * 134, 68, nx, nz, BONE);
    if (hash32(i, 5) % 2 === 0) add(STENCIL_CELL.keepClear, px + nx * 210, pz + nz * 210, 84, nx, nx === 0 ? 1 : 0, YELLOW);
  });

  // Bay numbers: "BAY 07" lettered in a corner of every working bay, in the first free corner.
  FOUNDRY_BAYS.forEach((bay, i) => {
    const { hx, hz } = bayExtents(bay);
    const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
    const start = hash32(bay.x, bay.z) % 4;
    for (let k = 0; k < 4; k++) {
      const [cx, cz] = corners[(start + k) % 4];
      const x = bay.x + cx * (hx - 126);
      const z = bay.z + cz * (hz - 64);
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

  // Pillar bases: exactly three smiley tags in the whole hall (the mark is rationed, never wallpaper),
  // on the pillars with the lowest hash, on the side a worker would stand.
  const pillars = plan.solids.filter(piece => piece.obstacle === 'pillar')
    .map(piece => ({ piece, h: hash32(piece.local.x, piece.local.z, 77) })).sort((a, b) => a.h - b.h);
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

/** One static geometry for every row: world-flat quads with the atlas UVs and a tint per vertex. */
export function buildFoundryStencilGeometry(rows) {
  const positions = new Float32Array(rows.length * 12);
  const normals = new Float32Array(rows.length * 12);
  const uvs = new Float32Array(rows.length * 8);
  const colors = new Float32Array(rows.length * 12);
  const indices = new Uint32Array(rows.length * 6);
  const color = new THREE.Color();
  rows.forEach((row, i) => {
    const { cell, x, z, size, ux, uz, hex } = row;
    const rx = -uz;
    const rz = ux; // decal right: top (0, 1) puts right at (-1, 0), a half turn from the north-up case
    const half = size / 2;
    // top-left, top-right, bottom-right, bottom-left
    const corners = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([r, u]) => [x + rx * r * half + ux * u * half, z + rz * r * half + uz * u * half]);
    const { u0, u1, v0, v1 } = stencilCellUv(cell);
    const uv = [[u0, v1], [u1, v1], [u1, v0], [u0, v0]];
    color.setHex(hex).multiplyScalar(STENCIL_GAIN);
    corners.forEach(([cx, cz], k) => {
      const o = i * 12 + k * 3;
      positions[o] = cx; positions[o + 1] = STENCIL_Y; positions[o + 2] = cz;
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
