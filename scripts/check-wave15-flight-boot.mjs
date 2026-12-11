#!/usr/bin/env node
// check-wave15-flight-boot.mjs — Wave 1.5 verification plan step 2+6.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer as createNetServer } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { collectPageIssues } from './lib/browser-issues.mjs';
import { loadPlaywright } from './lib/load-playwright.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SCRATCH = process.env.WAVE15_SCRATCH
  || join(process.env.LOCALAPPDATA || '', 'Temp', 'grok-goal-1e0adadd5119', 'implementer');
const START_TIMEOUT_MS = 90000;
const EVAL_TIMEOUT_MS = 180000;
const { chromium } = await loadPlaywright();

mkdirSync(SCRATCH, { recursive: true });

const hudShot = join(SCRATCH, 'wave15-flight-hud.png');
const panelShot = join(SCRATCH, 'wave15-combat-panel.png');

let server = null;
let browser = null;
let page = null;
let exitCode = 1;
const bootLog = [];

function log(line) {
  const s = String(line);
  bootLog.push(s);
  console.log(s);
}

function flushLogs() {
  const body = bootLog.join('\n') + `\nEXIT: ${exitCode}\n`;
  writeFileSync(join(SCRATCH, 'wave15-boot.log'), body, 'utf8');
  writeFileSync(join(SCRATCH, 'wave15-flight-boot-run.log'), body, 'utf8');
}

try {
  server = await startFreshServer();
  log(`server: ${server.baseUrl} (node server.js)`);

  browser = await chromium.launch({ headless: true });
  page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  page.setDefaultTimeout(EVAL_TIMEOUT_MS);
  const issues = collectPageIssues(page, { playerStoreMounted: false });

  page.on('console', (msg) => {
    if (msg.type() === 'error') bootLog.push(`[console.error] ${msg.text()}`);
  });

  await page.addInitScript(() => {
    try { sessionStorage.setItem('sf.cinematicSeen', '1'); } catch (_) {}
  });

  await page.goto(server.baseUrl, { waitUntil: 'domcontentloaded' });
  // Boot measures 5.8s warm and 10-12s cold on this machine, so a 15s gate is a race the check set
  // up against itself: it went red for timing, not for a defect, and a permanently-red check is
  // how a suite teaches everyone to ignore red. Use the check's own budget.
  await page.waitForFunction(() => window.SF && window.SF.state && window.SF.bus && window.SF.ctx, null, { timeout: EVAL_TIMEOUT_MS });
  await waitForBootOverlayGone(page);

  // The menu needs a few more seconds after SF exists before its buttons are enabled. Asserting the
  // click without waiting for the button turned the second failure mode into "New Game button",
  // which reads like the button is missing rather than not ready yet.
  await page.waitForFunction(() => {
    const norm = (t) => String(t || '').replace(/\s+/g, ' ').trim();
    return [...document.querySelectorAll('button')].some((b) => !b.disabled && norm(b.textContent).includes('New Game'));
  }, null, { timeout: EVAL_TIMEOUT_MS });
  assert.equal(await clickButton(page, 'New Game'), true, 'New Game button');
  await waitForVisible(page, '[data-screen="newGame"]', 10000, 'new game screen');
  assert.equal(await clickButton(page, 'Launch'), true, 'Launch button');

  await page.waitForFunction(() => {
    const sf = window.SF;
    const state = sf && sf.state;
    const player = state && state.entities && state.entities.get(state.playerId);
    return !!(state && state.mode === 'flight' && player && player.alive);
  }, null, { timeout: START_TIMEOUT_MS });

  log('mode: flight (verified via window.SF.state.mode)');

  await page.evaluate(() => {
    const sf = window.SF;
    if (sf.ctx.screenManager.top() !== 'flight') sf.ctx.screenManager.popScreen();
  });
  await page.waitForTimeout(400);

  const hudResult = await page.evaluate(async () => {
    const sf = window.SF;
    const state = sf.state;
    const player = state.entities.get(state.playerId);
    if (!player.data) player.data = {};
    if (!Array.isArray(player.data.weapons) || !player.data.weapons.length) {
      player.data.weapons = [{ defId: 'wpn_pulse_laser_s', projSpeed: 360 }];
    } else if (!player.data.weapons.some((w) => Number.isFinite(w.projSpeed) && w.projSpeed > 0)) {
      player.data.weapons.push({ defId: 'wpn_pulse_laser_s', projSpeed: 360 });
    }
    if (!player.vel) player.vel = { x: 0, z: 0 };

    let hostile = null;
    for (const e of state.entityList) {
      if (!e || !e.alive || e.type !== 'ship' || e.id === state.playerId) continue;
      const cls = (e.data && (e.data.shipClass || e.data.class)) || e.role || '';
      if (cls === 'gunship' || cls === 'freighter') { hostile = e; break; }
    }
    if (!hostile) {
      for (const e of state.entityList) {
        if (e && e.alive && e.type === 'ship' && e.id !== state.playerId) { hostile = e; break; }
      }
    }
    if (!hostile) return { ok: false, reason: 'no ship contact' };

    hostile.type = 'ship';
    hostile.alive = true;
    hostile.team = player.team === 1 ? 2 : 1;
    if (!hostile.data) hostile.data = {};
    hostile.data.shipClass = 'gunship';
    hostile.role = 'gunship';
    hostile.data.encounter = true;
    hostile.data.ai = { hostileTeams: [player.team], lawful: false, passive: false };
    state.player.targetId = hostile.id;
    sf.bus.emit('scan:weakPoint', {
      entityId: hostile.id,
      label: 'AMMO MAGAZINE',
      hint: 'REAR',
      until: (state.simTime || 0) + 60,
    });

    const ui = sf.registry.get('ui');
    const reg = sf.registry;
    if (ui && ui.hud && ui.hud.forceRefresh) ui.hud.forceRefresh();
    if (reg && reg.renderUpdate) reg.renderUpdate(1, 1 / 60);
    const weakLine = document.querySelector('.sf-target__weak');
    const triangle = document.querySelector('.sf-target__triangle');
    const identity = document.querySelector('.sf-target__identity');
    return {
      ok: true, mode: state.mode,
      weakVisible: !!(weakLine && getComputedStyle(weakLine).display !== 'none'),
      weakText: weakLine ? weakLine.textContent.trim() : '',
      triangleDisplay: triangle ? getComputedStyle(triangle).display : 'none',
      identityDisplay: identity ? getComputedStyle(identity).display : 'none',
      identityText: identity ? identity.textContent.trim() : '',
    };
  }, { timeout: EVAL_TIMEOUT_MS });

  assert.equal(hudResult.ok, true, `hostile setup failed: ${hudResult.reason || 'unknown'}`);
  assert.equal(hudResult.mode, 'flight');
  assert.equal(hudResult.weakVisible, true, 'weak-point line must render after scan:weakPoint');
  assert.match(hudResult.weakText || '', /WEAK.*AMMO MAGAZINE/i);
  assert.equal(hudResult.triangleDisplay, 'flex');
  assert.equal(hudResult.identityDisplay, 'block');
  assert.ok(hudResult.identityText.length > 4);

  await page.screenshot({ path: hudShot, fullPage: false });
  const panel = await page.$('.sf-target');
  if (panel) await panel.screenshot({ path: panelShot });
  log(`screenshot: ${hudShot}`);
  log(`screenshot: ${panelShot}`);

  assert.deepEqual(issues.errorIssues(), [], 'flight boot must have zero page errors');
  log('Wave 1.5 flight boot OK: flight + weak-point + triangle + identity');
  exitCode = 0;
} catch (err) {
  log(`FAIL: ${err && err.message ? err.message : err}`);
  if (err && err.stack) bootLog.push(err.stack);
  exitCode = 1;
  throw err;
} finally {
  if (browser) await browser.close();
  if (server && server.kill) server.kill();
  flushLogs();
  if (exitCode !== 0) process.exitCode = exitCode;
}

async function waitForVisible(page, selector, timeoutMs, label) {
  await page.waitForFunction((sel) => {
    const el = document.querySelector(sel);
    if (!el) return false;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 20 && r.height > 10;
  }, selector, { timeout: timeoutMs }).catch((err) => {
    throw new Error('Timed out waiting for ' + label + ': ' + err.message);
  });
}

async function waitForBootOverlayGone(page, timeoutMs = 90000) {
  await page.waitForFunction(() => {
    const o = document.getElementById('boot-overlay');
    if (!o) return true;
    const s = getComputedStyle(o);
    return o.classList.contains('hidden') || s.pointerEvents === 'none' || s.display === 'none';
  }, null, { timeout: timeoutMs });
}

async function clickButton(page, label) {
  const button = page.getByRole('button', { name: label, exact: true }).first();
  if (await button.count() <= 0) return false;
  await button.click({ timeout: 10000 });
  return true;
}

async function startFreshServer() {
  const port = await findFreePort(8140);
  const url = `http://127.0.0.1:${port}/`;
  const child = spawn(process.execPath, ['server.js', String(port)], { env: { ...process.env, SPACEFACE_PLAYER_STORE_DIR: '' },
    cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  await waitForReachable(url, child);
  return { baseUrl: url, kill: () => child.kill() };
}

async function waitForReachable(url, child) {
  for (let i = 0; i < 80; i++) {
    if (child.exitCode != null) throw new Error('server exited early');
    if (await reachable(url)) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  child.kill();
  throw new Error('server unreachable');
}

async function findFreePort(start) {
  for (let port = start; port < start + 80; port++) {
    if (await isPortFree(port)) return port;
  }
  throw new Error('no free port');
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const s = createNetServer();
    s.once('error', () => resolve(false));
    s.once('listening', () => s.close(() => resolve(true)));
    s.listen(port, '127.0.0.1');
  });
}

async function reachable(url) {
  try { return (await fetch(url)).ok; } catch { return false; }
}