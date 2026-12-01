#!/usr/bin/env node
// One browser and one asset/program warm-up; fixed-tick filmstrips of the real power owners.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { PNG } from 'pngjs';
import { loadPlaywright } from './lib/load-playwright.mjs';
import { startFreshServer } from './capture-ui-matrix.mjs';
import { STATUS_LAB_PRESETS, POWER_LAB_PRESETS, POWER_FILMSTRIP_OFFSETS, resolveStatusLabPreset } from '../src/render/statusLab.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const option = prefix => args.find(arg => arg.startsWith(prefix))?.slice(prefix.length);
const POWER_OUTPUT = path.resolve(ROOT, option('--output=') || '.devshots/pro-powers');
const STATUS_OUTPUT = path.join(ROOT, '.devshots', 'pro-status-fire');
const DEADLINE_MS = 300_000;
const WIDTH = 1920, HEIGHT = 1080;
const names = option('--presets=')?.split(',') || [...(args.includes('--powers-only') ? [] : STATUS_LAB_PRESETS), ...POWER_LAB_PRESETS];
process.env.SPACEFACE_PLAYER_STORE_DIR = '';
mkdirSync(POWER_OUTPUT, { recursive: true });
mkdirSync(STATUS_OUTPUT, { recursive: true });
const started = performance.now();
const { chromium } = await loadPlaywright();
const server = await startFreshServer();
let browser;
const errors = [], presets = [], measurements = [];
let bombFlash = null;
const remaining = () => Math.max(1, DEADLINE_MS - (performance.now() - started));
function writeReport({ complete = false, error = null } = {}) {
  writeFileSync(path.join(POWER_OUTPUT, 'capture-report.json'), JSON.stringify({
    complete, error, presets, measurements, bombFlash, elapsedSeconds: (performance.now() - started) / 1000,
    rendering: 'SwiftShader; visual inspection only',
    frameWidth: WIDTH, frameHeight: HEIGHT, offsets: POWER_FILMSTRIP_OFFSETS,
  }, null, 2) + '\n');
}
try {
  browser = await chromium.launch({ headless: true,
    ...(process.env.SPACEFACE_CHROMIUM_PATH ? { executablePath: process.env.SPACEFACE_CHROMIUM_PATH } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
  page.on('pageerror', error => errors.push(error.message));
  const captureSession = await page.context().newCDPSession(page);
  async function captureFrame() {
    let timer;
    try {
      const result = await Promise.race([
        captureSession.send('Page.captureScreenshot', { format: 'png', fromSurface: true,
          captureBeyondViewport: false, optimizeForSpeed: true }),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Capture exceeded its five-minute deadline')), remaining()); }),
      ]);
      return Buffer.from(result.data, 'base64');
    } finally { clearTimeout(timer); }
  }
  const first = resolveStatusLabPreset(names[0]);
  await page.goto(`${server.baseUrl}status-lab.html?preset=${first.name}&t=${first.time}`, { waitUntil: 'domcontentloaded', timeout: remaining() });
  await page.waitForFunction(() => globalThis.__STATUS_LAB__?.ready || globalThis.__STATUS_LAB_ERROR__, null, { timeout: remaining() });
  const bootError = await page.evaluate(() => globalThis.__STATUS_LAB_ERROR__ || null);
  if (bootError) throw new Error(bootError);
  for (const name of names) {
    const preset = resolveStatusLabPreset(name), power = preset.kind === 'power';
    const frames = [], offsets = power ? POWER_FILMSTRIP_OFFSETS : [0];
    const sheet = power ? new PNG({ width: WIDTH * 3, height: HEIGHT * 2 }) : null;
    for (let i = 0; i < offsets.length; i++) {
      const time = preset.time + offsets[i];
      await page.evaluate(async ({ name, time }) => globalThis.__STATUS_LAB__.select(name, time, { reuse: true }), { name, time });
      const report = await page.evaluate(() => globalThis.__STATUS_LAB__.report());
      if (report.preset !== name || !report.held) throw new Error(`Preset did not hold: ${name}`);
      const buffer = await captureFrame();
      const png = PNG.sync.read(buffer);
      if (png.width !== WIDTH || png.height !== HEIGHT) throw new Error(`Wrong capture dimensions: ${name}`);
      let nearWhite = 0;
      for (let p = 0; p < png.data.length; p += 4) if (png.data[p] >= 240 && png.data[p + 1] >= 240 && png.data[p + 2] >= 240) nearWhite++;
      if (sheet) PNG.bitblt(png, sheet, 0, 0, WIDTH, HEIGHT, (i % 3) * WIDTH, Math.floor(i / 3) * HEIGHT);
      else writeFileSync(path.join(STATUS_OUTPUT, `${name}.png`), buffer);
      frames.push({ offset: offsets[i], time, nearWhiteFraction: nearWhite / (WIDTH * HEIGHT), ...report });
    }
    if (sheet) writeFileSync(path.join(POWER_OUTPUT, `${name}.png`), PNG.sync.write(sheet, { colorType: 2, deflateLevel: 3 }));
    presets.push({ name, file: `${name}.png`, width: sheet ? WIDTH * 3 : WIDTH, height: sheet ? HEIGHT * 2 : HEIGHT, frames });
    console.log(`${name}: ${frames.length} frames, ${sheet ? '5760x2160' : '1920x1080'}, ${((performance.now() - started) / 1000).toFixed(1)} s elapsed`);
    writeReport();
    if (name === 'bomb-detonate' && !args.includes('--skip-counts')) {
      await page.evaluate(async ({ name, time }) => globalThis.__STATUS_LAB__.select(name, time), { name, time: preset.time });
      bombFlash = await page.evaluate(() => globalThis.__STATUS_LAB__.measureFlash(19));
      writeReport();
      if (bombFlash.maxNearWhiteFraction > 0.15 || bombFlash.maxNearWhiteSeconds > 0.2) {
        throw new Error(`Bomb near-white limit failed: ${JSON.stringify(bombFlash)}`);
      }
    }
    if (power && !args.includes('--skip-counts')) {
      for (const density of [1, 50]) {
        await page.evaluate(async ({ name, time, density }) => globalThis.__STATUS_LAB__.select(name, time, { density }), { name, time: preset.time + 0.1, density });
        const counts = await page.evaluate(() => globalThis.__STATUS_LAB__.measure({ restoreFrame: false }));
        measurements.push({ name, density, ...counts });
        writeReport();
      }
    }
  }
  if (errors.length) throw new Error(errors.join('\n'));
  const elapsedMs = performance.now() - started;
  if (elapsedMs >= DEADLINE_MS) throw new Error(`Capture exceeded five minutes: ${(elapsedMs / 1000).toFixed(1)} s`);
  writeReport({ complete: true });
  console.log(`Captured ${presets.length} presets in ${(elapsedMs / 1000).toFixed(1)} s. No frame-time performance claim.`);
} catch (error) { writeReport({ error: error.stack || error.message }); throw error;
} finally { await browser?.close().catch(() => {}); server.kill(); }
