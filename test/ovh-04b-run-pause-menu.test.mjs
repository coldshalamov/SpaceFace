// OVH-04b: inside a run the pause menu offers only what a run needs; Adventure's pause is unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startBenchServer } from '../scripts/lib/benchServer.mjs';
import { loadPlaywright } from '../scripts/lib/load-playwright.mjs';

// The Pilot Tree joins the run's entries (2026-11-20): this run so far, read-only.
// Photo joins too (fh2-converge-photo-mode-way-in): framing a held moment works in a run
// exactly as it does in Adventure — it advances neither the sim nor its RNG.
// The bench seeds a kept checkpoint for this seed, so leaving without losing the run is offered too.
const RUN = ['Resume flight', 'Settings', 'More', 'Save session note', 'Leave, keep the run', 'End run'];
const BANNED = /^(Save(?! session note)|Load|Mission Log|My Ship|Operations|Physics|Sandbox|Codex|Achievements|Replay|Clips|Main Menu|Quit)/i;

async function pauseView(page, base, run) {
  await page.goto(`${base}tools/ui-bench.html?screen=pause&chrome=0`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__BENCH_READY === true);
  await page.evaluate(async (r) => {
    const s = window.__BENCH_STATE;
    s.run = r; // The default bench shot now seeds a Swarm run.
    const { pauseScreen } = await import('/src/ui/screens/pause.js');
    const { settingsScreen } = await import('/src/ui/screens/settings.js');
    const { statisticsScreen } = await import('/src/ui/screens/statistics.js');
    const { createScreenManager } = await import('/src/ui/screenManager.js');
    // Keep the bench world, but replace its isolated screen with the game's actual stack.
    const ctx = { state: s, bus: window.__BENCH_BUS, registry: window.BENCH.registry, helpers: {} };
    pauseScreen.onHide(ctx);
    document.querySelector('[data-screen=pause]').remove();
    s.ui.screenStack = [];
    const manager = ctx.screenManager = createScreenManager(ctx);
    for (const screen of [pauseScreen, settingsScreen, statisticsScreen]) manager.register(screen);
    manager.pushScreen('pause');
  }, run);
  await page.waitForTimeout(600);
  return page.evaluate(() => ({
    labels: [...document.querySelectorAll('[data-screen=pause] button:not([hidden])')].map((b) => b.textContent.trim()),
    keys: [...document.querySelectorAll('.sf-pause-key')].map((k) => k.textContent.trim()),
  }));
}

test('Swarm pause lists exactly the run entries; Adventure pause keeps Save, Load and the rest', async () => {
  const server = await startBenchServer();
  const { chromium } = await loadPlaywright();
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    // the bench page loads its whole module graph; on a busy machine that takes past the 30 s default
    page.setDefaultTimeout(150_000);
    const swarm = await pauseView(page, server.baseUrl, { kind: 'survival', ruleset: 'swarm', phase: 'active', seed: 4242, wave: 3, retireToken: 7 });
    assert.deepEqual(swarm.labels, RUN);
    const verbs = page.locator('.sf-pause-words button:visible');
    assert.equal(await verbs.first().evaluate((el) => el === document.activeElement), true);
    for (const label of RUN.slice(1)) {
      await page.keyboard.press('ArrowDown');
      assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), label);
    }
    assert.ok(!swarm.labels.some((l) => BANNED.test(l)));
    assert.ok(!swarm.keys.includes('F5') && !swarm.keys.includes('F9'), 'no quick save/load hints in a run');
    assert.equal(swarm.keys[0], 'Esc');
    assert.ok(swarm.keys.includes('P'), 'the run sheet names the P photo key');

    for (const [label, id] of [['Settings', 'settings'], ['Records Wall', 'statistics']]) {
      if (id === 'statistics') {
        await verbs.filter({ hasText: 'More' }).click();
        assert.deepEqual(await verbs.allTextContents(), ['Back', 'Pilot Tree', 'Help / Controls', 'Records Wall', 'Photo']);
      }
      const opener = verbs.filter({ hasText: label });
      await opener.click();
      const back = page.locator('[data-screen=' + id + '] .sf-back');
      assert.equal(await back.textContent({ timeout: 5000 }), 'Back to pause');
      if (id === 'settings') {
        await page.locator('.sf-settings-next').click();
        assert.equal(await page.locator('[role=tab][aria-selected=true]').textContent(), 'Video');
      }
      await back.click();
      await page.waitForFunction((text) => document.activeElement.textContent.trim() === text, label, { timeout: 5000 });
      assert.deepEqual(await page.evaluate(() => window.__BENCH_STATE.ui.screenStack), ['pause']);
    }

    const adv = await pauseView(page, server.baseUrl, null);
    assert.deepEqual(adv.labels, ['Resume flight', 'Chart', 'My Ship', 'Save and load', 'Settings', 'More', 'Save session note', 'Main Menu']);
    assert.ok(adv.keys.includes('F5') && adv.keys.includes('F9'));

    // A resize used to replace the list with a dial and lose the selected action.
    await verbs.first().focus();
    await page.keyboard.press('ArrowDown');
    const focused = () => page.evaluate(() => document.activeElement.textContent.trim());
    for (const width of [700, 1280]) {
      await page.setViewportSize({ width, height: 720 });
      assert.equal(await focused(), 'Chart');
      assert.equal(await verbs.count(), adv.labels.length);
    }
    for (const label of adv.labels.slice(2)) {
      await page.keyboard.press('ArrowDown');
      assert.equal(await focused(), label);
    }
    for (const [width, height] of [[1280, 720], [1920, 1080]]) {
      await page.setViewportSize({ width, height });
      const fits = await page.locator('[data-screen=pause]').evaluate((root) => {
        const name = root.querySelector('.dp-title__name');
        const column = root.querySelector('.dp-frame__col');
        return {
          heading: name.scrollWidth <= root.querySelector('.dp-frame__head').clientWidth,
          allActions: column.scrollHeight <= column.clientHeight + 1,
        };
      });
      assert.deepEqual(fits, { heading: true, allActions: true }, 'Adventure fit at ' + width);
    }
  } finally {
    await browser.close();
    await server.close?.();
  }
});
