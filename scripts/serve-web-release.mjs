#!/usr/bin/env node
// serve-web-release.mjs — serve build/web (or a frozen show snapshot) with the exact headers
// `vercel.json` applies in production, plus the brotli/gzip response encoding Vercel's edge adds.
//
//   node scripts/serve-web-release.mjs
//   node scripts/serve-web-release.mjs --root=build/show-9f7a9cb --port=41789 --quiet
//
// This is the local proof server for the web show build: `crossOriginIsolated` must be true here
// before a deploy is trusted, and cache headers must be the production ones (immutable for the
// content-hashed chunks, no-cache for index.html/main.js). It is not a launcher; use
// launch.mjs --build=player --shell=browser for the player window.
import { createServer } from 'node:http';
import { createReadStream, existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, extname, isAbsolute, join, normalize, resolve, sep } from 'node:path';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

import { headersForPath, loadVercelConfig } from './lib/vercelHeaders.mjs';
import { headersFromFile } from './lib/staticHeaders.mjs';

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
const quiet = process.argv.includes('--quiet');
// --prefix=/play serves the folder under /play/ (everything outside is a 404) so a foldered
// deploy can be proven locally; header rules still key on the path inside the folder.
const prefix = `/${String(flagValue('--prefix', '')).replace(/^\/+|\/+$/g, '')}`.replace(/^\/$/, '');
// --mbit=25 paces every answer to that many megabits per second of bytes actually sent.
const mbit = Number(flagValue('--mbit', '0')) || 0;
// A plain host's _headers file in the served folder wins over vercel.json when present.
let plainHeadersText = null;
try { plainHeadersText = readFileSync(join(webRoot, '_headers'), 'utf8'); } catch { /* vercel.json rules */ }

if (!existsSync(join(webRoot, 'index.html'))) {
  console.error(`[serve-web] no index.html under ${webRoot}`);
  process.exit(1);
}
const { rules } = loadVercelConfig(ROOT);

const COMPRESSIBLE = /^(?:text\/|application\/(?:javascript|json|xml)|image\/svg\+xml|model\/gltf\+json)/i;
const MIME_TYPES = {
  ...MIME,
  '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

function resolveRequestPath(url) {
  let pathname;
  try { pathname = decodeURIComponent((url || '/').split('?')[0]); }
  catch { return null; }
  if (prefix) {
    if (pathname === prefix) return { redirect: `${prefix}/` };
    if (!pathname.startsWith(`${prefix}/`)) return { missing: true };
    pathname = pathname.slice(prefix.length);
  }
  // Collapse duplicate slashes and dot segments so header rules key on the canonical path
  // (`..` segments stay for the escape check below to refuse).
  pathname = `/${pathname.split('/').filter((seg) => seg !== '' && seg !== '.').join('/')}`;
  if (pathname === '/' || pathname === '') pathname = '/index.html';
  const absolute = normalize(join(webRoot, pathname));
  if (absolute !== webRoot && !absolute.startsWith(webRoot + sep)) return null;
  return { pathname, absolute };
}

function contentType(file) {
  return MIME_TYPES[extname(file).toLowerCase()] || 'application/octet-stream';
}

function cacheHeaders(pathname) {
  return plainHeadersText !== null
    ? headersFromFile(plainHeadersText, pathname)
    : headersForPath(rules, pathname);
}

// With --mbit the packable files are packed once, gzip level 6, before the address prints,
// so packing never spoils the pacing clock; the packed bytes are kept and sent from memory.
const PACKABLE = /\.(?:html|css|js|json|svg|wasm)$/i;
const packed = new Map();
if (mbit > 0) {
  const walkPackable = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walkPackable(full);
      else if (entry.isFile() && PACKABLE.test(entry.name)) {
        packed.set(full, gzipSync(readFileSync(full), { level: 6 }));
      }
    }
  };
  walkPackable(webRoot);
}

const bytesPerSecond = (mbit * 1_000_000) / 8;
let paceFreeAt = 0;
async function pace(bytes) {
  if (!(mbit > 0) || bytes <= 0) return;
  const now = performance.now();
  const start = Math.max(now, paceFreeAt);
  paceFreeAt = start + (bytes / bytesPerSecond) * 1000;
  const wait = start - now;
  if (wait > 0) await new Promise((resolvePromise) => setTimeout(resolvePromise, wait));
}

const server = createServer(async (req, res) => {
  const resolved = resolveRequestPath(req.url);
  if (!resolved) { res.writeHead(400, { 'Content-Type': 'text/plain' }); res.end('Bad request'); return; }
  if (resolved.redirect) { res.writeHead(302, { Location: resolved.redirect }); res.end(); return; }
  if (resolved.missing) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return; }
  let { pathname, absolute } = resolved;
  try { if (statSync(absolute).isDirectory()) { absolute = join(absolute, 'index.html'); pathname = pathname.replace(/\/?$/, '/index.html'); } }
  catch { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return; }
  if (!existsSync(absolute)) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return; }
  const info = statSync(absolute);
  if (!info.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return; }

  const headers = {
    'Content-Type': contentType(absolute),
    ...cacheHeaders(pathname),
    'Vary': 'Accept-Encoding',
  };
  const accepts = String(req.headers['accept-encoding'] || '');
  const compressible = COMPRESSIBLE.test(headers['Content-Type']);
  let body = null;
  if (mbit > 0 && packed.has(absolute)) {
    body = packed.get(absolute);
    headers['Content-Encoding'] = 'gzip';
  } else if (compressible && info.size > 512 && /br|gzip/.test(accepts)) {
    const raw = await readFile(absolute);
    if (/\bbr\b/.test(accepts)) {
      body = brotliCompressSync(raw);
      headers['Content-Encoding'] = 'br';
    } else {
      body = gzipSync(raw);
      headers['Content-Encoding'] = 'gzip';
    }
  } else if (mbit > 0) {
    body = await readFile(absolute);
  }
  if (body) {
    headers['Content-Length'] = String(body.length);
    res.writeHead(200, headers);
    if (mbit > 0) {
      // Paced in slices so one large answer takes its share of the budget, not a free burst.
      const CHUNK = 64 * 1024;
      for (let offset = 0; offset < body.length; offset += CHUNK) {
        const slice = body.subarray(offset, Math.min(offset + CHUNK, body.length));
        res.write(slice);
        await pace(slice.length);
      }
      res.end();
    } else {
      res.end(body);
    }
    return;
  }
  headers['Content-Length'] = String(info.size);
  res.writeHead(200, headers);
  createReadStream(absolute).pipe(res);
});

server.listen(port, '127.0.0.1', () => {
  const actual = server.address().port;
  console.log(`[serve-web] ${isAbsolute(webRoot) ? webRoot : webRoot} -> http://127.0.0.1:${actual}${prefix}/`);
  if (!quiet) console.log(plainHeadersText !== null
    ? '[serve-web] production headers from _headers; brotli/gzip on text'
    : `[serve-web] production headers from vercel.json (${rules.length} rules); brotli/gzip on text`);
});
