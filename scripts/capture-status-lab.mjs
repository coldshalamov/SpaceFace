#!/usr/bin/env node
// One browser, one asset/program warm-up, all eight stills. Software WebGL is for inspection.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { loadPlaywright } from './lib/load-playwright.mjs';
import { startFreshServer } from './capture-ui-matrix.mjs';
import { STATUS_LAB_PRESETS, resolveStatusLabPreset } from '../src/render/statusLab.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const OUTPUT = path.join(ROOT, '.devshots', 'pro-status-fire');
const DEADLINE_MS = 180_000;
process.env.SPACEFACE_PLAYER_STORE_DIR = '';
mkdirSync(OUTPUT, { recursive: true });
const started = performance.now();
const { chromium } = await loadPlaywright();
const server = await startFreshServer();
let browser;
const errors = [];
const frames = [];
const remaining = () => Math.max(1, DEADLINE_MS - (performance.now() - started));
try {
  browser = await chromium.launch({ headless: true,
    ...(process.env.SPACEFACE_CHROMIUM_PATH ? { executablePath: process.env.SPACEFACE_CHROMIUM_PATH } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  page.on('pageerror', error => errors.push(error.message));
  const first = resolveStatusLabPreset(STATUS_LAB_PRESETS[0]);
  await page.goto(`${server.baseUrl}status-lab.html?preset=${first.name}&t=${first.time}`, { waitUntil: 'domcontentloaded', timeout: remaining() });
  await page.waitForFunction(() => globalThis.__STATUS_LAB__?.ready || globalThis.__STATUS_LAB_ERROR__, null, { timeout: remaining() });
  const bootError = await page.evaluate(() => globalThis.__STATUS_LAB_ERROR__ || null);
  if (bootError) throw new Error(bootError);
  for (const name of STATUS_LAB_PRESETS) {
    const preset = resolveStatusLabPreset(name);
    // select updates the actual preset URL and advances the same cached render stack; reloading
    // eight contexts would spend the capture budget recompiling identical programs.
    await page.evaluate(async ({ name, time }) => globalThis.__STATUS_LAB__.select(name, time), preset);
    const report = await page.evaluate(() => globalThis.__STATUS_LAB__.report());
    if (report.preset !== name || !report.held) throw new Error(`Preset did not hold: ${name}`);
    await page.screenshot({ path: path.join(OUTPUT, `${name}.png`), timeout: remaining() });
    frames.push({ name, file: `${name}.png`, url: page.url(), ...report });
    console.log(`${name}: tick ${report.tick}, ${report.time.toFixed(2)} s, 1920x1080`);
  }
  if (errors.length) throw new Error(errors.join('\n'));
  const elapsedMs = performance.now() - started;
  if (elapsedMs >= DEADLINE_MS) throw new Error(`Capture exceeded three minutes: ${(elapsedMs / 1000).toFixed(1)} s`);
  writeFileSync(path.join(OUTPUT, 'capture-report.json'), JSON.stringify({
    frames, elapsedSeconds: elapsedMs / 1000, rendering: 'SwiftShader; visual inspection only',
  }, null, 2) + '\n');
  console.log(`Captured ${frames.length} presets in ${(elapsedMs / 1000).toFixed(1)} s. No frame-time performance claim.`);
} finally {
  await browser?.close().catch(() => {});
  server.kill();
}
