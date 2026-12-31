import test from 'node:test';
import assert from 'node:assert/strict';
import { startBenchServer } from '../scripts/lib/benchServer.mjs';
import { loadPlaywright } from '../scripts/lib/load-playwright.mjs';

// The fittings list stays in the page for the hull it belongs to, but New Game no longer draws it: the ship
// stood on top of it. The desk reads the stat sheet with the hull's guns and weight (bd4a0cddc6, d62af72a9b)
// and a phone reads the hull's one line (4ddc00e283).
test('the New Game owner marks the loadout wrapper without a relational label selector', async () => {
  const server = await startBenchServer();
  const { chromium } = await loadPlaywright();
  const browser = await chromium.launch({ headless: true });
  try {
    for (const [viewport, phone] of [[{ width: 1440, height: 900 }, false], [{ width: 390, height: 844 }, true]]) {
      const page = await browser.newPage({ viewport });
      try {
        await page.goto(`${server.baseUrl}tools/ui-bench.html?screen=new-game&chrome=0${phone ? '&phone=1' : ''}`);
        await page.waitForFunction(() => window.__BENCH_READY === true);
        const read = () => page.evaluate((shown) => {
          const list = document.querySelector('.orr-ng-caption > div > ul[aria-label="Loadout"]');
          const wrapper = list?.parentElement;
          const selectors = [];
          const walk = parent => {
            let rules;
            try { rules = [...parent.cssRules]; } catch { return; }
            for (const rule of rules) {
              if (rule.selectorText?.includes(':has(> ul[aria-label="Loadout"])')) selectors.push(rule.selectorText);
              if (rule.cssRules) walk(rule);
            }
          };
          for (const sheet of document.styleSheets) walk(sheet);
          const reading = document.querySelector(shown);
          return { marked: wrapper?.classList.contains('orr-ng-loadout'), count: list?.children.length, text: list?.textContent,
            reading: reading?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) ? reading.innerText.trim() : '', selectors };
        }, phone ? '.orr-ng-caption > p.k-sentence' : '.orr-ng-caption > .sf-ng-sheet');
        let result = await read();
        assert.equal(result.marked, true, 'the real screen marks its Loadout owner');
        assert.ok(result.count > 0, 'the selected hull retains its loadout');
        assert.ok(result.reading, 'the selected hull says what it is beside its picture');
        assert.deepEqual(result.selectors, [], 'no selector watches every aria-label mutation for this layout');
        const { text: firstLoadout, reading: firstReading } = result;
        await page.locator('[data-action^="starter:"]').nth(1).evaluate(button => button.click());
        result = await read();
        assert.equal(result.marked, true, 'switching the starter keeps the same owner hook');
        assert.ok(result.count > 0, 'the new starter still has a loadout');
        assert.notEqual(result.text, firstLoadout, 'the real starter selection updates its loadout');
        assert.ok(result.reading && result.reading !== firstReading, 'and the reading beside the picture follows it');
      } finally { await page.close(); }
    }
  } finally {
    await browser.close();
    await server.close();
  }
});
