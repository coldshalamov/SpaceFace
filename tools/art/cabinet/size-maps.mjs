// Non-destructive reference bake for director comparisons. Never overwrite live textures.
// node tools/art/cabinet/size-maps.mjs <new output folder>
// node tools/art/cabinet/verify.mjs <same output folder>
import sharp from 'sharp';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';

if (!process.argv[2]) throw new Error('Supply a new output directory');
const dir = resolve(process.argv[2]);
await mkdir(dir);
const sizes = { mill: 1408, relief: 1408, orm: 704, scale: 256, grime: 512 };
for (const [name,width] of Object.entries(sizes)) {
  const file = name+'.webp';
  const source = sharp(join('assets/opening/cabinet',file));
  // Preserve normalized tile positions and avoid lossy channel mixing in data maps.
  const bytes = await source.resize({ width, withoutEnlargement: true })
    .webp({ lossless: name !== 'mill', quality: 95, effort: 2 }).toBuffer();
  await writeFile(join(dir,file),bytes,{flag:'wx'});
}
