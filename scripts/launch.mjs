#!/usr/bin/env node
// scripts/launch.mjs — the ONE launcher behind the four SpaceFace launchers:
//
//   node scripts/launch.mjs --build=player --shell=desktop   Play SpaceFace.bat
//   node scripts/launch.mjs --build=player --shell=browser   Play SpaceFace in Browser.bat
//   node scripts/launch.mjs --build=dev    --shell=desktop   SpaceFace Dev.bat
//   node scripts/launch.mjs --build=dev    --shell=browser   SpaceFace Dev in Browser.bat
//
// Build:
//   player  the lean production bundle in build/web. The bundle is rebuilt from the source tree
//           first when it is missing or older than the source. --web-root=<dir> serves an
//           already-built folder exactly as written (a frozen release candidate), and a
//           selected desktop release from build/player-release.json takes precedence.
//   dev     the working source tree, unbundled, with every development tool on.
//
// Shell:
//   desktop Electron (the fixed 41788 save origin). The player build gets no dev routes; the dev
//           build serves source through the same shell.
//   browser the default browser against the shared game server. Player serves the lean bundle on
//           41788 (the same origin as the desktop player, so saves are shared); dev serves source
//           on 8123.
//
// Flags:
//   --smoke            boot to the title, save .devshots/launchers/<build>-<shell>.png, quit.
//                      Smoke uses a throwaway profile/store and never touches player saves.
//   --web-root=<dir>   player only: serve this already-built folder exactly as written.
//   --no-build         player only: never rebuild; fail if the bundle is missing.
//   --port=<n>         browser only: override the server port.
//   --no-open          browser only: start the server but open no browser (tests).
//   --help
//
// The shared server module (scripts/lib/gameServer.cjs), the Electron launch protocol and the
// player save store are the same ones the checks use, so the four routes cannot drift.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  closeSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync,
  renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { createServer as createNetServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { provisionElectronRuntime } from './lib/electronRuntimeProvisioning.mjs';
import { products } from './fresh.mjs';
import { createIsolatedElectronLaunch } from './lib/electronTestIsolation.mjs';
import { loadPlaywright } from './lib/load-playwright.mjs';
import { installCspSafePlaywrightPolling } from './lib/playwrightCspPolling.mjs';
import {
  describePlayerWebRoot,
  flagValue,
  isolatedEvidencePlayerWebRootEnv,
  playerWebRootEnv,
  resolvePlayerWebRoot,
} from './lib/playerWebRoot.mjs';

const require = createRequire(import.meta.url);
const {
  ELECTRON_STARTUP_TIMEOUT_MS,
  electronApplicationEnvironment,
  evaluateLaunchOutcome,
  formatLaunchOutcome,
  parseLaunchReceipts,
  probeSpaceFacePort,
  tailDiagnosticText,
} = require('./lib/electronLaunchProtocol.cjs');
const { resolvePlayerSaveDir, SAVE_ROUTE } = require('./lib/saveFileHost.cjs');

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const PLAYER_PORT = 41788;
const DEV_PORT = 8123;
const START_TIMEOUT_MS = 120_000;
const SMOKE_TITLE_TIMEOUT_MS = 180_000;
const TAKE_OVER_GRACE_MS = 4_000;
const RELEASE_RECEIPT_FILE = 'spaceface-release-build.json';
const RELEASE_PROBE_MAX_BYTES = 8 * 1024 * 1024;

const TITLE_SELECTOR = '[data-screen="mainMenu"]:visible';
const SHOT_DIR = path.join(ROOT, '.devshots', 'launchers');

const USAGE = `Usage:
  node scripts/launch.mjs --build=player|dev --shell=desktop|browser [options]

Builds:
  player   the lean player version (build/web), rebuilt when the source is newer
  dev      the working source tree, every development tool on

Shells:
  desktop  the desktop app (Electron)
  browser  the default browser

Options:
  --smoke            boot to the title, save a screenshot, quit
  --web-root=<dir>   player only: serve an already-built folder exactly as written
  --no-build         player only: never rebuild
  --port=<n>         browser only: server port override
  --no-open          browser only: start the server without opening a browser
  --help`;

export function parseLaunchArgs(argv = process.argv.slice(2)) {
  const build = flagValue(argv, '--build');
  const shell = flagValue(argv, '--shell');
  const portValue = flagValue(argv, '--port');
  return {
    help: argv.includes('--help') || argv.includes('-h'),
    build: build ? String(build).toLowerCase() : null,
    shell: shell ? String(shell).toLowerCase() : null,
    smoke: argv.includes('--smoke'),
    webRoot: flagValue(argv, '--web-root'),
    noBuild: argv.includes('--no-build'),
    noOpen: argv.includes('--no-open'),
    port: portValue == null ? null : Number(portValue),
    argv,
  };
}

export function validateLaunchArgs(options) {
  if (options.help) return null;
  if (!['player', 'dev'].includes(options.build)) {
    throw new Error(`--build must be player or dev (got ${options.build || 'nothing'})\n\n${USAGE}`);
  }
  if (!['desktop', 'browser'].includes(options.shell)) {
    throw new Error(`--shell must be desktop or browser (got ${options.shell || 'nothing'})\n\n${USAGE}`);
  }
  if (options.build === 'dev' && options.webRoot) {
    throw new Error('--web-root serves a built player folder; use --build=player with it');
  }
  if (options.shell === 'desktop' && options.port != null) {
    throw new Error('--port applies to the browser shell; the desktop app keeps the fixed 41788 save origin');
  }
  if (options.port != null && (!Number.isInteger(options.port) || options.port < 1 || options.port > 65_535)) {
    throw new Error('--port must be an integer in 1..65535');
  }
  return options;
}

// ── the player version ────────────────────────────────────────────────────────────────────────
// What the player runs must be built from the source tree the player would get if they built it
// now. The stamp records a content hash (not a clock) so a touched-but-identical file never pays
// for a rebuild, and every changed source/style/entry file does.
export function sourceInputs({ root = ROOT } = {}) {
  const out = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (entry.isDirectory()) walk(path.join(dir, entry.name));
      else out.push(path.relative(root, path.join(dir, entry.name)).replace(/\\/g, '/'));
    }
  };
  for (const tree of ['src', 'styles']) {
    const dir = path.join(root, tree);
    if (existsSync(dir)) walk(dir);
  }
  for (const file of [
    'index.html',
    'package.json',
    'package-lock.json',
    'scripts/build-bundle.mjs',
    'scripts/lib/bootDietPrefixes.mjs',
    'scripts/lib/playerDevModeStub.mjs',
    'scripts/lib/retailFlightChunks.mjs',
    'scripts/lib/staticCachePolicy.cjs',
    'scripts/lib/renderPackageRuntimeTable.mjs',
    'scripts/lib/releasePackaging.mjs',
    'scripts/lib/retailBundleAliases.mjs',
    'scripts/lib/vercelReleaseBase.mjs',
    'scripts/lib/retailRuntimeWorkers.mjs',
    'scripts/fresh.mjs',
    'scripts/fresh-manifest.json',
    ...products.map(row => row.generator).filter(Boolean),
  ]) {
    if (existsSync(path.join(root, file))) out.push(file);
  }
  return out.sort();
}

// A launch used to read and hash every source file (3,961 files, 98 MB) only to ask whether the
// player version is current. The cache remembers each file's content hash next to its size and
// mtime, so a warm launch re-reads only files that changed; the stamp is still sha256 over the
// sorted path/per-file-hash pairs, exactly what a cold hash over the same tree gives.

function readSourceHashCache(cachePath) {
  try {
    const parsed = JSON.parse(readFileSync(cachePath, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeSourceHashCache(cachePath, entries) {
  const tempPath = `${cachePath}.${process.pid}.tmp`;
  try {
    mkdirSync(path.dirname(cachePath), { recursive: true });
    writeFileSync(tempPath, `${JSON.stringify(entries)}\n`, 'utf8');
    renameSync(tempPath, cachePath);
  } catch {
    try { rmSync(tempPath, { force: true }); } catch { /* a cache that cannot be written costs one re-read */ }
  }
}

function cachedSourceHash(cached, stats) {
  if (!cached || typeof cached !== 'object') return null;
  if (cached.size !== stats.size || cached.mtimeMs !== stats.mtimeMs) return null;
  return typeof cached.sha256 === 'string' && /^[a-f0-9]{64}$/.test(cached.sha256) ? cached.sha256 : null;
}

export function sourceHash({ root = ROOT, cachePath = path.join(root, '.devshots', 'launch-hash-cache.json') } = {}) {
  const hash = createHash('sha256');
  const previous = readSourceHashCache(cachePath);
  const entries = {};
  const files = sourceInputs({ root });
  let rehashed = false;
  for (const file of files) {
    const absolute = path.join(root, ...file.split('/'));
    const stats = statSync(absolute);
    let sha256 = cachedSourceHash(previous[file], stats);
    if (!sha256) {
      sha256 = createHash('sha256').update(readFileSync(absolute)).digest('hex');
      rehashed = true;
    }
    entries[file] = { size: stats.size, mtimeMs: stats.mtimeMs, sha256 };
    hash.update(file);
    hash.update('\0');
    hash.update(sha256);
    hash.update('\0');
  }
  if (rehashed || Object.keys(previous).length !== files.length) writeSourceHashCache(cachePath, entries);
  return hash.digest('hex');
}

function playerStamp(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')); }
  catch { return null; }
}

// Resolve both large copied trees from one commit without reading their file bodies.
// A checkout without Git can still launch the player version.
function playerInputs(root) {
  const result = spawnSync('git', ['ls-tree', 'HEAD', '--', 'assets', 'vendor'], { cwd: root, encoding: 'utf8', windowsHide: true });
  const inputs = { hash: sourceHash({ root }) };
  if (result.status === 0) {
    for (const [, id, tree] of result.stdout.matchAll(/^040000 tree ([a-f0-9]+)\t(assets|vendor)$/gm)) {
      inputs[tree + 'Tree'] = id;
    }
  }
  return inputs;
}

function samePlayerInputs(stamp, inputs, allowMissingGit = false) {
  return stamp?.hash === inputs.hash
    && (stamp.assetsTree === inputs.assetsTree || (allowMissingGit && !inputs.assetsTree))
    && (stamp.vendorTree === inputs.vendorTree || (allowMissingGit && !inputs.vendorTree));
}

function buildPlayerBundle(root) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['scripts/build-bundle.mjs'], {
      cwd: root, stdio: 'inherit', windowsHide: true,
    });
    child.once('error', reject);
    child.once('exit', (code) => (code === 0
      ? resolve()
      : reject(new Error(`building the player version failed (exit ${code})`))));
  });
}

export async function ensurePlayerBundle({ root = ROOT, log = console.log, dryBuild = false, build = buildPlayerBundle } = {}) {
  const webRoot = path.join(root, 'build', 'web');
  const stampFile = path.join(root, 'build', 'player-build-stamp.json');
  const index = path.join(webRoot, 'index.html');
  if (dryBuild) {
    if (!existsSync(index)) throw new Error('no player version at build/web — run without --no-build to build it');
    log('Serving the existing player version as requested by --no-build.');
    return { webRoot, expectedDigest: readPlayerBundleDigest(webRoot) };
  }
  const inputs = playerInputs(root);
  const stamp = playerStamp(stampFile);
  // A standalone build can replace build/web while leaving the launcher's stamp behind.
  // Reuse the same receipt identity the server handshake needs, never a scan of the assets.
  if (existsSync(index) && stamp?.buildDigest && samePlayerInputs(stamp, inputs, true)) {
    const expectedDigest = readPlayerBundleDigest(webRoot, { allowInvalid: true });
    if (expectedDigest && expectedDigest === stamp.buildDigest) {
      log(`The player version is up to date (built ${stamp.builtAt || 'earlier'}).`);
      return { webRoot, expectedDigest };
    }
  }
  log('Building the player version (a few minutes)…');
  await build(root);
  const expectedDigest = readPlayerBundleDigest(webRoot);
  if (!expectedDigest || !existsSync(index)) throw new Error('The player build did not publish a complete bundle and receipt.');
  const after = playerInputs(root);
  if (!samePlayerInputs(inputs, after)) {
    throw new Error('Player inputs changed during the build. Launch again to build the current version.');
  }
  const stampData = { ...inputs, buildDigest: expectedDigest, builtAt: new Date().toISOString() };
  writeFileSync(stampFile, `${JSON.stringify(stampData)}\n`, 'utf8');
  log('The player version is ready.');
  return { webRoot, expectedDigest };
}

/** An explicit --web-root, or the desktop release selected by release rollback. */
export async function resolvePlayerLaunch({ root = ROOT, argv = process.argv } = {}) {
  const explicit = resolvePlayerWebRoot({ root, argv });
  if (!explicit && !lstatSync(path.join(root, 'build', 'player-release.json'), { throwIfNoEntry: false })) {
    return { webRoot: null, hostRoot: root };
  }
  const { explicitReleasePair, readSelectedDesktopPair } = await import('./release-rollback.mjs');
  return explicit ? explicitReleasePair(root, explicit) : readSelectedDesktopPair(root);
}

export async function resolvePlayerLaunchRoot(options) {
  return (await resolvePlayerLaunch(options)).webRoot;
}

function hostEnvironment(pair) {
  return {
    SPACEFACE_PLAYER_HOST_DIGEST: pair?.hostDigest || '',
    ...(pair?.hostDigest && { SPACEFACE_BUILD_HASH: pair.sourceCommit }),
  };
}

// ── the shared browser route ─────────────────────────────────────────────────────────────────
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
    const fail = () => finish({ reachable: response !== null, incomplete: response !== null });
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
        finish({
          reachable: true,
          statusCode: res.statusCode,
          cookies: res.headers['set-cookie'],
          hostDigest: res.headers['x-spaceface-host'],
          body: Buffer.concat(chunks, bytes).toString('utf8'),
        });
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
    if (receipt?.schema === 'spaceface.releaseBuild.v2' && typeof digest === 'string' && /^[a-f0-9]{64}$/.test(digest)) {
      return digest;
    }
  } catch { /* an unreadable response cannot identify a release */ }
  return null;
}

export function readPlayerBundleDigest(webRoot, { allowInvalid = false } = {}) {
  const file = path.join(webRoot, RELEASE_RECEIPT_FILE);
  let raw;
  try { raw = readFileSync(file, 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  const digest = receiptDigest(raw);
  if (!digest && !allowInvalid) throw new Error(`Invalid player build receipt: ${file}`);
  return digest;
}

/** Ask a loopback origin whether it serves SpaceFace, and for the player build, the exact bytes. */
export async function probeSpaceFace(url, expectedDigest = null, expectedHost = null) {
  const index = await readProbeResponse(url, { maxBytes: 16_384, prefixOnly: true });
  const ok = index.statusCode === 200 && /<title>SpaceFace<\/title>|id="gl-canvas"/.test(index.body ?? '');
  if (!expectedDigest || !index.reachable) {
    return { reachable: index.reachable, ok, incomplete: index.incomplete === true };
  }
  if (index.incomplete) return { reachable: true, ok: false, incomplete: true };
  if (expectedHost && index.hostDigest !== expectedHost) {
    throw new Error(`Existing server at ${url} did not confirm the selected desktop host. Close it before launching this build.`);
  }

  // The development server can expose build/web's receipt while serving source HTML. Only the
  // packaged index carries this digest cookie, including when the server injects user content.
  const buildCookie = `sf-build=${expectedDigest.slice(0, 24)};`;
  if (ok && index.cookies?.some((cookie) => cookie.startsWith(buildCookie))) {
    const receipt = await readProbeResponse(new URL(RELEASE_RECEIPT_FILE, url), {
      maxBytes: RELEASE_PROBE_MAX_BYTES, timeoutMs: 2500,
    });
    if (receipt.statusCode === 200 && receiptDigest(receipt.body) === expectedDigest) {
      return { reachable: true, ok: true };
    }
  }
  throw new Error(`Existing server at ${url} did not confirm player build ${expectedDigest.slice(0, 12)}. Close it before launching this build.`);
}

// Reuse a server only if it serves persistent SFS data. Dev harnesses can
// serve the same game and route backed by a disposable sandbox.
async function probePlayerStore(gameUrl) {
  const url = new URL(SAVE_ROUTE, gameUrl);
  url.search = new URLSearchParams({ op: '"campaignIds"', kind: '"campaign"', campaignId: 'null' });
  try {
    const result = await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/octet-stream' },
      redirect: 'error', signal: AbortSignal.timeout(2000),
    });
    return { ok: result.status === 200 && result.headers.get('X-SFS-Temporary') !== '1'
      && Array.isArray(await result.json()), status: result.status };
  } catch { return { ok: false }; }
}

async function probePlayerStoreWithRetry(gameUrl, attempts = 4) {
  let probe = { ok: false };
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    probe = await probePlayerStore(gameUrl);
    if (probe.ok || probe.status) return probe;
    await sleep(400);
  }
  return probe;
}

function withPlayerStore(env, storeDir) {
  // Only custom stores (including smoke runs) travel in the environment.
  if (storeDir !== resolvePlayerSaveDir({ ...env, SPACEFACE_PLAYER_STORE_DIR: '' })) {
    env.SPACEFACE_PLAYER_STORE_DIR = storeDir;
  } else {
    delete env.SPACEFACE_PLAYER_STORE_DIR;
  }
  return env;
}

function startBrowserServer({ build, webRoot, port, storeDir, pair }) {
  const env = withPlayerStore({
    ...process.env,
    ...playerWebRootEnv(build === 'player' ? webRoot : ''),
    ...hostEnvironment(pair),
    NODE_ENV: build === 'player' ? 'production' : 'development',
  }, storeDir);
  const args = ['server.js', String(port)];
  if (!Object.hasOwn(env, 'SPACEFACE_PLAYER_STORE_DIR')) args.push('--player-saves');
  return spawn(process.execPath, args, {
    cwd: pair?.hostRoot ?? ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    env,
  });
}

// 'ready' — our child is alive and the port serves SpaceFace. 'taken-over' — our child lost the
// bind race but a second launcher's server came up on the port, which is just as good for the
// player. Anything else is a launch failure with the child's captured output as the cause.
async function waitForSpaceFace(url, child, outputForError, { expectedDigest = null, pair } = {}) {
  const started = Date.now();
  let childDiedAt = null;
  while (Date.now() - started < START_TIMEOUT_MS) {
    if (child.exitCode != null && childDiedAt === null) childDiedAt = Date.now();
    const probe = await probeSpaceFace(url, expectedDigest, pair?.hostDigest).catch((error) => ({ reachable: true, ok: false, error }));
    if (probe.ok) {
      if (child.exitCode != null) return 'taken-over';
      // A still-unbound child can die on EADDRINUSE a beat after the winner's port answered.
      await sleep(350);
      if (child.exitCode != null) return 'taken-over';
      return 'ready';
    }
    if (probe.error) throw probe.error;
    if (childDiedAt !== null && Date.now() - childDiedAt > TAKE_OVER_GRACE_MS) {
      throw new Error(`SpaceFace server exited before it became ready.\n${outputForError()}`);
    }
    await sleep(250);
  }
  // One last look: a server that was merely slow beats a timeout report.
  const probe = await probeSpaceFace(url, expectedDigest, pair?.hostDigest).catch(() => ({ ok: false }));
  if (probe.ok) return 'taken-over';
  throw new Error(`Timed out waiting for SpaceFace at ${url}.\n${outputForError()}`);
}

function captureChildOutput(child) {
  let output = '';
  const capture = (chunk) => { output = (output + String(chunk)).slice(-6000); };
  child.stdout?.on('data', capture);
  child.stderr?.on('data', capture);
  return () => output;
}

// ── the desktop route ────────────────────────────────────────────────────────────────────────
function npmCommand() {
  if (process.env.npm_execpath) return { file: process.execPath, base: [process.env.npm_execpath] };
  const directories = [path.dirname(process.execPath), ...(process.env.PATH || '').split(path.delimiter)];
  for (const directory of directories) {
    const root = directory.trim().replace(/^"(.*)"$/, '$1');
    if (!root) continue;
    const cli = path.resolve(root, 'node_modules', 'npm', 'bin', 'npm-cli.js');
    if (existsSync(cli)) return { file: process.execPath, base: [cli] };
  }
  return { file: process.platform === 'win32' ? 'npm.cmd' : 'npm', base: [] };
}

function refreshElectronPackage() {
  const project = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const declared = project?.devDependencies?.electron || project?.dependencies?.electron;
  if (!declared) throw new Error('package.json does not declare the Electron version');
  let installed = null;
  try { installed = JSON.parse(readFileSync(path.join(ROOT, 'node_modules', 'electron', 'package.json'), 'utf8')).version; }
  catch { installed = null; }
  if (installed === declared) return;
  console.log('Installing the required packages (a minute the first time)…');
  const { file, base } = npmCommand();
  const result = spawnSync(file, [...base, 'install'], {
    cwd: ROOT,
    stdio: 'inherit',
    windowsHide: true,
    shell: process.platform === 'win32' && file.toLowerCase().endsWith('.cmd'),
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`npm install failed (exit ${result.status ?? 'unknown'}). Fix the error above, then launch again.`);
  }
}

/** The exact environment a desktop child gets. Kept exported so the launcher tests pin it. */
export function desktopEnvironment({ build, webRoot, launchReceipt, launchLog, storeDir, baseEnv = process.env }) {
  return withPlayerStore(electronApplicationEnvironment(baseEnv, {
    ...playerWebRootEnv(build === 'player' ? webRoot : ''),
    NODE_ENV: build === 'player' ? 'production' : 'development',
    SPACEFACE_LAUNCH_RECEIPT: launchReceipt,
    SPACEFACE_LAUNCH_LOG: launchLog,
  }), storeDir);
}

function readReceipts(receiptPath) {
  try { return parseLaunchReceipts(readFileSync(receiptPath, 'utf8')); }
  catch { return { receipts: [], malformedLineCount: 0 }; }
}

async function launchDesktop({ build, webRoot = null, expectedDigest = null, pair, log = console.log, errorLog = console.error }) {
  if (build === 'player' && expectedDigest) {
    // If an old player server is already up for different bytes, say so before spawning Electron.
    await probeSpaceFace(`http://127.0.0.1:${PLAYER_PORT}/`, expectedDigest, pair?.hostDigest);
  }
  if (!pair?.hostDigest) refreshElectronPackage();
  const electronRuntime = provisionElectronRuntime({ root: pair?.hostRoot ?? ROOT });
  if (!electronRuntime) throw new Error('Electron is not installed (run npm install once).');

  const launchRoot = path.join(os.tmpdir(), 'spaceface-launcher');
  mkdirSync(launchRoot, { recursive: true });
  const launchId = `${build}-${Date.now()}-${process.pid}`;
  const receiptPath = path.join(launchRoot, `${launchId}.jsonl`);
  const logPath = path.join(launchRoot, `${launchId}.log`);
  const logFd = openSync(logPath, 'a');
  const env = desktopEnvironment({
    build,
    baseEnv: { ...process.env, ...hostEnvironment(pair) },
    webRoot,
    launchReceipt: receiptPath,
    launchLog: logPath,
    storeDir: resolvePlayerSaveDir(process.env),
  });
  let child = null;
  let spawnError = null;
  let exitCode = null;
  let exitSignal = null;
  try {
    child = spawn(electronRuntime.runtimePath, ['.'], {
      cwd: pair?.hostRoot ?? ROOT,
      detached: true,
      windowsHide: false,
      stdio: ['ignore', logFd, logFd],
      env,
    });
  } catch (error) {
    spawnError = error;
  } finally {
    closeSync(logFd);
  }
  if (child) {
    child.once('error', (error) => { spawnError = error; });
    child.once('exit', (code, signal) => { exitCode = code; exitSignal = signal; });
  }

  const deadline = Date.now() + ELECTRON_STARTUP_TIMEOUT_MS;
  let result;
  do {
    const parsed = readReceipts(receiptPath);
    result = evaluateLaunchOutcome({ electronExists: true, receipts: parsed.receipts, exitCode, exitSignal, spawnError });
    if (result.code !== 'waiting') break;
    await sleep(100);
  } while (Date.now() < deadline);

  if (!result || result.code === 'waiting') {
    result = evaluateLaunchOutcome({
      electronExists: true,
      receipts: readReceipts(receiptPath).receipts,
      exitCode,
      exitSignal,
      spawnError,
      timedOut: true,
      childRunning: !!child && exitCode === null && exitSignal === null && !spawnError,
    });
  }
  child?.unref();

  // Lock contention confirms a first instance, and HTTP can only confirm its listener.
  if (result.pass && result.code === 'existing-instance') {
    let healthy = false;
    for (let attempt = 0; attempt < 3 && !healthy; attempt += 1) {
      healthy = pair?.hostDigest
        ? (await probeSpaceFace(playerServerUrl(result.port || PLAYER_PORT), expectedDigest, pair.hostDigest)).ok
        : await probeSpaceFacePort(result.port || PLAYER_PORT);
      if (!healthy) await sleep(1500);
    }
    if (!healthy) {
      throw new Error('SpaceFace has another launch in progress. Wait for its window to open or close, then try again.');
    }
  }

  const message = result.code === 'startup-failed' && result.message
    ? `SpaceFace could not start: ${firstLine(result.message)}\nDiagnostic log: ${logPath}`
    : formatLaunchOutcome(result, { logPath });
  (result.pass ? log : errorLog)(message);
  if (!result.pass) {
    const diagnosticTail = (() => {
      try { return tailDiagnosticText(readFileSync(logPath, 'utf8')); }
      catch { return ''; }
    })();
    if (diagnosticTail && ['exited-before-ready', 'electron-exited', 'still-starting'].includes(result.code)) {
      errorLog(`\nLast Electron output:\n${withoutStackFrames(diagnosticTail)}`);
    }
  }
  return result.pass ? 0 : (result.pending ? 2 : 1);
}

function withoutStackFrames(text) {
  const lines = String(text || '').split(/\r?\n/);
  const cut = lines.findIndex((line) => /^\s+at\s/.test(line));
  return (cut === -1 ? lines.join('\n') : lines.slice(0, cut).join('\n')).trimEnd();
}

function firstLine(value) {
  return String(value || '').split(/\r?\n/)[0].trim();
}

// ── the browser route ───────────────────────────────────────────────────────────────────────
function playerServerUrl(port) {
  return `http://127.0.0.1:${port}/`;
}

function openUrl(url) {
  let child = null;
  try {
    if (process.platform === 'win32') {
      child = spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: false });
    } else if (process.platform === 'darwin') {
      child = spawn('open', [url], { detached: true, stdio: 'ignore' });
    } else {
      child = spawn('xdg-open', [url], { detached: true, stdio: 'ignore' });
    }
  } catch { child = null; }
  if (child) { child.on('error', () => {}); child.unref(); }
}

async function launchBrowser({ build, webRoot = null, expectedDigest = null, pair, port, noOpen = false, log = console.log, errorLog = console.error, storeDir = resolvePlayerSaveDir(process.env) }) {
  const url = playerServerUrl(port);
  let existing;
  try {
    existing = await probeSpaceFace(url, expectedDigest, pair?.hostDigest);
  } catch (error) {
    errorLog(error.message);
    return 1;
  }
  if (existing.ok) {
    const store = await probePlayerStoreWithRetry(url);
    if (!store.ok) {
      errorLog('SpaceFace is already running, but that server cannot share desktop saves.');
      errorLog('Close the other SpaceFace launcher window and run this again.');
      return 1;
    }
    log(`SpaceFace is already running -> ${url}`);
    if (!noOpen) openUrl(url);
    return 0;
  }
  if (existing.reachable) {
    if (existing.incomplete) {
      errorLog(`Could not verify the program serving port ${port} because its response did not finish.`);
    } else {
      errorLog(`Port ${port} is already serving something else.`);
    }
    errorLog(`Stop that process or launch with a different port: node scripts/launch.mjs --build=${build} --shell=browser --port=${port + 1}`);
    return 1;
  }

  log(`Starting the SpaceFace server on ${url}`);
  const child = startBrowserServer({ build, webRoot, port, storeDir, pair });
  const outputForError = captureChildOutput(child);
  let serverReady = false;
  let killOnSignal = true;
  const stop = () => {
    if (!killOnSignal) return;
    killOnSignal = false;
    try { child.kill(); } catch { /* already gone */ }
    process.exit(0);
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);

  child.once('exit', (code) => {
    // A child that dies during startup is classified by waitForSpaceFace (a bind-race loser
    // reuses the winner). Only a server that already owned the route handles its own exit.
    if (!serverReady) return;
    killOnSignal = false;
    void probeSpaceFace(url, expectedDigest, pair?.hostDigest).then((probe) => {
      if (probe.ok) {
        log(`SpaceFace is already running -> ${url}`);
        process.exit(0);
      }
      process.exit(code == null ? 0 : code);
    }).catch(() => process.exit(code == null ? 0 : code));
  });

  let start;
  try {
    start = await waitForSpaceFace(url, child, outputForError, { expectedDigest, pair });
  } catch (error) {
    killOnSignal = false;
    try { child.kill(); } catch { /* our own child */ }
    throw error;
  }
  if (start === 'taken-over') {
    const store = await probePlayerStoreWithRetry(url);
    if (!store.ok) {
      errorLog('SpaceFace is already running, but that server cannot share desktop saves.');
      errorLog('Close the other SpaceFace launcher window and run this again.');
      return 1;
    }
    killOnSignal = false;
    log(`SpaceFace is already running -> ${url}`);
    if (!noOpen) openUrl(url);
    return 0;
  }
  serverReady = true;
  log(`Opening SpaceFace -> ${url}`);
  if (!noOpen) openUrl(url);
  log('Server is running. Close this window or press Ctrl+C to stop it.');
  return new Promise(() => {}); // keep serving until the window closes
}

// ── smoke: reach the title, save the frame, quit ─────────────────────────────────────────────
function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createNetServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

async function waitForTitle(page, log) {
  await page.waitForLoadState('domcontentloaded', { timeout: SMOKE_TITLE_TIMEOUT_MS }).catch(() => {});
  // The desktop shell may raise the cinematic splash over the title; a real key press is the
  // player's own dismissal (the same press check-game-playable and the packaged checks use).
  const splash = page.locator('#cinematic-splash');
  if (await splash.isVisible().catch(() => false)) {
    await page.keyboard.press('Space');
    await splash.waitFor({ state: 'hidden', timeout: 8_000 }).catch(() => {});
  }
  const title = page.locator(TITLE_SELECTOR).first();
  await title.waitFor({ state: 'visible', timeout: SMOKE_TITLE_TIMEOUT_MS });
  await page.waitForTimeout(1200);
  log('The title is on screen.');
  return title;
}

async function smokeDesktop({ build, webRoot, shot, log, pair }) {
  if (!pair?.hostDigest) refreshElectronPackage();
  provisionElectronRuntime({ root: pair?.hostRoot ?? ROOT });
  const { _electron: electron } = await loadPlaywright();
  const isolated = createIsolatedElectronLaunch({
    root: pair?.hostRoot ?? ROOT,
    taskId: `launch-smoke-${build}`,
    timeout: SMOKE_TITLE_TIMEOUT_MS,
    baseEnv: {
      ...process.env,
      ...hostEnvironment(pair),
      ...(build === 'player'
        ? isolatedEvidencePlayerWebRootEnv(webRoot)
        : { SPACEFACE_WEB_ROOT: '', SPACEFACE_EVIDENCE_PLAYER_WEB_ROOT: '' }),
      NODE_ENV: build === 'player' ? 'production' : 'development',
      ...(build === 'player' ? { SPACEFACE_PLAYER_STORE_DIR: '' } : {}),
    },
  });
  let app = null;
  try {
    app = await electron.launch(isolated.options);
    const page = await app.firstWindow({ timeout: SMOKE_TITLE_TIMEOUT_MS });
    installCspSafePlaywrightPolling(page);
    await waitForTitle(page, log);
    await page.screenshot({ path: shot, timeout: 30_000 });
    await app.close();
    app = null;
  } finally {
    if (app) await app.close().catch(() => {});
    isolated.cleanup({ runtimeClosed: true });
  }
}

async function smokeBrowser({ build, webRoot, shot, port, log, pair }) {
  const chosenPort = port ?? await freePort();
  const url = playerServerUrl(chosenPort);
  const storeDir = mkdtempSync(path.join(os.tmpdir(), 'spaceface-launch-smoke-'));
  const child = startBrowserServer({ build, webRoot, port: chosenPort, storeDir, pair });
  const outputForError = captureChildOutput(child);
  let browser = null;
  try {
    const start = await waitForSpaceFace(url, child, outputForError, {
      expectedDigest: build === 'player' ? readPlayerBundleDigest(webRoot) : null, pair,
    });
    if (start !== 'ready') throw new Error(`SpaceFace smoke server was not ready: ${start}`);
    const { chromium } = await loadPlaywright();
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: SMOKE_TITLE_TIMEOUT_MS });
    await waitForTitle(page, log);
    await page.screenshot({ path: shot, timeout: 30_000 });
  } finally {
    if (browser) await browser.close().catch(() => {});
    try { child.kill(); } catch { /* our own child */ }
    await sleep(250);
    rmSync(storeDir, { recursive: true, force: true });
  }
}

export async function runSmoke({ build, shell, webRoot, port, log = console.log, pair }) {
  mkdirSync(SHOT_DIR, { recursive: true });
  const shot = path.join(SHOT_DIR, `${build}-${shell}.png`);
  log(`Smoke: ${build} ${shell} -> ${path.relative(ROOT, shot)}`);
  if (shell === 'desktop') await smokeDesktop({ build, webRoot, shot, log, pair });
  else await smokeBrowser({ build, webRoot, shot, port, log, pair });
  log(`SMOKE PASS ${build} ${shell}: the title is up, ${path.relative(ROOT, shot)}`);
  return shot;
}

// ── entry ───────────────────────────────────────────────────────────────────────────────────
// The dev build serves the source tree as-is, so generated files must be refreshed first:
// cheap stale rows rebuild here; slower ones print their rebuild command instead of blocking.
function refreshGeneratedFiles() {
  const result = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'fresh.mjs'), '--write', '--cheap'], {
    cwd: ROOT, stdio: 'inherit', windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('Generated files are stale and could not be refreshed (see above).');
}

export async function launch(options, { log = console.log, errorLog = console.error } = {}) {
  const opts = validateLaunchArgs(options);
  if (!opts) { log(USAGE); return 0; }
  if (opts.build === 'dev') refreshGeneratedFiles();

  let webRoot = null;
  let expectedDigest = null;
  let pair;
  if (opts.build === 'player') {
    pair = await resolvePlayerLaunch({ root: ROOT, argv: opts.argv });
    const frozen = pair.webRoot;
    if (pair.legacy) log('Legacy web-only release. Using the checkout host. Saves from another version may be unavailable.');
    if (frozen) {
      webRoot = frozen;
      expectedDigest = readPlayerBundleDigest(webRoot);
      log(`Serving the build at ${describePlayerWebRoot(webRoot, ROOT)}`);
    } else {
      ({ webRoot, expectedDigest } = await ensurePlayerBundle({ log, dryBuild: opts.noBuild }));
    }
  }

  if (opts.smoke) {
    await runSmoke({ build: opts.build, shell: opts.shell, webRoot, port: opts.port, log, pair });
    return 0;
  }
  if (opts.shell === 'desktop') {
    return launchDesktop({ build: opts.build, webRoot, expectedDigest, log, errorLog, pair });
  }
  const port = opts.port ?? (opts.build === 'player' ? PLAYER_PORT : DEV_PORT);
  return launchBrowser({
    build: opts.build, webRoot, expectedDigest, port, noOpen: opts.noOpen, log, errorLog, pair,
  });
}

export async function main(argv = process.argv.slice(2)) {
  try {
    const code = await launch(parseLaunchArgs(argv));
    if (code) process.exitCode = code;
  } catch (error) {
    console.error(error && error.message ? error.message : error);
    process.exitCode = Number.isInteger(error?.exitCode) ? error.exitCode : 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
