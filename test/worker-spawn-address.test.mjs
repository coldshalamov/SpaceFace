// The mobile menu loop, 2026-12: iPhone Safari refuses a worker script that was
// answered "304 Not Modified" without the cross-origin headers, and Vercel's 304
// carries none. A returning player's simulation never started, and the game
// reloaded back to the menu. Two rules keep it fixed, and both are checked here:
// every worker spawn uses a fresh address, and worker scripts are never cached.
// (scripts/check-deployed-workers.mjs checks the real host before promotion.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { freshWorkerUrl, RUNTIME_WORKERS } from '../src/core/runtimeWorkerUrls.js';
import { headersForPath, loadVercelConfig } from '../scripts/lib/vercelHeaders.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

function sources(dir) {
  return readdirSync(new URL(`../${dir}/`, import.meta.url), { withFileTypes: true }).flatMap(entry => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return sources(path);
    return /\.(?:m?js|cjs)$/.test(entry.name) ? [path] : [];
  });
}

test('every browser worker spawn asks for a fresh address', () => {
  const spawn = /\bnew\s+(?:globalThis\.)?(?:Shared)?Worker(?:Impl|Ctor|Class)?\s*\(\s*/g;
  const found = [];
  const stale = [];
  for (const path of sources('src')) {
    if (path.startsWith('src/testing/')) continue; // Node test hosts, no HTTP cache
    const text = readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
    for (const match of text.matchAll(spawn)) {
      found.push(path);
      if (!text.startsWith('freshWorkerUrl(', match.index + match[0].length)) stale.push(path);
    }
  }
  assert.ok(found.length >= 5, `expected the five known spawns, found ${found.length}`);
  assert.deepEqual(stale, [], 'wrap the address in freshWorkerUrl() (src/core/runtimeWorkerUrls.js)');
});

test('a web address is never repeated; local and in-memory addresses are untouched', () => {
  const page = 'https://game.test/demo/';
  const first = new URL(freshWorkerUrl('workers/a.js', page));
  const second = new URL(freshWorkerUrl('workers/a.js', page));
  assert.equal(first.pathname, '/demo/workers/a.js');
  assert.notEqual(first.href, second.href);
  assert.equal(new URL(freshWorkerUrl(`${page}workers/a.js?v=1`)).searchParams.get('v'), '1');
  for (const url of ['file:///app/workers/a.js', 'blob:https://game.test/1234', 'http://127.0.0.1:41788/workers/a.js']) {
    assert.equal(freshWorkerUrl(url, page), url);
  }
  assert.equal(freshWorkerUrl('workers/a.js', undefined), 'workers/a.js');
});

test('the host never caches a worker script, on either route to it', () => {
  const { rules } = loadVercelConfig(root);
  const scripts = [
    ...RUNTIME_WORKERS.map(spec => spec.output),
    'vendor/addons/libs/basis/basis_transcoder.worker.js',
  ];
  for (const script of scripts) {
    for (const path of [`/${script}`, `/_releases/spaceface-play-demo-abc123-robin-gattis-projects.vercel.app/${script}`]) {
      const headers = headersForPath(rules, path);
      assert.equal(headers['Cache-Control'], 'no-store', path);
      assert.equal(headers['Cross-Origin-Embedder-Policy'], 'require-corp', path);
    }
  }
});
