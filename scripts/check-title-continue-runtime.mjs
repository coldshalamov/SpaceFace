#!/usr/bin/env node
// check-title-continue-runtime.mjs - browser smoke for title-screen Continue trust.
//
// Boots the canonical player URL with a seeded SFS campaign, verifies Continue is enabled with the
// latest-slot context visible on the title screen, and verifies the button emits game:load with the
// same concrete slot shown to the player.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer as createNetServer } from 'node:net';
import { fileURLToPath } from 'node:url';

import { collectPageIssues } from './lib/browser-issues.mjs';
import { loadPlaywright } from './lib/load-playwright.mjs';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import { campaignIo } from '../src/save/store/saveIoWorker.js';
import { probeStore, seedSettings } from './lib/probeSaves.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const { chromium } = await loadPlaywright();
const PLAYER_STORE_DIR = mkdtempSync(join(tmpdir(), 'sf-title-continue-'));

let server = null;
let browser = null;

try {
  server = await startFreshServer();
  // Ask for the machine's real GPU (same flags as capture-kit.mjs). Plain headless pins SwiftShader,
  // which has no KHR_parallel_shader_compile and by 2026-09 booted the title past the 30 s budget
  // below on this machine even before the kit title landed; with ANGLE/D3D11 the same boot reaches
  // window.SF.ctx in ~5 s. Machines without a GPU still fall back to SwiftShader.
  browser = await chromium.launch({ headless: true, args: ['--use-gl=angle', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const issues = collectPageIssues(page);
  await page.addInitScript(() => sessionStorage.setItem('sf.cinematicSeen', '1'));
  const store = probeStore(PLAYER_STORE_DIR);
  await seedSettings(PLAYER_STORE_DIR, {
    version: 1, updatedAt: '2026-06-27T12:00:00.000Z',
    settings: { accessibility: { motionPreference: 'system', firstLightOffered: true, firstLightChoice: 'kept' } },
  });
  const index = {
    quick: {
      slot: 'quick',
      savedAt: '2026-06-27T12:00:00.000Z',
      playtimeS: 420,
      credits: 5000,
      sectorName: 'Helios Reach',
      shipName: 'ship_kestrel',
      objectiveSummary: 'Story: Follow the anomaly',
      version: CURRENT_VERSION,
    },
    3: {
      slot: '3',
      savedAt: '2026-06-27T13:15:00.000Z',
      playtimeS: 3660,
      credits: 12345,
      sectorName: 'Tethys Gate',
      shipName: 'ship_pelican',
      objectiveSummary: 'Route: Tethys Trade Hub - Provisions',
      version: CURRENT_VERSION,
    },
  };
  for (const [slot, meta] of Object.entries(index)) {
    const savedAt = meta.savedAt;
    const envelope = {
      fmt: 'spaceface-save',
      version: CURRENT_VERSION,
      savedAt,
      playtimeS: meta.playtimeS,
      slot,
      data: {
        meta: { seed: 47, playtimeS: meta.playtimeS, createdAt: savedAt, lastSavedAt: savedAt },
        player: { credits: meta.credits, ownedShips: [], activeShipIndex: 0 },
        cargo: { items: {}, capVolume: 40, capMass: 60 },
        economy: {},
        factions: {},
        world: { currentSectorId: 'sector_helios_prime', fuel: { current: 100, max: 100 } },
        entities: {
          player: {
            type: 'ship', alive: true, pos: { x: 0, z: 0 }, data: { defId: meta.shipName },
            hull: 120, hullMax: 120, shield: 40, shieldMax: 40, cap: 140, capMax: 140,
          },
          persistent: [], simTime: 0, tick: 0,
        },
        missions: { boards: {}, active: [], completedLog: [], nextId: 1, story: { beatIndex: 0 } },
        automation: {},
        crafting: { queues: {} },
        settings: {},
      },
    };
    const { data, ...descriptor } = envelope;
    const result = await campaignIo(store, {
      op: 'write', campaignId: 'title', slot, data, descriptor, card: meta, options: {},
    });
    assert.equal(result.ok, true, result.reason);
  }

  await page.goto(server.baseUrl, { waitUntil: 'domcontentloaded' });
  assert.equal(new URL(page.url()).search, '', 'title Continue probe must use the canonical root URL with no query flags');
  // Headless boot is roughly TWICE as slow as a real GPU here, and not because the game is slow:
  // SwiftShader does not expose KHR_parallel_shader_compile, so THREE compiles every program
  // serially on the main thread. Measured on this machine: window.SF.ctx ready at 11,977 ms
  // headless against this 15,000 ms budget — an 80% margin that any load at all tips over, and
  // it did, intermittently, across five checks. A real GPU HAS the extension (verified), so
  // this is an environment allowance, not a behavioural assertion being loosened. Everything
  // these checks actually assert happens after boot and is untouched.
  await page.waitForFunction(() => window.SF && window.SF.state && window.SF.bus && window.SF.ctx, null, { timeout: 30000 });
  await waitForVisible(page, '[data-screen="mainMenu"]', 45000, 'main menu');
  await page.waitForFunction(() => {
    const summary = document.querySelector('[data-screen="mainMenu"] .sf-menu-save-summary');
    return !!(summary && summary.classList.contains('has-save'));
  }, null, { timeout: 45000 });
  const continueButton = page.locator('[data-screen="mainMenu"]').getByRole('button', { name: 'Continue', exact: true });
  await continueButton.waitFor({ state: 'visible', timeout: 10000 });

  const report = await page.evaluate(() => {
    const text = (sel) => (document.querySelector(sel)?.textContent || '').replace(/\s+/g, ' ').trim();
    // The Adventure door carries the save: `.sf-menu-save-summary` is the door's own line (ship ·
    // place · time played), and the full record (slot, objective, credits) is the button's hover
    // title. The eyebrow now only holds the standing status line.
    const summary = document.querySelector('[data-screen="mainMenu"] .sf-menu-save-summary');
    const rect = summary ? summary.getBoundingClientRect().toJSON() : null;
    return {
      summaryHasSave: !!summary && summary.classList.contains('has-save'),
      line: text('[data-screen="mainMenu"] .sf-menu-save-summary'),
      lineRect: rect,
    };
  });

  assert.equal(report.summaryHasSave, true, 'title summary should render occupied-save styling');
  assert.equal(await continueButton.isEnabled(), true, 'Continue should be enabled when the campaign has an occupied slot');
  assert(report.lineRect && report.lineRect.width > 20 && report.lineRect.height > 10,
    'the Continue door line should be visible on the title screen');
  assert.match(report.line, /Tethys Gate/, 'the door line should show latest save sector context');
  assert.match(report.line, /Pelican/, 'the door line should show latest save ship context');
  assert.match(report.line, /1h 1m/, 'the door line should show latest save playtime context');
  const continueTitle = await continueButton.getAttribute('title') || '';
  assert.match(continueTitle, /Slot 3/, 'Continue tooltip should match the resolved latest save (newest occupied slot)');
  assert.match(continueTitle, /Route: Tethys Trade Hub - Provisions/, 'the tooltip should show latest save objective context');
  assert.match(continueTitle, /12,345 cr/i, 'the tooltip should show latest save credit context');

  await page.evaluate(() => {
    const sf = window.SF;
    const originalEmit = sf.bus.emit.bind(sf.bus);
    window.__sfContinueProbe = [];
    sf.bus.emit = (name, payload) => {
      window.__sfContinueProbe.push({ name, payload });
      if (name === 'game:load') return true;
      return originalEmit(name, payload);
    };
  });

  await continueButton.click({ timeout: 10000 });
  const emitted = await page.waitForFunction(() =>
    (window.__sfContinueProbe || []).some((e) => e.name === 'game:load'),
  null, { timeout: 30000 }).then(() => page.evaluate(() =>
    (window.__sfContinueProbe || []).find((e) => e.name === 'game:load')
  ));

  assert.equal(emitted.payload && emitted.payload.slot, 'title:3',
    'Continue should emit the concrete slot shown in the title summary');
  assert.notEqual(emitted.payload && emitted.payload.slot, 'latest',
    'Continue should not ask a second latest resolver to reinterpret the visible summary');

  const latest = await store.campaign('title').read('3');
  assert.equal(emitted.payload.savedAt, latest.header.savedAt, 'Continue must use the displayed revision');
  assert.deepEqual(issues.errorIssues(), [], 'title Continue runtime probe should not record page errors');
  console.log('Title Continue runtime OK: isolated SFS campaign, latest-save summary and concrete load intent.');
} finally {
  if (browser) await browser.close();
  if (server && server.kill) server.kill();
  try { rmSync(PLAYER_STORE_DIR, { recursive: true, force: true }); } catch (_) {}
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

async function startFreshServer() {
  const port = await findFreePort(8130);
  const url = `http://127.0.0.1:${port}/`;
  const child = spawnProbeServer(port);
  await waitForReachable(url, child);
  return { baseUrl: url, kill: () => child.kill() };
}

function spawnProbeServer(port) {
  const child = spawn(process.execPath, ['server.js', String(port)], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    env: { ...process.env, SPACEFACE_PLAYER_STORE_DIR: PLAYER_STORE_DIR },
  });
  let output = '';
  const capture = (chunk) => { output = (output + String(chunk)).slice(-4000); };
  child.stdout.on('data', capture);
  child.stderr.on('data', capture);
  child.probeOutput = () => output.trim();
  return child;
}

async function waitForReachable(url, child) {
  for (let i = 0; i < 80; i++) {
    if (child.exitCode != null) {
      throw new Error(`Dev server exited before becoming reachable at ${url}\n${child.probeOutput ? child.probeOutput() : ''}`);
    }
    if (await reachable(url)) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  child.kill();
  throw new Error('Dev server did not become reachable at ' + url);
}

async function findFreePort(start) {
  for (let port = start; port < start + 80; port++) {
    if (await isPortFree(port)) return port;
  }
  throw new Error('No free local port found for title Continue runtime check');
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const server = createNetServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => server.close(() => resolve(true)));
    server.listen(port, '127.0.0.1');
  });
}

async function reachable(url) {
  try {
    const res = await fetch(url, { method: 'GET' });
    return !!res.ok;
  } catch (_) {
    return false;
  }
}
