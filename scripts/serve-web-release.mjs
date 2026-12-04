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
import { createReadStream, existsSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, extname, isAbsolute, join, normalize, resolve, sep } from 'node:path';
import { brotliCompressSync, gzipSync } from 'node:zlib';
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
const quiet = process.argv.includes('--quiet');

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
  if (pathname === '/' || pathname === '') pathname = '/index.html';
  const absolute = normalize(join(webRoot, pathname));
  if (absolute !== webRoot && !absolute.startsWith(webRoot + sep)) return null;
  return { pathname, absolute };
}

function contentType(file) {
  return MIME_TYPES[extname(file).toLowerCase()] || 'application/octet-stream';
}

function cacheHeaders(pathname) {
  return headersForPath(rules, pathname);
}

const server = createServer(async (req, res) => {
  const resolved = resolveRequestPath(req.url);
  if (!resolved) { res.writeHead(400, { 'Content-Type': 'text/plain' }); res.end('Bad request'); return; }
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
  if (compressible && info.size > 512 && /br|gzip/.test(accepts)) {
    const body = await readFile(absolute);
    if (/\bbr\b/.test(accepts)) {
      const encoded = brotliCompressSync(body);
      headers['Content-Encoding'] = 'br';
      headers['Content-Length'] = String(encoded.length);
      res.writeHead(200, headers);
      res.end(encoded);
    } else {
      const encoded = gzipSync(body);
      headers['Content-Encoding'] = 'gzip';
      headers['Content-Length'] = String(encoded.length);
      res.writeHead(200, headers);
      res.end(encoded);
    }
    return;
  }
  headers['Content-Length'] = String(info.size);
  res.writeHead(200, headers);
  createReadStream(absolute).pipe(res);
});

server.listen(port, '127.0.0.1', () => {
  const actual = server.address().port;
  console.log(`[serve-web] ${isAbsolute(webRoot) ? webRoot : webRoot} -> http://127.0.0.1:${actual}/`);
  if (!quiet) console.log(`[serve-web] production headers from vercel.json (${rules.length} rules); brotli/gzip on text`);
});
