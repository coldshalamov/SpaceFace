#!/usr/bin/env node
// Foundry hall light bake, shipped prebaked.
//
//   node scripts/bake-foundry-light.mjs          (npm run bake:foundry-light)
//     -> assets/background/foundry-light-bake.bin   gzip of layer bytes then direction bytes
//     -> assets/background/foundry-light-bake.json  key, bounds, sizes and byte offsets
//   node scripts/bake-foundry-light.mjs --check  exit 1 when the shipped key no longer matches the hall
//
// WHY: the hall's plate and furnace lamps exist only in this bake. At runtime it used to be one
// worker try with a 3 s window, which a cold first launch (busy compiling shaders) could miss,
// leaving the whole session in a flat unlit room. The bake is a pure function of the hall plan, so
// the exact runtime product ships as a file. foundryLightBakeClient.js loads it after IndexedDB and
// before the worker, and accepts it only when its key equals hashFoundryLightBakeSpec of the
// current hall. Rerun this script whenever the hall's lamps, obstacles or bounds change;
// test/foundry-light-bake-shipped.test.mjs fails until you do.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

import {
  bakeFoundryLight, buildFoundryLightBakeSpec, hashFoundryLightBakeSpec,
} from '../src/render/arenaSets/foundryLightBake.js';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BIN_PATH = resolve(REPO, 'assets/background/foundry-light-bake.bin');
const MANIFEST_PATH = resolve(REPO, 'assets/background/foundry-light-bake.json');
export const FOUNDRY_LIGHT_BAKE_SCHEMA = 'spaceface.foundryLightBake.v1';

const spec = buildFoundryLightBakeSpec();
const key = hashFoundryLightBakeSpec(spec);

if (process.argv.includes('--check')) {
  let shipped = null;
  try { shipped = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')); } catch { /* reported below */ }
  if (shipped?.key !== key) {
    console.error(`foundry light bake is stale (shipped ${shipped?.key ?? 'nothing'}, hall ${key}); run npm run bake:foundry-light`);
    process.exit(1);
  }
  console.log(`foundry light bake matches the hall (${key})`);
  process.exit(0);
}

const started = performance.now();
const bake = bakeFoundryLight(spec);
const bakeMs = performance.now() - started;
if (bake.key !== key) throw new Error(`bake key ${bake.key} differs from spec key ${key}`);

const raw = new Uint8Array(bake.layers.byteLength + bake.direction.byteLength);
raw.set(bake.layers, 0);
raw.set(bake.direction, bake.layers.byteLength);
const packed = gzipSync(raw, { level: 9 });

const manifest = {
  schema: FOUNDRY_LIGHT_BAKE_SCHEMA,
  key,
  minX: bake.minX, minZ: bake.minZ, maxX: bake.maxX, maxZ: bake.maxZ,
  width: bake.width, height: bake.height,
  directionWidth: bake.directionWidth, directionHeight: bake.directionHeight,
  encoding: 'gzip',
  layersOffset: 0, layersBytes: bake.layers.byteLength,
  directionOffset: bake.layers.byteLength, directionBytes: bake.direction.byteLength,
  rawBytes: raw.byteLength, packedBytes: packed.byteLength,
};

writeFileSync(BIN_PATH, packed);
writeFileSync(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`foundry light bake ${key}: ${bake.width}x${bake.height} layers, `
  + `${bake.directionWidth}x${bake.directionHeight} direction, ${raw.byteLength} B -> ${packed.byteLength} B gzip, `
  + `${bakeMs.toFixed(0)} ms`);
