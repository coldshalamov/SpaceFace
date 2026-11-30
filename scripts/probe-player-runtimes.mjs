// scripts/probe-player-runtimes.mjs — pick the leanest player runtime by measurement.
//
// Serves the SAME player bundle (build/web) and the SAME scene (Swarm round 1) to
// three runtimes on this laptop, one at a time, quiet machine:
//
//   electron  unpackaged Electron shell, SPACEFACE_WEB_ROOT=build/web (player route)
//   chrome    installed Chrome (playwright channel 'chrome') + player Chromium switches
//   edge      installed Edge (playwright channel 'msedge') + same switches
//
// Reports frame p50/p95, >50 ms frames per minute, title load time, JS heap, and the
// WebGL renderer string actually used (SwiftShader vs the GPU, so software numbers
// are never mistaken for hardware ones). Results print as JSON; the player launcher
// (scripts/launch-player.mjs DEFAULT_RUNTIME) uses the winner, with reasons in
// PLAYER-BUILD-1's receipt.
//
//   node scripts/probe-player-runtimes.mjs [--seconds=30] [--out=path.json]
import { spawn } from 'node:child_process';
import { createServer as createNetServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { appendFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { loadPlaywright } from './lib/load-playwright.mjs';
import { createIsolatedElectronLaunch } from './lib/electronTestIsolation.mjs';
import { inheritedOwnerHoldsLock } from './lib/gameLockOwnership.mjs';

if (!inheritedOwnerHoldsLock()) {
  const lockScript = fileURLToPath(new URL('./fleet/game-lock.mjs', import.meta.url));
  const me = fileURLToPath(import.meta.url);
  const lock = spawn(process.execPath, [lockScript, 'run', '--', 'node', ...process.execArgv, me, ...process.argv.slice(2)], {
    stdio: 'inherit', windowsHide: true,
  });
  lock.once('error', (error) => console.error(`[game-lock] ${error.message}`));
  const [code, signal] = await new Promise((resolve) => lock.once('close', (...result) => resolve(result)));
  if (signal && process.platform !== 'win32') process.kill(process.pid, signal);
  process.exit(code ?? 1);
}

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const SECONDS = Number(process.argv.find((a) => a.startsWith('--seconds='))?.split('=')[1] || 30);
const OUT_ARG = process.argv.find((a) => a.startsWith('--out='))?.split('=').slice(1).join('=');
const ONLY = (process.argv.find((a) => a.startsWith('--only='))?.split('=')[1] || '').toLowerCase();
const WANT = (name) => !ONLY || ONLY === name;
const T = (ms) => ms;

// ANGLE d3d11 + raster/zero-copy + shell trims: the switches electron/main.cjs sets
// for a player window (main.cjs defaults ANGLE to d3d11 on Windows).
const CHROMIUM_ARGS = [
  '--enable-gpu-rasterization',
  '--enable-zero-copy',
  '--use-angle=d3d11',
  '--disable-features=MediaRouter,DialMediaRouteProvider,OptimizationHints,Translate,AutofillServerCommunication',
  '--disable-background-networking',
  '--disable-component-update',
  '--disable-domain-reliability',
  '--metrics-recording-only',
  '--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
  '--window-size=1536,864',
];

async function findFreePort(start) {
  for (let port = start; port < start + 100; port++) {
    const free = await new Promise((resolve) => {
      const s = createNetServer();
      s.once('error', () => resolve(false));
      s.listen(port, '127.0.0.1', () => s.close(() => resolve(true)));
    });
    if (free) return port;
  }
  throw new Error('no free port');
}

function waitForHttp(url, timeoutMs) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      http.get(url, (res) => {
        res.resume();
        if (res.statusCode === 200) return resolve(true);
        if (Date.now() - start > timeoutMs) return reject(new Error(`timed out on ${url}`));
        setTimeout(tick, 300);
      }).on('error', () => {
        if (Date.now() - start > timeoutMs) return reject(new Error(`timed out on ${url}`));
        setTimeout(tick, 300);
      });
    };
    tick();
  });
}

async function startPlayerServer() {
  const port = await findFreePort(8390);
  const url = `http://127.0.0.1:${port}/`;
  const child = spawn(process.execPath, ['server.js', String(port)], {
    cwd: ROOT,
    env: { ...process.env, SPACEFACE_WEB_ROOT: 'build/web', NODE_ENV: 'production', SPACEFACE_PLAYER_STORE_DIR: '' },
    stdio: ['ignore', 'ignore', 'pipe'],
    windowsHide: true,
  });
  let log = '';
  child.stderr.on('data', (c) => { log += String(c); });
  await waitForHttp(url, 30000);
  return { port, url, kill: () => child.kill(), log: () => log };
}

async function installPresentProbe(page) {
  // The player build correctly ships no window.SF/frame-truth hooks. Measurement therefore
  // observes the browser's own WebGL entry points instead: a capped frame still runs rAF
  // (so raw rAF intervals wrongly read 16.7 ms on a 30 fps game), while only a real present
  // submits the scene's draw batch. This probe is injected by the harness after boot and is
  // never part of the shipped bundle.
  await page.evaluate(() => {
    const probe = { draws: 0, patched: false };
    const patch = (proto) => {
      if (!proto || proto.__sfRuntimeProbePatched) return;
      proto.__sfRuntimeProbePatched = true;
      for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
        const original = proto[name];
        if (typeof original !== 'function') continue;
        proto[name] = function(...args) {
          probe.draws++;
          return original.apply(this, args);
        };
      }
    };
    patch(globalThis.WebGLRenderingContext?.prototype);
    patch(globalThis.WebGL2RenderingContext?.prototype);
    probe.patched = true;
    globalThis.__SF_RUNTIME_PRESENT_PROBE__ = probe;
  });
}

async function sampleScene(page, seconds, url, alreadyLoaded = false) {
  const navStart = Date.now();
  // Electron's shell navigates itself; a redundant goto there races the window's own
  // load and dies with ERR_ABORTED ("frame was detached").
  if (!alreadyLoaded) await page.goto(url, { waitUntil: 'domcontentloaded', timeout: T(60000) });
  await page.locator('[data-screen="mainMenu"]').first().waitFor({ state: 'visible', timeout: T(120000) });
  await page.locator('#screens button[data-action="swarm"]:visible').waitFor({ state: 'visible', timeout: T(30000) });
  const loadMs = Date.now() - navStart;
  await installPresentProbe(page);
  await page.locator('#screens button[data-action="swarm"]:visible').click({ timeout: T(30000) });
  await page.getByRole('button', { name: 'Launch round 1', exact: true }).click({ timeout: T(30000) });
  await page.waitForFunction(() => {
    const hud = document.getElementById('hud');
    const screens = document.getElementById('screens');
    const canvas = document.getElementById('gl-canvas');
    const loading = document.getElementById('boot-overlay');
    const hudReady = !!hud && hud.getAttribute('aria-hidden') !== 'true' && hud.inert !== true;
    const screensClosed = !!screens && screens.getAttribute('aria-hidden') === 'true'
      && getComputedStyle(screens).display === 'none';
    const rect = canvas && canvas.getBoundingClientRect();
    const canvasReady = !!rect && rect.width > 100 && rect.height > 100
      && getComputedStyle(canvas).visibility !== 'hidden';
    const loadingHidden = !loading || loading.classList.contains('hidden')
      || getComputedStyle(loading).display === 'none';
    return hudReady && screensClosed && canvasReady && loadingHidden;
  }, null, { timeout: T(180000) });
  await page.waitForTimeout(4000); // settle: pipelines, admission
  const frameSample = await page.evaluate((secs) => new Promise((resolve) => {
    const probe = globalThis.__SF_RUNTIME_PRESENT_PROBE__ || { draws: 0 };
    const deltas = [];
    const presentDeltas = [];
    let last = performance.now();
    let lastPresentAt = null;
    let lastDraws = probe.draws;
    let presentCount = 0;
    function step(now) {
      const drawDelta = probe.draws - lastDraws;
      lastDraws = probe.draws;
      const presented = drawDelta >= 20;
      if (presented) {
        presentCount++;
        if (lastPresentAt !== null) presentDeltas.push(now - lastPresentAt);
        lastPresentAt = now;
      }
      deltas.push(now - last);
      last = now;
      if (performance.now() - start < secs * 1000) requestAnimationFrame(step);
      else resolve({
        raf: deltas.slice(1), // drop the first anchor delta
        present: presentDeltas,
        presentCount,
        probeDraws: probe.draws,
      });
    }
    const start = performance.now();
    requestAnimationFrame(step);
  }), seconds);
  const frames = summarizeFrames(frameSample.present.length >= 10 ? frameSample.present : frameSample.raf, seconds);
  frames.measured = frameSample.present.length >= 10 ? 'webgl-present' : 'raf-fallback';
  frames.presentCount = frameSample.presentCount;
  frames.rafP50 = summarizeFrames(frameSample.raf, seconds).p50;
  const renderer = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    try {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : 'unknown';
    } catch { return 'unknown'; }
  });
  const heapMB = await page.evaluate(() => (performance.memory ? performance.memory.usedJSHeapSize / 1048576 : null));
  return { loadMs, frames, renderer, heapMB };
}

function summarizeFrames(frames, seconds) {
  const sorted = [...frames].sort((a, b) => a - b);
  const at = (q) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(q * sorted.length)))];
  const over50 = frames.filter((f) => f > 50).length;
  return {
    count: frames.length,
    p50: round(at(0.5)),
    p95: round(at(0.95)),
    max: round(sorted[sorted.length - 1]),
    over50PerMin: round((over50 / seconds) * 60),
    mean: round(frames.reduce((a, b) => a + b, 0) / frames.length),
  };
}

function round(n) {
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

const pw = await loadPlaywright();
const { chromium } = pw;
const results = { seconds: SECONDS, bundle: 'build/web', scene: 'Swarm round 1', runs: {} };
const crashPath = path.join(ROOT, '.devshots', 'player-build', 'rt-crash.log');
try { appendFileSync(crashPath, `\n=== runtimes probe ${new Date().toISOString()} ===\n`); } catch {}
function noteCrash(tag, err) {
  const line = `${tag}: ${err && err.stack ? String(err.stack).slice(0, 1500) : err}\n`;
  try { appendFileSync(crashPath, line); } catch {}
  console.log(`[measure] ${tag}: ${line.trim()}`);
}
process.on('unhandledRejection', (err) => { noteCrash('UNHANDLED', err); process.exit(1); });
process.on('uncaughtException', (err) => { noteCrash('UNCAUGHT', err); process.exit(1); });
// Write results incrementally so a killed run still leaves its numbers behind.
function flushResults() {
  if (OUT_ARG) {
    try { writeFileSync(path.resolve(ROOT, OUT_ARG), `${JSON.stringify(results, null, 2)}\n`, 'utf8'); } catch {}
  }
}

// --- Electron: the player route (own server from the shell, isolated evidence profile)
if (WANT('electron')) { try {
  console.log('[measure] electron: launching…');
  const launch = createIsolatedElectronLaunch({
    root: ROOT,
    baseEnv: { ...process.env, SPACEFACE_WEB_ROOT: path.join(ROOT, 'build', 'web'), NODE_ENV: 'production' },
  });
  const electronNavStart = Date.now();
  const app = await pw._electron.launch(launch.options);
  try {
    const page = await app.firstWindow({ timeout: 120000 });
    results.runs.electron = await sampleScene(page, SECONDS, page.url(), true);
    // loadMs above starts at firstWindow(); unfold the shell's own boot (launch() ->
    // firstWindow) into the total so it compares against the browsers' nav->title.
    results.runs.electron.loadMsTotal = Date.now() - electronNavStart;
    results.runs.electron.loadNote = 'electron player route (SPACEFACE_WEB_ROOT=build/web)';
  } finally {
    await app.close().catch(() => {});
    launch.cleanup({ runtimeClosed: true });
  }
} catch (error) {
  console.log(`[measure] electron: FAILED ${error && error.stack ? String(error.stack).slice(0, 900) : error}`);
  results.runs.electron = { error: String(error && error.message || error) };
}
flushResults(); }

// --- Dev route (server.js over the raw source tree, same Chromium + switches):
// the per-frame delta vs the player runs is what the leanness buys.
if (WANT('dev')) {
  const port = await findFreePort(8400);
  const url = `http://127.0.0.1:${port}/`;
  const child = spawn(process.execPath, ['server.js', String(port)], {
    cwd: ROOT,
    env: { ...process.env, SPACEFACE_PLAYER_STORE_DIR: '' },
    stdio: ['ignore', 'ignore', 'pipe'],
    windowsHide: true,
  });
  try {
    await waitForHttp(url, 30000);
    const browser = await chromium.launch({ channel: 'chrome', headless: true, args: CHROMIUM_ARGS, timeout: 120000 });
    try {
      const page = await browser.newPage({ viewport: { width: 1536, height: 864 } });
      results.runs.dev = await sampleScene(page, SECONDS, url);
      results.runs.dev.launchArgs = CHROMIUM_ARGS;
    } finally {
      await browser.close().catch(() => {});
    }
  } catch (error) {
    results.runs.dev = { error: String(error && error.message || error) };
  } finally {
    child.kill();
  }
  await new Promise((r) => setTimeout(r, 3000));
}

// --- Chrome / Edge: same bundle over the player server, same switches
let server = null;
if (WANT('chrome') || WANT('edge')) server = await startPlayerServer();
try {
  for (const [name, channel] of [['chrome', 'chrome'], ['edge', 'msedge']]) {
    if (!WANT(name) || !server) continue;
    try {
      const browser = await chromium.launch({ channel, headless: true, args: CHROMIUM_ARGS, timeout: 120000 });
      try {
        const page = await browser.newPage({ viewport: { width: 1536, height: 864 } });
        results.runs[name] = await sampleScene(page, SECONDS, server.url);
        results.runs[name].launchArgs = CHROMIUM_ARGS;
      } finally {
        await browser.close().catch(() => {});
      }
    } catch (error) {
      results.runs[name] = { error: String(error && error.message || error) };
    }
    await new Promise((r) => setTimeout(r, 3000)); // quiet machine: idle between runs
  }
} finally {
  if (server) server.kill();
}

console.log(JSON.stringify(results, null, 2));
if (OUT_ARG) writeFileSync(path.resolve(ROOT, OUT_ARG), `${JSON.stringify(results, null, 2)}\n`, 'utf8');
const failed = Object.values(results.runs).filter((r) => r.error);
process.exit(failed.length ? 1 : 0);
