// From the repository root, run under scripts/fleet/game-lock.mjs with
// --write to publish, --out=DIR to inspect a candidate, or --check (no GL).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { REVISION } from '../vendor/three.core.js';
import { IBL_PMREM_CUBE_SIZE as size } from '../src/render/foundryEnvironment.js';
import { publishFileSetTransaction } from '../tools/art/lib/multiFileTransaction.mjs';
import { startBenchServer } from './lib/benchServer.mjs';
import { loadPlaywright } from './lib/load-playwright.mjs';

const here = 'assets/background/env';
const sourceFile = 'deep_space_2k.f16.bin';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const spec = () => ({
  schema: 'spaceface.reflectionAtlas.v1',
  revision: REVISION,
  size, width: 3 * size, height: 4 * size,
  pixelFormat: 'rgb9-e5', compression: 'gzip', rawBytes: 12 * size * size * 4,
  source: { file: sourceFile, sha256: sha(readFileSync(join(here, sourceFile))) },
  generatedBy: 'scripts/bake-reflection-atlas.mjs',
});

export function checkAtlas(dir = here) {
  const manifest = JSON.parse(readFileSync(join(dir, 'deep_space_2k.cube.json')));
  const bytes = readFileSync(join(dir, 'deep_space_2k.cube.bin'));
  const expected = spec();
  const data = gunzipSync(bytes, { maxOutputLength: expected.rawBytes });
  assert.equal(data.length, expected.rawBytes);
  assert.deepEqual(manifest, {
    ...expected, payloadBytes: bytes.length, sha256: sha(bytes), rawSha256: sha(data),
  });
  assert.equal(expected.source.sha256,
    JSON.parse(readFileSync(join(here, 'deep_space_2k.f16.json'))).sha256);
  return manifest;
}

async function bake(dir) {
  const format = spec();
  const server = await startBenchServer();
  let browser, pixels, report;
  try {
    const { chromium } = await loadPlaywright();
    browser = await chromium.launch({
      headless: true,
      args: ['--disable-gpu', '--use-gl=angle', '--use-angle=swiftshader-webgl',
        '--enable-unsafe-swiftshader', '--force-color-profile=srgb'],
    });
    const page = await browser.newPage();
    await page.route('**/reflection-cook.html', route => route.fulfill({
      contentType: 'text/html', body: '<!doctype html><script type="importmap">' +
        '{"imports":{"three":"/vendor/three.module.js","three/addons/":"/vendor/addons/"}}</script>',
    }));
    await page.route('**/__reflection_samples', route => {
      pixels = route.request().postDataBuffer();
      return route.fulfill({ status: 200, body: 'ok' });
    });
    await page.goto(server.baseUrl + 'reflection-cook.html');
    report = await page.evaluate(captureReflections);
  } finally {
    try { await browser?.close(); } finally { await server.close(); }
  }
  assert.equal(report.sourceHash, format.source.sha256);
  assert.equal(report.revision, format.revision);
  assert.equal(pixels.length, format.rawBytes);
  const compressed = gzipSync(pixels, { level: 9 });
  const manifest = {
    ...format, payloadBytes: compressed.length, sha256: sha(compressed), rawSha256: sha(pixels),
  };
  mkdirSync(dir, { recursive: true });
  const file = (name, bytes) => ({
    path: join(dir, name), bytes, validate: (_, actual) => assert(actual.equals(bytes)),
  });
  await publishFileSetTransaction({
    files: [
      file('deep_space_2k.cube.bin', compressed),
      file('deep_space_2k.cube.json', Buffer.from(JSON.stringify(manifest, null, 2) + '\n')),
    ],
    guards: [{ path: join(here, sourceFile), expectedCurrentSha256: report.sourceHash }],
  });
  console.log(report);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const out = args.find(arg => arg.startsWith('--out='))?.slice(6);
  if (args.includes('--check')) {
    console.log(checkAtlas(out || here));
  } else {
    if (!out && !args.includes('--write')) throw new Error('Choose --check, --out=DIR or --write');
    await bake(out || here);
    console.log(checkAtlas(out || here));
  }
}

// The authoring browser runs exactly the same camera, sky conversion and
// GGX filter as a live reflection bake. Read the atlas bottom row first.
export async function captureReflections() {
  const T = await import('/vendor/three.module.js');
  const { IBL_PMREM_CUBE_SIZE: size, loadBakedFoundryIblTexture } = await import('/src/render/foundryEnvironment.js');
  const source = await loadBakedFoundryIblTexture(T);
  if (!source) throw new Error('Missing verified RGBA16F source');
  const renderer = new T.WebGLRenderer({ alpha: false, antialias: false });
  const gl = renderer.getContext();
  const check = step => {
    const error = gl.getError();
    if (error || gl.isContextLost()) throw new Error(step + ' failed, GL ' + error);
  };
  const scene = new T.Scene();
  scene.background = source;
  renderer.setSize(600, 360);
  gl.finish();
  const started = performance.now();
  const generator = new T.PMREMGenerator(renderer);
  const target = generator.fromScene(scene, 0, .1, 1000, { size, depthBuffer: false });
  const { width, height } = target;
  gl.finish();
  const filterMs = performance.now() - started;
  check('PMREM');
  if (target.texture.type !== T.HalfFloatType || width !== 3 * size || height !== 4 * size) {
    throw new Error('Unexpected CubeUV layout');
  }
  const half = new Uint16Array(width * height * 4);
  renderer.readRenderTargetPixels(target, 0, 0, width, height, half);
  check('Readback');
  const rgb = new Uint32Array(width * height);
  const f16 = T.DataUtils.fromHalfFloat;
  let peak = 0, mean = 0, error = 0, worst = 0;
  for (let i = 0; i < rgb.length; i++) {
    const r = f16(half[4*i]), g = f16(half[4*i+1]), b = f16(half[4*i+2]);
    // RGB9_E5 stores three unsigned 9-bit mantissas at a common power of two.
    // Rounding the brightest value to 512 carries one bit into the exponent.
    const hi = Math.max(r, g, b);
    if (!Number.isFinite(hi) || hi > 65408 || Math.min(r,g,b) < 0) throw new Error('Invalid radiance at ' + i);
    if (hi === 0) continue;
    let e = Math.max(0, Math.floor(Math.log2(hi)) + 16);
    let step = 2 ** (e - 24);
    if (Math.round(hi / step) === 512) { e++; step *= 2; }
    const x = Math.round(r / step), y = Math.round(g / step), z = Math.round(b / step);
    rgb[i] = x | (y << 9) | (z << 18) | (e << 27);
    const delta = Math.max(Math.abs(x*step - r), Math.abs(y*step - g), Math.abs(z*step - b));
    error += delta;
    worst = Math.max(worst, delta / hi);
    peak = Math.max(hi, peak);
    mean += hi;
  }
  check('Packing');
  if (!(peak > 2 && mean > .01 * rgb.length && error / mean < .002 && worst <= .002)) {
    throw new Error(JSON.stringify({ peak, mean, error, worst }));
  }
  const saved = await fetch('/__reflection_samples', { method: 'POST', body: rgb.buffer });
  if (!saved.ok) throw new Error('Readback transfer failed');
  generator.dispose();
  source.dispose();
  target.dispose();
  renderer.dispose();
  return { width, height, size, revision: T.REVISION, sourceHash: source.userData.foundryIblBaked.sha256,
    peak, mean: mean / rgb.length, error: error / mean, worst, filterMs };
}
