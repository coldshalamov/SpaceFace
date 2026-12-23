// The real Bench must not put Sell under a pointer aimed at Strip or Fit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { startBenchServer } from '../scripts/lib/benchServer.mjs';
import { loadPlaywright } from '../scripts/lib/load-playwright.mjs';

test('lighting a Swarm hardpoint leaves its intended control under the pointer', { timeout: 45000 }, async (t) => {
  let chromium;
  try { ({ chromium } = await loadPlaywright()); } catch { t.skip('Playwright unavailable'); return; }
  const winChrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
  const executablePath = process.env.SF_CHROMIUM || (existsSync(winChrome) ? winChrome : undefined);
  let browser;
  try { browser = await chromium.launch({ headless: true, executablePath, args: ['--disable-gpu'] }); }
  catch { t.skip('Chromium unavailable'); return; }
  const server = await startBenchServer();
  try {
    const page = await browser.newPage({ viewport: { width: 1460, height: 900 } });
    await page.goto(`${server.baseUrl}tools/ui-bench.html?screen=crucible-refit-swarm-bench&chrome=0`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__BENCH_READY === true);
    const part = page.locator('[data-control=part]');
    for (const verb of ['Strip', 'Fit']) {
      await page.locator('[data-control=mount]').hover();
      const before = await part.boundingBox();
      assert.ok(before);
      const x = before.x + before.width / 2, y = before.y + before.height / 2;
      await page.mouse.move(x, y);
      const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('button')?.textContent.trim(), { x, y });
      assert.ok(hit.startsWith(verb), 'hover keeps the fitting control under the pointer, away from Sell');
      await page.mouse.click(x, y);
    }
  } finally {
    await browser.close();
    await server.close();
  }
});
