import { rigFinishSheet } from './rigFinishSheets.js';
import { custodyMark } from '../custodyMark.js';
import { cloneMaterialPreservingShaderHooks } from '../materialClone.js';

// Paint, welds and a laid cable, all at the scale of the tug's deck fittings.
const tiles = {
  navy: 0, steel: 1, ivory: 2, teal: 3, orange: 4, iron: 5, recess: 5, stripe: 6, comb: 7,
  wire: 8, flood: 9, arc: 10, pod: 11, pennant: 12, number: 13, stop: 14, guide: 15,
};
const palette = [0x203443, 0x92a1a1, 0xe0dac4, 0x167c82, 0xe97032, 0x12232a, 0xef9a33, 0x394c55,
  0x718488, 0xd6ccaa, 0x40dfe5, 0x606f54, 0xd7d5be, 0xdedac4, 0xbf5334, 0x596367];
const colors = Object.fromEntries(Object.entries(tiles).map(([key, tile]) => [key, palette[tile]]));
export function hitchUv(uv, tile, u, v) {
  // Split the old pennant square between the rolled saddle and the one
  // readable face of the starboard work plate.
  if (tile === 'intake' || tile === 'pennant') {
    const y = tile === 'intake' ? 20 + 41 * v : 3 + 13 * v;
    uv.push((3 + 58 * u) / 256, (192 + y) / 256);
    return;
  }
  const k = tiles[tile];
  uv.push(((k % 4) * 64 + 3 + 58 * u) / 256, ((k >> 2) * 64 + 3 + 58 * v) / 256);
}

function sheet() {
  const map = new Uint8Array(256 * 256 * 4), orm = new Uint8Array(map.length);
  const lamps = new Uint8Array(map.length), normal = new Uint8Array(map.length);
  const transfer = new Uint32Array(24 * 24).fill(colors.pennant);
  custodyMark((x, y, w, h, color) => {
    for (let i = y; i < y + h; i++) transfer.fill(color, i * 24 + x, i * 24 + x + w);
  }, false, colors.recess, 0xe34f19, colors.pennant);
  const cut = ['01110011111', '11011000011', '11011000110', '10001000110', '11011001100', '11011001100', '01110001100'];
  for (let i = 0; i < 65536; i++) {
    const x = i & 63, y = (i >> 8) & 63, k = ((i >> 6) & 3) + 4 * Math.floor(i / (64 * 256)), j = 4 * i;
    const u = Math.min(x, 63 - x), v = Math.min(y, 63 - y), edge = Math.min(u, v);
    const grain = Math.imul(Math.imul(i, 0x91ac7461) ^ (i >> 1), 0xd8f091c9) >>> 15;
    let color = palette[k], rough = 171, metal = 46, slope = 0;
    if (k === tiles.pennant) {
      if (y < 18) color = y < 8 || y > 13 ? colors.teal : colors.pennant;
      else if (y < 22 || y > 59 || u < 6) color = colors.recess;
      else if (x >= 10 && x < 54 && y >= 23 && y < 59) {
        // +X runs up the ship. +V runs towards starboard.
        const col = Math.floor((y - 23) * 24 / 36);
        const row = Math.floor((53 - x) * 24 / 44);
        color = transfer[row * 24 + col];
      }
    }
    if (k === tiles.number && cut[Math.floor((48 - y) / 5)]?.[Math.floor((x - 10) / 4)] === '1') color = colors.navy;
    if (k === tiles.stripe && (x + Math.floor(.61 * y)) % 26 < 13) color = colors.recess;
    if (k === tiles.pod && (x < 14 || x > 47)) color = colors.navy;
    if (k === tiles.pod && x > 18 && x < 43 && v > 19 && (v > 27 || Math.abs(x - 30) < 5)) color = colors.ivory;
    if (k === tiles.comb && u > 7 && v > 9) color = y % 7 < 4 ? colors.recess : colors.steel;
    if (k === tiles.guide && v > 18) color = v > 27 ? colors.recess : colors.steel;
    if (k === tiles.wire) {
      const strand = (x * 7 + y) % 34;
      color = strand < 5 ? colors.recess : (x - y) % 4 === 0 ? colors.steel : colors.wire;
      slope = (strand - 17) * 5;
    } else if (k !== tiles.arc) {
      if (edge < 4) color = colors.recess;
      else if (edge === 4 || ((grain & 31) < 3 && edge < 10)) color = colors.steel;
      if (k < 5 || k === tiles.number || k === tiles.pod) {
        const rivet = (u - 9) ** 2 + (v - 9) ** 2;
        if (rivet < 10) color = rivet > 4 ? colors.recess : colors.steel;
      }
    }
    if (color === colors.steel || k === tiles.wire) { rough = 112; metal = 194; }
    if (k === tiles.arc || ((k === tiles.flood || k === tiles.stop) && v > 12 && u > 6 && x % 17 > 2)) {
      lamps[j] = k === tiles.arc ? 15 : 255;
      lamps[j + 1] = k === tiles.arc ? 188 : k === tiles.stop ? 55 : 208;
      lamps[j + 2] = k === tiles.arc ? 214 : k === tiles.stop ? 16 : 138;
    }
    const value = (grain & 31) - 17 - (k === tiles.wire ? Math.abs(slope) * .35 : 0);
    for (let c = 0; c < 3; c++) map[j + c] = Math.min(255, Math.max(0, ((color >> (16 - 8 * c)) & 255) + value));
    orm[j] = color === colors.recess ? 163 : 255; orm[j + 1] = rough + (grain & 31); orm[j + 2] = metal;
    normal[j] = 128 + slope; normal[j + 1] = 128 + (k === tiles.comb && y % 7 === 3 ? 90 : 0); normal[j + 2] = 244;
    map[j + 3] = orm[j + 3] = lamps[j + 3] = normal[j + 3] = 255;
  }
  return [map, normal, orm, lamps];
}

const finishes = new WeakMap();
export function hitchFinish(base) {
  if (finishes.has(base)) return finishes.get(base);
  const m = cloneMaterialPreservingShaderHooks(base);
  const maps = rigFinishSheet('ship_kestrel', sheet);
  m.userData.spacefaceSharedAsset = true;
  m.userData.spacefaceBatchKey += '|hitch-towing';
  m.color.setHex(0xf1f5f3);
  m.map = maps.map;
  m.aoMap = m.roughnessMap = m.metalnessMap = maps.orm;
  m.roughness = 1;
  m.metalness = .91;
  m.normalMap = maps.normal;
  m.emissiveMap = maps.lamps;
  m.emissive.setHex(0xffffff);
  m.emissiveIntensity = 1.75;
  finishes.set(base, m);
  return m;
}
