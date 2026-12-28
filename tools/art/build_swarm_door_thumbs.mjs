// Run after replacing the Swarm door kit art or hull photographs.
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { SWARM_DOOR_THUMBS, doorThumbSize } from '../../src/ui/swarmDoorThumbnails.js';

const root = new URL('../../', import.meta.url);
await mkdir(new URL('assets/ui/generated/swarm-door/', root), { recursive: true });
for (const [file, output] of Object.entries(SWARM_DOOR_THUMBS)) {
  const dir = file.startsWith('ship_') ? 'renders/hulls' : 'kit/assets/tiles';
  const image = sharp(fileURLToPath(new URL(`assets/ui/${dir}/${file}`, root)));
  const { width, original } = doorThumbSize(file);
  if ((await image.metadata()).width !== original) throw new Error(`Update source width for ${file}`);
  await image.resize({ width, kernel: 'lanczos3' }).webp({ lossless: true })
    .toFile(fileURLToPath(new URL(output, root)));
}
