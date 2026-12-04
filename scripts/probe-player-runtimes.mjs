// scripts/probe-player-runtimes.mjs — pick the leanest player runtime by measurement.
//
// Serves the SAME player bundle (build/web) and the SAME scene (Swarm round 1) to
// three runtimes on this laptop, one at a time, quiet machine:
//
//   electron  unpackaged Electron shell, SPACEFACE_WEB_ROOT=build/web (player route)
//   chrome    installed Chrome in real --app mode + player Chromium switches
//   edge      installed Edge in real --app mode + same switches
//
// Reports frame p50/p95, >50 ms frames per minute, title load time, JS heap, and the
// WebGL renderer string actually used (SwiftShader vs the GPU, so software numbers
// are never mistaken for hardware ones). Results print as JSON; the player launcher
// (scripts/launch.mjs --build=player --shell=desktop) uses the winner, with reasons in
// PLAYER-BUILD-1's receipt.
//
//   node scripts/probe-player-runtimes.mjs [--seconds=30] [--out=path.json]
//     [--only=electron,chrome,edge,dev]  pick runtimes (default all four)
//     [--onscreen]  put the --app window on the desktop (a player reading); default park it
//
// Each row records the machine's idle share in the 3 s before launch and its busy share during
// the measured seconds, so a busy-host row is never read as a hardware verdict.
import { spawn } from 'node:child_process';
import { createServer as createNetServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { appendFileSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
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
const WANT = (name) => !ONLY || ONLY.split(',').includes(name);
// An --app window parked off-screen can be treated as occluded by the compositor. --onscreen
// measures the same window where the player sees it (top-left, over the desktop); the player
// launcher's configuration is what must win, so the on-screen reading is the acceptance one.
const ONSCREEN = process.argv.includes('--onscreen');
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

// Installed browser shells on this laptop. The probe launches them in real --app
// mode (not the bundled chromium shell) over a clean temporary profile, parked
// off-screen so the measurement never steals focus.
const BROWSER_BINARIES = Object.freeze({
  chrome: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  edge: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
});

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
  const startedAt = Date.now();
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
  return { port, url, startedAt, kill: () => child.kill(), log: () => log };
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

async function launchAppBrowser(name, url) {
  const binary = BROWSER_BINARIES[name];
  if (!binary || !existsSync(binary)) throw new Error(`${name} browser not found at ${binary || 'unset'}`);
  const debugPort = await findFreePort(name === 'chrome' ? 9222 : 9322);
  const profileDir = mkdtempSync(path.join(os.tmpdir(), `spaceface-${name}-player-`));
  const args = [
    `--app=${url}`,
    `--user-data-dir=${profileDir}`,
    `--remote-debugging-port=${debugPort}`,
    '--remote-allow-origins=*',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-session-crashed-bubble',
    '--hide-crash-restore-bubble',
    // Real --app window. Default parked away from the owner's desktop rather than headless;
    // --onscreen puts it where a player sees it (the acceptance reading for a launcher choice).
    ONSCREEN ? '--window-position=0,0' : '--window-position=-32000,-32000',
    ...CHROMIUM_ARGS,
  ];
  const child = spawn(binary, args, { stdio: 'ignore', windowsHide: true });
  let browser = null;
  let closed = false;
  async function close() {
    if (closed) return;
    closed = true;
    try { await browser?.close(); } catch (_) { /* process cleanup below */ }
    if (child.exitCode == null) {
      try { child.kill(); } catch (_) { /* already gone */ }
      const deadline = Date.now() + 5000;
      while (child.exitCode == null && Date.now() < deadline) await sleep(100);
    }
    try { rmSync(profileDir, { recursive: true, force: true }); } catch (_) { /* a browser child may flush late */ }
  }
  try {
    await waitForHttp(`http://127.0.0.1:${debugPort}/json/version`, 30000);
    browser = await chromium.connectOverCDP({ endpointURL: `http://127.0.0.1:${debugPort}`, timeout: 30000 });
    let page = null;
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      const pages = browser.contexts().flatMap((context) => context.pages());
      page = pages.find((candidate) => candidate.url().startsWith(url)) || pages[0] || null;
      if (page) break;
      await sleep(250);
    }
    if (!page) throw new Error(`${name} --app window never appeared on the CDP target list`);
    if (!page.url().startsWith(url)) await page.goto(url, { waitUntil: 'domcontentloaded', timeout: T(60000) });
    return { browser, child, close, page, profileDir, debugPort };
  } catch (error) {
    await close();
    throw error;
  }
}

function cpuSnapshot() {
  let idle = 0;
  let total = 0;
  for (const cpu of os.cpus()) {
    for (const value of Object.values(cpu.times)) total += value;
    idle += cpu.times.idle;
  }
  return { idle, total };
}

function busyFraction(before, after) {
  const total = after.total - before.total;
  const idle = after.idle - before.idle;
  return total > 0 ? round(1 - idle / total) : null;
}

// Report the other lanes' load in the seconds before this runtime launches: 1 = machine idle,
// 0 = every core saturated. The game's own work is not in this window.
async function idleFractionBeforeLaunch(ms = 3000) {
  const before = cpuSnapshot();
  await sleep(ms);
  const after = cpuSnapshot();
  const busy = busyFraction(before, after);
  return busy == null ? null : round(1 - busy);
}

async function sampleScene(page, seconds, url, alreadyLoaded = false, timingStart = null) {
  const navStart = Date.now();
  // Electron's shell navigates itself; a redundant goto there races the window's own
  // load and dies with ERR_ABORTED ("frame was detached").
  if (!alreadyLoaded) await page.goto(url, { waitUntil: 'domcontentloaded', timeout: T(60000) });
  await page.locator('[data-screen="mainMenu"]').first().waitFor({ state: 'visible', timeout: T(120000) });
  await page.locator('#screens button[data-action="swarm"]:visible').waitFor({ state: 'visible', timeout: T(30000) });
  const titleAt = Date.now();
  const loadMs = titleAt - navStart;
  // launchMs is the user-facing cold start for the route being measured: server
  // spawn + shell spawn + navigation + boot to title. loadMs remains the page's
  // own navigation/shell-window-to-title slice for diagnosis.
  const launchMs = Number.isFinite(timingStart) ? titleAt - timingStart : null;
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
  // Machine load during the measured seconds: the one reading that says whether a row was
  // captured on a quiet box (the game's own CPU is included; the launcher's cold-start
  // baseline before launch is recorded separately as `machine.idleBeforeLaunch`).
  const cpuBeforeSample = cpuSnapshot();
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
  const cpuAfterSample = cpuSnapshot();
  const frames = summarizeFrames(frameSample.present.length >= 10 ? frameSample.present : frameSample.raf, seconds);
  frames.measured = frameSample.present.length >= 10 ? 'webgl-present' : 'raf-fallback';
  frames.presentCount = frameSample.presentCount;
  frames.presentFps = round(frameSample.presentCount / seconds);
  const rafFrames = summarizeFrames(frameSample.raf, seconds);
  frames.rafP50 = rafFrames.p50;
  frames.rafP95 = rafFrames.p95;
  const renderer = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    try {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : 'unknown';
    } catch { return 'unknown'; }
  });
  const heapMB = await page.evaluate(() => (performance.memory ? performance.memory.usedJSHeapSize / 1048576 : null));
  const viewport = await page.evaluate(() => ({
    width: globalThis.innerWidth,
    height: globalThis.innerHeight,
    pixelRatio: globalThis.devicePixelRatio,
  }));
  return {
    loadMs,
    launchMs,
    frames,
    renderer,
    heapMB,
    viewport,
    machine: { busyFractionDuringSample: busyFraction(cpuBeforeSample, cpuAfterSample) },
  };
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
    baseEnv: {
      ...process.env,
      SPACEFACE_WEB_ROOT: path.join(ROOT, 'build', 'web'),
      // Isolated evidence otherwise ignores SPACEFACE_WEB_ROOT so a source baseline cannot
      // be contaminated by accident. This probe's whole subject is the player bundle, and
      // the content-size pin gives Electron the same viewport the browser windows target.
      SPACEFACE_EVIDENCE_PLAYER_WEB_ROOT: '1',
      SPACEFACE_EVIDENCE_CONTENT_SIZE: '1536x864',
      NODE_ENV: 'production',
    },
  });
  const electronIdle = await idleFractionBeforeLaunch();
  const electronNavStart = Date.now();
  const app = await pw._electron.launch(launch.options);
  try {
    const page = await app.firstWindow({ timeout: 120000 });
    results.runs.electron = await sampleScene(page, SECONDS, page.url(), true, electronNavStart);
    results.runs.electron.machine.idleFractionBeforeLaunch = electronIdle;
    // Keep the historical field as an alias; launchMs is the comparable cold-start number.
    results.runs.electron.loadMsTotal = results.runs.electron.launchMs;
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

// --- Chrome / Edge: same bundle, same scene, same clean-profile cold start. Each
// runtime gets its own player server so launchMs includes the same server+browser
// work the player launcher performs; each browser is the installed shell in real
// --app mode, not Playwright's bundled Chromium.
for (const name of ['chrome', 'edge']) {
  if (!WANT(name)) continue;
  let server = null;
  let appRuntime = null;
  try {
    console.log(`[measure] ${name}: starting player server + --app window…`);
    const idleBeforeLaunch = await idleFractionBeforeLaunch();
    server = await startPlayerServer();
    appRuntime = await launchAppBrowser(name, server.url);
    results.runs[name] = await sampleScene(appRuntime.page, SECONDS, server.url, true, server.startedAt);
    results.runs[name].machine.idleFractionBeforeLaunch = idleBeforeLaunch;
    results.runs[name].launchArgs = CHROMIUM_ARGS;
    results.runs[name].runtimeMode = ONSCREEN
      ? 'installed --app window, clean temporary profile, on the desktop'
      : 'installed --app window, clean temporary profile, parked off-screen';
    results.runs[name].cdpPort = appRuntime.debugPort;
  } catch (error) {
    console.log(`[measure] ${name}: FAILED ${error && error.stack ? String(error.stack).slice(0, 900) : error}`);
    results.runs[name] = { error: String(error && error.message || error) };
  } finally {
    if (appRuntime) await appRuntime.close();
    if (server) server.kill();
  }
  flushResults();
  await sleep(3000); // quiet machine: idle between runs
}

console.log(JSON.stringify(results, null, 2));
if (OUT_ARG) writeFileSync(path.resolve(ROOT, OUT_ARG), `${JSON.stringify(results, null, 2)}\n`, 'utf8');
const failed = Object.values(results.runs).filter((r) => r.error);
process.exit(failed.length ? 1 : 0);
