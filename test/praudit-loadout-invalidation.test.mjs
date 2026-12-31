import test from 'node:test';
import assert from 'node:assert/strict';
import { startBenchServer } from '../scripts/lib/benchServer.mjs';
import { loadPlaywright } from '../scripts/lib/load-playwright.mjs';

// On a short desktop both the fittings and the ratings are visible. The full desk uses the
// stat sheet alone and the phone uses the hull's one line.
async function checkShortPicker(page) {
  await page.waitForSelector('.k-stage.orr-ng--models');
  await page.evaluate(async () => { await document.fonts.ready; });
  const starters = page.locator('[data-action^="starter:"]');
  assert.equal(await starters.count(), 3);
  for (let i = 0; i < 3; i++) {
    await starters.nth(i).click();
    assert.equal(await starters.nth(i).getAttribute('aria-pressed'), 'true');
    const boxes = await page.evaluate(() => {
      const visible = el => el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
      const rect = el => {
        if (!visible(el) || !(el.naturalWidth || el.innerText.trim())) throw new Error('Hidden or empty: ' + el.className);
        return el.getBoundingClientRect().toJSON();
      };
      const get = selector => rect(document.querySelector(selector));
      const stats = [...document.querySelectorAll('.sf-ng-sheet .sfs__stat')];
      const note = document.querySelector('.sf-ng-options-note');
      return {
        options: get('.sf-ng-options > summary'), noteBottom: note.offsetWidth > 1 ? rect(note).bottom : 0,
        sheet: get('.sf-ng-sheet'),
        ratings: stats.map(rect), verdict: get('.sf-ng-sheet .sfs__verdict'),
        back: get('.sf-ng-footer .sf-back'), launch: get('.sf-ng-launch'),
        description: get('.orr-ng-caption > .k-sentence'), fittings: get('.orr-ng-loadout > ul[aria-label="Loadout"]'),
        ship: get('.orr-yard__model:not(.is-rear) > img'),
        choices: [...document.querySelectorAll('[data-action^="starter:"]')].map(rect),
      };
    });
    const { options, sheet, ratings, verdict, back, launch, description, fittings, ship, choices } = boxes;
    const { width, height } = page.viewportSize();
    const label = width + '×' + height + ' starter ' + i;
    assert.equal(ratings.length, 6);
    for (const box of [options, sheet, ...ratings, verdict, back, launch, description, fittings, ship, ...choices]) {
      assert.ok(box.width > 0 && box.height > 0 && box.left >= 0 && box.top >= 0 && box.right <= width && box.bottom <= height,
        label + ' keeps each reading and control on screen');
    }
    assert.ok(Math.max(options.bottom, boxes.noteBottom) <= sheet.top && sheet.bottom <= Math.min(back.top, launch.top),
      label + ' fits the ratings below the insurance note and above the controls');
    assert.ok(sheet.right <= fittings.left && sheet.right <= ship.left, label + ' keeps the ship clear of all six ratings and verdict');
    assert.ok(fittings.bottom <= ship.top && ship.bottom <= Math.min(...choices.map(c => c.top)), label + ' keeps the ship between fittings and choices');
  }
  const options = page.locator('.sf-ng-options > summary');
  await options.click();
  assert.ok(await page.locator('.sf-ng-sheet').isHidden(), 'Options has the column while open');
  await options.click();
  assert.ok(await page.locator('.sf-ng-sheet').isVisible(), 'closing Options restores the ratings');
}

test('New Game marks the loadout without a relational label selector and keeps the selected ship clear of its readings', async () => {
  const server = await startBenchServer();
  const { chromium } = await loadPlaywright();
  const browser = await chromium.launch({ headless: true });
  try {
    for (const [viewport, phone] of [[{ width: 1440, height: 900 }, false], [{ width: 390, height: 844 }, true],
      [{ width: 844, height: 390 }, false], [{ width: 960, height: 540 }, false]]) {
      const page = await browser.newPage({ viewport, reducedMotion: viewport.height <= 600 ? 'reduce' : 'no-preference' });
      try {
        await page.goto(`${server.baseUrl}tools/ui-bench.html?screen=new-game&chrome=0${phone ? '&phone=1' : ''}`);
        await page.waitForFunction(() => window.__BENCH_READY === true);
        if (!phone && viewport.height <= 600) {
          await checkShortPicker(page);
          continue;
        }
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
