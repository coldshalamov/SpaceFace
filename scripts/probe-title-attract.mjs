#!/usr/bin/env node
// probe-title-attract.mjs — the held title on the real route, not the bench.
//
// CX-131 (2026-12-02): the title's authored still is the picture. The Foundry hall still
// assembles behind it, one warm-up frame compiles its programs, and then the covered replay
// stops drawing. This probe boots the dev screen route and asks:
//
//   1. The title requests `title-attract` immediately.
//   2. The hall is assembled (`live`, `hullDrawn`) behind a still at opacity 1.
//   3. After the warm-up frame, the covered stage's draw count stays flat.
//   4. The still is still the picture twelve seconds after arrival.
//   5. Picking a menu verb tears the stage down.
//
// Output: .devshots/title-attract/*.png + a console verdict. Exit 1 on any failed gate.

import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

import { loadPlaywright } from './lib/load-playwright.mjs';
import { startFreshServer } from './capture-ui-matrix.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const OUT_DIR = path.join(ROOT, '.devshots', 'title-attract');
const IDLE_WAIT_MS = 1_000;    // TITLE-ATTRACT-1 arms immediately; this only gives the request a frame.
const ARM_TIMEOUT_MS = 90_000; // tape decode + GLB loads + pipeline compile on SwiftShader.
const TEARDOWN_TIMEOUT_MS = 30_000;

// Browser test servers must never mount the real shared save drawer (§ AGENTS.md).
process.env.SPACEFACE_PLAYER_STORE_DIR = '';

const failures = [];
function check(name, ok, detail = '') {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures.push(name);
}

const { chromium } = await loadPlaywright();
const server = await startFreshServer();
mkdirSync(OUT_DIR, { recursive: true });

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const consoleErrors = [];
page.on('pageerror', (error) => consoleErrors.push(`pageerror: ${error.message}`));
page.on('console', (msg) => {
  if (msg.type() !== 'error') return;
  const text = msg.text();
  if (text.includes('__spaceface_player_store')) return; // isolated store: expected 404
  // The same 404 surfaces as a bare "Failed to load resource" — the URL is on the location.
  const loc = msg.location && msg.location() ? String(msg.location().url || '') : '';
  if (loc.includes('__spaceface_player_store')) return;
  consoleErrors.push(text);
});
page.on('response', (response) => {
  if (response.status() < 400) return;
  const url = response.url();
  if (url.includes('spaceface-release-build.json') || url.endsWith('favicon.ico')) return;
  if (url.includes('__spaceface_player_store')) return; // isolated store: expected 404
  consoleErrors.push(`HTTP ${response.status()} ${url.replace(server.baseUrl, '/')}`);
});

const stageReport = () => page.evaluate(() => (globalThis.__SF_UI_STAGE__ ? globalThis.__SF_UI_STAGE__() : null));
const stageDataset = () => page.evaluate(() => {
  const el = document.querySelector('[data-screen="mainMenu"]');
  return el ? {
    attract: el.dataset.attract || null,
    kStage: el.dataset.kStage || null,
    kReady: el.dataset.kReady || null,
  } : null;
});

try {
  // domcontentloaded waits on deferred module scripts — a cold server.js plus a busy disk can
  // push it past the default 30s on this machine even though the page is healthy.
  await page.goto(`${server.baseUrl}?dev=screen:mainMenu`, { waitUntil: 'domcontentloaded', timeout: 120_000 });

  // ------------------------------------------------------------- arrival: the authored poster
  // The live fight is the normal title picture now. uiStage keeps the painted plate up until
  // the replacement scene has compiled, so the first observable frame is still the poster.
  await page.waitForSelector('[data-screen="mainMenu"]', { timeout: 60_000 });
  await page.screenshot({ path: path.join(OUT_DIR, 'arrival-poster.png') });
  let arrival = await stageReport();
  console.log('arrival stage:', JSON.stringify(arrival));
  check('the title requests the live Foundry fight immediately', !!(arrival && arrival.scene === 'title-attract'),
    `saw ${arrival && arrival.scene}/${arrival && arrival.status}`);

  // ------------------------------------------------------------- idle window: the hall arms
  // CX-131 step 1: the authored still is held at full opacity. The Foundry hall still assembles
  // behind it (so the run can claim it), but the live replay is not the picture.
  const arrivalAt = Date.now();
  const arrivalDs = await stageDataset();
  console.log('arrival dataset:', JSON.stringify(arrivalDs));
  await page.waitForTimeout(IDLE_WAIT_MS);
  let armed = null;
  const armStart = Date.now();
  while (Date.now() - armStart < ARM_TIMEOUT_MS) {
    armed = await stageReport();
    if (armed && armed.scene === 'title-attract' && armed.live === true && armed.hullDrawn === true) break;
    await page.waitForTimeout(750);
  }
  const armedDs = await stageDataset();
  const plateOpacity = () => page.evaluate(() => {
    const plate = document.querySelector('[data-screen="mainMenu"] .k-world--plate');
    return plate ? getComputedStyle(plate).opacity : null;
  });
  const armedOpacity = await plateOpacity();
  console.log('armed stage:', JSON.stringify(armed), 'dataset:', JSON.stringify(armedDs), 'plate:', armedOpacity);
  check('idle window requests the Foundry hall', !!(armed && armed.scene === 'title-attract'));
  check('the hall is assembled behind the still', !!(armed && armed.live === true && armed.hullDrawn === true));
  check('the authored still is the title picture', !!(armedDs && armedDs.attract === '1' && armedOpacity === '1'),
    `attract=${armedDs && armedDs.attract} opacity=${armedOpacity}`);

  // CX-131 step 2: once the warm-up frame has compiled, the covered replay must stop drawing.
  const framesAtArm = armed ? armed.frames : 0;
  await page.waitForTimeout(5_000);
  const afterCover = await stageReport();
  check('the covered stage stops drawing', !!(afterCover && afterCover.frames === framesAtArm),
    `frames ${framesAtArm} -> ${afterCover && afterCover.frames}`);

  check('one WebGL context', !!(armed && armed.contexts === 1));

  // The still is still the picture twelve seconds after arrival.
  const untilTwelve = Math.max(0, 12_000 - (Date.now() - arrivalAt));
  if (untilTwelve > 0) await page.waitForTimeout(untilTwelve);
  const twelveOpacity = await plateOpacity();
  const twelveDs = await stageDataset();
  await page.screenshot({ path: path.join(OUT_DIR, 'still-12s.png') });
  check('the still is visible twelve seconds after arrival',
    twelveOpacity === '1' && !!(twelveDs && twelveDs.attract === '1'),
    `opacity=${twelveOpacity} attract=${twelveDs && twelveDs.attract}`);

  // ------------------------------------------------------------- teardown: a verb ends the show
  await page.click('[data-action="settings"]', { timeout: 10_000 });
  let torn = null;
  const tearStart = Date.now();
  while (Date.now() - tearStart < TEARDOWN_TIMEOUT_MS) {
    torn = await stageReport();
    if (torn && torn.live !== true && torn.scene !== 'title-attract') break;
    await page.waitForTimeout(500);
  }
  console.log('after pick:', JSON.stringify(torn));
  check('picking a menu verb releases the fight', !!(torn && torn.live !== true && torn.scene !== 'title-attract'));
} finally {
  await browser.close().catch(() => {});
  server.kill();
}

if (consoleErrors.length) {
  console.log('\npage errors / failed requests:');
  for (const line of consoleErrors.slice(0, 20)) console.log(`  ${line}`);
}
check('no page errors during the live title', consoleErrors.length === 0);

console.log(failures.length ? `\nPROBE FAILED: ${failures.join('; ')}` : '\nprobe passed — live title verified on the real route');
process.exit(failures.length ? 1 : 0);

function readPng(file) {
  return PNG.sync.read(readFileSync(file));
}

function diffPngs(a, b) {
  const pa = readPng(a); const pb = readPng(b);
  if (pa.width !== pb.width || pa.height !== pb.height) return 1;
  let moved = 0;
  const total = pa.width * pa.height;
  for (let i = 0; i < pa.data.length; i += 4) {
    const d = Math.abs(pa.data[i] - pb.data[i]) + Math.abs(pa.data[i + 1] - pb.data[i + 1]) + Math.abs(pa.data[i + 2] - pb.data[i + 2]);
    if (d > 24) moved++;
  }
  return moved / total;
}

function colorBuckets(file) {
  const png = readPng(file);
  const buckets = new Set();
  for (let i = 0; i < png.data.length; i += 16) { // sample every 4th pixel
    buckets.add((png.data[i] >> 4) << 8 | (png.data[i + 1] >> 4) << 4 | (png.data[i + 2] >> 4));
  }
  return buckets.size;
}
