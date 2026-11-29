import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addWreckDamageTexture } from './texture-aft-slab-damage.mjs';

export function textureArmorBeltDamage(input, output = input) {
  return addWreckDamageTexture(input, output, 'Forge_bastion_paint', 'spacefaceArmorBeltDamage');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2] || process.argv.length > 4) throw new Error('Usage: node scripts/texture-armor-belt-damage.mjs input.glb [output.glb]');
  await textureArmorBeltDamage(resolve(process.argv[2]), resolve(process.argv[3] || process.argv[2]));
}
