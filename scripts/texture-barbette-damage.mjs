import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { textureWreckMaterial } from './texture-plate-curl-torn.mjs';

export function textureBarbetteDamage(input, output = input) {
  return textureWreckMaterial(input, output, 'Forge_bastion_paint2__dead', 'spacefaceBarbetteDamage');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2] || process.argv.length > 4) throw new Error('Usage: node scripts/texture-barbette-damage.mjs input.glb [output.glb]');
  await textureBarbetteDamage(resolve(process.argv[2]), resolve(process.argv[3] || process.argv[2]));
}
