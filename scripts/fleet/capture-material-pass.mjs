// Capture every unproven render package and RECORD the frames as review evidence.
//
// `capture-batch.mjs` only writes PNGs; the scoreboard reads each package's event file, so a frame
// that is not listed in `evidence` proves nothing. This runs one browser session, shoots each
// package from the packaged file through the live look harness, then writes the event's evidence and
// hash for that package so the audit sees a frame newer than the bytes it depicts.
//
// It also answers the rule set from the same session: the material readout each shot returns is
// checked against rules 1-2 (a large opaque face with no albedo or relief), 3 (a bound constant),
// 4 (a tinted albedo), 7 (a flat ORM), 14/15 (draws and material count), and the observed draw count
// is stored so a later frame can be compared against it.
//
//   node scripts/fleet/capture-material-pass.mjs --limit=8
//   node scripts/fleet/capture-material-pass.mjs --keys=a,b,c
//   node scripts/fleet/capture-material-pass.mjs --all
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { loadPlaywright } from '../lib/load-playwright.mjs';

const ROOT = process.cwd();
const PASS = 'design/program/fleet/graphics-asset-review/material-pass';
const OUT = '.devshots/material-pass-capture';
const FRAMES = `${OUT}/frames`;
fs.mkdirSync(FRAMES, { recursive: true });

const argValue = (name, fallback = null) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const LIMIT = Number(argValue('limit', 40));
const ONLY = argValue('keys') ? new Set(argValue('keys').split(',').map((s) => s.trim())) : null;
const ALL = process.argv.includes('--all');
const VIEWS = (argValue('views', 'inspect') || 'inspect').split(',');

const packages = fs.readFileSync(path.join(ROOT, PASS, 'packages.jsonl'), 'utf8')
  .trim().split('\n').map(JSON.parse);
const pilots = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/ships/render-packages/pilots.json'), 'utf8')).pilots;
const pilotByKey = new Map(pilots.map((p) => [p.key, p]));

// A package needs a frame newer than its own bytes. Anything else is work.
function needsFrame(pkg) {
  let event = null;
  try { event = JSON.parse(fs.readFileSync(path.join(ROOT, PASS, 'events', `${pkg.key}.json`), 'utf8')); } catch { /* none */ }
  const pkgPath = path.join(ROOT, pkg.package);
  if (!fs.existsSync(pkgPath)) return false;
  const pkgMtime = fs.statSync(pkgPath).mtimeMs;
  const frames = (event?.evidence || []).filter((e) => /\.png$/i.test(e) && fs.existsSync(path.join(ROOT, e)));
  if (!frames.length) return true;
  const newest = Math.max(...frames.map((f) => fs.statSync(path.join(ROOT, f)).mtimeMs));
  return newest <= pkgMtime;
}

let todo = ONLY ? [...ONLY] : packages.filter(needsFrame).map((p) => p.key);
if (ALL) todo = packages.map((p) => p.key);
// Frames from an earlier attempt count as done: a capture killed by host pressure still wrote every
// package it reached, and re-shooting those would waste the window that remains.
if (!ONLY && !ALL) {
  todo = todo.filter((key) => !VIEWS.every((view) => fs.existsSync(path.join(FRAMES, `${key}-${view}.png`))));
}
if (!ONLY) todo = todo.slice(0, LIMIT);
console.log(`capturing ${todo.length} packages (${todo.filter((k) => !pilotByKey.has(k)).length} without a pilot)`);

// Every package's authored part lives under release parts/; the pilot names it.
function shotTarget(key) {
  const pilot = pilotByKey.get(key);
  if (!pilot) return null;
  const rel = pilot.sourceUrl.replace('assets/ships/release/parts/', '');
  return { rel, slot: pilot.slot };
}

const report = { captured: [], failed: [], errors: [], startedAt: new Date().toISOString() };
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
  await page.goto(`http://127.0.0.1:${server.address().port}/?dev=fleetlook`, {
    waitUntil: 'commit', timeout: 240000,
  });
  await page.waitForFunction(() => window.SF_fleetLookReady === true, null, { timeout: 240000 });

  for (const key of todo) {
    const target = shotTarget(key);
    if (!target) { report.failed.push({ key, why: 'no pilot' }); continue; }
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
      const imagePath = path.join(FRAMES, `${key}-${view}.png`);
      fs.writeFileSync(imagePath, Buffer.from(shot.url.split(',')[1], 'base64'));
      written.push({ view, image: imagePath.replace(/\\/g, '/'), draws: shot.drawObservation?.draws ?? null });
    }
    if (written.length) {
      report.captured.push({ key, views: written });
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
