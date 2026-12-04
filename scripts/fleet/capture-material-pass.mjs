// Capture packaged subjects through the live look harness and record the bytes served to it.
// record-material-pass.mjs imports these frames into the review events.
//
//   node scripts/fleet/capture-material-pass.mjs --limit=8
//   node scripts/fleet/capture-material-pass.mjs --keys=a,b,c
//   node scripts/fleet/capture-material-pass.mjs --all
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { navigateToFleetLookReady } from '../lib/fleetLookReadiness.mjs';
import { loadPlaywright } from '../lib/load-playwright.mjs';

const ROOT = process.cwd();
const PASS = 'design/program/fleet/graphics-asset-review/material-pass';

const argValue = (name, fallback = null) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const LIMIT = Number(argValue('limit', 40));
const ONLY = argValue('keys') ? new Set(argValue('keys').split(',').map((s) => s.trim())) : null;
const ALL = process.argv.includes('--all');
const VIEWS = (argValue('views', 'inspect') || 'inspect').split(',');
const OUT = argValue('out', '.devshots/material-pass-capture');
// --ready-timeout=<ms>: how long the game page may take to reach fleet-look readiness. The default
// suits an idle machine; a shared checkout at 100% CPU boots 20x slower and needs more.
const READY_TIMEOUT_MS = Number(argValue('ready-timeout', 240000));
const FRAMES = path.join(OUT, 'frames');
fs.mkdirSync(FRAMES, { recursive: true });

const packages = fs.readFileSync(path.join(ROOT, PASS, 'packages.jsonl'), 'utf8')
  .trim().split('\n').map(JSON.parse);
const pilots = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/ships/render-packages/pilots.json'), 'utf8')).pilots;
const pilotByKey = new Map(pilots.map((p) => [p.key, p]));
const packageByKey = new Map(packages.map((p) => [p.key, p]));

// A package needs a frame newer than its own bytes. Anything else is work.
function needsFrame(pkg) {
  let event = null;
  try { event = JSON.parse(fs.readFileSync(path.join(ROOT, PASS, 'events', `${pkg.key}.json`), 'utf8')); } catch { /* none */ }
  const pkgPath = path.join(ROOT, pkg.package);
  if (!fs.existsSync(pkgPath)) return false;
  const pkgMtime = fs.statSync(pkgPath).mtimeMs;
  const frames = (event?.evidence || []).filter((e) => /\.png$/i.test(e) && fs.existsSync(path.join(ROOT, e)));
  if (!frames.length || event.packageSha256 !== pkg.sha256) return true;
  const newest = Math.max(...frames.map((f) => fs.statSync(path.join(ROOT, f)).mtimeMs));
  return newest <= pkgMtime;
}

let todo = ONLY ? [...ONLY] : packages.filter(needsFrame).map((p) => p.key);
if (ALL) todo = packages.map((p) => p.key);
if (!ONLY) todo = todo.slice(0, LIMIT);
console.log(`capturing ${todo.length} packages (${todo.filter((k) => !pilotByKey.has(k)).length} without a pilot)`);

// Every package's authored part lives under release parts/; the pilot names it.
function shotTarget(key) {
  const pilot = pilotByKey.get(key);
  const pkg = packageByKey.get(key);
  if (!pilot || !pkg) return null;
  const rel = pilot.sourceUrl.replace('assets/ships/release/parts/', '');
  return { rel, slot: pilot.slot, uri: '/' + pkg.package };
}

const report = { captured: [], failed: [], errors: [], startedAt: new Date().toISOString() };
const targets = new Map(todo.map((key) => [key, shotTarget(key)]));
const digests = new Map([...targets.values()].filter(Boolean).map((target) => [target.uri, []]));
const req = createRequire(import.meta.url);
const { createGameServer } = req('../lib/gameServer.cjs');
const server = createGameServer({ root: ROOT });
await new Promise((r) => server.listen(0, '127.0.0.1', r));

let browser;
try {
  const { chromium } = await loadPlaywright();
  browser = await chromium.launch({
    headless: true,
    args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--disable-background-timer-throttling'],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  page.on('pageerror', (e) => report.errors.push(String(e).slice(0, 300)));
  page.on('response', (response) => {
    const seen = digests.get(new URL(response.url()).pathname);
    if (!seen || !response.ok()) return;
    seen.push(response.body().then(
      (bytes) => createHash('sha256').update(bytes).digest('hex'),
      () => null,
    ));
  });
  await navigateToFleetLookReady(page, `http://127.0.0.1:${server.address().port}/?dev=fleetlook`,
    { timeoutMs: READY_TIMEOUT_MS });

  for (const [key, target] of targets) {
    if (!target) { report.failed.push({ key, why: 'no package pilot' }); continue; }
    const written = [];
    for (const view of VIEWS) {
      let shot = null;
      for (let attempt = 0; attempt < 2 && !shot; attempt++) {
        try {
          shot = await page.evaluate(
            async (a) => window.SF_fleetLook.shoot({ file: a.rel, slot: a.slot, view: a.view, width: 1280, height: 860 }),
            { rel: target.rel, slot: target.slot, view },
          );
          if (shot && !shot.ok) { shot = null; await new Promise((r) => setTimeout(r, 400)); }
        } catch (error) {
          if (attempt === 1) report.failed.push({ key, view, why: String(error.message || error).slice(0, 200) });
          await new Promise((r) => setTimeout(r, 400));
        }
      }
      if (!shot) continue;
      const hashes = new Set(await Promise.all(digests.get(target.uri)));
      const [sha256] = hashes;
      if (hashes.size !== 1 || !sha256) {
        report.failed.push({ key, view, why: 'could not identify one exact served package' });
        continue;
      }
      const imagePath = path.join(FRAMES, `${key}-${view}-${sha256.slice(0, 16)}.png`);
      fs.writeFileSync(imagePath, Buffer.from(shot.url.split(',')[1], 'base64'));
      written.push({ view, sha256, image: imagePath.replace(/\\/g, '/'), draws: shot.drawObservation?.draws ?? null });
    }
    if (written.length) {
      const hashes = new Set(await Promise.all(digests.get(target.uri)));
      const [packageSha256] = hashes;
      if (hashes.size !== 1 || written.some((view) => view.sha256 !== packageSha256)) {
        report.failed.push({ key, why: 'package changed between views' });
        continue;
      }
      report.captured.push({ key, packageSha256, views: written });
      console.log(`  captured ${key} (${written.map((w) => `${w.view}:${w.draws} draws`).join(', ')})`);
    } else {
      console.log(`  FAILED ${key}`);
    }
  }
} catch (error) {
  report.errors.push(String(error.stack || error));
  process.exitCode = 1;
} finally {
  fs.writeFileSync(path.join(OUT, 'capture-report.json'), JSON.stringify(report, null, 2));
  await browser?.close();
  await new Promise((r) => server.close(r));
  console.log(`\ncaptured ${report.captured.length} packages; ${report.failed.length} view failures; ${report.errors.length} errors`);
}
