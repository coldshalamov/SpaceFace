// Static HTTP server for the exported Web Compatibility candidate. It exists only
// to make the two required browser host modes explicit: ordinary isolated and
// ordinary non-isolated. It does not alter the exported game or use a service worker.

import { createServer } from 'node:http';
import { createReadStream, existsSync, realpathSync, statSync } from 'node:fs';
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const argv = Object.fromEntries(process.argv.slice(2).map((a) => {
  const m = a.match(/^--([^=]+)(?:=(.*))?$/);
  return m ? [m[1], m[2] ?? true] : [a, true];
}));
const PORT = Number(argv.port || 8790);
const MODE = String(argv.mode || 'isolated');
const DIR = resolve(ROOT, String(argv.dir || '.devshots/runtime-engine-comparison/project/web'));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.pck': 'application/octet-stream',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.css': 'text/css; charset=utf-8',
};

export function createComparisonStaticServer({ dir = DIR, mode = MODE } = {}) {
  const root = existsSync(dir) ? realpathSync(dir) : null;
  return createServer((req, res) => {
    let file;
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      let pathname = decodeURIComponent(url.pathname);
      if (pathname.endsWith('/')) pathname += 'index.html';
      if (root) {
        const target = realpathSync(resolve(root, `.${pathname}`));
        const rel = relative(root, target);
        if (rel && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel) && statSync(target).isFile()) file = target;
      }
    } catch { /* Invalid path, or native-only comparison with no Web export. */ }
    if (!file) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('not found');
      return;
    }
    const headers = {
      'content-type': MIME[extname(file).toLowerCase()] || 'application/octet-stream',
      'cache-control': 'no-store',
    };
    if (mode === 'isolated') {
      headers['cross-origin-opener-policy'] = 'same-origin';
      headers['cross-origin-embedder-policy'] = 'require-corp';
      headers['cross-origin-resource-policy'] = 'same-origin';
    } else {
      headers['cross-origin-resource-policy'] = 'cross-origin';
    }
    res.writeHead(200, headers);
    createReadStream(file).on('error', () => res.destroy()).pipe(res);
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!existsSync(DIR)) throw new Error(`web export directory not found: ${DIR}`);
  const server = createComparisonStaticServer({ dir: DIR, mode: MODE });
  server.listen(PORT, '127.0.0.1', () => {
    console.log(JSON.stringify({ url: `http://127.0.0.1:${PORT}/`, dir: DIR, mode: MODE }));
  });
}
