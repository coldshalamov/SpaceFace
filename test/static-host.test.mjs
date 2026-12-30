import assert from 'node:assert/strict';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { get } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { headersFromFile, staticHeaders } from '../scripts/lib/staticHeaders.mjs';
import { headersForPath, loadVercelConfig } from '../scripts/lib/vercelHeaders.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const { rules } = loadVercelConfig(ROOT);
const MUST_REVALIDATE = 'public, max-age=0, must-revalidate';

test('staticHeaders reproduces the vercel.json policy for twelve representative paths', () => {
  const text = staticHeaders();
  const paths = [
    '/index.html',
    '/main.js',
    '/game-0123456789ab.js',
    '/ui/kit/panel.js',
    '/workers/save.js',
    '/vendor/addons/libs/basis/basis_transcoder.worker.js',
    '/vendor/game.wasm',
    '/assets/audio/theme.mp3',
    '/styles/app.css',
    '/assets/ships/release/models/hull.glb',
    `/assets/ships/release/render-packages/_shared/images/${'a'.repeat(64)}.ktx2`,
    '/styles/fonts/instrument-sans-var.woff2',
  ];
  assert.equal(paths.length, 12);
  for (const path of paths) {
    const mine = headersFromFile(text, path);
    const vercel = headersForPath(rules, path);
    assert.equal(mine['Cross-Origin-Opener-Policy'], vercel['Cross-Origin-Opener-Policy'], path);
    assert.equal(mine['Cross-Origin-Embedder-Policy'], vercel['Cross-Origin-Embedder-Policy'], path);
    assert.equal(mine['Cache-Control'], vercel['Cache-Control'] ?? MUST_REVALIDATE, path);
    assert.equal(mine['X-Content-Type-Options'], 'nosniff', path);
    // No value is two values joined: against the ! removal, exactly one Cache-Control lands.
    assert.ok((mine['Cache-Control'].match(/max-age=/g) || []).length <= 1, path);
  }
});

test('headersFromFile joins equal names, honours ! removal, and * spans slashes', () => {
  const text = [
    '/*',
    '  X-One: a',
    '  X-Two: b',
    '',
    '/deep/*',
    '  X-One: c',
    '  ! X-Two',
    '',
    '/deep/*.bin',
    '  X-Three: d',
  ].join('\n');
  assert.deepEqual(headersFromFile(text, '/other'), { 'X-One': 'a', 'X-Two': 'b' });
  assert.deepEqual(headersFromFile(text, '/deep/x/y'), { 'X-One': 'a, c' });
  assert.deepEqual(headersFromFile(text, '/deep/x.bin'), { 'X-One': 'a, c', 'X-Three': 'd' });
  // A BOM must not swallow the first rule.
  assert.deepEqual(headersFromFile(`\uFEFF${text}`, '/other'), { 'X-One': 'a', 'X-Two': 'b' });
});

function fetchPath(port, path) {
  return new Promise((resolvePromise, reject) => {
    const started = performance.now();
    const req = get({ host: '127.0.0.1', port, path }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolvePromise({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks),
        ms: performance.now() - started,
      }));
    });
    req.once('error', reject);
  });
}

test('serve-web-release serves a plain folder under --prefix with _headers and paces --mbit', { timeout: 30000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sf-static-host-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>probe</title>');
  writeFileSync(join(dir, 'main.js'), 'console.log(1);\n');
  writeFileSync(join(dir, '_headers'), staticHeaders());
  writeFileSync(join(dir, 'big.bin'), randomBytes(1024 * 1024));
  const child = spawn(process.execPath, [
    join(ROOT, 'scripts', 'serve-web-release.mjs'),
    `--root=${dir}`, '--port=0', '--prefix=/play', '--mbit=25',
  ], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => child.kill());
  const port = await new Promise((resolvePromise, reject) => {
    let out = '';
    child.stdout.on('data', (chunk) => {
      out += chunk;
      const match = out.match(/127\.0\.0\.1:(\d+)/);
      if (match) resolvePromise(Number(match[1]));
    });
    child.stderr.on('data', (chunk) => { out += chunk; });
    child.once('error', reject);
    child.once('exit', (code) => reject(new Error(`server exited early (${code}): ${out}`)));
  });

  const home = await fetchPath(port, '/play/index.html');
  assert.equal(home.status, 200);
  assert.equal(home.headers['cross-origin-opener-policy'], 'same-origin');
  assert.equal(home.headers['cross-origin-embedder-policy'], 'require-corp');
  assert.equal(home.headers['cache-control'], MUST_REVALIDATE);
  assert.match(gunzipSync(home.body).toString('utf8'), /<title>probe<\/title>/);

  for (const oddPath of ['/play//main.js', '/play/./main.js', '/play/././main.js']) {
    const odd = await fetchPath(port, oddPath);
    assert.equal(odd.status, 200, oddPath);
    assert.equal(odd.headers['cache-control'], MUST_REVALIDATE, `header rules key on the canonical path for ${oddPath}`);
  }
  assert.equal((await fetchPath(port, '/index.html')).status, 404, 'outside the prefix is a 404');
  const redirect = await fetchPath(port, '/play');
  assert.equal(redirect.status, 302);
  assert.equal(redirect.headers.location, '/play/');

  const big = await fetchPath(port, '/play/big.bin');
  assert.equal(big.status, 200);
  assert.equal(big.body.length, 1024 * 1024);
  assert.ok(big.ms >= 280, `1 MB at 25 Mbit takes at least 0.28 s (took ${big.ms.toFixed(0)} ms)`);
  assert.ok(big.ms < 2000, `1 MB at 25 Mbit takes under 2 s (took ${big.ms.toFixed(0)} ms)`);
});
