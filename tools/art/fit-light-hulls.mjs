// Run with node tools/art/fit-light-hulls.mjs [--write]. The original D2
// simplifier isn't shipped. Keep its exact vertex/index/paint streams at
// the head of each section so another cut can replace these fittings.
import { readFile, writeFile } from 'node:fs/promises';
import { ShapeUtils, Vector2 } from 'three';
import packed from '../../src/render/lightHullsData.js';

const file = new URL('../../src/render/lightHullsData.js', import.meta.url);
const bytes = Buffer.from(packed, 'base64');
const header = bytes.readUInt32LE();
const table = JSON.parse(bytes.toString('utf8', 4, 4 + header));
const blocks = [];
let offset = 0;

// D2 paint is sqrt(linear RGB), sqrt(emission / 8), metal and roughness.
// No extra lights. Use the old ivory inlay to catch light across the curl.
const violet = [72, 60, 118, 0, 0, 0, 67, 125];
const ivory = [178, 161, 140, 0, 0, 0, 42, 148];
const shoe = [65, 53, 48, 0, 0, 0, 168, 160];
const scrape = [160, 143, 118, 0, 0, 0, 128, 135];
const fittings = {
  ghost(plate) {
    // Quiet night wing and a single broken wave from wasp_outfits.py.
    plate(.015, .048, violet, [[-.53,.375],[.32,.375],[.12,.49],[-.19,.586],
      [-.58,.639],[-.36,.538],[-.27,.476],[-.32,.446]]);
    plate(.064, 0, ivory, [[-.47,.605],[-.218,.52],[-.153,.46],[-.20,.435],
      [-.245,.451],[-.215,.405],[-.15,.402],[-.083,.454],[-.157,.526],[-.253,.562]]);
  },
  reaver(plate, side) {
    // A cutting jaw, one old dark tooth and one bright replacement.
    plate(-.009, .059, side > 0 ? scrape : shoe, [[.651,.19],[.757,.176],
      [.829,.167],[.756,.074],[.742,.132],[.675,.125]]);
    plate(-.016, .065, scrape, [[.60,.137],[.675,.149],[.631,.065]]);
  },
  jackal(plate) {
    // Magazine straps over the long ochre shoulders, with the ends folded down.
    for (const x of [-.37, -.19]) {
      plate(.083, .029, shoe, [[x,.238],[x+.085,.238],[x+.124,.468],[x+.038,.468]]);
    }
  },
};

for (const row of table) {
  const { name, verts, tris, base = [verts, tris] } = row;
  const [nv, nt] = base;
  if (nv > verts || nt > tris) throw Error('Missing base mesh for ' + name);
  const start = 4 + header + row.offset;
  const indices = start + verts * 6;
  const paint = indices + tris * 6;
  const extra = [], faces = [], colors = [];
  if (Object.hasOwn(fittings, name)) {
    row.base = base;
    for (const side of [-1, 1]) {
      // Two-sided flat material. Keep a single face on flush inlays.
      function plate(y, height, color, points) {
        const first = nv + extra.length / 3;
        const n = points.length;
        for (const level of height ? [y + height, y] : [y]) {
          for (const [x, z] of points) {
            extra.push(Math.round(16384 * x), Math.round(16384 * level), Math.round(16384 * z * side));
            colors.push(...color);
          }
        }
        const contour = points.map(([x, z]) => new Vector2(x, side * z));
        for (const [a, b, c] of ShapeUtils.triangulateShape(contour, [])) {
          faces.push(first + c, first + b, first + a);
          if (height) faces.push(first + n + a, first + n + b, first + n + c);
        }
        const clockwise = ShapeUtils.isClockWise(contour);
        if (height) for (let i = 0; i < n; i++) {
          const a = first + i, b = first + (i + 1) % n;
          if (clockwise) faces.push(b, a, a + n, b + n, b, a + n);
          else faces.push(a, b, a + n, b, b + n, a + n);
        }
      }
      fittings[name](plate, side);
    }
  }
  const block = Buffer.concat([
    bytes.subarray(start, start + nv * 6), Buffer.from(Int16Array.from(extra).buffer),
    bytes.subarray(indices, indices + nt * 6), Buffer.from(Uint16Array.from(faces).buffer),
    bytes.subarray(paint, paint + nv * 8), Buffer.from(colors),
  ]);
  row.verts = nv + extra.length / 3;
  row.tris = nt + faces.length / 3;
  if (row.tris > Math.ceil(nt * 1.10) || block.length !== row.verts * 14 + row.tris * 6) throw Error(name);
  row.offset = offset;
  offset += block.length;
  blocks.push(block);
}
const json = JSON.stringify(table);
const length = Math.ceil(json.length / 4) * 4;
const prefix = Buffer.alloc(4);
prefix.writeUInt32LE(length);
const data = Buffer.concat([prefix, Buffer.from(json.padEnd(length)), ...blocks]).toString('base64');
const lines = data.match(/.{1,4000}/g).map(chunk => "  '" + chunk + "',");
const output = ['// D2 light hulls with fitted silhouettes. Regenerate with tools/art/fit-light-hulls.mjs --write.',
  'export default [', ...lines, "].join('');", ''].join('\n');
if (process.argv.includes('--write')) await writeFile(file, output);
else if ((await readFile(file, 'utf8')).replaceAll('\r\n', '\n') !== output) throw Error('Stale light hulls');
