// node tools/art/pack-helios-orbit.mjs then node scripts/encode-world-ktx2.mjs
// The top of the lossless shipping raster is its own master. Repacking the
// side strip never resizes, resamples or recompresses the original pixels.
import { readFile, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { HELIOS_ORBIT } from '../../src/render/deepFieldDesign.js';

const { width, height, originalHeight, sideHeight } = HELIOS_ORBIT;
const target = new URL('../../assets/background/deep-sky/sky-helios-sundered-orbit.png', import.meta.url);
const horizons = new URL('../../art/masters/helios/port-and-starboard.png', import.meta.url);
const packed = await readFile(target);
const side = await readFile(horizons);
const panels = [];
for (let row = 0; row < 2; row++) {
  const input = await sharp(side).extract({ left: 0, top: row * 512, width: 1536, height: 512 })
    .resize(width / 2, sideHeight, { fit: 'fill' }).png().toBuffer();
  panels.push({ left: row * (width / 2), top: height - sideHeight, input });
}
const sky = await sharp(packed).extract({ left: 0, top: 0, width, height: originalHeight })
  .extend({ bottom: height - originalHeight, extendWith: 'copy' })
  .composite(panels).removeAlpha().png({ compressionLevel: 9 }).toBuffer();
await writeFile(target, sky);
