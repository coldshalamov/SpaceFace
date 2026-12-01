#!/usr/bin/env node
// CX-080 — capture the screen moments the project can already photograph without booting the game.
//
//   node scripts/converge/capture.mjs --out=.devshots/converge/<stamp>/frames [options]
//
// The 24 moments in moments.json fall into two kinds. Screen moments have a real ui-bench id; the
// bench mounts the real screen module over a still in a browser tab, never boots the game, and needs
// no game lock (fleet README, 2026-12-01). Play moments need the sim and a frame driver that names
// the beat; this tool reports them as not captured and names the driver still owed. It never writes
// a blank image and calls it a frame.
//
// Options:
//   --out=<dir>                 where the renamed frames land (default .devshots/converge/<stamp>/frames)
//   --moments=all|id,id,...     restrict to these moments (default: every wired screen moment)
//   --views=desktop,phone       which viewports to shoot (default both)
//   --timeout-min=10            per batch

import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ROOT, readJson, runChild, stamp } from './util.mjs';

const MOMENTS_PATH = join(ROOT, 'scripts', 'converge', 'moments.json');
const UI_BENCH = join(ROOT, 'scripts', 'ui-bench.mjs');
const VIEWS = {
  desktop: { width: 1280, height: 720 },
  phone: { width: 390, height: 844 },
};

function parseArgs(argv) {
  const out = { out: null, moments: 'all', views: 'desktop,phone', timeoutMin: 10 };
  for (const arg of argv) {
    if (!arg.startsWith('--')) continue;
    const [key, value = 'true'] = arg.slice(2).split('=');
    if (key === 'out') out.out = value;
    else if (key === 'moments') out.moments = value;
    else if (key === 'views') out.views = value;
    else if (key === 'timeout-min') out.timeoutMin = Math.max(1, Number.parseInt(value, 10) || 10);
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const data = readJson(MOMENTS_PATH, null);
if (!data) {
  console.error('missing scripts/converge/moments.json');
  process.exit(2);
}
const outDir = resolve(args.out || join(ROOT, '.devshots', 'converge', stamp(), 'frames'));
mkdirSync(outDir, { recursive: true });

const wanted = args.moments === 'all'
  ? null
  : new Set(args.moments.split(',').map((s) => s.trim()).filter(Boolean));
const views = args.views.split(',').map((s) => s.trim()).filter((v) => VIEWS[v]);
if (!views.length) {
  console.error(`--views must name ${Object.keys(VIEWS).join(' or ')}`);
  process.exit(2);
}

const screenMoments = data.moments.filter((m) => m.kind === 'screen' && m.capture?.tool === 'ui-bench');
const selected = screenMoments.filter((m) => !wanted || wanted.has(m.id));
const notSelected = data.moments.filter((m) => !selected.includes(m));

const report = {
  schema: 'spaceface.convergeCapture.v1',
  at: new Date().toISOString(),
  out: outDir.replaceAll('\\', '/'),
  views,
  captured: [],
  missing: [],
};

if (!selected.length) {
  console.log('[capture] no wired screen moments selected; nothing to photograph');
  process.exit(0);
}

for (const view of views) {
  const tmp = join(outDir, `.ui-bench-${view}`);
  mkdirSync(tmp, { recursive: true });
  const shots = selected.map((m) => m.capture.shot).join(',');
  console.log(`[capture] ${view} ${VIEWS[view].width}x${VIEWS[view].height}: ${selected.length} screens`);
  // A phone is not only a narrow window: ui-bench --phone sets touch, mobile and a 2x device scale,
  // which the CSS reads. Without it the phone capture would judge a desktop pointer at phone width,
  // not the screen a player holds.
  const phoneArgs = view === 'phone' ? ['--phone'] : [];
  const child = await runChild({
    command: process.execPath,
    args: [UI_BENCH, `--shot=${shots}`, `--viewport=${VIEWS[view].width}x${VIEWS[view].height}`, ...phoneArgs, `--out=${tmp}`],
    timeoutMs: args.timeoutMin * 60 * 1000,
    logPath: join(outDir, `ui-bench-${view}.log`),
  });
  if (!child.ok) {
    console.error(`[capture] ui-bench ${view} failed: ${child.timedOut ? 'timed out' : `exit ${child.code}`}`);
  }
  for (const moment of selected) {
    const from = join(tmp, `${moment.capture.shot}.png`);
    if (existsSync(from)) {
      const to = join(outDir, `${moment.id}.${view}.png`);
      copyFileSync(from, to);
      report.captured.push({ moment: moment.id, view, file: `${moment.id}.${view}.png` });
    } else {
      report.missing.push({ moment: moment.id, view, reason: 'ui-bench produced no screenshot' });
    }
  }
  // The bench's own report is evidence: keep it beside the renamed frames.
  const benchReport = join(tmp, 'report.json');
  if (existsSync(benchReport)) copyFileSync(benchReport, join(outDir, `ui-bench-${view}-report.json`));
}

for (const moment of notSelected) {
  const reason = moment.capture?.tool === 'ui-bench'
    ? 'not selected this pass'
    : `needs a play-frame driver (${moment.capture?.tool || 'unknown'}: ${moment.capture?.at || 'unnamed beat'})`;
  report.missing.push({ moment: moment.id, view: null, reason });
}

writeFileSync(join(outDir, 'capture.json'), `${JSON.stringify(report, null, 2)}\n`);
console.log(`[capture] ${report.captured.length} frame(s) in ${outDir.replaceAll('\\', '/')}`);
for (const row of report.missing.slice(0, 30)) console.log(`[capture] missing ${row.moment}: ${row.reason}`);
