// OVH-04b: inside a run the pause menu offers only what a run needs; Adventure's pause is unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startBenchServer } from '../scripts/lib/benchServer.mjs';
import { loadPlaywright } from '../scripts/lib/load-playwright.mjs';

// The Pilot Tree joins the run's entries (2026-11-20): this run so far, read-only.
// Photo joins too (fh2-converge-photo-mode-way-in): framing a held moment works in a run
// exactly as it does in Adventure — it advances neither the sim nor its RNG.
const RUN = ['Resume flight', 'Settings', 'Pilot Tree', 'Help / Controls', 'Records Wall', 'Photo', 'End run'];
const BANNED = /^(Save|Load|Mission Log|My Ship|Operations|Physics|Sandbox|Codex|Achievements|Replay|Clips|Main Menu|Quit)/i;

async function pauseView(page, base, run) {
  await page.goto(`${base}tools/ui-bench.html?screen=pause&chrome=0`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__BENCH_READY === true);
  await page.evaluate(async (r) => {
    const s = window.__BENCH_STATE;
    s.run = r; // The default bench shot now seeds a Swarm run.
    const pause = await import('/src/ui/screens/pause.js');
    pause.pauseScreen.onShow({ state: s, bus: window.__BENCH_BUS, registry: window.BENCH.registry, helpers: {} });
  }, run);
  await page.waitForTimeout(600);
  return page.evaluate(() => ({
    labels: [...document.querySelectorAll('[data-screen=pause] button')].map((b) => b.textContent.trim()),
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
    const verbs = page.locator('.sf-pause-words button');
    await verbs.first().focus();
    for (const label of RUN.slice(1)) {
      await page.keyboard.press('ArrowDown');
      assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), label);
    }
    assert.ok(!swarm.labels.some((l) => BANNED.test(l)));
    assert.ok(!swarm.keys.includes('F5') && !swarm.keys.includes('F9'), 'no quick save/load hints in a run');
    assert.equal(swarm.keys[0], 'Esc');
    assert.ok(swarm.keys.includes('P'), 'the run sheet names the P photo key');

    const adv = await pauseView(page, server.baseUrl, null);
    for (const want of ['Resume', 'Settings', 'Save', 'Load', 'Mission Log', 'My Ship', 'Help / Controls', 'Codex', 'Records Wall']) {
      assert.ok(adv.labels.some((l) => l.startsWith(want)), `Adventure still offers ${want}`);
    }
    for (const gone of ['Operations', 'Replay', 'Clips']) {
      assert.ok(!adv.labels.some((l) => l.startsWith(gone)), `Adventure does not offer ${gone}`);
    }
    assert.ok(adv.labels.some((l) => l.startsWith('Photo')), 'Adventure offers Photo');
    assert.ok(adv.keys.includes('F5') && adv.keys.includes('F9'));
  } finally {
    await browser.close();
    await server.close?.();
  }
});
