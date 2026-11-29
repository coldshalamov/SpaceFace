#!/usr/bin/env node
// Anvil condensate pod — reviewed wear atlas application.
//
// The pod's 1024x1024 forge_panel_albedo atlas is unique to this prop (siblings of the
// forge_panel family ship a 64x64 sheet). The reviewed wear treatment (2026-11-28 material
// pass) multiplies a patchy wear layer over the authored atlas: large soft scuff blotches,
// fine scratches inside them, faint seam grime, and a pristine field elsewhere, so the
// professional panel look and the material tints (Material_Warning orange / Material_Armor
// slate) stay intact. Resolution, UVs, panel seams, lamps, materials and geometry are
// unchanged; only this one embedded albedo image is replaced.
//
//   node scripts/texture-anvil-condensate-pod.mjs --atlas     # rebuild the wear atlas PNG
//   node scripts/texture-anvil-condensate-pod.mjs             # apply the reviewed atlas to the author GLB
//
// The wear atlas is derived deterministically from the reviewed scratch source in
// assets/incubator/anvil_condensate_pod/ and the authored atlas inside the author GLB.
// The release (KTX2) copy is NOT built here: scripts/build-place-release-assets.mjs owns
// the release encode contract, and the render package is rebuilt by
// scripts/build-render-package-pilots.mjs --only=anvil-condensate-pod.

import fs from 'node:fs';
import path, { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const ROOT = resolve(fileURLToPath(new URL('../', import.meta.url)));
const AUTHOR_GLB = 'assets/ships/parts/places/place_anvil_condensate_pod.glb';
const SOURCE_DIR = 'assets/incubator/anvil_condensate_pod';
const SCRATCH_SOURCE = `${SOURCE_DIR}/wear_scratches_source.png`;
const ATLAS_OUT = `${SOURCE_DIR}/forge_panel_albedo_wear.png`;
const TEX_NAME = 'forge_panel_albedo';

// Pinned treatment parameters (reviewed 2026-11-28, variant "a"):
// scratchFloor 0.55, blotch window [0.35,0.65], field fade 0.06, seam grime 0.05 @ blur 2.
const P = { scratchRange: 0.55, scratchFloor: 0.55, densityP: [0.35, 0.65], blotchFade: 0.06, seam: 0.05, seamBlur: 2 };

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = () => new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const percentile = (arr, p) => { const s = Float32Array.from(arr).sort(); return s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))]; };

async function buildAtlas() {
  const doc = await io().read(path.resolve(ROOT, AUTHOR_GLB));
  const tex = doc.getRoot().listTextures().find((t) => t.getName() === TEX_NAME);
  if (!tex) throw new Error(`${AUTHOR_GLB}: missing ${TEX_NAME}`);
  const base = await sharp(tex.getImage()).raw().toBuffer();
  const meta = await sharp(tex.getImage()).metadata();
  const { width: W, height: H } = meta;
  const gen = await sharp(path.resolve(ROOT, SCRATCH_SOURCE)).resize(W, H, { fit: 'fill' }).greyscale().raw().toBuffer();
  const lo = percentile(gen, 0.02); const hi = percentile(gen, 0.98);
  const norm = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) norm[i] = clamp01((gen[i] - lo) / (hi - lo));
  const median = percentile(norm, 0.5);
  const blur1 = async (arr, sigma) => {
    const { data, info } = await sharp(Buffer.from(arr.map((v) => Math.round(v * 255))), { raw: { width: W, height: H, channels: 1 } })
      .blur(sigma).raw().toBuffer({ resolveWithObject: true });
    const out = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) out[i] = data[i * info.channels] / 255;
    return out;
  };
  const blotch = await blur1(norm, Math.round(W * 0.045));
  const bLo = percentile(blotch, P.densityP[0]); const bHi = percentile(blotch, P.densityP[1]);
  const density = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) { const t = clamp01((blotch[i] - bLo) / (bHi - bLo)); density[i] = t * t * (3 - 2 * t); }
  const seamBin = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) seamBin[i] = base[i * 3] < 205 ? 1 : 0;
  const seam = await blur1(seamBin, P.seamBlur);
  const out = Buffer.alloc(W * H * 3);
  let fSum = 0; let fMin = 1;
  for (let i = 0; i < W * H; i++) {
    const d = clamp01(((median - norm[i]) / median) / P.scratchRange);
    const shaped = Math.pow(d, 1.6);
    const wear = P.blotchFade + (1 - P.blotchFade) * density[i];
    const localField = 1 - P.blotchFade * density[i];
    const scratch = 1 - wear * shaped * (1 - P.scratchFloor);
    let f = Math.min(localField, scratch) * (1 - P.seam * seam[i]);
    f = clamp01(f); fSum += f; fMin = Math.min(fMin, f);
    for (let c = 0; c < 3; c++) out[i * 3 + c] = Math.max(0, Math.min(255, Math.round(base[i * 3 + c] * f)));
  }
  const outPng = await sharp(out, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
  fs.mkdirSync(path.resolve(ROOT, SOURCE_DIR), { recursive: true });
  fs.writeFileSync(path.resolve(ROOT, ATLAS_OUT), outPng);
  const baseMean = base.reduce((s, v) => s + v, 0) / (W * H * 3);
  const outMean = out.reduce((s, v) => s + v, 0) / (W * H * 3);
  console.log(`wear atlas ${W}x${H} -> ${ATLAS_OUT}; factor mean ${(fSum / (W * H)).toFixed(4)} min ${fMin.toFixed(3)}; atlas mean ${baseMean.toFixed(1)} -> ${outMean.toFixed(1)} (${(100 * outMean / baseMean).toFixed(1)}%)`);
}

async function applyAtlas() {
  const atlasPath = path.resolve(ROOT, ATLAS_OUT);
  if (!fs.existsSync(atlasPath)) throw new Error(`${ATLAS_OUT} missing; run with --atlas first.`);
  const png = fs.readFileSync(atlasPath);
  const meta = await sharp(png).metadata();
  const doc = await io().read(path.resolve(ROOT, AUTHOR_GLB));
  const tex = doc.getRoot().listTextures().find((t) => t.getName() === TEX_NAME);
  if (!tex) throw new Error(`${AUTHOR_GLB}: missing ${TEX_NAME}`);
  const old = await sharp(tex.getImage()).metadata();
  if (old.width !== meta.width || old.height !== meta.height) {
    throw new Error(`reviewed atlas ${meta.width}x${meta.height} does not match embedded ${old.width}x${old.height}; refusing to change texture dimensions`);
  }
  tex.setMimeType('image/png').setImage(png);
  await io().write(path.resolve(ROOT, AUTHOR_GLB), doc);
  console.log(`applied reviewed wear atlas (${png.length} bytes png) to ${AUTHOR_GLB}`);
}

if (process.argv.includes('--atlas')) await buildAtlas();
else await applyAtlas();
