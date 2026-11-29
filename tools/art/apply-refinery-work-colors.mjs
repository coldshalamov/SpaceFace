// Bring the detailed work-view tanks closer to the brighter site-view colors.
// The unmodified bake is the baseline so repeated exports do not compound it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const target = process.argv[2];
if (!target || process.argv.length !== 3) throw new Error('Usage: node tools/art/apply-refinery-work-colors.mjs <export.glb>');
const dir = path.join(root, 'assets/works/refinery/source/textures');
const baseline = await sharp(path.join(dir, 'refinery_lod0_basecolor.png')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const ids = await sharp(path.join(dir, 'refinery_lod0_id.png')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(target);
const texture = doc.getRoot().listTextures().find(t => t.getName() === 'refinery_lod0_basecolor');
if (!texture || texture.getMimeType() !== 'image/png') throw new Error('Refinery work-view authoring atlas not found');
const image = await sharp(texture.getImage()).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
for (const item of [baseline, ids, image]) {
  if (item.info.width !== 1024 || item.info.height !== 1024 || item.info.channels !== 4) throw new Error('Unexpected refinery atlas dimensions');
}
let selected = 0;
for (let i = 0; i < ids.data.length; i += 4) {
  const tank = ids.data[i] === 107 && ids.data[i + 1] === 31 && ids.data[i + 2] === 20;
  const stack = ids.data[i] === 92 && ids.data[i + 1] === 36 && ids.data[i + 2] === 18;
  if (!tank && !stack) continue;
  const factors = tank ? [2.2, 0.9, 0.8] : [1.8, 1, 0.9];
  for (let c = 0; c < 3; c++) image.data[i + c] = Math.min(255, Math.round(baseline.data[i + c] * factors[c]));
  selected++;
}
if (!selected) throw new Error('No refinery tank or stack pixels found');
texture.setImage(await sharp(image.data, { raw: { width: 1024, height: 1024, channels: 4 } }).png().toBuffer());
fs.writeFileSync(target, await io.writeBinary(doc));
