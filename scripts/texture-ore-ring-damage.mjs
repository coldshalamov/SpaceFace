import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { textureWreckMaterial } from './texture-plate-curl-torn.mjs';

export function textureOreRingDamage(input, output = input) {
  return textureWreckMaterial(input, output, 'Forge_ore_barge_wk_frame', 'spacefaceOreRingDamage');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2] || process.argv.length > 4) throw new Error('Usage: node scripts/texture-ore-ring-damage.mjs input.glb [output.glb]');
  await textureOreRingDamage(resolve(process.argv[2]), resolve(process.argv[3] || process.argv[2]));
}
