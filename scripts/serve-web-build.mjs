#!/usr/bin/env node
// serve-web-build.mjs — a cold-path measurement server for `build/web`.
//
//   node scripts/serve-web-build.mjs [--root=build/web] [--port=0] [--mbps=50] [--latency-ms=40] [--quiet]
//
// It answers with exactly the production headers `vercel.json` applies (scripts/lib/vercelHeaders.mjs)
// and the brotli/gzip encoding Vercel's edge serves, but unlike scripts/serve-web-release.mjs it
// compresses every text asset ONCE at startup and then streams the cached bytes. That matters:
// brotli at the default quality takes ~41 s for the 6.6 MB game chunk, so an on-demand compressor
// measures the server, not the game.
//
// `--mbps` is a shared token bucket across every response, including the module workers and the
// boot film. A browser-side throttle (CDP emulateNetworkConditions) does not cover worker targets
// and is easy to leave unapplied; a server-side gate covers every byte a stranger actually waits on.
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { brotliCompressSync, constants as zlibConstants, gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

import { headersForPath, loadVercelConfig } from './lib/vercelHeaders.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { MIME } = require('./lib/gameServer.cjs');

function flagValue(name, fallback = null) {
  const arg = process.argv.find((item) => item === name || item.startsWith(name + '='));
  if (!arg) return fallback;
  if (arg.includes('=')) return arg.slice(arg.indexOf('=') + 1);
  const index = process.argv.indexOf(arg);
  return process.argv[index + 1] || fallback;
}

const webRoot = resolve(ROOT, flagValue('--root', 'build/web'));
const port = Number(flagValue('--port', '0'));
const Mbps = Math.max(0, Number(flagValue('--mbps', '0')));
const latencyMs = Math.max(0, Number(flagValue('--latency-ms', '0')));
const quiet = process.argv.includes('--quiet');
if (!existsSync(join(webRoot, 'index.html'))) {
  console.error(`[serve-web-build] no index.html under ${webRoot}`);
  process.exit(1);
}
const { rules } = loadVercelConfig(ROOT);

const COMPRESSIBLE = /^(?:text\/|application\/(?:javascript|json|xml)|image\/svg\+xml|model\/gltf\+json)/i;
const BROTLI_QUALITY = Math.max(1, Math.min(11, Number(flagValue('--brotli-quality', '5'))));
const MIME_TYPES = { ...MIME, '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8' };

// One shared line rate: bytes leave the server at the requested speed no matter how many requests
// are open. It is an elapsed-time budget rather than a per-chunk sleep because Windows timers have
// ~15 ms granularity — a 16 KB chunk scheduled every 2.6 ms would deliver ~6 Mbps, not 50.
const bytesPerSecond = Mbps * 1_000_000 / 8;
const BURST_BYTES = 64 * 1024;
async function writePaced(res, body) {
  if (!(bytesPerSecond > 0)) { res.end(body); return; }
  const started = Date.now();
  let offset = 0;
  while (offset < body.length) {
    if (res.destroyed) return;
    const elapsedMs = Date.now() - started;
    const allowed = Math.floor((elapsedMs * bytesPerSecond) / 1000) + BURST_BYTES;
    if (offset >= allowed) {
      const waitMs = Math.max(1, Math.min(50,
        Math.ceil(((offset - allowed + BURST_BYTES) / bytesPerSecond) * 1000)));
      await new Promise((done) => setTimeout(done, waitMs));
      continue;
    }
    const end = Math.min(body.length, offset + BURST_BYTES, allowed);
    if (!res.write(body.subarray(offset, end))) {
      await new Promise((done) => res.once('drain', done));
    }
    offset = end;
  }
  res.end();
}

function walk(dir, out) {
  for (const entry of readDirSafe(dir)) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}
function readDirSafe(dir) {
  try { return require('node:fs').readdirSync(dir, { withFileTypes: true }); }
  catch { return []; }
}

/** Compress every text asset once, before the first request, into memory. */
function precompress() {
  const started = Date.now();
  const files = walk(webRoot, []);
  let encoded = 0, original = 0;
  for (const file of files) {
    const type = MIME_TYPES[extname(file).toLowerCase()] || 'application/octet-stream';
    if (!COMPRESSIBLE.test(type)) continue;
    const size = statSync(file).size;
    if (size < 512) continue;
    const body = readFileSync(file);
    const br = brotliCompressSync(body, { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: BROTLI_QUALITY } });
    const gz = gzipSync(body, { level: 6 });
    COMPRESSED.set(file, { br, gz });
    original += size; encoded += br.length;
  }
  if (!quiet) {
    console.log(`[serve-web-build] precompressed ${COMPRESSED.size} text files `
      + `${(original / 1048576).toFixed(1)} MB -> ${(encoded / 1048576).toFixed(1)} MB brotli `
      + `in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  }
}
const COMPRESSED = new Map();

function resolveRequestPath(url) {
  let pathname;
  try { pathname = decodeURIComponent((url || '/').split('?')[0]); }
  catch { return null; }
  if (pathname === '/' || pathname === '') pathname = '/index.html';
  const absolute = normalize(join(webRoot, pathname));
  if (absolute !== webRoot && !absolute.startsWith(webRoot + sep)) return null;
  return { pathname, absolute };
}

function contentType(file) {
  return MIME_TYPES[extname(file).toLowerCase()] || 'application/octet-stream';
}

const server = createServer(async (req, res) => {
  const resolved = resolveRequestPath(req.url);
  if (!resolved) { res.writeHead(400, { 'Content-Type': 'text/plain' }); res.end('Bad request'); return; }
  let { pathname, absolute } = resolved;
  try {
    if (statSync(absolute).isDirectory()) {
      absolute = join(absolute, 'index.html');
      pathname = pathname.replace(/\/?$/, '/index.html');
    }
  } catch { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return; }
  if (!existsSync(absolute)) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return; }
  const info = statSync(absolute);
  if (!info.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return; }

  const headers = {
    'Content-Type': contentType(absolute),
    ...headersForPath(rules, pathname),
    'Vary': 'Accept-Encoding',
  };
  const accepts = String(req.headers['accept-encoding'] || '');
  const packed = COMPRESSED.get(absolute);
  let body = null;
  if (packed && /\bbr\b/.test(accepts)) { headers['Content-Encoding'] = 'br'; body = packed.br; }
  else if (packed && /\bgzip\b/.test(accepts)) { headers['Content-Encoding'] = 'gzip'; body = packed.gz; }

  if (latencyMs > 0) await new Promise((done) => setTimeout(done, latencyMs));
  if (body) {
    headers['Content-Length'] = String(body.length);
    res.writeHead(200, headers);
    await writePaced(res, body);
    return;
  }

  const raw = await readFile(absolute);
  headers['Content-Length'] = String(raw.length);
  res.writeHead(200, headers);
  await writePaced(res, raw);
});

precompress();
server.listen(port, '127.0.0.1', () => {
  const actual = server.address().port;
  console.log(`[serve-web-build] ${webRoot} -> http://127.0.0.1:${actual}/`);
  if (!quiet) {
    console.log(`[serve-web-build] production headers from vercel.json (${rules.length} rules); `
      + `${Mbps > 0 ? `${Mbps} Mbps / ${latencyMs} ms` : 'unthrottled'}`);
  }
});
