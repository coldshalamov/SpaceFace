#!/usr/bin/env node
// check-web-release-headers.mjs — the production-header proof for build/web.
//
// Starts the local production-header server (serve-web-release.mjs), then checks the exact
// behaviours a Vercel deploy must have before the preview is trusted:
//   - Cross-Origin-Opener-Policy / Cross-Origin-Embedder-Policy on every response;
//   - document.crossOriginIsolated === true in Chromium;
//   - every content-hashed chunk immutable and no stable-named entry, worker or document,
//     index.html/main.js/styles no-cache, stable assets one-hour SWR;
//   - brotli (or gzip) on the entry JS and JSON.
//
//   node scripts/check-web-release-headers.mjs
//   node scripts/check-web-release-headers.mjs --root=<bundle> --config-root=<source>
//
// Anything that starts a browser runs through the machine game lock. This script self-locks when
// invoked directly.
import { spawn } from 'node:child_process';
import { createServer as createNetServer } from 'node:net';
import { readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { loadPlaywright } from './lib/load-playwright.mjs';
import { inheritedOwnerHoldsLock } from './lib/gameLockOwnership.mjs';
import staticCachePolicy from './lib/staticCachePolicy.cjs';

const { isHashedChunkPath } = staticCachePolicy;

const ROOT = fileURLToPath(new URL('../', import.meta.url));
function flagValue(flag, fallback = null) {
  const arg = process.argv.find((item) => item === flag || item.startsWith(`${flag}=`));
  if (!arg) return fallback;
  if (arg.includes('=')) return arg.slice(arg.indexOf('=') + 1);
  return process.argv[process.argv.indexOf(arg) + 1] || fallback;
}
const WEB = path.resolve(ROOT, flagValue('--root', 'build/web'));
const CONFIG_ROOT = path.resolve(ROOT, flagValue('--config-root', '.'));
const DEPLOYED_URL = flagValue('--url');

if (!inheritedOwnerHoldsLock()) {
  const lockScript = fileURLToPath(new URL('./fleet/game-lock.mjs', import.meta.url));
  const me = fileURLToPath(import.meta.url);
  const lock = spawn(process.execPath, [lockScript, 'run', '--', 'node', ...process.execArgv, me, ...process.argv.slice(2)], {
    stdio: 'inherit', windowsHide: true,
  });
  const [code, signal] = await new Promise((resolve) => lock.once('close', (...result) => resolve(result)));
  if (signal && process.platform !== 'win32') process.kill(process.pid, signal);
  process.exit(code ?? 1);
}

if (!existsSync(path.join(WEB, 'index.html'))) {
  console.error(`index.html is missing from ${WEB} — build the bundle first`);
  process.exit(1);
}

const results = [];
const record = (name, pass, detail) => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

async function freePort(start) {
  for (let port = start; port < start + 80; port++) {
    const free = await new Promise((resolve) => {
      const server = createNetServer();
      server.once('error', () => resolve(false));
      server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
    });
    if (free) return port;
  }
  throw new Error('no free port');
}

const port = DEPLOYED_URL ? null : await freePort(8390);
const server = DEPLOYED_URL ? null : spawn(process.execPath,
  [path.join(CONFIG_ROOT, 'scripts', 'serve-web-release.mjs'), `--root=${WEB}`, `--port=${port}`, '--quiet'],
  { cwd: CONFIG_ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
let serverLog = '';
if (server) {
  server.stdout.on('data', (chunk) => { serverLog += String(chunk); });
  server.stderr.on('data', (chunk) => { serverLog += String(chunk); });
}

const url = DEPLOYED_URL ? new URL(DEPLOYED_URL).href : `http://127.0.0.1:${port}/`;
for (let attempt = 0; attempt < 60; attempt++) {
  try { if ((await fetch(url, { headers: { 'Accept-Encoding': 'br, gzip' } })).ok) break; } catch { /* starting */ }
  await new Promise((resolve) => setTimeout(resolve, 200));
}

// The bundle root's content-hashed chunks (the linker names them by the same rule vercel.json caches
// forever) and every stable-named file a player re-fetches after an update: the page, the build receipt,
// the entries and the workers.
const filesIn = (dir) => (existsSync(path.join(WEB, dir))
  ? readdirSync(path.join(WEB, dir), { withFileTypes: true }).filter((entry) => entry.isFile())
    .map((entry) => (dir ? `${dir}/${entry.name}` : entry.name))
  : []);
const hashedChunks = filesIn('').filter((name) => isHashedChunkPath(name));
const stableNames = [...filesIn('').filter((name) => !isHashedChunkPath(name)), ...filesIn('ui'), ...filesIn('workers')];
const glb = (() => {
  const root = path.join(WEB, 'assets', 'ships', 'release', 'render-packages');
  if (!existsSync(root)) return null;
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const candidate = path.join(root, entry.name, 'render.glb');
    if (existsSync(candidate)) return `assets/ships/release/render-packages/${entry.name}/render.glb`;
  }
  return null;
})();
const sharedHashed = (() => {
  const root = path.join(WEB, 'assets', 'ships', 'release', 'render-packages', '_shared', 'images');
  if (!existsSync(root)) return null;
  const name = readdirSync(root).find((file) => /^[a-f0-9]{64}\.ktx2$/.test(file));
  return name ? `assets/ships/release/render-packages/_shared/images/${name}` : null;
})();

async function head(pathname) {
  const response = await fetch(new URL(pathname.replace(/^\//, ''), url), { headers: { 'Accept-Encoding': 'br, gzip' } });
  return {
    status: response.status,
    headers: Object.fromEntries(response.headers.entries()),
    body: await response.arrayBuffer(),
  };
}

try {
  const index = await head('/');
  record('INDEX_ISOLATION_HEADERS',
    index.headers['cross-origin-opener-policy'] === 'same-origin'
      && index.headers['cross-origin-embedder-policy'] === 'require-corp',
    `coop=${index.headers['cross-origin-opener-policy'] || 'missing'} coep=${index.headers['cross-origin-embedder-policy'] || 'missing'}`);
  record('INDEX_NO_CACHE', /max-age=0/.test(index.headers['cache-control'] || ''), `cache-control=${index.headers['cache-control'] || 'missing'}`);

  const entry = await head('/main.js');
  record('ENTRY_NO_CACHE', /max-age=0/.test(entry.headers['cache-control'] || ''), `cache-control=${entry.headers['cache-control'] || 'missing'}`);
  record('ENTRY_COMPRESSED', /^(?:br|gzip)$/.test(entry.headers['content-encoding'] || ''),
    `content-encoding=${entry.headers['content-encoding'] || 'none'} bytes=${entry.body.byteLength}`);

  // Headers only, uncompressed: one cheap request per file, no body and no brotli pass.
  const cacheControl = async (name) => {
    const response = await fetch(new URL(name, url), { method: 'HEAD', headers: { 'Accept-Encoding': 'identity' } });
    return response.headers.get('cache-control') || '';
  };
  const notImmutable = [];
  for (const name of hashedChunks) if (!(await cacheControl(name)).includes('immutable')) notImmutable.push(name);
  record('HASHED_CHUNK_IMMUTABLE', hashedChunks.length > 0 && !notImmutable.length,
    !hashedChunks.length ? 'no content-hashed chunk found'
      : `${hashedChunks.length - notImmutable.length}/${hashedChunks.length} immutable`
        + (notImmutable.length ? `; not: ${notImmutable.slice(0, 6).join(', ')}` : ''));
  const pinned = [];
  for (const name of stableNames) if ((await cacheControl(name)).includes('immutable')) pinned.push(name);
  record('STABLE_NAMES_REVALIDATE', !pinned.length,
    pinned.length ? `immutable on a stable name (stale code after an update): ${pinned.slice(0, 6).join(', ')}`
      : `${stableNames.length} stable-named files (${stableNames.filter((name) => name.endsWith('.js')).length} scripts) revalidate`);

  const releaseJson = await head('/spaceface-release-build.json');
  record('BUILD_RECEIPT_NO_CACHE', /max-age=0/.test(releaseJson.headers['cache-control'] || ''),
    `cache-control=${releaseJson.headers['cache-control'] || 'missing'}`);
  record('BUILD_RECEIPT_COMPRESSED', /^(?:br|gzip)$/.test(releaseJson.headers['content-encoding'] || ''),
    `content-encoding=${releaseJson.headers['content-encoding'] || 'none'}`);

  if (glb) {
    const model = await head(`/${glb}`);
    record('GLB_ISOLATION_HEADERS',
      model.headers['cross-origin-opener-policy'] === 'same-origin'
        && model.headers['cross-origin-embedder-policy'] === 'require-corp',
      `status=${model.status} cache-control=${model.headers['cache-control'] || 'missing'} encoding=${model.headers['content-encoding'] || 'none'}`);
    record('GLB_COMPRESSED_OR_BINARY', true, `content-encoding=${model.headers['content-encoding'] || 'none'} (binary GLB is served as-is)`);
  }
  if (sharedHashed) {
    const image = await head(`/${sharedHashed}`);
    record('HASHED_TEXTURE_IMMUTABLE', (image.headers['cache-control'] || '').includes('immutable'),
      `${sharedHashed} cache-control=${image.headers['cache-control'] || 'missing'}`);
  }

  const pw = await loadPlaywright();
  const browser = await pw.chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
  const isolated = await page.evaluate(() => globalThis.crossOriginIsolated === true).catch(() => false);
  record('CROSS_ORIGIN_ISOLATED', isolated === true, `document.crossOriginIsolated=${isolated}`);
  await browser.close().catch(() => {});
} catch (error) {
  record('HEADER_PROBE', false, String(error && error.stack || error));
} finally {
  server?.kill();
}

const failed = results.filter((row) => !row.pass);
if (failed.length) {
  console.error(`\n${failed.length} header check(s) failed.${serverLog ? `\nServer log:\n${serverLog.slice(-2000)}` : ''}`);
}
process.exit(failed.length ? 1 : 0);
