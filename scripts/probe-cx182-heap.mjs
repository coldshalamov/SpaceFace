#!/usr/bin/env node
/**
 * CX-182 — who allocates on a live frame, and what the floor costs on the main thread.
 *
 * Boots the ordinary route into round 1, lets the fight run until the floor carries marks and the
 * deck its shadows, then:
 *   1. samples the V8 heap for 600 presented frames and sums every allocation by the function
 *      that made it (so a growth can be attributed, not just measured);
 *   2. forces a GC, runs 600 more frames, forces again, and reports what stayed (the capture
 *      harness's check, repeated here beside the attribution);
 *   3. times the game's own `floorMarks.update` over 300 live frames.
 *
 *   node scripts/fleet/game-lock.mjs run -- node scripts/probe-cx182-heap.mjs
 *
 * Writes .devshots/codex/CX-182/heap.json.
 */
import { existsSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { requireGameLock } from './lib/gameLockOwnership.mjs';
import { loadPlaywright } from './lib/load-playwright.mjs';
import { acquireVisualProbeServer } from './lib/visualProbeServer.mjs';
import { bootToMenu } from './player-truth/routes.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
requireGameLock('node scripts/fleet/game-lock.mjs run -- node scripts/probe-cx182-heap.mjs');
const OUT = path.join(ROOT, '.devshots', 'codex', 'CX-182');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const log = (message) => console.log(`[heap] ${message}`);
const FRAMES = Number(process.env.SF_HEAP_FRAMES || 600);

const executablePath = [
  process.env.SF_BROWSER_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean).find((c) => existsSync(c));
if (!executablePath) throw new Error('Chrome or Edge required');

const ownedServer = await acquireVisualProbeServer({ root: ROOT });
const { chromium } = await loadPlaywright();
const browser = await chromium.launch({
  headless: true,
  executablePath,
  args: ['--ignore-gpu-blocklist', '--enable-webgl', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--js-flags=--expose-gc'],
});
const report = { packet: 'CX-182', frames: FRAMES, errors: [] };
const quantiles = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const mean = s.reduce((a, b) => a + b, 0) / s.length;
  const r = (v) => Number(v.toFixed(4));
  return { n: s.length, p50: r(s[Math.floor(s.length * 0.5)]), p95: r(s[Math.floor(s.length * 0.95)]), max: r(s[s.length - 1]), mean: r(mean) };
};

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('pageerror', (e) => report.errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') report.errors.push(`console.error: ${m.text()}`); });
  await page.addInitScript(() => { try { sessionStorage.setItem('sf.cinematicSeen', '1'); } catch (_) {} });
  await bootToMenu(page, ownedServer.baseUrl, (n, ok, d) => log(`${ok ? 'ok' : 'XX'} ${n}: ${d}`));
  await page.locator('[data-screen="mainMenu"] [data-action="swarm"]').first().click({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Launch round 1', exact: true }).click({ timeout: 60_000 });

  const waitStart = Date.now();
  const dismiss = async () => {
    const draft = page.locator('[data-screen="crucibleDraft"]');
    if (await draft.count() > 0 && await draft.first().isVisible().catch(() => false)) {
      const button = draft.locator('button:visible').filter({ hasText: /^(Launch|Continue|Next|Take the win|Keep going)\b/ }).first();
      if (await button.count() > 0) await button.click({ timeout: 3000 }).catch(() => {});
      else await page.keyboard.press('Enter').catch(() => {});
      await sleep(900);
    }
    const cards = page.locator('[data-pilot-cards]');
    if (await cards.count() > 0 && await cards.first().isVisible().catch(() => false)) {
      await page.keyboard.press('Digit1').catch(() => {});
      await sleep(500);
    }
  };
  const diagOf = () => page.evaluate(() => {
    const st = window.SF?.state;
    const fm = st?.render?.floorMarks;
    return { mode: st?.mode, active: fm?.stats.active, bodies: fm?.stats.shadowBodies, kinds: fm?.stats.shadowKinds, marks: fm?.stats.marksActive };
  }).catch(() => null);
  for (;;) {
    const diag = await diagOf();
    await dismiss();
    if (diag && diag.mode === 'flight' && diag.active === true && diag.bodies > 0 && diag.kinds >= 4) break;
    if (Date.now() - waitStart > 280_000) throw new Error(`timed out: ${JSON.stringify(diag)}`);
    await sleep(700);
  }

  // The pilot stays alive and the fight goes on, so marks keep arriving like they do in play.
  await page.evaluate(() => {
    const state = window.SF.state;
    const settle = () => {
      const player = state.entities.get(state.playerId);
      if (!player) return;
      if (!player.flags) player.flags = {};
      player.flags.invuln = true;
      player.hullMax = Math.max(Number(player.hullMax) || 0, 100000);
      player.hull = player.hullMax;
    };
    settle();
    window.__HEAP_KEEPALIVE__ = setInterval(settle, 250);
  });
  // Let the floor fill a little: a fight under way is the state the cost is claimed for.
  const fillDeadline = Date.now() + 75_000;
  for (;;) {
    await sleep(2500);
    await dismiss();
    const diag = await diagOf();
    if ((diag && diag.marks >= 40) || Date.now() > fillDeadline) {
      report.atMeasure = diag;
      break;
    }
  }
  log(`measuring with: ${JSON.stringify(report.atMeasure)}`);

  const cdp = await context.newCDPSession(page);
  const runFrames = (n) => page.evaluate((count) => new Promise((resolve) => {
    let left = count;
    const step = () => { left -= 1; if (left <= 0) resolve(); else requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }), n);

  // 1. Sampling profiles: every allocation of 600 frames, by the function that made it.
  //    a) the live fight as it stands;
  //    b) the ring under load: three marks a frame, every kind in turn, so marks are laid, cooled,
  //       retired and reused on every one of those frames.
  await cdp.send('HeapProfiler.startSampling', { samplingInterval: 4096 });
  await runFrames(FRAMES);
  const liveProfile = (await cdp.send('HeapProfiler.stopSampling')).profile;
  await page.evaluate(() => {
    const fm = window.SF.state.render.floorMarks;
    const hot = window.__HEAP_HOT__ = { on: false, laid: 0, own: fm.update };
    fm.update = function loaded(dt, ctx) {
      if (hot.on) {
        // Through the system's own entry, as a real event would: scrape, scorch, dent, hot trail,
        // hot slag, press print, laid across the hall round the fight.
        for (let k = 0; k < 3; k++) {
          const i = hot.laid * 3 + k;
          const kind = i % 6;
          fm.add(kind, (i % 97) * 23 - 2000, (i % 89) * 29 - 2300, 14 + (i % 5) * 6, i * 0.37, kind === 3 || kind === 4 ? 1 : 0, 8);
        }
        hot.laid += 1;
      }
      hot.own.call(fm, dt, ctx);
    };
  });
  await cdp.send('HeapProfiler.startSampling', { samplingInterval: 4096 });
  await page.evaluate(() => { window.__HEAP_HOT__.on = true; });
  await runFrames(FRAMES);
  await page.evaluate(() => {
    const hot = window.__HEAP_HOT__;
    hot.on = false;
    const fm = window.SF.state.render.floorMarks;
    fm.update = hot.own;
  });
  const { profile } = await cdp.send('HeapProfiler.stopSampling');
  const hotInfo = await page.evaluate(() => {
    const fm = window.SF.state.render.floorMarks;
    return { laid: window.__HEAP_HOT__.laid * 3, marksOnFloor: fm.stats.marksActive, slotsReused: fm.stats.marksReused };
  });

  const short = (url) => String(url || '').replace(/^.*?\/\/[^/]+/, '').replace(/^.*?\/(src|node_modules)\//, '$1/');
  const attribute = (tree) => {
    const bySite = new Map();
    const fmStacks = [];
    let sampled = 0;
    const walk = (node, parents) => {
      if (!node) return;
      const cf = node.callFrame || {};
      const key = `${cf.functionName || '(anon)'} @ ${short(cf.url)}:${(cf.lineNumber ?? -1) + 1}`;
      const size = node.selfSize || 0;
      sampled += size;
      bySite.set(key, (bySite.get(key) || 0) + size);
      if (size > 0 && /floorMarks\.js/.test(cf.url || '')) fmStacks.push({ size, site: key, stack: [...parents, key].slice(-7) });
      for (const child of node.children || []) walk(child, cf.url ? [...parents, key] : parents);
    };
    walk(tree.head, []);
    const top = [...bySite.entries()].sort((a, b) => b[1] - a[1]).map(([site, bytes]) => ({
      site, bytes, perFrame: Number((bytes / FRAMES).toFixed(1)), share: sampled ? Number((bytes / sampled).toFixed(3)) : 0,
    }));
    const byFile = new Map();
    for (const [site, bytes] of bySite) {
      const file = (site.split(' @ ')[1] || '').replace(/:\d+$/, '');
      byFile.set(file, (byFile.get(file) || 0) + bytes);
    }
    const fmBytes = [...bySite].filter(([site]) => /floorMarks\.js/.test(site)).reduce((a, [, b]) => a + b, 0);
    return {
      sampledBytes: sampled,
      perFrameBytes: Number((sampled / FRAMES).toFixed(1)),
      floorMarksBytes: fmBytes,
      floorMarksPerFrameBytes: Number((fmBytes / FRAMES).toFixed(1)),
      floorMarksShare: sampled ? Number((fmBytes / sampled).toFixed(4)) : null,
      topSites: top.slice(0, 30),
      topFiles: [...byFile.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([file, bytes]) => ({ file, perFrame: Number((bytes / FRAMES).toFixed(1)) })),
      floorMarksStacks: fmStacks.sort((a, b) => b.size - a.size).slice(0, 12),
    };
  };
  report.sampling = { ...attribute(liveProfile), state: report.atMeasure };
  report.samplingHotRing = { ...attribute(profile), load: hotInfo };
  for (const [label, row] of [['live fight', report.sampling], ['ring under load', report.samplingHotRing]]) {
    log(`${label}: sampled ${row.sampledBytes} bytes over ${FRAMES} frames = ${row.perFrameBytes} B/frame; floorMarks.js: ${row.floorMarksBytes} bytes (${row.floorMarksPerFrameBytes} B/frame, ${(row.floorMarksShare * 100).toFixed(2)}%)`);
    for (const line of row.topSites.slice(0, 10)) log(`  ${String(line.perFrame).padStart(9)} B/frame  ${(line.share * 100).toFixed(1).padStart(5)}%  ${line.site}`);
    for (const line of row.floorMarksStacks.slice(0, 6)) log(`  floorMarks alloc: ${line.size} B at ${line.site}\n      ${line.stack.join('\n      ')}`);
  }
  log(`ring under load: ${JSON.stringify(hotInfo)}`);

  // 2. Retained heap across 600 frames (forced GC either side), twice: growth that repeats is not noise.
  report.retained = [];
  for (let k = 0; k < 2; k++) {
    await cdp.send('HeapProfiler.collectGarbage').catch(() => {});
    await cdp.send('HeapProfiler.collectGarbage').catch(() => {});
    const before = (await cdp.send('Runtime.getHeapUsage')).usedSize;
    await runFrames(FRAMES);
    await cdp.send('HeapProfiler.collectGarbage').catch(() => {});
    await cdp.send('HeapProfiler.collectGarbage').catch(() => {});
    const after = (await cdp.send('Runtime.getHeapUsage')).usedSize;
    const row = { before, after, delta: after - before, perFrame: Number(((after - before) / FRAMES).toFixed(1)) };
    report.retained.push(row);
    log(`retained run ${k + 1}: ${row.delta} bytes over ${FRAMES} frames (${row.perFrame} B/frame)`);
  }

  // 3. The game's own per-frame call, timed inside it, over 300 live frames.
  report.cpu = await page.evaluate(async () => {
    const fm = window.SF.state.render.floorMarks;
    const cpu = [];
    const own = fm.update;
    fm.update = function measured(dt, ctx) {
      own.call(this, dt, ctx);
      if (this.stats.active && this.stats.lastUpdateMs > 0) cpu.push(this.stats.lastUpdateMs);
    };
    await new Promise((resolve) => {
      let n = 0;
      const step = () => { n += 1; if (n >= 300) resolve(); else requestAnimationFrame(step); };
      requestAnimationFrame(step);
    });
    fm.update = own;
    const s = [...cpu].sort((a, b) => a - b);
    const r = (v) => Number(v.toFixed(4));
    return {
      measuredWith: { marksOnFloor: fm.stats.marksActive, bodies: fm.stats.shadowBodies, shadowDraws: fm.stats.shadowDraws, light: fm.stats.lightSource },
      n: s.length, p50: r(s[Math.floor(s.length * 0.5)]), p95: r(s[Math.floor(s.length * 0.95)]), max: r(s[s.length - 1]),
      mean: r(s.reduce((a, b) => a + b, 0) / s.length),
    };
  });
  log(`main thread: ${JSON.stringify(report.cpu)}`);

  writeFileSync(path.join(OUT, 'heap.json'), `${JSON.stringify(report, null, 1)}\n`);
  log(`errors: ${JSON.stringify(report.errors.slice(0, 6))}`);
} finally {
  await browser.close().catch(() => {});
  await ownedServer.close().catch(() => {});
}
