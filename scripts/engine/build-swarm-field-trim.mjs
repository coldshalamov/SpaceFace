// node scripts/engine/build-swarm-field-trim.mjs [--check]
// The field gun keeps its trim in arenas that never load the Foundry sheet.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const source = 'assets/background/foundry-machine-trim.webp';
const output = new URL('../../src/render/swarmFieldTrim.generated.js', import.meta.url);
const sheet = fileURLToPath(new URL('../../' + source, import.meta.url));
const width = 256, height = 128;

const indexed = await sharp(sheet).resize(width, height)
  .png({ palette: true, colours: 16, dither: 0, effort: 9 }).toBuffer();
const rgb = await sharp(indexed).flip().removeAlpha().raw().toBuffer();
const palette = new Map();
const bytes = Buffer.alloc(width * height / 2);
for (let i = 0; i < width * height; i++) {
  const color = rgb.readUIntBE(i * 3, 3);
  if (!palette.has(color)) palette.set(color, palette.size);
  const index = palette.get(color);
  if (index > 15) throw new Error('Field trim exceeds the four-bit palette');
  bytes[i >> 1] |= index << (i % 2 ? 0 : 4);
}

const colors = Array.from(palette.keys(), n => '0x' + n.toString(16).padStart(6, '0')).join(', ');
const moduleText = `// ${source}, ${width} x ${height}, bottom row first.
// sharp resize, indexed PNG (16 colours, no dither), two indices per byte, high nibble first.
export const FIELD_PALETTE = [${colors}];
export const FIELD_TRIM = "${bytes.toString('base64')}";
`;

if (process.argv.includes('--check')) {
  if ((await readFile(output, 'utf8')).replaceAll('\r\n', '\n') !== moduleText) {
    throw new Error('Field trim is stale. Run node scripts/engine/build-swarm-field-trim.mjs');
  }
} else {
  await writeFile(output, moduleText);
}
console.log(`Swarm field trim ${width} × ${height}, ${palette.size} colours, ${bytes.length} packed bytes`);
