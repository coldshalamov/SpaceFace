// Apply the authored paint swatch after Blender's export. The atlas alpha carries
// emissive data, so only RGB in the paint tile may be changed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const input = process.argv[2];
if (!input || process.argv.length !== 3) throw new Error('Usage: node tools/art/apply-gas-tap-paint.mjs <export.glb>');
const swatch = path.join(root, 'assets/works/gas_tap/source/textures/gas_tap_paint_worn_v2.png');
const paint = await sharp(swatch).resize(256, 256).removeAlpha().raw().toBuffer();
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
const textures = doc.getRoot().listTextures().filter(t => t.getName().startsWith('gas_tap_atlas_basecolor'));
if (!textures.length) throw new Error('Gas tap base-color atlas not found');
for (const texture of textures) {
  if (texture.getMimeType() !== 'image/png') throw new Error('Expected an uncompressed authoring PNG');
  const { data, info } = await sharp(texture.getImage()).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  if (info.width !== 1024 || info.height !== 1024 || info.channels !== 4) throw new Error('Unexpected gas tap atlas dimensions');
  // Blender UV tile 0 is the bottom-left tile in the exported PNG.
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const dst = ((y + 768) * 1024 + x) * 4;
    const src = (y * 256 + x) * 3;
    for (let c = 0; c < 3; c++) data[dst + c] = Math.round(paint[src + c] * 0.76);
  }
  texture.setImage(await sharp(data, { raw: { width: 1024, height: 1024, channels: 4 } }).png().toBuffer());
}
fs.writeFileSync(input, await io.writeBinary(doc));
