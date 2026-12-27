import * as THREE from 'three';
import { cloneMaterialPreservingShaderHooks } from '../materialClone.js';

// The mortuary plate, clutched lid and crow glyph have their own allotments.
// Even a thin feather gets its own strip of enamel, a scored edge and a bevel.
const swatch = { iron: 0, steel: 1, oil: 2, ash: 3, bone: 4, green: 5, wine: 6, red: 7,
  black: 8, blade: 9, grille: 10, tooth: 11, brass: 12, wick: 13, vent: 15 };
const W = 256;
export function hearseUv(uv, finish, u, v) {
  if (finish === 'rates') uv.push((3 + u * 250) / W, (3 + v * 58) / W);
  else if (finish === 'print') uv.push((3 + u * 154) / W, (67 + v * 90) / W);
  else if (finish === 'crow') uv.push((163 + u * 90) / W, (67 + v * 90) / W);
  else {
    const tile = swatch[finish];
    uv.push(((tile % 8) * 32 + 2 + u * 28) / W, (162 + (tile >> 3) * 48 + v * 44) / W);
  }
}

// Hand-cut strokes, with a split stem and long thorns on the S and R.
const lettering = {
  S: [[18, 29, 3, 24, 1, 19, 16, 12, 13, 6, -2, 0]],
  T: [[0, 25, 18, 29], [9, 27, 4, -3]],
  I: [[12, 30, 4, -2], [4, 25, 14, 27], [1, 1, 11, 4]],
  F: [[0, -3, 5, 26, 18, 29], [2, 14, 15, 18]],
  R: [[-1, 0, 4, 27, 15, 29, 16, 20, 2, 12], [6, 14, 18, -4]],
  A: [[-2, -2, 12, 30, 15, 0], [3, 9, 18, 13]],
  E: [[18, 29, 4, 25, 0, 1, 14, 4], [2, 13, 13, 17]],
};
function coldStorage() {
  const n = W * W, paint = new Uint32Array(n), depth = new Uint8Array(n).fill(18);
  const base = new Uint8Array(n * 4), orm = new Uint8Array(n * 4);
  const normal = new Uint8Array(n * 4), emissive = new Uint8Array(n * 4);
  const chalk = 0xead8ad, iron = 0x282b32, bright = 0x969fa1, tar = 0x090d13, rust = 0x733528;
  const colors = [iron, bright, 0x273c49, 0x50445b, chalk, 0x154937, 0xb5aa91, tar,
    tar, 0x36373e, iron, 0xb7a379, 0xab7142, tar, 0x383743, tar];
  let seed = 241;
  const roll = limit => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8) % limit;
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, a = x % 32, b = (y - 160) % 48, id = (x >> 5) + (y >= 208 ? 8 : 0);
    let c = y < 64 ? 0x121d21 : x < 160 ? chalk : iron;
    if (y >= 160) {
      c = colors[id];
      if (id === swatch.blade && b > 34) c = b > 39 ? bright : 0x6c7883;
      if (id === swatch.tooth && a + b * .56 < 26) c = tar;
      if ((id === swatch.grille || id === swatch.vent) && b > 6 && b < 42 && a > 4 && a < 28) {
        depth[i] = b % 9 < 4 ? 8 : 21;
        c = b % 9 < 4 ? tar : 0x444851;
      }
      if (id === swatch.red || id === swatch.wick || (id === swatch.vent && depth[i] === 8)) {
        const wick = id === swatch.wick;
        emissive[i * 4] = wick ? 54 : 238;
        emissive[i * 4 + 1] = wick ? 239 : 32;
        emissive[i * 4 + 2] = wick ? 173 : 16;
      }
    }
    const edge = y < 64 ? Math.min(y, 63 - y, x, 255 - x) : y < 160
      ? Math.min(y - 64, 159 - y, x, 255 - x, Math.abs(160 - x)) : Math.min(a, 31 - a, b, 47 - b);
    if (edge < 2) { c = tar; depth[i] = 10; }
    else if (edge < 3 || (edge < 6 && !roll(7))) c = roll(4) ? bright : rust;
    paint[i] = c;
  }
  function scrape(x, y, u, v, diameter, color, drag = false) {
    const d = Math.max(1, Math.ceil(Math.hypot(u - x, v - y)));
    for (let k = 0; k <= d; k++) {
      const a = Math.round(x + (u - x) * k / d), b = Math.round(y + (v - y) * k / d);
      const r = diameter * (drag ? .5 - .37 * k / d : .5);
      for (let j = -Math.floor(r); j <= r; j++) for (let i = -Math.floor(r); i <= r; i++) {
        if (i * i + j * j > r * r || (drag && !roll(5))) continue;
        paint[(b + j) * W + a + i] = color;
      }
    }
  }
  for (const [i, letter] of [...'STIFFRATES'].entries()) {
    const x = 12 + i * 22 + (i >= 5 ? 13 : 0), y = 17 + roll(5);
    for (const stroke of lettering[letter]) for (let j = 2; j < stroke.length; j += 2) {
      scrape(x + stroke[j - 2], y + stroke[j - 1], x + stroke[j], y + stroke[j + 1], 4, chalk);
    }
  }
  // A hand dragged across the chipped porcelain. The thumb pulls apart
  // from the palm and four separate fingers hook over the opposite lip.
  const old = 0x501014, clot = 0x781216;
  for (let i = 0; i < 45; i++) {
    const x = 85 + roll(23), y = 95 + roll(32);
    scrape(x, y, x - 27 - roll(45), y - 3 - roll(9), 4 + roll(7), roll(3) ? old : rust, true);
  }
  scrape(92, 109, 105, 113, 34, clot);
  scrape(105, 120, 123, 130, 11, clot);
  scrape(94, 122, 104, 140, 10, old);
  for (const [x, y, len] of [[106, 100, 24], [110, 109, 31], [110, 117, 36], [108, 125, 24]]) {
    scrape(x, y, x + len, y + roll(12) - 5, 7, old);
    scrape(x + len, y, x + len - 12, y - 3, 4, clot, true);
  }
  for (let i = 0; i < 18; i++) {
    const y = 167 + roll(28);
    scrape(216 + roll(4), y, 196 + roll(16), y + roll(8), 2 + roll(4), roll(3) ? old : rust, true);
  }
  // Split beak in bone paint. Two clicks of the same knife on both tail fins.
  for (const [x, y, u, v] of [[173, 78, 219, 146], [182, 96, 240, 140], [207, 125, 229, 74],
    [205, 116, 242, 112], [185, 124, 178, 147], [185, 124, 212, 113]]) scrape(x, y, u, v, 6, chalk, true);
  for (let i = 0; i < 132; i++) {
    const x = 24 + roll(229), y = 4 + roll(247);
    scrape(x, y, x - 3 - roll(19), y + roll(7) - 3, 1, roll(3) ? bright : tar, true);
  }
  for (let i = 0; i < n; i++) {
    const j = 4 * i, c = paint[i], grain = roll(25) - 14;
    const dx = depth[i % W ? i - 1 : i] - depth[i % W < W - 1 ? i + 1 : i];
    const dy = depth[i >= W ? i - W : i] - depth[i < n - W ? i + W : i];
    for (let k = 0; k < 3; k++) base[j + k] = Math.max(0, Math.min(255, ((c >> (16 - 8 * k)) & 255) + grain));
    orm[j] = depth[i] < 14 ? 99 : 255;
    orm[j + 1] = (c === bright ? 64 : c === chalk ? 168 : 118) + roll(32);
    orm[j + 2] = c === chalk || c === old || c === clot ? 28 : 183;
    const gain = 127 / Math.sqrt(136 + dx * dx + dy * dy);
    normal[j] = 128 + dx * gain; normal[j + 1] = 128 + dy * gain; normal[j + 2] = 128 + 11.65 * gain;
    base[j + 3] = normal[j + 3] = orm[j + 3] = emissive[j + 3] = 255;
  }
  function texture(bytes, name, srgb) {
    const map = new THREE.DataTexture(bytes, W, W);
    map.name = 'Drifter_' + name;
    map.generateMipmaps = true;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.magFilter = THREE.LinearFilter;
    if (srgb) map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    map.needsUpdate = true;
    return map;
  }
  return { map: texture(base, 'Enamel', true), normal: texture(normal, 'Weld'),
    orm: texture(orm, 'Steel'), lamps: texture(emissive, 'Brake', true) };
}

let maps;
const variants = new WeakMap();
export function drifterFinish(base) {
  if (variants.has(base)) return variants.get(base);
  maps ??= coldStorage();
  const finish = cloneMaterialPreservingShaderHooks(base);
  finish.userData.spacefaceSharedAsset = true;
  finish.userData.spacefaceBatchKey += '|drifter-hearse';
  finish.color.setHex(0xfffaf1);
  finish.map = maps.map;
  finish.normalMap = maps.normal;
  finish.aoMap = finish.roughnessMap = finish.metalnessMap = maps.orm;
  finish.emissiveMap = maps.lamps;
  finish.emissiveIntensity = 1.8;
  finish.emissive.setHex(0xffffff);
  finish.roughness = 1;
  finish.metalness = .81;
  variants.set(base, finish);
  return finish;
}
