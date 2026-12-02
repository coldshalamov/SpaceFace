#!/usr/bin/env node
// scripts/launch-player.mjs — the player launcher: lean bundle, leanest runtime.
//
// Rebuilds build/web only when the source tree changed since the last player build
// (content hash stamp in build/player-build-stamp.json), then launches the player
// configuration the fleet measured as the smoothest on this laptop (R27: smoothness before
// load; Chrome --app loads 1.7-2.7 s sooner but has 18-40 more frames over 50 ms per minute):
//
//   --runtime=electron  (default) unpackaged Electron shell serving build/web
//                       (SPACEFACE_WEB_ROOT) — fullscreen player window, safe
//                       graphics fallback, presence heartbeat.
//   --runtime=chrome    installed Chrome in --app mode against the same server/origin.
//   --runtime=edge      installed Edge in --app mode.
//   --runtime=browser   server on 41788, open the default browser (same origin as
//                       Electron, so saves/localStorage stay shared).
//
// All browser-family runtimes share port 41788 + the player-save directory, so a save
// written in one is visible in the others. The server is server.js with
// SPACEFACE_WEB_ROOT=build/web (shared gameServer core; no dev-only routes).
// --no-build skips the freshness check (bundle already built). --port=N (browser
// runtimes only) overrides the server port. --web-root=<dir> serves a frozen build
// (build/show-<shortsha>) exactly as written: no freshness check, no rebuild. Dev builds stay on
// launch-electron.mjs / launch-browser.mjs (SpaceFace Dev.bat) — untouched by this script.
// With no explicit --web-root, a release:rollback selection takes precedence over build/web.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { provisionElectronRuntime } from './lib/electronRuntimeProvisioning.mjs';
import { describePlayerWebRoot, flagValue as flagValueFromArgv, playerWebRootEnv, resolvePlayerWebRoot } from './lib/playerWebRoot.mjs';

const require = createRequire(import.meta.url);
const { electronApplicationEnvironment } = require('./lib/electronLaunchProtocol.cjs');
const { resolvePlayerSaveDir } = require('./lib/playerSaveStore.cjs');

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const BUNDLE_DIR = path.join(ROOT, 'build', 'web');
// A frozen snapshot (build/show-<shortsha>) is served exactly as it is: no freshness check, no
// rebuild. The preview/show flow passes this to keep tonight's build byte-identical while the
// shared source tree keeps moving. Resolution is shared with the fleet checks (--web-root there
// means the same bytes), so a missing bundle is refused in one place with one message.
let WEB_ROOT_DIR = BUNDLE_DIR;
const STAMP_PATH = path.join(ROOT, 'build', 'player-build-stamp.json');
// The measured winner for this laptop (PLAYER-BUILD-1, 2026-12-01, fair comparison): the same
// player bundle, same Swarm round 1, same owner Auto preset (fixed 30 fps on this integrated
// GPU), 1536x864 class viewport, presented WebGL frames. Electron p50 33.3 ms / p95 50.0 ms,
// 94-114 frames over 50 ms per minute; installed Chrome --app p50 33.3 / p95 50.0, 132-134 over
// 50 ms per minute, 1.7-2.7 s faster to title. Smoothness first (ruling R27): Electron stays the
// default. --runtime=chrome|edge|browser are kept available.
const DEFAULT_RUNTIME = 'electron';
const PLAYER_PORT = 41788;
const START_TIMEOUT_MS = 120000;

const RUNTIME = (flagValueFromArgv(process.argv, '--runtime') || DEFAULT_RUNTIME).toLowerCase();
const PORT = Number(flagValueFromArgv(process.argv, '--port') || process.env.PORT || PLAYER_PORT);
const GAME_URL = `http://127.0.0.1:${PORT}/`;
const DRY_BUILD = process.argv.includes('--no-build');
const PLAYER_STORE_DIR = resolvePlayerSaveDir(process.env);

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const RELEASE_RECEIPT_FILE = 'spaceface-release-build.json';
const RELEASE_PROBE_MAX_BYTES = 8 * 1024 * 1024;

export async function resolvePlayerLaunchRoot({ root = ROOT, argv = process.argv } = {}) {
  const explicit = resolvePlayerWebRoot({ root, argv });
  if (explicit || !lstatSync(path.join(root, 'build', 'player-release.json'), { throwIfNoEntry: false })) return explicit;
  const { readSelectedDesktopRelease } = await import('./release-rollback.mjs');
  return readSelectedDesktopRelease(root);
}

function sourceInputs() {
  const out = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (entry.isDirectory()) walk(path.join(dir, entry.name));
      else out.push(path.relative(ROOT, path.join(dir, entry.name)).replace(/\\/g, '/'));
    }
  };
  walk(path.join(ROOT, 'src'));
  for (const file of [
    'index.html',
    'package.json',
    'scripts/build-bundle.mjs',
    'scripts/lib/releasePackaging.mjs',
    'scripts/lib/retailBundleAliases.mjs',
    'scripts/lib/vercelReleaseBase.mjs',
    'scripts/lib/retailRuntimeWorkers.mjs',
    'scripts/lib/buildUiCssSidecars.mjs',
  ]) {
    if (existsSync(path.join(ROOT, file))) out.push(file);
  }
  return out.sort();
}

function sourceHash() {
  const hash = createHash('sha256');
  for (const file of sourceInputs()) {
    hash.update(file);
    hash.update('\0');
    hash.update(readFileSync(path.join(ROOT, ...file.split('/'))));
    hash.update('\0');
  }
  return hash.digest('hex');
}

async function ensurePlayerBundle() {
  const builtAt = new Date().toISOString();
  const stamp = (() => {
    try { return JSON.parse(readFileSync(STAMP_PATH, 'utf8')); } catch { return null; }
  })();
  if (stamp && stamp.hash && existsSync(path.join(BUNDLE_DIR, 'index.html'))) {
    if (stamp.hash === sourceHash()) {
      console.log(`Player bundle is up to date (built ${stamp.builtAt || 'earlier'}).`);
      return;
    }
    console.log('Source tree changed since the last player build — rebuilding…');
  } else {
    console.log('Building the player bundle…');
  }
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['scripts/build-bundle.mjs'], {
      cwd: ROOT, stdio: 'inherit', windowsHide: true,
    });
    child.once('error', reject);
    child.once('exit', (code) => (code === 0 ? resolve() : reject(new Error(`build-bundle failed (exit ${code})`))));
  });
  const hash = sourceHash();
  mkdirSync(path.dirname(STAMP_PATH), { recursive: true });
  writeFileSync(STAMP_PATH, `${JSON.stringify({ hash, builtAt })}\n`, 'utf8');
  console.log('Player bundle ready.');
}

function readProbeResponse(url, { maxBytes, prefixOnly = false, timeoutMs = 1500 }) {
  return new Promise((resolve) => {
    let response = null;
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      resolve(result);
    };
    const fail = () => finish({ reachable: response !== null });
    const req = http.get(url, (res) => {
      response = res;
      let bytes = 0;
      const chunks = [];
      res.on('data', (chunk) => {
        if (!prefixOnly && bytes + chunk.length > maxBytes) { fail(); req.destroy(); return; }
        if (bytes >= maxBytes) return;
        const kept = chunk.subarray(0, maxBytes - bytes);
        chunks.push(kept);
        bytes += kept.length;
      });
      res.on('end', () => {
        finish({ reachable: true, statusCode: res.statusCode, cookies: res.headers['set-cookie'],
          body: Buffer.concat(chunks, bytes).toString('utf8') });
      });
      res.on('aborted', fail);
      res.on('error', fail);
    });
    const deadline = setTimeout(() => { fail(); req.destroy(); }, timeoutMs);
    req.on('error', fail);
  });
}

function receiptDigest(text) {
  try {
    const receipt = JSON.parse(text);
    const digest = receipt?.output?.digest;
    if (receipt?.schema === 'spaceface.releaseBuild.v2' && typeof digest === 'string' && /^[a-f0-9]{64}$/.test(digest)) return digest;
  } catch { /* an unreadable response cannot identify a release */ }
  return null;
}

function readPlayerBundleDigest(webRoot) {
  const file = path.join(webRoot, RELEASE_RECEIPT_FILE);
  let raw;
  try { raw = readFileSync(file, 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  const digest = receiptDigest(raw);
  if (!digest) throw new Error(`Invalid player build receipt: ${file}`);
  return digest;
}

export async function probeSpaceFace(url, expectedDigest = null) {
  const index = await readProbeResponse(url, { maxBytes: 16_384, prefixOnly: true });
  const ok = index.statusCode === 200 && /<title>SpaceFace<\/title>|id="gl-canvas"/.test(index.body ?? '');
  if (!expectedDigest || !index.reachable) return { reachable: index.reachable, ok };

  // The development server can expose build/web's receipt while serving source HTML. Only the
  // packaged index carries this digest cookie, including when the server injects user content.
  const buildCookie = `sf-build=${expectedDigest.slice(0, 24)};`;
  if (ok && index.cookies?.some(cookie => cookie.startsWith(buildCookie))) {
    const receipt = await readProbeResponse(new URL(RELEASE_RECEIPT_FILE, url), {
      maxBytes: RELEASE_PROBE_MAX_BYTES, timeoutMs: 2500,
    });
    if (receipt.statusCode === 200 && receiptDigest(receipt.body) === expectedDigest) return { reachable: true, ok: true };
  }
  throw new Error(`Existing server at ${url} did not confirm player build ${expectedDigest.slice(0, 12)}. Close it before launching this build.`);
}

async function launchElectron(expectedDigest) {
  const url = `http://127.0.0.1:${PLAYER_PORT}/`;
  if (expectedDigest) await probeSpaceFace(url, expectedDigest);
  const electronRuntime = provisionElectronRuntime({ root: ROOT });
  if (!electronRuntime) throw new Error('Electron runtime is not installed (run npm install once).');
  const launchRoot = path.join(os.tmpdir(), 'spaceface-launcher');
  mkdirSync(launchRoot, { recursive: true });
  const launchId = `player-${Date.now()}-${process.pid}`;
  const receiptPath = path.join(launchRoot, `${launchId}.jsonl`);
  const logPath = path.join(launchRoot, `${launchId}.log`);
  const logFd = openSync(logPath, 'a');
  const env = electronApplicationEnvironment(process.env, {
    ...playerWebRootEnv(WEB_ROOT_DIR),
    NODE_ENV: 'production',
    SPACEFACE_PLAYER_STORE_DIR: PLAYER_STORE_DIR,
    SPACEFACE_LAUNCH_RECEIPT: receiptPath,
    SPACEFACE_LAUNCH_LOG: logPath,
  });
  let child;
  try {
    child = spawn(electronRuntime.runtimePath, ['.'], {
      cwd: ROOT,
      detached: true,
      windowsHide: false,
      stdio: ['ignore', logFd, logFd],
      env,
    });
  } finally {
    closeSync(logFd);
  }
  let spawnError = null;
  child.once('error', (error) => { spawnError = error; });
  child.unref();
  console.log('Starting the player game (Electron, lean bundle)…');
  const started = Date.now();
  while (Date.now() - started < START_TIMEOUT_MS) {
    if (spawnError) throw spawnError;
    const probe = await probeSpaceFace(url, expectedDigest);
    if (probe.ok) {
      console.log(`SpaceFace player is up -> ${url}`);
      return;
    }
    await sleep(500);
  }
  throw new Error(`timed out waiting for the player game; diagnostic log: ${logPath}`);
}

// Chromium switches for a localhost game shell: same families electron/main.cjs sets.
const CHROMIUM_PLAYER_SWITCHES = [
  'enable-gpu-rasterization',
  'enable-zero-copy',
  'force_high_performance_gpu',
  'use-angle=d3d11',
  'disable-features=MediaRouter,DialMediaRouteProvider,OptimizationHints,Translate,AutofillServerCommunication',
  'disable-background-networking',
  'disable-component-update',
];

async function launchBrowserFamily(expectedDigest) {
  // Reuse an existing player server on the port (same bundle, same origin).
  const existing = await probeSpaceFace(GAME_URL, expectedDigest);
  if (existing.ok) {
    console.log(`SpaceFace player is already running -> ${GAME_URL}`);
    openInRuntime(GAME_URL);
    return;
  }

  console.log(`Starting the player server on ${GAME_URL}`);
  const serverChild = spawn(process.execPath, ['server.js', String(PORT)], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    env: {
      ...process.env,
      ...playerWebRootEnv(WEB_ROOT_DIR),
      NODE_ENV: 'production',
      SPACEFACE_PLAYER_STORE_DIR: PLAYER_STORE_DIR,
    },
  });
  const output = [];
  serverChild.stdout.on('data', (chunk) => output.push(String(chunk)));
  serverChild.stderr.on('data', (chunk) => output.push(String(chunk)));
  process.on('SIGINT', () => serverChild.kill());
  process.on('SIGTERM', () => serverChild.kill());

  const started = Date.now();
  while (Date.now() - started < START_TIMEOUT_MS) {
    const probe = await probeSpaceFace(GAME_URL, expectedDigest);
    if (probe.ok) {
      console.log(`Opening SpaceFace player -> ${GAME_URL}`);
      openInRuntime(GAME_URL);
      console.log('Server is running. Close this window or press Ctrl+C to stop it.');
      return;
    }
    if (serverChild.exitCode != null) break;
    await sleep(500);
  }
  throw new Error(`player server never became ready.\n${output.slice(-1).join('')}`);
}

function openInRuntime(url) {
  if (RUNTIME === 'browser') { openUrl(url); return; }
  const binary = RUNTIME === 'chrome' ? CHROME_PATH : EDGE_PATH;
  if (!existsSync(binary)) {
    console.error(`${RUNTIME === 'chrome' ? 'Chrome' : 'Edge'} not found at ${binary} — opening the default browser instead.`);
    openUrl(url);
    return;
  }
  const profileDir = path.join(os.homedir(), 'AppData', 'Local', `SpaceFace-${RUNTIME}`, 'Profile');
  mkdirSync(profileDir, { recursive: true });
  const args = [
    `--app=${url}`,
    `--user-data-dir=${profileDir}`,
    ...CHROMIUM_PLAYER_SWITCHES.map((s) => `--${s}`),
  ];
  const child = spawn(binary, args, { detached: true, stdio: 'ignore', windowsHide: false });
  child.on('error', () => openUrl(url));
  child.unref();
}

function openUrl(url) {
  let child = null;
  try {
    if (process.platform === 'win32') {
      child = spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' });
    } else if (process.platform === 'darwin') {
      child = spawn('open', [url], { detached: true, stdio: 'ignore' });
    } else {
      child = spawn('xdg-open', [url], { detached: true, stdio: 'ignore' });
    }
  } catch { child = null; }
  if (child) { child.on('error', () => {}); child.unref(); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (!['electron', 'chrome', 'edge', 'browser'].includes(RUNTIME)) {
      throw new Error(`unknown --runtime=${RUNTIME} (electron | chrome | edge | browser)`);
    }
    const frozenWebRoot = await resolvePlayerLaunchRoot();
    if (frozenWebRoot) {
      console.log(`Serving the frozen build at ${describePlayerWebRoot(frozenWebRoot, ROOT)}`);
    } else if (!DRY_BUILD) await ensurePlayerBundle();
    else if (!existsSync(path.join(BUNDLE_DIR, 'index.html'))) {
      throw new Error('no player bundle at build/web — run without --no-build to build it');
    }
    WEB_ROOT_DIR = frozenWebRoot ?? BUNDLE_DIR;
    const expectedDigest = readPlayerBundleDigest(WEB_ROOT_DIR);

    if (RUNTIME === 'electron') await launchElectron(expectedDigest);
    else await launchBrowserFamily(expectedDigest);
  } catch (error) {
    console.error(error && error.message ? error.message : error);
    process.exit(1);
  }
}
