#!/usr/bin/env node
// Focused diagnostic for the localization-reachability flightHud step: boot the same route
// (?locale=qps-ploc -> New Game -> flight) and sample .sf-mt-obj over time — does the objective
// heading populate at all, and is it pseudo-localized? Evidence-only; mutates nothing.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { loadPlaywright } from './lib/load-playwright.mjs';
import { acquireVisualProbeServer } from './lib/visualProbeServer.mjs';
import { pressNewGame } from './lib/titleRoute.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const OUT = fileURLToPath(new URL('../.devshots/mt-obj-probe/', import.meta.url));
mkdirSync(OUT, { recursive: true });

const probe = await acquireVisualProbeServer({ root: ROOT });
const { chromium } = await loadPlaywright();
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.addLocatorHandler(page.locator('#sf-confirm-root.sf-confirm--in'), async () => {
  const ok = page.locator('#sf-confirm-root.sf-confirm--in .sf-confirm__ok').first();
  const box = await ok.boundingBox().catch(() => null);
  if (box) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}, { noWaitAfter: true });

const log = [];
const note = (line) => { log.push(line); console.log(line); writeFileSync(`${OUT}/log.json`, JSON.stringify(log, null, 2)); };
try {
  await page.addInitScript(() => { try { sessionStorage.setItem('sf.cinematicSeen', '1'); } catch {} });
  await page.goto(`${probe.baseUrl}/?locale=qps-ploc`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForFunction(() => window.SF && window.SF.state && window.SF.ctx, null, { timeout: 240000 });
  note('boot: SF ready');
  await page.waitForFunction(() => document.documentElement.dataset.locale === 'qps-ploc', null, { timeout: 60000 }).catch(() => note('WARN: locale dataset never read qps-ploc'));
  note('locale: ' + await page.evaluate(() => document.documentElement.dataset.locale));
  // The main menu must actually be up before the New Game press — in this environment the shell
  // can sit on the title/backdrop for a minute after SF is ready.
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-screen="mainMenu"]');
    if (!el) return false;
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 20 && rect.height > 20;
  }, null, { timeout: 180000 });
  note('main menu visible');
  await pressNewGame(page, { timeout: 120000 });
  note('pressed new game');
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-screen="newGame"]');
    return el && getComputedStyle(el).display !== 'none';
  }, null, { timeout: 60000 }).catch(() => note('WARN: newGame screen wait timed out'));
  await page.locator('[data-screen="newGame"] .sf-ng-footer button').last().click();
  note('launched');
  await page.waitForFunction(() => {
    const sf = window.SF;
    const state = sf && sf.state;
    const player = state && state.entities && state.entities.get(state.playerId);
    return !!(state && state.mode === 'flight' && player && player.alive);
  }, null, { timeout: 240000 });
  const flightAt = Date.now();
  note('flight reached, sampling .sf-mt-obj for 40s');
  let last = null;
  while (Date.now() - flightAt < 40_000) {
    const s = await page.evaluate(() => {
      const tracker = document.querySelector('.sf-mission-tracker');
      const obj = tracker && tracker.querySelector('.sf-mt-obj');
      const cs = tracker ? getComputedStyle(tracker) : null;
      return {
        t: Math.round(performance.now() / 100) / 10,
        exists: !!obj,
        text: obj ? obj.textContent : null,
        trackerDisplay: cs ? cs.display : 'no-tracker',
        title: tracker && tracker.querySelector('.sf-mt-title') ? tracker.querySelector('.sf-mt-title').textContent : null,
        time: tracker && tracker.querySelector('.sf-mt-time') ? tracker.querySelector('.sf-mt-time').textContent : null,
      };
    }).catch(() => null);
    if (s && JSON.stringify(s) !== last) {
      last = JSON.stringify(s);
      note(`t${s.t}: exists=${s.exists} display=${s.trackerDisplay} obj=${JSON.stringify(s.text)} title=${JSON.stringify(s.title)} time=${JSON.stringify(s.time)}`);
    }
    await page.waitForTimeout(400);
  }
  await page.screenshot({ path: `${OUT}/flight-hud.png` }).catch(() => {});
} catch (error) {
  note('ERROR: ' + (error && error.message ? error.message.split('\n')[0] : String(error)));
} finally {
  await browser.close().catch(() => {});
  await probe.close().catch(() => {});
}
console.log('done');
