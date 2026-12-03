#!/usr/bin/env node
/**
 * CX-182 target 1: every body in a round-3 frame carries a visible laid shadow that points away
 * from its nearest lamp. Opens the ordinary dev route for round 3 (`?swarmRound=3`), launches it,
 * and takes two live frames from the play camera (with and without the HUD).
 *
 *   node scripts/fleet/game-lock.mjs run -- node scripts/capture-cx182-round3.mjs
 */
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { requireGameLock } from './lib/gameLockOwnership.mjs';
import { loadPlaywright } from './lib/load-playwright.mjs';
import { acquireVisualProbeServer } from './lib/visualProbeServer.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
requireGameLock('node scripts/fleet/game-lock.mjs run -- node scripts/capture-cx182-round3.mjs');
const OUT = path.join(ROOT, '.devshots', 'codex', 'CX-182');
const WIDTH = 1280;
const HEIGHT = 720;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function findSystemBrowser() {
  return [
    process.env.SF_BROWSER_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  ].filter(Boolean).find((c) => existsSync(c)) || null;
}

async function dismissOverlays(page, log) {
  const draft = page.locator('[data-screen="crucibleDraft"]');
  if (await draft.count() > 0 && await draft.first().isVisible().catch(() => false)) {
    const button = draft.locator('button:visible').filter({ hasText: /^(Launch|Continue|Next|Take the win|Keep going)\b/ }).first();
    if (await button.count() > 0) await button.click({ timeout: 3000 }).catch(() => {});
    else await page.keyboard.press('Enter').catch(() => {});
    log('dismissed the opening draft');
    await sleep(900);
  }
  const cards = page.locator('[data-pilot-cards]');
  if (await cards.count() > 0 && await cards.first().isVisible().catch(() => false)) {
    await page.keyboard.press('Digit1').catch(() => {});
    log('took the level-up card');
    await sleep(700);
  }
}

async function setHud(page, visible) {
  return page.evaluate((show) => {
    let style = document.getElementById('cx182-hide-ui');
    if (show) { if (style) style.remove(); return; }
    if (!style) {
      style = document.createElement('style');
      style.id = 'cx182-hide-ui';
      style.textContent = '#ui-root{visibility:hidden!important;pointer-events:none!important;}';
      document.head.appendChild(style);
    }
  }, visible);
}

async function setLabel(page, text) {
  return page.evaluate((value) => {
    let el = document.getElementById('cx182-label');
    if (!el) {
      el = document.createElement('div');
      el.id = 'cx182-label';
      Object.assign(el.style, {
        position: 'fixed', left: '14px', top: '14px', zIndex: '2147483647',
        font: '600 15px/1.4 Consolas, "Courier New", monospace', color: '#eef3fa',
        background: 'rgba(6,9,14,0.82)', padding: '8px 12px',
        border: '1px solid rgba(150,180,215,0.5)', borderRadius: '4px', pointerEvents: 'none', whiteSpace: 'pre',
      });
      document.body.appendChild(el);
    }
    el.textContent = value;
  }, text);
}

function waitFrames(page, n = 3) {
  return page.evaluate((count) => new Promise((resolve) => {
    let rem = count;
    const step = () => { rem -= 1; if (rem <= 0) resolve(); else requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }), n);
}

await mkdir(OUT, { recursive: true });
const executablePath = findSystemBrowser();
if (!executablePath) throw new Error('Chrome or Edge required');
const ownedServer = await acquireVisualProbeServer({ root: ROOT });
const { chromium } = await loadPlaywright();
const browser = await chromium.launch({
  headless: true,
  executablePath,
  args: ['--ignore-gpu-blocklist', '--enable-webgl', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
});
const log = (message) => console.log(`[cx-182 r3] ${message}`);
const report = { packet: 'CX-182', frame: 'round-3', capturedAt: new Date().toISOString(), consoleErrors: [] };

try {
  const context = await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('pageerror', (e) => report.consoleErrors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') report.consoleErrors.push(`console.error: ${m.text()}`); });
  await page.addInitScript(() => {
    try { sessionStorage.setItem('sf.cinematicSeen', '1'); } catch (_) {}
  });

  const url = new URL(ownedServer.baseUrl);
  url.searchParams.set('swarmRound', '3');
  await page.goto(url.toString(), { waitUntil: 'commit' });
  await page.waitForFunction(() => !!(window.SF && window.SF.state && window.SF.bus), null, { timeout: 180_000 });
  await page.waitForFunction(() => {
    const run = window.SF?.state?.run;
    return !!(run && run.kind === 'survival');
  }, null, { timeout: 180_000 });
  log('dev route opened on round 3');

  // The dev route lands on the round-3 armory; the launch control mounts a beat later.
  let launch = null;
  const launchDeadline = Date.now() + 180_000;
  while (Date.now() < launchDeadline) {
    const button = page.locator('#screens button').filter({ hasText: /^(Launch round 3|Keep current loadout|Continue|Launch)\b/ }).first();
    if (await button.count().catch(() => 0) > 0 && await button.isVisible().catch(() => false)) { launch = button; break; }
    const mode = await page.evaluate(() => window.SF.state.mode).catch(() => null);
    if (mode === 'flight') break;
    await sleep(500);
  }
  if (launch) {
    report.launchButton = (await launch.textContent().catch(() => '')) || '';
    await launch.click({ timeout: 30_000 });
    log(`pressed ${report.launchButton.trim()}`);
  } else {
    report.launchButton = null;
    log('dev route launched without an armory button');
  }

  const started = Date.now();
  let diag = null;
  let ready = false;
  while (Date.now() - started < 240_000) {
    diag = await page.evaluate(() => {
      const renderSys = window.SF.registry.get('render');
      const fm = window.SF.state.render.floorMarks;
      return {
        mode: window.SF.state.mode,
        wave: window.SF.state.run?.wave ?? null,
        foundry: !!renderSys._foundrySet,
        fm: fm ? { ...fm.stats } : null,
      };
    }).catch(() => null);
    await dismissOverlays(page, log);
    if (diag && diag.mode === 'flight' && diag.fm?.active && diag.fm.shadowBodies > 0) { ready = true; break; }
    await sleep(600);
  }
  if (!ready) throw new Error(`round 3 did not reach flight: ${JSON.stringify(diag)}`);
  report.launch = diag;
  log(`round 3 live: ${JSON.stringify(diag)}`);

  // Let the pack be on screen and the floor read at a fighting distance.
  await sleep(5000);
  await dismissOverlays(page, log);
  await waitFrames(page, 8);
  const state = await page.evaluate(() => {
    const renderSys = window.SF.registry.get('render');
    const fm = window.SF.state.render.floorMarks;
    const counts = {};
    for (const e of window.SF.state.entityList || []) {
      if (!e || e.alive === false) continue;
      counts[e.type || '?'] = (counts[e.type || '?'] || 0) + 1;
    }
    return { counts, wave: window.SF.state.run?.wave, floorMarks: { ...fm.stats }, contactShadowBlobCount: renderSys._contactShadowPool?.mesh?.count ?? -1 };
  });
  report.state = state;
  log(`round 3 frame state: ${JSON.stringify(state)}`);
  await setLabel(page, `CX-182  ·  round 3 live  ·  Wave ${state.wave}\n${state.floorMarks.shadowBodies} bodies cast laid shadows in ${state.floorMarks.shadowDraws} draws  ·  round blob discs on the deck: ${state.contactShadowBlobCount}`);
  await waitFrames(page, 2);
  await writeFile(path.join(OUT, '08-round3-live.png'), await page.screenshot());
  await setHud(page, false);
  await waitFrames(page, 2);
  await writeFile(path.join(OUT, '08b-round3-live-no-hud.png'), await page.screenshot());
  await writeFile(path.join(OUT, 'report-round3.json'), `${JSON.stringify(report, null, 2)}\n`);
  log(`wrote round-3 frames; console errors ${report.consoleErrors.length}`);
} finally {
  await browser.close().catch(() => {});
  await ownedServer.close().catch(() => {});
}
