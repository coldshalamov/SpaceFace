// The simulation worker asks the browser to compile all of it while it loads (scripts/lib/eagerCompile.mjs).
// The request is a comment, so nothing would fail if a browser stopped reading it: the first ram and the first
// kill of a launch would quietly stutter again. This asks a real worker in a real Chromium.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { EAGER_COMPILE } from '../scripts/lib/eagerCompile.mjs';
import { loadPlaywright } from '../scripts/lib/load-playwright.mjs';

// Forty functions nobody has called yet, called once and then again.
const lines = Array.from({ length: 400 }, (_, i) => `x=(x*${i + 1}+${i})%9973;`).join('');
const body = Array.from({ length: 40 }, (_, i) => `function f${i}(x){${lines}return x}`).join('\n');
const all = Array.from({ length: 40 }, (_, i) => `f${i}(3)`).join('+');
const source = `${body}
const clock = () => { const at = performance.now(); ${all}; return performance.now() - at; };
const first = clock(); postMessage({ first, second: clock() });`;

test('a worker that asks for it has its code compiled before the first call', async (t) => {
  const server = createServer((req, res) => {
    const script = req.url.startsWith('/lazy') ? source : req.url.startsWith('/eager') ? EAGER_COMPILE + '\n' + source : null;
    res.setHeader('content-type', script ? 'text/javascript' : 'text/html');
    res.end(script ?? '<!doctype html><title>worker</title>');
  }).listen(0, '127.0.0.1');
  await new Promise(ready => server.once('listening', ready));
  const { chromium } = await loadPlaywright();
  const browser = await chromium.launch({ headless: true });
  t.after(async () => { await browser.close(); server.close(); });
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const first = { lazy: [], eager: [] };
  for (let i = 0; i < 5; i++) {
    for (const kind of ['lazy', 'eager']) {
      const read = await page.evaluate(url => new Promise((done, failed) => {
        const worker = new Worker(url, { type: 'module' });
        worker.onmessage = e => { worker.terminate(); done(e.data); };
        worker.onerror = e => failed(Error(e.message));
      }), `/${kind}.js?${i}`);
      first[kind].push(read.first - read.second);
    }
  }
  const middle = list => list.sort((a, b) => a - b)[2];
  const lazy = middle(first.lazy), eager = middle(first.eager);
  t.diagnostic(`first call over second, ms: ${lazy.toFixed(1)} lazy, ${eager.toFixed(1)} asked for (Chromium ${browser.version()})`);
  assert.ok(eager < lazy / 2, `${eager} ms against ${lazy} ms: the browser did not compile the worker as it loaded`);
});
