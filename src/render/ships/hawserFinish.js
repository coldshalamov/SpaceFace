import * as THREE from 'three';
import { cloneMaterialPreservingShaderHooks } from '../materialClone.js';

// The top row carries the signwriter's two full-size deck panels. The lower
// rows are interchangeable castings, brake blocks and wearing surfaces.
const tiles = {
  iron: 0, graphite: 1, enamel: 2, cream: 3, chrome: 4, check: 5, louvre: 6, cable: 7,
  yellow: 8, hot: 9, tail: 10, glass: 11, strap: 12, pipe: 13, brass: 14, shadow: 15,
};
const ink = 0x12232a, milk = 0xefe2b6, paint = 0xe66524, brass = 0xdc992b;
const alloy = 0xb1c3c2, iron = 0x464951, rubber = 0x0b0e11, wake = 0x4db7b2;
const color = [iron, ink, paint, milk, alloy, ink, iron, iron, brass, 0x763522, rubber,
  0x29434e, ink, 0x738b98, 0xbc804d, rubber];

export function hawserUv(uv, skin, u, v) {
  if (skin === 'flames' || skin === 'sign') {
    uv.push(((skin === 'sign' ? 0 : 256) + 4 + 248 * u) / 512, (4 + 120 * v) / 256);
    return;
  }
  const t = tiles[skin];
  uv.push(((t % 8) * 64 + 3 + 58 * u) / 512, (128 + (t >> 3) * 64 + 3 + 58 * v) / 256);
}

// Cut speed lettering by hand. The slight forward lean follows the old
// owner's pinstripes. These are enamel masks on the pressure doors.
function signwriter(coat) {
  const paths = [
    [[15, 34], [15, 96], [37, 34], [37, 96]],
    [[55, 34], [48, 43], [48, 87], [55, 96], [66, 96], [73, 87], [73, 43], [66, 34], [55, 34]],
    [[93, 96], [98, 34], [114, 71], [122, 34], [133, 96]],
    [[136, 34], [150, 96], [154, 96], [165, 34]], [[143, 55], [161, 55]],
    [[176, 34], [176, 96]], [[199, 96], [177, 61], [198, 34]],
    [[235, 96], [209, 96], [209, 34], [235, 34]], [[209, 66], [230, 66]],
  ];
  for (const [dy, radius, pigment] of [[-4, 6, rubber], [0, 4, milk]]) for (const path of paths) {
    for (let i = 1; i < path.length; i++) {
      const [x, y] = path[i - 1], dx = path[i][0] - x, rise = path[i][1] - y;
      const length = Math.ceil(Math.hypot(dx, rise));
      for (let j = 0; j <= length; j++) {
        const v = Math.round(y + j * rise / length), u = Math.round(x + j * dx / length + (v - 33) * .15);
        for (let k = -radius; k < radius; k++) {
          const p = (v + dy + k) * 512 + u;
          coat.fill(pigment, p - radius, p + radius);
        }
      }
    }
  }
}

function layPaint() {
  const count = 512 * 256, coat = new Uint32Array(count), height = new Uint8Array(count).fill(22);
  const base = new Uint8Array(4 * count), lamps = new Uint8Array(4 * count);
  const normal = new Uint8Array(4 * count), orm = new Uint8Array(4 * count);
  let state = 30475;
  const roll = n => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) >>> 8) % n;
  for (let y = 0; y < 256; y++) for (let x = 0; x < 512; x++) {
    const i = y * 512 + x, t = ((y >> 6) - 2) * 8 + (x >> 6);
    const a = x & 63, b = y & 63, u = Math.min(a, 63 - a), v = Math.min(b, 63 - b);
    const edge = y < 128 ? Math.min(x & 255, 255 - (x & 255), y, 127 - y) : Math.min(u, v);
    let c = color[t];
    if (y < 128 && x < 256) {
      c = ink;
      if (y > 106 || y < 23) c = y < 16 || y > 113 ? paint : wake;
    } else if (y < 128) {
      // Three tongues of a drag-boat scallop, cut back into primer where
      // they meet the hot end of the exhaust. Two fine coach lines border it.
      const run = x - 256, offset = y + 8 * Math.sin(run * .024);
      const f = Math.min(Math.abs(offset - 31) * 7 - 195, Math.abs(offset - 69) * 8 - 246,
        Math.abs(offset - 104) * 6 - 142) + run;
      c = run < 41 ? paint : f < -19 ? paint : f < -12 ? ink : f < -3 ? milk : f < 2 ? wake : ink;
    }
    if (t === tiles.check) c = ((a >> 4) + (b >> 4)) % 2 ? ink : milk;
    if (t === tiles.strap && u < 14) c = u < 10 ? ink : brass;
    if (t === tiles.louvre && u > 8 && v > 8) {
      c = b % 8 < 4 ? rubber : b % 8 === 4 ? alloy : iron;
      height[i] = b % 8 < 4 ? 9 : 24;
    }
    if (t === tiles.pipe) c = a < 12 ? iron : a < 19 ? 0x616887 : a < 26 ? 0xa98d5f : alloy;
    if (t === tiles.cable) {
      const lay = (a * 5 + b) % 24;
      c = lay < 5 ? rubber : (a + b) % 4 ? iron : alloy;
      height[i] = 16 + (lay < 4 ? 0 : 10 - Math.abs(14 - lay));
    } else if (t !== tiles.pipe && t !== tiles.chrome && t !== tiles.shadow) {
      if (edge < 4) { c = rubber; height[i] = 12; }
      else if (edge === 4 || (edge < 10 && roll(12) === 0)) c = alloy;
    }
    if (t >= 0 && t < 4 && (u - 9) ** 2 + (v - 9) ** 2 < 8) {
      c = u === 9 || v === 9 ? alloy : rubber;
      height[i] = 27;
    }
    if ((t === tiles.hot && v < 18) || (t === tiles.tail && u > 5 && v > 13 && a % 17 > 3)
        || (t === tiles.glass && u > 7 && v > 10 && b % 19 > 3)) {
      lamps[4 * i] = t === tiles.glass ? 61 : 245;
      lamps[4 * i + 1] = t === tiles.glass ? 187 : t === tiles.hot ? 99 : 35;
      lamps[4 * i + 2] = t === tiles.glass ? 191 : 7;
    }
    coat[i] = c;
  }
  signwriter(coat);
  for (let k = 0; k < 95; k++) {
    const i = (8 + roll(109)) * 512 + 36 + roll(465);
    coat.fill(roll(4) ? iron : alloy, i - roll(23), i);
  }
  for (let i = 0; i < count; i++) {
    const j = i * 4, c = coat[i], value = roll(24) - 14;
    const dx = height[i % 512 ? i - 1 : i] - height[i % 512 < 511 ? i + 1 : i];
    const dy = height[i < 512 ? i : i - 512] - height[i + 512 < count ? i + 512 : i];
    const s = 126 / Math.sqrt(196 + dx * dx + dy * dy);
    for (let k = 0; k < 3; k++) base[j + k] = Math.max(0, ((c >> (16 - k * 8)) & 255) + value);
    normal[j] = 128 + s * dx; normal[j + 1] = 128 + s * dy; normal[j + 2] = 128 + s * 14;
    orm[j] = height[i] < 15 ? 123 : 255;
    orm[j + 1] = (c === alloy ? 65 : c === iron ? 122 : 163) + roll(25);
    orm[j + 2] = c === alloy ? 221 : c === iron ? 174 : 53;
    orm[j + 3] = base[j + 3] = normal[j + 3] = lamps[j + 3] = 255;
  }
  const texture = (bytes, name, srgb) => {
    const t = new THREE.DataTexture(bytes, 512, 256);
    t.name = 'Hawser_' + name;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return { map: texture(base, 'Scallops', true), metal: texture(orm, 'Heat'),
    normal: texture(normal, 'Braids'), lamps: texture(lamps, 'Lenses', true) };
}

let maps;
const variants = new WeakMap();
export function hawserFinish(base) {
  if (variants.has(base)) return variants.get(base);
  const finish = cloneMaterialPreservingShaderHooks(base);
  maps ??= layPaint();
  finish.userData.spacefaceSharedAsset = true;
  finish.userData.spacefaceBatchKey += '|hawser-trawl';
  finish.map = maps.map;
  finish.normalMap = maps.normal;
  finish.aoMap = finish.metalnessMap = finish.roughnessMap = maps.metal;
  finish.emissiveMap = maps.lamps;
  finish.emissive.setHex(0xffffff);
  finish.emissiveIntensity = 1.8;
  finish.color.setHex(0xf9f7ec);
  finish.roughness = 1;
  finish.metalness = .97;
  variants.set(base, finish);
  return finish;
}
