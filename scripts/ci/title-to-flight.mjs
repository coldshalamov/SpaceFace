#!/usr/bin/env node
// Proof that the game starts: both title doors reach flight on software graphics, driven by real
// keyboard and pointer input, and any page error fails. No frame-rate or response-time bar: a slow
// runner is not a broken game. Run by the "boot" job in .github/workflows/check.yml. On the laptop:
//   node scripts/fleet/game-lock.mjs run -- node scripts/ci/title-to-flight.mjs [adventure|swarm]
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { loadPlaywright } from '../lib/load-playwright.mjs';
import { consumePageConditionValue, installCspSafePlaywrightPolling, installFrameKeepalive } from '../lib/playwrightCspPolling.mjs';
import { acquireVisualProbeServer } from '../lib/visualProbeServer.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const OUT = fileURLToPath(new URL('../../.devshots/title-to-flight/', import.meta.url));
const SLOW = 180_000; // one software-graphics step (boot, setup, launch)
const door = (action) => `[data-screen="mainMenu"] [data-action="${action}"]`;

// The keyboard route a player takes: Tab until the door has focus, then Enter.
async function enterDoor(page, action) {
  const selector = door(action);
  // The title can be laid out while the loading overlay still covers it and owns the keys.
  await page.waitForFunction(() => {
    const veil = document.getElementById('boot-overlay');
    return !veil || veil.classList.contains('hidden') || getComputedStyle(veil).display === 'none';
  }, null, { timeout: SLOW });
  await page.waitForSelector(`${selector}:not([disabled]):not([aria-disabled="true"])`, { state: 'visible', timeout: SLOW });
  const focused = () => page.evaluate((sel) => document.activeElement?.matches(sel) === true, selector);
  for (let presses = 0; !(await focused()); presses++) {
    assert.ok(presses < 12, `Tab never reached the ${action} door`);
    await page.keyboard.press('Tab');
  }
  await page.keyboard.press('Enter');
}

const MODES = {
  async adventure(page) {
    // A fresh profile has no save, so Enter opens the ship picker with no chooser in between.
    await enterDoor(page, 'newGame');
    await page.waitForSelector('.sf-ng-launch', { state: 'visible', timeout: SLOW });
    await page.locator('.sf-ng-launch').click({ timeout: SLOW });
  },
  async swarm(page) {
    await enterDoor(page, 'swarm');
    await page.getByRole('button', { name: 'Launch round 1', exact: true }).click({ timeout: SLOW });
    // The wager card stands between Launch and the drop-in; its Fly key takes the run as offered.
    const fly = '#sf-confirm-root.sf-confirm--in .sf-confirm__ok';
    const next = await page.waitForFunction((ok) => {
      if (document.querySelector(ok)) return 'card';
      const mode = window.SF?.state?.mode;
      return mode && mode !== 'menu' ? 'launched' : false;
    }, fly, { timeout: SLOW }).then(consumePageConditionValue);
    if (next === 'card') await page.locator(fly).click({ timeout: SLOW });
  },
};

function readFlight(swarm) {
  const failure = document.querySelector('#boot-overlay:not(.hidden) [data-startup-failure="true"]');
  if (failure) return { failed: failure.getAttribute('data-startup-diagnostic') || failure.textContent.trim().slice(0, 300) };
  const state = window.SF?.state;
  const player = state?.entities?.get(state.playerId);
  if (state?.mode !== 'flight' || !player?.alive || !(player.hull > 0)) return false;
  if (document.getElementById('screens')?.getAttribute('aria-hidden') !== 'true') return false;
  const veil = document.getElementById('boot-overlay');
  if (veil && !veil.classList.contains('hidden') && getComputedStyle(veil).display !== 'none') return false;
  // Swarm is combat: a live round with somebody else's ship in it.
  if (swarm && !(state.run?.ruleset === 'swarm' && state.run.phase === 'active'
    && [...state.entities.values()].some((e) => e !== player && e.alive && e.type === 'ship'))) return false;
  return { simTime: state.simTime, x: player.pos.x, z: player.pos.z };
}

async function fly(page, mode) {
  const swarm = mode === 'swarm';
  const wait = (predicate, argument) => page.waitForFunction(predicate, argument, { timeout: SLOW })
    .then(consumePageConditionValue);
  const reached = await page.waitForFunction(readFlight, swarm, { timeout: 2 * SLOW }).then(consumePageConditionValue);
  assert.ok(!reached.failed, `startup failed: ${reached.failed}`);
  // The world runs, and W moves the ship.
  await wait((from) => window.SF.state.simTime > from + 1, reached.simTime);
  await page.keyboard.down('KeyW');
  try {
    await wait((from) => {
      const state = window.SF.state;
      const pos = state.entities.get(state.playerId)?.pos;
      return Math.max(state.input?.moveZ || 0, state.input?.throttle || 0) > 0.05
        && !!pos && Math.hypot(pos.x - from.x, pos.z - from.z) > 1;
    }, reached);
  } finally {
    await page.keyboard.up('KeyW');
  }
}

const wanted = process.argv.slice(2);
const modes = wanted.length ? wanted : Object.keys(MODES);
assert.ok(modes.every((mode) => Object.hasOwn(MODES, mode)), `modes are ${Object.keys(MODES).join(', ')}`);

await mkdir(OUT, { recursive: true });
const { chromium } = await loadPlaywright();
const server = await acquireVisualProbeServer({ root: ROOT });
let browser;
let failed = false;
try {
  browser = await chromium.launch({
    headless: true,
    args: ['--disable-gpu', '--use-gl=angle', '--use-angle=swiftshader-webgl', '--enable-unsafe-swiftshader'],
  });
  for (const mode of modes) {
    const startedAt = Date.now();
    // A context per mode: a fresh profile, as a first-time player has.
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();
    const pageErrors = [];
    const consoleErrors = [];
    page.on('pageerror', (error) => pageErrors.push(String(error.stack || error.message || error)));
    page.on('crash', () => pageErrors.push('the page crashed'));
    page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text().slice(0, 500)); });
    try {
      installCspSafePlaywrightPolling(page);
      await installFrameKeepalive(page);
      await page.addInitScript(() => { try { sessionStorage.setItem('sf.cinematicSeen', '1'); } catch (_) {} });
      await page.goto(server.baseUrl, { waitUntil: 'domcontentloaded', timeout: SLOW });
      await page.waitForFunction(() => !!(window.SF?.state && window.SF?.ctx), null, { timeout: SLOW });
      await MODES[mode](page);
      await fly(page, mode);
      assert.equal(pageErrors.length, 0, 'the page reported errors');
      console.log(`ok   ${mode}: title to flight in ${Math.round((Date.now() - startedAt) / 1000)} s, no page errors`);
    } catch (error) {
      failed = true;
      console.error(`FAIL ${mode}: ${error.message}`);
      for (const line of pageErrors) console.error(`  page error: ${line}`);
      for (const line of consoleErrors.slice(-20)) console.error(`  console error: ${line}`);
      await page.screenshot({ path: `${OUT}${mode}.png`, timeout: 60_000 }).catch(() => {});
    } finally {
      await context.close().catch(() => {});
    }
  }
} finally {
  await browser?.close().catch(() => {});
  await server.close();
}
process.exit(failed ? 1 : 0);
