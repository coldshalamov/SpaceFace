#!/usr/bin/env node
// Behavior smoke-walk for the dev-only NPU VFX playground. This mounts the real
// page without booting the game and exercises every playground control. It does
// not require an NPU; WebNN hardware operation is checked separately by lab:npu.
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { startBenchServer } from './lib/benchServer.mjs';
import { loadPlaywright } from './lib/load-playwright.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const SHOT = path.join(ROOT, '.devshots/npu-playground-ui-walk.png');
const CONTROL_IDS = [
  'device-select', 'mode-select', 'preview-mode', 'handoff-select', 'upscale-select',
  'scale-slider', 'source-scale-toggle', 'cadence-slider', 'sharpen-slider', 'glow-slider', 'grade-slider',
  'blend-slider', 'ghost-slider', 'haze-slider', 'chroma-slider', 'corrupt-slider',
  'scanline-slider', 'scanner-slider', 'autopilot-toggle', 'photo-toggle',
  'action-slider', 'speed-slider', 'zoom-slider', 'bloom-slider', 'reset-sim',
];

let server;
let browser;
let failed = null;
try {
  server = await startBenchServer();
  const { chromium } = await loadPlaywright();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error?.stack || error?.message || String(error)));
  await page.goto(`${server.baseUrl}npu-playground.html`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  await page.waitForSelector('#preview-canvas', { timeout: 15_000 });
  await page.waitForTimeout(1800);
  await page.locator('.advanced-panel summary').click();

  for (const id of CONTROL_IDS) {
    const control = page.locator(`#${id}`);
    assert.equal(await control.count(), 1, `missing control #${id}`);
    assert.ok(await control.isVisible(), `control #${id} is not visible`);
    assert.ok(await control.isEnabled(), `control #${id} is not enabled`);
  }
  assert.equal(await page.locator('a[href="./graphics-lab.html"]').count(), 1, 'missing graphics lab link');
  assert.equal(await page.locator('a[href="./npu-lab.html"]').count(), 2, 'missing measurement bench links');

  async function setRange(id, value) {
    await page.locator(`#${id}`).evaluate((el, next) => {
      el.value = String(next);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, value);
  }
  async function text(id) {
    return page.locator(`#${id}`).textContent();
  }
  function samplePreview() {
    return page.evaluate(() => {
      const canvas = document.getElementById('preview-canvas');
      const ctx = canvas.getContext('2d');
      const data = ctx.getImageData(0, 0, 64, 64).data;
      let sum = 0;
      for (let i = 0; i < data.length; i += 17) sum = (sum + data[i] * (i + 3)) % 1_000_000_007;
      return sum;
    });
  }

  const firstSample = await samplePreview();
  await page.waitForTimeout(420);
  const secondSample = await samplePreview();
  assert.notEqual(secondSample, firstSample, 'preview canvas is not animating');

  await page.locator('#scale-slider').focus();
  const scaleBeforeKeys = Number(await page.locator('#scale-slider').inputValue());
  await page.keyboard.press('ArrowRight');
  assert.ok(Number(await page.locator('#scale-slider').inputValue()) > scaleBeforeKeys, 'focused slider did not keep keyboard control');
  await setRange('scale-slider', 30);
  assert.match(await text('scale-output'), /30% \(288×162\)/);
  await page.waitForTimeout(220);
  assert.equal(await page.locator('#low-canvas').evaluate(el => el.width), 288);
  assert.equal(await page.locator('#game-canvas').evaluate(el => el.width), 960, 'crisp default should not render the game small');
  await page.locator('#source-scale-toggle').click();
  await page.waitForTimeout(220);
  assert.equal(await page.locator('#game-canvas').evaluate(el => el.width), 288, 'janky DLSS toggle did not shrink the game render');
  await page.locator('#source-scale-toggle').click();
  await page.waitForTimeout(220);
  assert.equal(await page.locator('#game-canvas').evaluate(el => el.width), 960);
  await setRange('cadence-slider', 250);
  assert.match(await text('cadence-output'), /250 ms/);
  await setRange('sharpen-slider', 72);
  assert.match(await text('sharpen-output'), /0\.72×/);
  await setRange('glow-slider', 32);
  assert.match(await text('glow-output'), /0\.32×/);
  await setRange('grade-slider', 88);
  assert.match(await text('grade-output'), /88%/);
  await setRange('blend-slider', 46);
  assert.match(await text('blend-output'), /46%/);
  await setRange('ghost-slider', 48);
  assert.match(await text('ghost-output'), /48%/);
  await setRange('haze-slider', 54);
  assert.match(await text('haze-output'), /54%/);
  await setRange('chroma-slider', 68);
  assert.match(await text('chroma-output'), /68%/);
  await setRange('corrupt-slider', 76);
  assert.match(await text('corrupt-output'), /76%/);
  await setRange('scanline-slider', 58);
  assert.match(await text('scanline-output'), /58%/);
  await setRange('scanner-slider', 24);
  assert.match(await text('scanner-output'), /24%/);
  await setRange('action-slider', 90);
  assert.match(await text('action-output'), /90%/);
  await setRange('speed-slider', 125);
  assert.match(await text('speed-output'), /125%/);
  const zoomBeforeWheel = Number(await page.locator('#zoom-slider').inputValue());
  await page.locator('#preview-canvas').hover();
  await page.mouse.wheel(0, -240);
  await page.waitForTimeout(80);
  assert.ok(Number(await page.locator('#zoom-slider').inputValue()) < zoomBeforeWheel, 'mouse wheel did not zoom the preview camera');
  await setRange('zoom-slider', 45);
  assert.match(await text('zoom-output'), /45 m/);
  await setRange('bloom-slider', 80);
  assert.match(await text('bloom-output'), /0\.80×/);

  assert.equal(await page.locator('[data-effect-preset]').count(), 6, 'missing visible preset buttons');
  await page.locator('[data-effect-preset="neuralGhost"]').click();
  assert.equal(await page.locator('#preset-select').inputValue(), 'neuralGhost');
  assert.equal(await page.locator('#mode-select').inputValue(), 'ghost');
  assert.equal(await page.locator('#preview-mode').inputValue(), 'overlay');
  assert.equal(await page.locator('#blend-slider').inputValue(), '32');
  assert.equal(await page.locator('#haze-slider').inputValue(), '0');
  assert.ok(await page.locator('[data-effect-preset="neuralGhost"]').evaluate(el => el.classList.contains('active')), 'preset button did not show active state');
  for (const preset of ['baseline', 'cleanReconstruct', 'neuralTint', 'corruptedRelay', 'emberWarfare']) {
    await page.locator(`[data-effect-preset="${preset}"]`).click();
    assert.equal(await page.locator('#preset-select').inputValue(), preset);
    if (preset === 'baseline') assert.equal(await page.locator('#mode-badge').textContent(), 'BASELINE');
    if (preset === 'cleanReconstruct') {
      assert.equal(await page.locator('#mode-badge').textContent(), 'JANKY RECONSTRUCTION');
      await page.waitForTimeout(220);
      assert.equal(await page.locator('#game-canvas').evaluate(el => el.width), 288, 'clean reconstruction should really render the game small');
    }
    if (preset === 'neuralTint') {
      await page.waitForTimeout(220);
      assert.equal(await page.locator('#game-canvas').evaluate(el => el.width), 960, 'overlay presets should restore the crisp base render');
    }
  }
  await page.locator('[data-effect-preset="neuralGhost"]').click();
  await setRange('chroma-slider', 12);
  assert.equal(await page.locator('#preset-select').inputValue(), 'custom');
  assert.equal(await page.locator('[data-effect-preset].active').count(), 0, 'custom mix should clear active preset buttons');

  await page.selectOption('#handoff-select', 'pixels');
  assert.equal(await page.locator('#handoff-select').inputValue(), 'pixels');
  await page.selectOption('#upscale-select', 'canvas');
  assert.equal(await page.locator('#upscale-select').inputValue(), 'canvas');
  await page.selectOption('#device-select', 'cpu');
  await page.selectOption('#mode-select', 'ember');
  await page.selectOption('#preview-mode', 'reconstruct');
  assert.equal(await page.locator('#device-select').inputValue(), 'cpu');
  assert.equal(await page.locator('#mode-select').inputValue(), 'ember');
  assert.equal(await page.locator('#preview-mode').inputValue(), 'reconstruct');

  await page.locator('#autopilot-toggle').click();
  assert.equal(await page.locator('#autopilot-toggle').isChecked(), false);
  await page.locator('#preview-canvas').click({ position: { x: 520, y: 280 } });
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'preview-canvas');
  await page.keyboard.down('w');
  await page.keyboard.press('Space');
  await page.waitForTimeout(180);
  await page.keyboard.up('w');
  await page.locator('#photo-toggle').click();
  assert.equal(await page.locator('#photo-toggle').isChecked(), true);
  await page.locator('#photo-toggle').click();
  await page.locator('#reset-sim').click();
  await page.waitForTimeout(350);

  mkdirSync(path.dirname(SHOT), { recursive: true });
  await page.screenshot({ path: SHOT, fullPage: false });
  assert.deepEqual(pageErrors, [], pageErrors.join('\n'));
  console.log(`[npu-playground-ui] walked ${CONTROL_IDS.length} controls; capture ${path.relative(ROOT, SHOT)}`);
} catch (error) {
  failed = error;
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) await server.close().catch(() => {});
}
if (failed) {
  console.error('[npu-playground-ui]', failed?.stack || failed?.message || failed);
  process.exit(1);
}
