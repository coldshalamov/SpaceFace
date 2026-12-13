// node scripts/art/bake-rescue-silicate.mjs
// The reviewed tile already wraps. Keep the same wrap in the height derivatives
// so light crossing the UV join doesn't reveal the edges of the source image.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { encodeToKTX2 } from 'ktx2-encoder';

const root = new URL('../../', import.meta.url);
const source = new URL('art/masters/helios/rescue-silicate.png', root);
const output = new URL('assets/ships/release/surfaces/common-rock/', root);
const base = PNG.sync.read(readFileSync(source));
const { width, height } = base;
if (width !== 1024 || height !== 1024) throw new Error('Expected the 1024 square rescue tile');

const normal = new PNG({ width, height });
const orm = new PNG({ width, height });
const relief = new Float32Array(width * height);
for (let i = 0; i < relief.length; i++) {
  const p = 4 * i;
  // Pale freshly split feldspar stands proud of the dark mineral seams.
  relief[i] = (base.data[p] + 2 * base.data[p + 1] + base.data[p + 2]) / (4 * 255);
}
const sample = (x, y) => relief[((y + height) % height) * width + (x + width) % width];
const byte = v => Math.round(255 * Math.min(1, Math.max(0, v)));
for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const p = 4 * (y * width + x);
    const h = sample(x, y);
    let nx = 0, ny = 0, cavity = 0;
    // Average across grit, chipped edges and the broad fracture planes.
    for (const r of [1, 3, 9]) {
      const l = sample(x - r, y), right = sample(x + r, y);
      const up = sample(x, y - r), down = sample(x, y + r);
      nx += l - right;
      ny += down - up; // +V points up, PNG rows point down.
      cavity += Math.max(0, (l + right + up + down) / 4 - h);
    }
    const scale = 1 / Math.hypot(nx, ny, 1);
    normal.data[p] = byte(.5 + .5 * nx * scale);
    normal.data[p + 1] = byte(.5 + .5 * ny * scale);
    normal.data[p + 2] = byte(.5 + .5 * scale);
    normal.data[p + 3] = 255;

    orm.data[p] = byte(1 - Math.min(.58, cavity * .65));
    orm.data[p + 1] = byte(.94 - .34 * h + .12 * cavity);
    orm.data[p + 2] = 0; // silicate is dielectric
    orm.data[p + 3] = 255;
  }
}

// Match textureBank's url + '.ktx2' and world texture orientation. TextureLoader
// flips raster rows on upload. Compressed textures need that flip at bake time.
for (const [role, map] of Object.entries({ basecolor: base, normal, orm })) {
  const color = role === 'basecolor';
  const path = fileURLToPath(new URL(`rescue_${role}-x3.webp`, output));
  const png = PNG.sync.write(map, { colorType: 2 });
  execFileSync('magick', ['png:-', '-strip', '-quality', color ? '88' : '96',
    '-define', 'webp:method=6', path], { input: png });
  const packed = await encodeToKTX2(png, {
    imageDecoder: () => map,
    isYFlip: true,
    generateMipmap: true,
    isInputSRGB: color,
    isPerceptual: color,
    isSetKTX2SRGBTransferFunc: color,
    // Keep the directional channels independent. The diffuse face and the
    // low-contrast dielectric pack leave room for raster fallbacks with ETC1S.
    isUASTC: role === 'normal',
    qualityLevel: 225,
    needSupercompression: role === 'normal',
    enableRDO: role === 'normal',
    isNormalMap: role === 'normal',
  });
  writeFileSync(path + '.ktx2', packed);
}
