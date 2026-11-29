// WebGPU vs WebGL draw-cost micro-benchmark on this machine's Electron (measurement only).
//   node scripts/fleet/game-lock.mjs run -- node scripts/bench/webgpu-draw-cost/run-bench.mjs [--out=<file.json>] [--n=200,1000]
import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)); const ROOT = path.resolve(HERE, '../../..');
const arg = Object.fromEntries(process.argv.slice(2).map((a) => { const m = a.match(/^--([^=]+)=?(.*)$/); return [m[1], m[2] || true]; }));
const NS = String(arg.n || '200,1000').split(',').map(Number);
const MODES = String(arg.modes || 'webgl,webgl-instanced,webgl-batched,webgpu,webgpu-instanced,webgpu-batched,webgpu-forcewebgl').split(',');
const server = createServer((req, res) => {
  const u = new URL(req.url, 'http://x'); let file = null;
  if (u.pathname === '/' || u.pathname === '/index.html') file = path.join(HERE, 'index.html');
  else if (/^\/three\/[\w.]+\.js$/.test(u.pathname)) file = path.join(ROOT, 'node_modules/three/build', u.pathname.slice(7));
  if (!file) { res.writeHead(404); res.end(); return; }
  try { const body = readFileSync(file); res.writeHead(200, { 'content-type': file.endsWith('.html') ? 'text/html' : 'text/javascript' }); res.end(body); } catch (_) { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;
const { loadPlaywright } = await import('../../lib/load-playwright.mjs');
const { _electron: electron } = await loadPlaywright();
const report = { at: new Date().toISOString(), passes: [] };
for (const unsafe of ['0', '1']) {
  const app = await electron.launch({ args: [path.join(HERE, 'main.cjs')], cwd: ROOT, env: { ...process.env, BENCH_URL: `${base}?mode=none`, BENCH_UNSAFE_WEBGPU: unsafe } });
  const page = await app.firstWindow();
  await page.waitForFunction(() => window.__result, null, { timeout: 60000 }).catch(() => {});
  const pass = { enableUnsafeWebgpu: unsafe === '1', results: [] };
  pass.gpu = await app.evaluate(() => ({ status: globalThis.__gpu && globalThis.__gpu.status, devices: globalThis.__gpu && globalThis.__gpu.info && globalThis.__gpu.info.gpuDevice, aux: globalThis.__gpu && globalThis.__gpu.info && globalThis.__gpu.info.auxAttributes }));
  pass.versions = await app.evaluate(() => ({ electron: process.versions.electron, chrome: process.versions.chrome }));
  pass.navigatorGpu = await page.evaluate(async () => {
    if (!navigator.gpu) return { exposed: false };
    try {
      const ad = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }); if (!ad) return { exposed: true, adapter: null };
      const i = ad.info || {};
      return { exposed: true, adapter: { vendor: i.vendor, architecture: i.architecture, device: i.device, description: i.description, isFallback: i.isFallbackAdapter }, features: [...ad.features], maxTextureDimension2D: ad.limits.maxTextureDimension2D, preferredFormat: navigator.gpu.getPreferredCanvasFormat() };
    } catch (e) { return { exposed: true, error: String(e) }; }
  });
  console.log(`[bench] unsafe-flag=${unsafe} ${JSON.stringify(pass.versions)} navigator.gpu ${JSON.stringify(pass.navigatorGpu).slice(0, 400)} featureStatus.webgpu ${pass.gpu && pass.gpu.status && pass.gpu.status.webgpu}`);
  if (unsafe === '1' && report.passes[0] && report.passes[0].navigatorGpu.adapter) { report.passes.push(pass); await app.close(); break; }
  const run = pass.navigatorGpu.exposed && pass.navigatorGpu.adapter ? MODES : MODES.filter((m) => !m.startsWith('webgpu') || m === 'webgpu-forcewebgl');
  for (const n of NS) for (const mode of run) {
    await page.goto(`${base}?mode=${mode}&n=${n}`);
    await page.waitForFunction(() => window.__result, null, { timeout: 120000 }).catch(() => {});
    const r = await page.evaluate(() => window.__result || { error: 'timeout' }); pass.results.push(r);
    console.log(`[bench] ${String(mode).padEnd(18)} n=${String(n).padEnd(5)} backend ${r.backend} calls ${r.calls} render ms mean ${r.renderMs && r.renderMs.mean} p50 ${r.renderMs && r.renderMs.p50} p90 ${r.renderMs && r.renderMs.p90} update p50 ${r.updateMs && r.updateMs.p50} gap p50 ${r.frameGapMs && r.frameGapMs.p50}${r.error ? ' ERROR ' + r.error : ''}`);
  }
  report.passes.push(pass); await app.close();
}
server.close();
const outFile = path.resolve(ROOT, String(arg.out || '.devshots/director/polish/webgpu-bench.json'));
writeFileSync(outFile, JSON.stringify(report, null, 1)); console.log(`[bench] wrote ${outFile}`);
