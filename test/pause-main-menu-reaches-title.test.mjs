// Pause -> Main Menu -> title. Mounts the real Pause sheet on the UI bench page (no game boot) in
// Adventure flight and in a live Swarm run, presses the exit row, confirms, and expects the exit to
// go through: Adventure leaves for the title (mainMenu) with the dialog gone and the page input
// live again; a Swarm run retires through its worker token (the run's "End run" row IS its Main Menu).
import assert from 'node:assert/strict';
import test from 'node:test';
import { startBenchServer } from '../scripts/lib/benchServer.mjs';
import { loadPlaywright } from '../scripts/lib/load-playwright.mjs';

test('Pause exit reaches the title in Adventure and retires a Swarm run, with input live after', async () => {
  const server = await startBenchServer();
  const { chromium } = await loadPlaywright();
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(`${server.baseUrl}tools/ui-bench.html?screen=pause&chrome=0`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__BENCH_READY === true);
    const mount = (run) => page.evaluate(async (runState) => {
      const s = window.__BENCH_STATE;
      s.mode = 'paused';
      s.run = runState;
      window.__events = [];
      if (!window.__listening) {
        window.__listening = true;
        for (const name of ['game:exitToMenu', 'run:retireRequested']) window.__BENCH_BUS.on(name, (p) => window.__events.push([name, p]));
      }
      const pause = await import('/src/ui/screens/pause.js');
      pause.pauseScreen.onShow({ state: s, bus: window.__BENCH_BUS, registry: window.BENCH.registry,
        helpers: { workerReadGeneration: () => 1 } });
    }, run);

    // Adventure flight: Main Menu -> confirm -> title.
    await mount({ kind: 'adventure', phase: 'inactive' });
    await page.getByRole('button', { name: /main menu/i }).click();
    await page.locator('.sf-confirm__ok').click();
    await page.waitForFunction(() => window.BENCH.screen === 'mainMenu', null, { timeout: 5000 });
    assert.deepEqual(await page.evaluate(() => window.__events.map((e) => e[0])), ['game:exitToMenu']);
    assert.equal(await page.locator('.sf-confirm').count(), 0, 'the confirm dialog is gone');
    assert.equal(await page.evaluate(() => document.body.classList.contains('ui-modal-open')), false, 'the page is not left modal-locked');

    // A cancelled confirm leaves the pilot on the pause sheet.
    await page.evaluate(() => window.BENCH.goto('pause'));
    await mount({ kind: 'adventure', phase: 'inactive' });
    await page.getByRole('button', { name: /main menu/i }).click();
    await page.locator('.sf-confirm__cancel').click();
    assert.equal(await page.evaluate(() => window.BENCH.screen), 'pause', 'cancel leaves the pilot on the pause sheet');
    assert.deepEqual(await page.evaluate(() => window.__events), []);

    await page.evaluate(() => window.BENCH.goto('pause'));
    // Swarm run: the row reads End run; confirming sends the retire intent for the worker's token.
    await mount({ kind: 'survival', ruleset: 'swarm', phase: 'active', seed: 4242, retireToken: 5 });
    await page.getByRole('button', { name: /end run/i }).click();
    await page.locator('.sf-confirm__ok').click({ delay: 1600 }); // a held confirm
    await page.waitForFunction(() => window.__events.some((e) => e[0] === 'run:retireRequested'), null, { timeout: 5000 });
    assert.deepEqual(await page.evaluate(() => window.__events.filter((e) => e[0] === 'run:retireRequested').map((e) => e[1])), [{ token: 5 }]);
    assert.equal(await page.locator('.sf-confirm').count(), 0);
    assert.equal(await page.evaluate(() => document.body.classList.contains('ui-modal-open')), false);
  } finally {
    await browser.close();
    await server.close();
  }
});
