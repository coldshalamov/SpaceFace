// Give albedo-only surfaces real relief by deriving a normal map from their own albedo luminance.
//
// The defect this fixes: a material with base colour but no normal map renders as flat plastic
// beside a neighbour with relief. The wear and chips visible in the albedo are exactly what the eye
// expects to feel, so a height field taken from that same luminance is honest — it makes the
// surface feel like what it already looks like, without inventing new detail or shifting colour.
//
// Cheaper than authoring a new map per material: one derived 512px normal per distinct albedo, and
// the render-package externaliser shares identical payloads across packages automatically.
//
//   node scripts/relief-albedo-only-surfaces.mjs --dry-run
//   node scripts/relief-albedo-only-surfaces.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);

const ROOT = process.cwd();
const DRY = process.argv.includes('--dry-run');
// Every authoring source that ships a place/part body, including the incubator packs whose true
// authoring source lives outside assets/ships/parts.
const SOURCE_DIRS = [
  'assets/ships/parts/places', 'assets/ships/parts/engines', 'assets/ships/parts/cockpits',
  'assets/ships/parts/fins', 'assets/ships/parts/gear', 'assets/ships/parts/greebles',
  'assets/ships/parts/weapons', 'assets/ships/parts/pods', 'assets/ships/parts/hulls',
  'assets/ships/parts/wholeships', 'assets/ships/parts/works',
  'assets/incubator/wreck_aftermath_pack/source',
  'assets/incubator/everyday_space_kit/source',
];
// Relief strength per family of surface: stone and wreckage want more bite than paint.
const STRENGTH = 2.2;
const SIZE = 512;

const io = () => new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

const isExpectedBare = (n) => /glass|canopy|optic|lens|solar_cell|emissive|glow|_light_|^esk_light|hazard|VoidDisc|FractureMouth|^Material_slit_LOD|^Material_lamp_LOD|artwork|information|billboard|decal|poster|sign|screen|hologram|deck_grate|grate/i.test(n || '');

async function deriveNormal(png) {
  // Height from luminance, then a Sobel-ish gradient into a tangent-space normal.
  const { data, info } = await sharp(png).greyscale().resize(SIZE, SIZE, { fit: 'inside' })
    .raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height;
  const blur = await sharp(Buffer.from(data), { raw: { width: W, height: H, channels: 1 } })
    .blur(1.1).raw().toBuffer();
  const at = (x, y) => blur[((y + H) % H) * W + ((x + W) % W)] / 255;
  const out = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 0.5 * STRENGTH;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 0.5 * STRENGTH;
      let nx = -dx, ny = dy, nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len; ny /= len; nz /= len;
      const i = (y * W + x) * 3;
      out[i] = Math.round((nx * 0.5 + 0.5) * 255);
      out[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
    }
  }
  return { buf: await sharp(out, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer(), W, H };
}

const normalCache = new Map(); // albedo sha -> {png, sha, W, H}
let totalFixed = 0, totalMaterials = 0;

for (const dirRel of SOURCE_DIRS) {
  const dir = path.join(ROOT, dirRel);
  if (!fs.existsSync(dir)) continue;
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.glb'))) {
    const file = path.join(dir, f);
    let doc;
    try { doc = await io().read(file); } catch { continue; }
    const root = doc.getRoot();
    let fixed = 0;
    const made = [];

    for (const material of root.listMaterials()) {
      const name = material.getName() || '';
      if (isExpectedBare(name)) continue;
      const base = material.getBaseColorTexture();
      if (!base || material.getNormalTexture()) continue; // already has relief, or nothing to derive from
      const img = base.getImage();
      if (!img || !img.byteLength) continue;

      const key = createHash('sha256').update(img).digest('hex');
      let derived = normalCache.get(key);
      if (!derived) {
        derived = await deriveNormal(img);
        derived.sha = createHash('sha256').update(derived.buf).digest('hex');
        normalCache.set(key, derived);
      }
      const tex = doc.createTexture(`relief_${derived.sha.slice(0, 10)}`)
        .setMimeType('image/png').setImage(derived.buf);
      tex.setURI('');
      material.setNormalTexture(tex);
      material.setNormalScale(1.0);
      fixed++;
      made.push(`${name}(${derived.W}x${derived.H})`);
    }

    if (fixed) {
      totalFixed += fixed;
      totalMaterials += fixed;
      const label = dirRel.replace('assets/', '').replace('/source', '');
      console.log(`  ${label}/${f.padEnd(34)} +relief=${fixed} ${made.join(' ')}`);
      if (!DRY) await io().write(file, doc);
    }
  }
}

console.log(`\n${DRY ? 'DRY RUN: would add' : 'added'} relief to ${totalFixed} material slots across part bodies`);
console.log(`distinct derived normal maps: ${normalCache.size}`);
