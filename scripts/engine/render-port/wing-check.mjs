// Run the optional --graphics check through game-lock. No game entry or server.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { movingWing, packWing, packHistory, sampleWing, SHIPS, loadWasp } from './wing.mjs';

if (process.argv.slice(2).some(arg => arg !== '--graphics')) throw Error('Expected optional --graphics');
const wing = movingWing(), mesh = await loadWasp();
const width = 384, height = 224;
const seed = packHistory(wing, new Float32Array(SHIPS * 6), true);
const turns = [wing.pair, wing.nextPair].map((pair, tick) => {
  const input = { ...wing, pair };
  return {
    packed: Array.from(packWing(input, new Float32Array(SHIPS * 8))),
    next: Array.from(packHistory(input, new Float32Array(SHIPS * 6))),
    frames: (tick ? [0.5] : [0, 0.5, 1]).map(alpha => ({
      view: [alpha, 1.5 * (tick + alpha), -0.5 * (tick + alpha), width / height],
      instances: Array.from(sampleWing(input, alpha, new Float32Array(SHIPS * 5))),
    })),
  };
});
const geometry = { parts: mesh.parts, whole: [{ first: 0, count: mesh.indices.length }] };
console.log(JSON.stringify({
  scope: 'planar synthetic motion, rigid release geometry, baked colors, no post or textures',
  glb: mesh.hash, ships: SHIPS, lod: 0, trianglesPerPicture: SHIPS * mesh.indices.length / 3,
  indexedDrawsPerPicture: { sections: mesh.parts.length, fused: 1 },
  instanceUploadBytesExcludingViewAndMesh: [1, 2, 3].map(picturesPerPair => ({
    picturesPerPair, cpu: turns[0].frames[0].instances.length * 4 * picturesPerPair,
    vertexOrCompute: turns[0].packed.length * 4, historyAfterSeed: turns[0].next.length * 4,
  })),
  viewBytesPerPicture: 16, computeInvocationsPerPicture: Math.ceil(SHIPS / 64) * 64,
  historySeedBytes: seed.byteLength, usefulComputeLanes: SHIPS, vertexRowsAcrossInstances: SHIPS * mesh.vertices.length / 6,
}));
if (process.argv.includes('--graphics')) await verifyGraphics();

async function verifyGraphics() {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({
    channel: existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe') ? 'chrome' : undefined,
  });
  const origin = 'http://127.0.0.1';
  let timeout;
  try {
    const page = await browser.newPage({ viewport: { width, height } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const { origin: host, pathname } = new URL(route.request().url());
      if (host !== origin) return route.abort();
      if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<link rel="icon" href="data:,">' });
      if (['/wing-gl.mjs', '/wing-gpu.mjs'].includes(pathname)) {
        return route.fulfill({ path: fileURLToPath(new URL('.' + pathname, import.meta.url)), contentType: 'text/javascript' });
      }
      if (pathname === '/vertices' || pathname === '/indices') {
        return route.fulfill({ body: Buffer.from(mesh[pathname.slice(1)].buffer), contentType: 'application/octet-stream' });
      }
      return route.abort();
    });
    await page.goto(origin);
    const result = await Promise.race([
      page.evaluate(compare, { width, height, count: SHIPS, geometry, turns, seed: Array.from(seed) }),
      new Promise((_, reject) => { timeout = setTimeout(() => reject(Error('Wing check timeout')), 30000); }),
    ]);
    if (errors.length) throw Error(errors.join('\n'));
    console.log(JSON.stringify(result));
  } finally {
    clearTimeout(timeout);
    await browser.close();
  }
}

// Runs entirely in an isolated page. Compare every path with the per-frame CPU
// control, including the moving camera. Readbacks cannot measure throughput.
async function compare({ width, height, count, geometry, turns, seed }) {
  const { createGLWing } = await import('./wing-gl.mjs');
  const { createGPUWing } = await import('./wing-gpu.mjs');
  const mesh = { ...geometry,
    vertices: new Float32Array(await (await fetch('/vertices')).arrayBuffer()),
    indices: new Uint32Array(await (await fetch('/indices')).arrayBuffer()),
  };
  const gl = createGLWing(width, height, mesh, count);
  const gpu = await createGPUWing(width, height, mesh, count, new Float32Array(seed));
  const report = { gl: gl.adapter, gpu: gpu.adapter, painted: [], changedFromPrior: [], maxDifferentPixels: {} };
  function differs(a, b, i) {
    return Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i+1] - b[i+1]), Math.abs(a[i+2] - b[i+2])) > 4;
  }
  let prior;
  try {
    for (const turn of turns) {
      const pairs = new Float32Array(turn.packed);
      gl.advance(pairs);
      gpu.advance(pairs, new Float32Array(turn.next));
      for (const input of turn.frames) await checkPicture(input);
    }
  } finally { gpu.dispose(); }
  return report;

  async function checkPicture(input) {
    const frame = { view: new Float32Array(input.view), instances: new Float32Array(input.instances) };
    let reference, painted = 0;
    for (const api of [gl, gpu]) {
      for (const mode of api === gl ? ['cpu', 'vertex'] : ['cpu', 'vertex', 'compute', 'history']) {
        for (const ranges of [mesh.parts, mesh.whole]) {
          api.draw(mode, ranges, frame);
          const pixels = await api.read();
          const key = [api === gl ? 'gl' : 'gpu', mode, ranges === mesh.parts ? 'parts' : 'fused'].join('-');
          if (!reference) {
            reference = pixels;
            let changed = 0;
            for (let i = 0; i < pixels.length; i += 4) {
              if (pixels[i] || pixels[i+1] || pixels[i+2]) painted++;
              if (prior && differs(prior, pixels, i)) changed++;
            }
            if (painted < count * 100 || (prior && changed < count * 30)) throw Error('Blank or stale control');
            report.painted.push(painted);
            if (prior) report.changedFromPrior.push(changed);
            prior = pixels;
          }
          let errors = 0;
          for (let i = 0; i < pixels.length; i += 4) if (differs(pixels, reference, i)) errors++;
          report.maxDifferentPixels[key] = Math.max(report.maxDifferentPixels[key] || 0, errors);
          if (errors > painted * 0.01) throw Error(key + ' differs at ' + errors + ' pixels of ' + painted);
        }
      }
    }
  }
}
