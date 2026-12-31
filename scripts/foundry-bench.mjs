#!/usr/bin/env node
// Pictures of the staged Foundry level in under a minute, without the game (tools/foundry-bench.js draws them).
//   SF_LOCK_ROOM_WAIT_S=1200 node scripts/fleet/game-lock.mjs run -- node scripts/foundry-bench.mjs
//   ... node scripts/foundry-bench.mjs --view=fuel-live          one view, or several with commas
//   --page=hold-bench                    the seven wreck holds instead of the Foundry (tools/hold-bench.js)
//   --out=<folder>   where they go (.devshots/swarm-1230/bench)     --list   the names     --png   PNG, not JPEG
//   --minutes=<n>    when to give up (3)
// On GitHub it draws on the processor, with no lock to hold: node scripts/ci/look.mjs hall shows what the last run there drew.
// It draws the files as they are in this checkout, other builders' unfinished edits included.
// The states come from tools/foundry-bench-states.json: walls, train, crane and bodies as the real rules had them.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startBenchServer } from './lib/benchServer.mjs';
import { requireGameLock } from './lib/gameLockOwnership.mjs';
import { loadPlaywright } from './lib/load-playwright.mjs';
import { quietLaunchOptions } from './lib/quietLaunch.mjs';
import { launchChromium } from './player-truth/browser.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const bench = arg('page') ?? 'foundry-bench';
if (!/^[a-z]+-bench$/.test(bench)) throw new Error('--page is the name of a bench in tools/');
if (process.argv.includes('--list')) {
  const page = readFileSync(join(ROOT, `tools/${bench}.js`), 'utf8');
  console.log([...page.matchAll(/^ {2}'?([\w-]+)'?: \{ (?:at|sector):/gm)].map((m) => m[1]).join('\n'));
  process.exit(0);
}
/** A GitHub runner is one machine for one job, without a screen or a graphics chip. The laptop's lock guards the laptop. */
const cloud = process.env.GITHUB_ACTIONS === 'true' && process.platform === 'linux';
if (!cloud) requireGameLock('foundry-bench');
const minutes = Number(arg('minutes') ?? 3), png = process.argv.includes('--png');
if (!(minutes > 0 && minutes <= 20)) throw new Error('--minutes is a number up to 20');
const out = resolve(ROOT, arg('out') ?? '.devshots/swarm-1230/bench'), wanted = arg('view');
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const spent = () => Math.round(performance.now() / 100) / 10;
const report = { states: null, seconds: {}, programs: 0, pictures: [], problems: [], warnings: [], failedBodies: [], standIns: [] };
let server = null, browser = null, chrome = null, closing = null;
/** One view on its own must not replace the report of a whole set. On GitHub each run has its own folder, and its paths stay there. */
function save() {
  if (wanted && !cloud) return;
  report.seconds.all = spent();
  let text = JSON.stringify(report, null, 1);
  if (cloud) for (const place of [server?.baseUrl, `file://${ROOT}/`, `${ROOT}/`]) if (place) text = text.replaceAll(place, '');
  writeFileSync(join(out, 'report.json'), text);
}
/** Everything this started ends here. A browser that will not close is stopped by its own process id. */
const close = () => closing ??= (async () => {
  await Promise.race([browser?.close().catch(() => {}), sleep(8000)]);
  if (chrome?.pid && chrome.exitCode() === null && chrome.signal() === null) { try { process.kill(chrome.pid); } catch { /* gone */ } }
  await Promise.race([server?.close().catch(() => {}), sleep(4000)]);
})();
const limit = setTimeout(async () => {
  report.problems.push(`not done in ${minutes} minutes, stopped`);
  console.error(`foundry-bench: ${report.problems.at(-1)}`);
  try { save(); } catch { /* the pictures already written still count */ }
  await close(); process.exit(1);
}, minutes * 60_000);
for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(signal, async () => { await close(); process.exit(1); });

try {
  mkdirSync(out, { recursive: true });
  server = await startBenchServer();
  const { chromium } = await loadPlaywright();
  ({ browser, chrome } = await launchChromium(chromium, cloud
    ? { headless: true, args: ['--disable-gpu', '--use-gl=angle', '--use-angle=swiftshader-webgl', '--enable-unsafe-swiftshader', '--window-size=1280,720'] }
    : quietLaunchOptions({ headless: false, args: ['--window-size=1280,720'] })));
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })).newPage();
  let brokeAt = null;
  page.on('pageerror', (e) => { brokeAt ??= Date.now(); report.problems.push(`page: ${String(e.stack ?? e).slice(0, 500)}`); });
  // Chromium's own line about a missing file does not name it. The two below do.
  page.on('console', (m) => { if (m.text().startsWith('Failed to load resource')) return; const list = m.type() === 'error' ? report.problems : m.type() === 'warning' ? report.warnings : null; if (list && list.length < 60) list.push(m.text().slice(0, 400)); });
  page.on('requestfailed', (r) => report.problems.push(`not served: ${r.url().replace(server.baseUrl, '')} ${r.failure()?.errorText ?? ''}`));
  page.on('response', (r) => { if (r.status() >= 400) report.problems.push(`not served: ${r.url().replace(server.baseUrl, '')} ${r.status()}`); });
  await page.goto(`${server.baseUrl}tools/${bench}.html?script${wanted ? `&view=${encodeURIComponent(wanted)}` : ''}${png ? '&png' : ''}`, cloud ? { waitUntil: 'commit' } : {});
  const until = Date.now() + (cloud ? minutes * 40_000 : 120_000);
  for (;;) {
    const now = await page.evaluate(() => { const b = globalThis.__foundryBench; return b && { ready: b.ready, error: b.error, models: b.models }; });
    if (now?.error) throw new Error(now.error);
    if (now?.ready) break;
    // A broken page never gets ready. On GitHub loading takes minutes and one stray error need not stop it, so there only a page
    // whose own script never ran is given up early.
    if ((brokeAt && (!cloud || (!now && Date.now() - brokeAt >= 60_000))) || Date.now() > until) throw new Error(`the page did not get ready (${now?.models ? `${now.models.done} of ${now.models.all} models` : 'no models asked for yet'})`);
    await sleep(150);
  }
  report.seconds.ready = spent();
  const facts = async () => Object.assign(report, await page.evaluate(() => { const { programs, failedBodies, standIns, machine, post, states } = globalThis.__foundryBench; return { programs, failedBodies, standIns, machine, post, states }; }));
  await facts();
  for (const name of await page.evaluate(() => globalThis.__foundryBench.order)) {
    const from = spent();
    try {
      for (const { url, ...picture } of await page.evaluate((name) => globalThis.__foundryBench.shoot(name), name)) {
        writeFileSync(join(out, picture.file), Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
        report.pictures.push(picture);
      }
    } catch (error) { report.problems.push(`${name}: ${String(error.message).slice(0, 400)}`); }
    report.seconds[name] = Math.round((spent() - from) * 10) / 10;
    if (cloud) save();
  }
  await facts();
} catch (error) { report.problems.push(String(error.stack ?? error).slice(0, 1200)); }
await close();
clearTimeout(limit);
report.seconds.all = spent();
save();
console.log(JSON.stringify({ ...report, pictures: report.pictures.length, out }, null, 1));
process.exit(report.problems.length ? 1 : 0);
