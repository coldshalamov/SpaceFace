// Rebuild with node tools/art/bake-breakwater-skin.mjs, then node scripts/encode-world-ktx2.mjs.
// All three slots share UV0. The source is a square straight-on diffuse master.
// Bake the recesses, edge rolls and paint response here, outside the render loop.
import sharp from 'sharp';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const source = await readFile(new URL('../../art/masters/helios/breakwater.png', import.meta.url));
const output = new URL('../../assets/ships/release/surfaces/breakwater/', import.meta.url);
const size = 768;
const raw = { width: size, height: size, channels: 3 };
const rgb = await sharp(source).resize(size, size).removeAlpha().raw().toBuffer();
const height = new Float32Array(size * size);
const normal = Buffer.alloc(rgb.length), orm = Buffer.alloc(rgb.length);
const clamp = v => Math.max(0, Math.min(1, v));
const byte = v => Math.round(clamp(v) * 255);
const ease = v => { const u = clamp(v); return u * u * (3 - 2 * u); };
const wrap = v => (v + size) % size;
const index = (x, y) => wrap(y) * size + wrap(x);

for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
  const i = index(x, y), j = 3 * i;
  const r = rgb[j], g = rgb[j + 1], b = rgb[j + 2];
  const value = (r + 2 * g + b) / 4;
  const enamel = ease((Math.max(r, g, b) - Math.min(r, g, b) - 16) / 55);
  // Straight expansion joints close both pairs of edges. The top and
  // bottom rib is wider to suggest gravity-dependent service runs.
  const edge = Math.min(x, size - 1 - x, Math.min(y, size - 1 - y) * .71);
  const joint = ease((edge - .3) * .42);
  const crest = Math.max(0, 1 - Math.abs(edge - 3.2));
  const deck = ease((value - 29) / 71);
  const bare = ease((value - 112) / 68) * (1 - enamel);
  height[i] = joint * (deck * 1.27 + Math.min(125, value) * .004 + crest * .25 + .16 * bare);
  const tint = .88 * joint;
  for (let c = 0; c < 3; c++) {
    rgb[j + c] = Math.round(rgb[j + c] * tint + 16 * (1 - joint) + 33 * crest);
  }
  // The service trench catches the least light. The freshly scuffed
  // metal on its lip is brighter and less rough than the baked paint.
  orm[j] = byte(.41 + .59 * deck * joint);
  orm[j + 1] = byte(.79 - .15 * deck - .22 * bare + .075 * enamel - .07 * crest);
  orm[j + 2] = byte(.67 - .21 * deck + .47 * bare - .31 * enamel + .12 * crest);
}

// Two scales of slope. Never let flecks of paint create full-height spikes.
// Screen rows run downward, the uploaded texture's V points up.
for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
  function slope(u, v) {
    const d = (a, b) => height[index(x - a, y - b)] - height[index(x + a, y + b)];
    return .32 * d(u,v) + .12 * (d(u+v,v-u) + d(u-v,v+u)) + .19 * d(3*u,3*v);
  }
  const dx = slope(1, 0), dy = slope(0, -1);
  const s = .5 / Math.sqrt(1 + dx*dx + dy*dy);
  const i = 3 * index(x, y);
  normal[i] = byte(.5 + dx * s);
  normal[i + 1] = byte(.5 + dy * s);
  normal[i + 2] = byte(.5 + s);
}

await mkdir(output, { recursive: true });
for (const [name, pixels, width] of [['plate', rgb, size], ['relief', normal, 512], ['orm', orm, 512]]) {
  const png = await sharp(pixels, { raw }).resize(width, width).png({ compressionLevel: 9 }).toBuffer();
  await writeFile(new URL(name + '.png', output), png);
}
