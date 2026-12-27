import * as THREE from 'three';
import { cloneMaterialPreservingShaderHooks } from '../materialClone.js';

// Two full cheek panels and a row of smaller, interchangeable cutter plates.
// The same coordinates carry the gouge, steel exposure and heat in its recess.
const W = 512, H = 256;
const skins = ['iron', 'steel', 'bone', 'oxide', 'tally', 'gunmetal', 'cut', 'hazard',
  'ember', 'gills', 'grille', 'burn', 'cable', 'weld', 'hearth', 'ash'];
const tiles = Object.fromEntries(skins.map((name, index) => [name, index]));
export function crusherUv(uv, finish, u, v) {
  if (finish === 'cheek' || finish === 'days') {
    uv.push(((finish === 'days' ? 256 : 0) + 4 + 248 * u) / W, (4 + 120 * v) / H);
  } else {
    const t = tiles[finish];
    uv.push(((t % 8) * 64 + 3 + 58 * u) / W, (128 + (t >> 3) * 64 + 3 + 58 * v) / H);
  }
}

const steel = 0xa5a09a, iron = 0x29282b, coal = 0x090d10, bone = 0xdcc89d;
const oxide = 0x912719, red = 0xd84329, dried = 0x501819, rust = 0x743b26;
const paint = [iron, steel, bone, oxide, 0x292728, 0x494d53, 0xb5ae9c, 0xe69331,
  0x992217, coal, 0x292a30, 0x31201e, 0x5c5550, iron, 0x451412, 0x1d2021];

function mill() {
  const n = W * H, surface = new Uint32Array(n), relief = new Uint8Array(n).fill(22);
  const map = new Uint8Array(4 * n), normal = new Uint8Array(4 * n);
  const lamps = new Uint8Array(4 * n), orm = new Uint8Array(4 * n);
  let seed = 6391;
  const roll = v => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8) % v;
  const heat = (i, r, g, b) => {
    lamps[i * 4] = r; lamps[i * 4 + 1] = g; lamps[i * 4 + 2] = b;
  };
  for (let i = 0; i < n; i++) {
    const x = i % W, y = Math.floor(i / W), a = x % 64, b = y % 64;
    const id = Math.floor(x / 64) + 8 * (Math.floor(y / 64) - 2);
    const u = Math.min(a, 63 - a), v = Math.min(b, 63 - b);
    const edge = y < 128 ? Math.min(x % 256, 255 - x % 256, y, 127 - y) : Math.min(u, v);
    let color = y < 128 ? (x < 256 ? bone : iron) : paint[id];
    if (id === tiles.hazard && (a + Math.floor(b * .52)) % 27 < 14) color = coal;
    if (id === tiles.cut && a > 40) color = a > 48 ? 0xede1c6 : 0x766e62;
    if (id === tiles.cable) {
      const lay = (a + Math.floor(.74 * b)) % 13;
      color = lay < 3 ? coal : lay === 4 ? steel : 0x695d54;
      relief[i] = 17 + lay;
    }
    if (id === tiles.ember) heat(i, 217, 19, 3);
    if (id === tiles.hearth) {
      const band = Math.abs(b - 32) + Math.abs(a - 32) * .17;
      if (band < 19) heat(i, 255, band < 7 ? 140 : 24, band < 5 ? 66 : 3);
      if (band < 5) color = 0xef6021;
    }
    if ((id === tiles.gills || id === tiles.grille) && u > 9 && v > 8) {
      color = b % 12 < 6 ? coal : 0x43434a;
      relief[i] = b % 12 < 6 ? 8 : 23;
      if (id === tiles.gills && b % 12 < 5) heat(i, 213, 23, 7);
    }
    if (id === tiles.weld && (v < 5 || Math.abs(b - 32) < 3)) {
      color = a % 5 < 2 ? steel : rust;
      relief[i] = 28 + roll(9);
    }
    if (id !== tiles.cable && id !== tiles.ember && id !== tiles.cut) {
      if (edge < 4) { color = coal; relief[i] = 13; }
      else if (edge < 6 || (edge < 11 && roll(6) === 0)) color = roll(4) ? steel : rust;
    }
    surface[i] = color;
  }
  const line = (x, y, dx, dy, r, color, z = 22) => {
    const count = Math.max(1, Math.hypot(dx, dy));
    for (let j = 0; j <= count; j++) {
      const start = Math.round(x + j / count * dx) + Math.round(y + j / count * dy) * W;
      for (let a = 0; a < r; a++) {
        const p = start + a * W;
        surface.fill(color, p, p + r);
        relief.fill(z, p, p + r);
      }
    }
  };
  // A grim little industrial safety board with a hand-tallied second shift.
  const type = [[14, 17, 19, 21, 25, 17, 14], [30, 17, 17, 17, 17, 17, 30],
    [14, 17, 17, 31, 17, 17, 17], [17, 17, 10, 4, 4, 4, 4], [15, 16, 16, 14, 1, 1, 30]];
  for (let k = 0; k < type.length; k++) for (let y = 0; y < 7; y++) for (let x = 0; x < 5; x++) {
    if (type[k][y] & (16 >> x)) line(274 + k * 42 + (k ? 14 : 0) + x * 7, 94 - y * 11, 0, 4, 7, k ? bone : red);
  }
  for (const [x, y] of [[278, 13], [349, 13], [418, 13], [260, 141]]) {
    const r = y < 128 ? 23 : 34;
    for (let j = 0; j < 4; j++) line(x + j * 11, y, 4 + roll(5), r - roll(4), 4, red);
    line(x - 1, y + r - 7, 47, 6 - r, 4, red);
  }
  // A chipped ivory plate on the broken rake. One dried impact trails aft,
  // behind the contact area, with dark clutch marks dragged along bare steel.
  for (let j = 0; j < 92; j++) {
    const x = 209 + roll(33), y = 47 + roll(46), width = 2 + roll(8);
    line(x, y, -10 - roll(j < 14 ? 180 : 68), roll(22) - 11, width, roll(3) ? dried : 0x74201a);
    line(54 + roll(181), 13 + roll(99), -roll(15), roll(5), 1 + roll(4), dried);
  }
  for (let i = 0; i < 75; i++) {
    const x = 63 + roll(443), y = 7 + roll(103);
    line(x, y, -roll(53), roll(9) - 4, 1 + roll(2), roll(2) ? rust : steel, 16);
  }
  for (const x of [14, 58, 192, 237, 265, 492]) for (const y of [9, 108]) {
    line(x, y, 0, 0, 11, coal, 14);
    line(x + 2, y + 2, 0, 0, 7, steel, 31);
  }
  for (let i = 0; i < n; i++) {
    const d = i * 4, c = surface[i];
    const dx = relief[i % W ? i - 1 : i] - relief[i % W < W - 1 ? i + 1 : i];
    const dy = relief[i >= W ? i - W : i] - relief[i < n - W ? i + W : i];
    const noise = roll(27) - 15 + Math.min(14, Math.max(-16, -dx - dy));
    for (let k = 0; k < 3; k++) map[d + k] = Math.max(0, Math.min(255, ((c >> (16 - k * 8)) & 255) + noise));
    orm[d] = relief[i] < 16 ? 113 : 255;
    orm[d + 1] = (c === steel ? 89 : c === bone || c === dried ? 178 : 135) + roll(32);
    orm[d + 2] = c === bone || c === dried || c === red ? 39 : c === steel ? 207 : 130;
    const length = 127 / Math.sqrt(dx * dx + dy * dy + 128);
    normal[d] = 128 + dx * length; normal[d + 1] = 128 + dy * length; normal[d + 2] = 128 + 11.3 * length;
    map[d + 3] = normal[d + 3] = orm[d + 3] = lamps[d + 3] = 255;
  }
  function texture(data, name, srgb) {
    const t = new THREE.DataTexture(data, W, H);
    t.name = 'Ironback_' + name;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  }
  return { map: texture(map, 'Scars', true), normal: texture(normal, 'Beads'),
    orm: texture(orm, 'Temper'), lamps: texture(lamps, 'Heat', true) };
}

let maps;
const variants = new WeakMap();
const shells = new WeakMap();

// Only the factory shell is burnished charcoal. The original authored maps,
// shader hooks and every player-applied pigment survive on their own variants.
export function charcoalShell(base) {
  if (shells.has(base)) return shells.get(base);
  const m = cloneMaterialPreservingShaderHooks(base);
  m.userData.spacefaceSharedAsset = true;
  m.userData.spacefaceBatchKey += '|ironback-charcoal';
  m.color.setHex(0x2c292c);
  m.roughness = .58;
  m.metalness = .26;
  shells.set(base, m);
  return m;
}

export function crusherFinish(base) {
  if (variants.has(base)) return variants.get(base);
  maps ??= mill();
  const m = cloneMaterialPreservingShaderHooks(base);
  m.userData.spacefaceSharedAsset = true;
  m.userData.spacefaceBatchKey += '|ironback-crusher';
  m.color.setHex(0xf9f6f3);
  m.normalMap = maps.normal;
  m.map = maps.map;
  m.aoMap = m.roughnessMap = m.metalnessMap = maps.orm;
  m.emissiveMap = maps.lamps;
  m.emissiveIntensity = 1.95;
  m.emissive.setHex(0xffffff);
  m.roughness = 1;
  m.metalness = .84;
  variants.set(base, m);
  return m;
}
