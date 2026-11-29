// Keep the generated paint on pale-metal atlas islands after Blender exports.
// The unmodified baked PNG supplies the mask and base color, making this
// operation idempotent when an LOD is imported and exported again.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const target = process.argv[2];
if (!target || process.argv.length !== 3) throw new Error('Usage: node tools/art/apply-extractor-paint.mjs <export.glb>');
const dir = path.join(root, 'assets/works/extractor/source/textures');
const paint = await sharp(path.join(dir, 'extractor_paint_worn_v2.png')).resize(1024, 1024).removeAlpha().raw().toBuffer();
const mean = paint.reduce((sum, value) => sum + value, 0) / paint.length;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(target);
const atlases = doc.getRoot().listTextures().flatMap(texture => {
  const match = /^extractor_atlas_lod([012])_basecolor/.exec(texture.getName());
  return match ? [{ texture, lod: Number(match[1]) }] : [];
});
if (!atlases.length) throw new Error('Extractor base-color atlas not found');
for (const { texture, lod } of atlases) {
  if (texture.getMimeType() !== 'image/png') throw new Error('Expected an authoring PNG');
  const source = await sharp(path.join(dir, `extractor_atlas_lod${lod}_basecolor.png`)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const dest = await sharp(texture.getImage()).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (const image of [source, dest]) {
    if (image.info.width !== 1024 || image.info.height !== 1024 || image.info.channels !== 4) throw new Error('Unexpected atlas dimensions');
  }
  let selected = 0;
  for (let i = 0; i < source.data.length; i += 4) {
    const [r, g, b] = source.data.subarray(i, i + 3);
    if (r < 170 || r > 176 || g < 178 || g > 185 || b < 182 || b > 191) continue;
    const j = i / 4 * 3;
    const delta = ((paint[j] + paint[j + 1] + paint[j + 2]) / 3 - mean) * 0.45;
    for (let c = 0; c < 3; c++) dest.data[i + c] = Math.max(0, Math.min(255, Math.round(source.data[i + c] + delta)));
    selected++;
  }
  if (!selected) throw new Error(`No pale-metal pixels in LOD${lod}`);
  texture.setImage(await sharp(dest.data, { raw: { width: 1024, height: 1024, channels: 4 } }).png().toBuffer());
}
fs.writeFileSync(target, await io.writeBinary(doc));
