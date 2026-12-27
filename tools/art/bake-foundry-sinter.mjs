// Seamless data plate for the Foundry. Red is heat in the fractures, green
// the cooled scale, blue the finer brushed and pitted surface of a casting.
// Rebuild with node tools/art/bake-foundry-sinter.mjs.
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';

const size = 512, data = Buffer.alloc(size * size * 3);
function rand(x, y, seed) {
  let h = Math.imul(x, 0x1b873593) ^ Math.imul(y, 0x6d2b79f5) ^ seed;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const mod = (x, n) => x - Math.floor(x / n) * n;
const ease = t => t * t * (3 - 2 * t);
const clamp = x => Math.min(1, Math.max(0, x));
const mix = (a, b, t) => a + (b - a) * t;
function noise(x, y, nx, ny, seed) {
  x = mod(x * nx, nx);
  y = mod(y * ny, ny);
  const a = Math.floor(x), b = Math.floor(y), c = (a + 1) % nx, d = (b + 1) % ny;
  const u = ease(x - a), v = ease(y - b);
  return mix(mix(rand(a, b, seed), rand(c, b, seed), u),
    mix(rand(a, d, seed), rand(c, d, seed), u), v) - .5;
}

// Distance between the first two advancing cooling fronts.
function seam(u, v, n) {
  const x = n * u, y = n * v;
  let first = 8, second = 8;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const a = Math.floor(x) + i, b = Math.floor(y) + j;
    const s = mod(a, n), t = mod(b, n);
    const dx = a + .13 + .74 * rand(s, t, 19) - x;
    const dy = b + .13 + .74 * rand(s, t, 83) - y;
    const d = dx * dx + dy * dy;
    second = Math.min(second, Math.max(first, d));
    first = Math.min(first, d);
  }
  return Math.sqrt(second) - Math.sqrt(first);
}

for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
  const u = x / size, v = y / size;
  let warp = 0, skew = 0, grit = 0;
  for (let n = 4; n <= 256; n *= 2) {
    const weight = 1 / n;
    warp += noise(u, v, n, n, 221) * weight;
    skew += noise(u, v, n, n, 478) * weight;
    if (n >= 32) grit += noise(u, v, n, n, 55) * Math.sqrt(weight * 15);
  }
  const p = u + warp * .27, q = v + skew * .32;
  const crack = seam(p, q, 7);
  const chips = seam(p, q, 23);
  const pool = ease(clamp(.50 + noise(p, q, 6, 6, 29) + .55 * noise(p, q, 13, 13, 67)));
  const abrasion = rand(x, y, 137) - .5;
  const crust = .48 + .46 * grit + .28 * noise(p, q, 14, 14, 591) + abrasion * .23;
  const split = Math.exp(-crack * (8 - 4 * pool)) * .68 + Math.exp(-crack * 40) * .46;
  const embers = Math.max(0, .13 + grit) * (1 - ease(clamp(chips * 7)));
  const heat = (.10 + .31 * pool + .87 * split + embers + .28 * grit)
    * (.37 + .68 * pool) + abrasion * .055;
  const score = noise(u, v, 22, 338, 709) * .31 + noise(u, v, 7, 178, 13) * .12;
  const i = 3 * (x + y * size);
  data[i] = Math.round(clamp(heat) * 255);
  data[i + 1] = Math.round(clamp(crust) * 255);
  data[i + 2] = Math.round(clamp(.54 + .42 * grit + score + abrasion * .47) * 255);
}
const target = fileURLToPath(new URL('../../assets/background/foundry-sinter.webp', import.meta.url));
const result = await sharp(data, { raw: { width: size, height: size, channels: 3 } })
  .webp({ quality: 88, effort: 5, smartSubsample: true }).toFile(target);
console.log('Foundry sinter', result.width, result.height, result.size, 'bytes');
