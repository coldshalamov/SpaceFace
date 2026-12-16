#!/usr/bin/env node
// check-deployed-workers.mjs — can a RETURNING player's browser still start the game's workers?
//
//   node scripts/check-deployed-workers.mjs https://<deployment>.vercel.app
//
// Only the real host can answer this. In 2026-12 Vercel's "304 Not Modified" for a worker
// script carried no cross-origin headers, iPhone Safari refused the worker on the second
// visit, and the game looped back to the menu. A local server does not reproduce that, so
// deploy-web runs this against the preview before promoting it. No game boot: the browser
// sits on a small JSON document of the same origin and starts each worker on three visits.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { freshWorkerUrl, RUNTIME_WORKERS } from '../src/core/runtimeWorkerUrls.js';

export const DEPLOYED_WORKERS = Object.freeze([
  ...RUNTIME_WORKERS.map((spec) => ({ path: spec.output, type: 'module' })),
  { path: 'vendor/addons/libs/basis/basis_transcoder.worker.js', type: 'classic' },
]);

const PROBE_DOCUMENT = 'spaceface-release-build.json';
const VISITS = 3;
const SETTLE_MS = 8_000;

/** Header rules every worker script must satisfy on the live host. */
export function workerHeaderFailures(path, status, headers) {
  const failures = [];
  if (status !== 200) return [`${path}: HTTP ${status}`];
  if (!/javascript/i.test(headers.get('content-type') || '')) failures.push(`${path}: not served as JavaScript`);
  if (!/\bno-store\b/i.test(headers.get('cache-control') || '')) failures.push(`${path}: may be cached (${headers.get('cache-control')})`);
  if (headers.get('cross-origin-embedder-policy') !== 'require-corp') failures.push(`${path}: missing Cross-Origin-Embedder-Policy`);
  return failures;
}

async function headerCheck(origin) {
  const failures = [];
  for (const { path } of DEPLOYED_WORKERS) {
    const response = await fetch(freshWorkerUrl(new URL(path, origin).href), { signal: AbortSignal.timeout(60_000) });
    await response.arrayBuffer();
    failures.push(...workerHeaderFailures(path, response.status, response.headers));
  }
  return failures;
}

async function browserCheck(origin, name, browserType, contextOptions) {
  const failures = [];
  const browser = await browserType.launch();
  try {
    // One context for every visit: that is the returning player's HTTP cache.
    const context = await browser.newContext(contextOptions);
    const page = await context.newPage();
    for (let visit = 1; visit <= VISITS; visit += 1) {
      await page.goto(new URL(PROBE_DOCUMENT, origin).href, { timeout: 60_000 });
      // Both the plain address (header rule) and the address the game uses (fresh stamp).
      const spawns = DEPLOYED_WORKERS.flatMap((worker) => {
        const plain = new URL(worker.path, origin).href;
        return [{ ...worker, url: plain }, { ...worker, url: freshWorkerUrl(plain) }];
      });
      const results = await page.evaluate(async ({ spawns: list, settleMs }) => {
        // Without isolation the browser stops enforcing COEP on workers, so blocked ones would
        // start here (and the game itself refuses to boot).
        if (!globalThis.crossOriginIsolated) return ['the probe page is not cross-origin isolated'];
        return Promise.all(list.map((spawn) => new Promise((done) => {
          const finish = (failure) => done(failure ? `${spawn.url}: ${failure}` : null);
          let worker;
          try { worker = new Worker(spawn.url, { type: spawn.type }); }
          catch (error) { finish(String(error)); return; }
          worker.onerror = (event) => { event.preventDefault(); worker.terminate(); finish(event.message || 'blocked'); };
          setTimeout(() => { worker.terminate(); finish(null); }, settleMs);
        })));
      }, { spawns, settleMs: SETTLE_MS });
      const failed = results.filter(Boolean);
      console.log(`[workers] ${name} visit ${visit}: ${spawns.length - failed.length}/${spawns.length} started`);
      failures.push(...failed.map((failure) => `${name} visit ${visit} ${failure}`));
    }
  } finally {
    await browser.close();
  }
  return failures;
}

export async function checkDeployedWorkers(target) {
  const origin = new URL('/', target).href;
  const failures = await headerCheck(origin);
  const { chromium, devices, webkit } = await import('playwright');
  failures.push(...await browserCheck(origin, 'iPhone Safari', webkit, devices['iPhone 14 landscape']));
  failures.push(...await browserCheck(origin, 'Android Chrome', chromium, devices['Pixel 7 landscape']));
  return failures;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = process.argv[2];
  if (!target || !URL.canParse(target)) {
    console.error('usage: node scripts/check-deployed-workers.mjs https://<deployment>');
    process.exit(2);
  }
  const failures = await checkDeployedWorkers(target);
  for (const failure of failures) console.error(`[workers] ${failure}`);
  console.log(failures.length ? `[workers] FAILED (${failures.length})` : '[workers] every worker starts for first and returning visitors');
  process.exitCode = failures.length ? 1 : 0;
}
