import test from 'node:test';
import assert from 'node:assert/strict';
import { startBenchServer } from '../scripts/lib/benchServer.mjs';
import { loadPlaywright } from '../scripts/lib/load-playwright.mjs';

// Real station screen and mission owner over the bench's existing Helios board.
test('short station dossier keeps its terms readable and its hold-to-accept reachable', { timeout: 180000 }, async () => {
  const server = await startBenchServer();
  const { chromium } = await loadPlaywright();
  let browser;
  try {
    browser = await chromium.launch({ headless: true, args: ['--disable-gpu', '--disable-webgl', '--mute-audio'] });
    for (const viewport of [{ width: 844, height: 390 }, { width: 700, height: 461 }]) {
      const page = await browser.newPage({ viewport, reducedMotion: 'reduce' });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      try {
        await page.goto(`${server.baseUrl}tools/ui-bench.html?screen=station-contracts&chrome=0`, { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => window.__BENCH_READY, null, { timeout: 120000 });
        await page.evaluate(async () => {
          const { missions } = await import('/src/systems/missions.js');
          const owner = Object.create(missions);
          owner.init({ state: BENCH.state, bus: BENCH.bus, helpers: {}, registry: BENCH.registry });
          window.__accepted = [];
          BENCH.bus.on('mission:accepted', event => window.__accepted.push(event));
          // A safe job (no collateral) is one press and has no hold note. Drive the hold-to-accept
          // check with an offer that carries a stake, the same rule the board uses in play.
          const stationId = BENCH.state.ui.dockedStationId;
          const board = BENCH.state.missions.boards[stationId];
          for (const offer of board.slots) {
            offer.collateral_cr = 500;
            if (offer.economyTerms) offer.economyTerms.collateralCr = 500;
          }
          window.__benchRefresh?.();
        });
        const rows = page.locator('.sx-ct__board [data-mid]');
        const last = rows.last();
        await last.scrollIntoViewIfNeeded();
        await last.click();
        assert.equal(await last.getAttribute('aria-selected'), 'true');
        const first = rows.first();
        await first.scrollIntoViewIfNeeded();
        await first.click();
        assert.equal(await first.getAttribute('aria-selected'), 'true');
        const offerId = await first.getAttribute('data-mid');
        const measure = await page.locator('.sx-dossier').evaluate(root => {
          const box = selector => root.querySelector(selector).getBoundingClientRect().toJSON();
          const label = root.querySelector('.sx-dossier__terms .k-62');
          const labelRange = document.createRange();
          labelRange.selectNodeContents(label);
          return { dossier: box('.sx-dossier__title'), reward: box('.sx-dossier__reward'),
            risk: box('.sx-dossier__risk'), terms: box('.sx-dossier__terms'),
            foot: box('.sx-dossier__foot'), labelWidth: label.getBoundingClientRect().width,
            labelTextWidth: labelRange.getBoundingClientRect().width };
        });
        assert.ok(measure.dossier.bottom <= measure.reward.top + 1, 'title and payout do not overlap');
        assert.ok(measure.risk.bottom <= measure.terms.top + 1, 'risk and terms do not overlap');
        if (viewport.width === 844) assert.ok(measure.terms.bottom <= measure.foot.top + 1, 'terms precede the action');
        assert.ok(measure.labelTextWidth <= measure.labelWidth + 1, 'term labels fit their column');
        for (const selector of ['.sx-dossier__risk', '.sx-dossier__terms > li:last-child']) {
          const item = page.locator(selector).first();
          await item.scrollIntoViewIfNeeded();
          const visible = await item.evaluate(element => {
            const rect = element.getBoundingClientRect();
            const scroller = element.closest('.sx-dossier').getBoundingClientRect();
            const footer = document.querySelector('.sxb-ops').getBoundingClientRect();
            return rect.top >= Math.max(0, scroller.top) - 1
              && rect.bottom <= Math.min(scroller.bottom, footer.top, innerHeight) + 1;
          });
          assert.ok(visible, `${selector} is fully readable after scrolling`);
        }
        const accept = page.locator('.sx-ct-commit[data-accept]').first();
        // A longer instruction must participate in layout without relying on the English split.
        if (viewport.width === 700) {
          await accept.locator('.orr-lampkey__note').evaluate(note => {
            note.textContent = 'Hold to accept this mission and commit the stated collateral';
          });
        }
        await accept.focus();
        await accept.scrollIntoViewIfNeeded();
        const reach = await accept.evaluate(button => {
          const rect = button.getBoundingClientRect();
          const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
          const note = button.querySelector('.orr-lampkey__note').getBoundingClientRect();
          const dossier = button.closest('.sx-dossier').getBoundingClientRect();
          return { hit: !!hit && (hit === button || button.contains(hit)), noteRight: note.right,
            note: note.toJSON(), focused: document.activeElement === button,
            dossierRight: dossier.right, rect: rect.toJSON() };
        });
        assert.ok(reach.hit, 'the scrolled Accept control owns its pointer centre');
        assert.ok(reach.focused, 'Accept remains keyboard focusable after revealing it');
        assert.ok(reach.rect.height >= 44, 'the held target remains at least 44px tall');
        assert.ok(reach.note.left >= reach.rect.left - 1 && reach.note.right <= reach.rect.right + 1
          && reach.note.top >= reach.rect.top - 1 && reach.note.bottom <= reach.rect.bottom + 1,
        'the whole instruction is contained in the measured key');
        assert.ok(reach.noteRight <= reach.dossierRight + 1, 'hold instruction stays inside the dossier');
        await page.mouse.move(reach.rect.x + reach.rect.width / 2, reach.rect.y + reach.rect.height / 2);
        await page.mouse.down();
        await page.waitForTimeout(100);
        await page.mouse.up();
        assert.equal(
          await page.evaluate(() => window.__accepted.length),
          0,
          'an early release does not accept: a job with collateral is held, not a one-press accept',
        );
        await page.mouse.down();
        await page.waitForTimeout(1000); // the shipped control requires a sustained hold
        await page.mouse.up();
        await page.waitForFunction(id => window.__accepted.some(event => event.sourceOfferId === id), offerId);
        assert.ok(await page.evaluate(id => BENCH.state.missions.active.some(mission => mission.sourceOfferId === id), offerId));
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('long words hold still on Jobs and People: nothing is cut off, nothing slides, one ring marks the row', { timeout: 180000 }, async () => {
  const server = await startBenchServer();
  const { chromium } = await loadPlaywright();
  let browser;
  try {
    browser = await chromium.launch({ headless: true, args: ['--disable-gpu', '--disable-webgl', '--mute-audio'] });
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' });
    await page.goto(`${server.baseUrl}tools/ui-bench.html?screen=station-contracts&chrome=0`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__BENCH_READY, null, { timeout: 120000 });
    await page.evaluate(() => {
      const board = BENCH.state.missions.boards[BENCH.state.ui.dockedStationId];
      Object.assign(board.slots[0], { title: 'Recover the impounded reactor shielding consignment from Kepler Interstellar Quarantine Anchorage 1',
        reward_cr: 1234567, collateral_cr: 250000, riskTier: 5 });
      BENCH.state.player.credits = 0;
      document.querySelector('[data-nav="market"]').click();
      document.querySelector('[data-nav="contracts"]').click();
    });
    await page.locator('.sx-ct__board [data-mid]', { hasText: 'Kepler Interstellar' }).click();
    // The title types itself in; what stands under it holds still from the first letter to the last.
    const payTops = await page.evaluate(async () => {
      const tops = new Set();
      for (const end = performance.now() + 20000; performance.now() < end;) {
        tops.add(document.querySelector('.sx-dossier__reward').offsetTop);
        if (/Anchorage 1$/.test(document.querySelector('.sx-dossier__title').textContent)) break;
        await new Promise(requestAnimationFrame);
      }
      return [...tops];
    });
    assert.equal(payTops.length, 1, `the pay moved while the title typed: ${payTops}`);
    assert.match(await page.locator('.sx-dossier__title').textContent(), /Anchorage 1$/);
    await page.waitForTimeout(400);
    const over = await page.locator('.sx-dossier').evaluate((sheet) => {
      const bottom = sheet.getBoundingClientRect().bottom;
      return Object.fromEntries(['.orr-ct-route', '.orr-route__caption', '.sx-ct-commit']
        .map((part) => [part, Math.max(0, Math.round(sheet.querySelector(part).getBoundingClientRect().bottom - bottom))]));
    });
    assert.deepEqual(over, { '.orr-ct-route': 0, '.orr-route__caption': 0, '.sx-ct-commit': 0 }, 'pixels cut off below the sheet');

    // Keyboard focus on a row of either tab: one frame inside the row, nothing outside for the plate to cut.
    const focused = async (rows) => {
      await page.locator(rows).first().focus();
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(400);
      return page.evaluate((list) => {
        const row = document.activeElement;
        const ring = getComputedStyle(row);
        return { onRow: row.matches(list), frame: ring.boxShadow.includes('inset'),
          cut: ring.outlineStyle !== 'none' && !/, 0\)$/.test(ring.outlineColor) && parseFloat(ring.outlineOffset) >= 0,
          stub: getComputedStyle(row, '::after').content !== 'none' };
      }, rows);
    };
    const oneFrame = { onRow: true, frame: true, cut: false, stub: false };
    assert.deepEqual(await focused('.sx-ct__board [data-mid]'), oneFrame, 'a posted job');
    await page.evaluate(() => document.querySelector('[data-nav="bar"]').click());
    await page.locator('.sx-bar-row').first().waitFor();
    assert.deepEqual(await focused('.sx-bar-row'), oneFrame, 'a guest');

    // A guest's answer types itself in above their offer: the key that takes the offer must not slide away.
    await page.locator('.sx-bar-row', { hasText: 'Neve Varek' }).click();
    await page.locator('.sx-choice', { hasText: 'Heard of any work?' }).click();
    const keyTops = await page.evaluate(async () => {
      const tops = new Set();
      for (const end = performance.now() + 20000; performance.now() < end;) {
        const key = document.querySelector('.sx-bar-offer__verb');
        if (key) tops.add(key.offsetTop + key.offsetParent.offsetTop);
        if (/quiet fee\.$/.test(document.querySelector('.sx-talk__reply').textContent)) break;
        await new Promise(requestAnimationFrame);
      }
      return [...tops];
    });
    assert.equal(keyTops.length, 1, `the offer's key moved while the answer typed: ${keyTops}`);
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('the Accept key of an episode wears the same face as any other job', { timeout: 180000 }, async () => {
  const server = await startBenchServer();
  const { chromium } = await loadPlaywright();
  let browser;
  try {
    browser = await chromium.launch({ headless: true, args: ['--disable-gpu', '--disable-webgl', '--mute-audio'] });
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' });
    await page.goto(`${server.baseUrl}tools/ui-bench.html?screen=station-contracts-episode&chrome=0`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__BENCH_READY, null, { timeout: 120000 });
    const face = async (row) => {
      await page.locator(row).first().click();
      await page.waitForTimeout(400);
      assert.ok(await page.locator('.sx-ct-commit').first().isEnabled(), `${row} can be accepted`);
      return page.locator('.sx-ct-commit > span').first().evaluate((word) => {
        const c = getComputedStyle(word);
        return [c.fontFamily, c.fontWeight, c.fontSize, c.textTransform, c.letterSpacing];
      });
    };
    const job = await face('.sx-ct__board [data-mid]:has-text("Regocrete")');
    assert.deepEqual(await face('.sx-ct-row--episode'), job);
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('at Ceres no word is printed over a key: the survey for sale and the Kite\u2019s Corner word stand clear', { timeout: 180000 }, async () => {
  const server = await startBenchServer();
  const { chromium } = await loadPlaywright();
  let browser;
  try {
    browser = await chromium.launch({ headless: true, args: ['--disable-gpu', '--disable-webgl', '--mute-audio'] });
    for (const viewport of [{ width: 1280, height: 720 }, { width: 1920, height: 1080 }]) {
      const page = await browser.newPage({ viewport, reducedMotion: 'reduce' });
      await page.goto(`${server.baseUrl}tools/ui-bench.html?screen=station-bar-beltborn&chrome=0`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.__BENCH_READY, null, { timeout: 120000 });
      await page.waitForTimeout(400);
      const clear = await page.evaluate(() => {
        const box = (n) => { const r = document.createRange(); r.selectNodeContents(n); return r.getBoundingClientRect(); };
        const survey = document.querySelector('.sx-lead--survey');
        const kite = document.querySelector('.sx-kite-corner-open');
        const doors = [...document.querySelectorAll('.sxb-ops .sx-tile')].map((n) => n.getBoundingClientRect().right);
        return {
          survey: Math.round(survey.querySelector('.sx-lead__go').getBoundingClientRect().left - Math.max(...[...survey.querySelectorAll('.sx-lead__t, .sx-lead__s')].map((n) => box(n).right))),
          doors: Math.round(kite.getBoundingClientRect().left - Math.max(...doors)),
          undock: Math.round(document.querySelector('.sxb-launch').getBoundingClientRect().left - kite.getBoundingClientRect().right),
        };
      });
      for (const [part, gap] of Object.entries(clear)) assert.ok(gap >= 0, `${viewport.width}px: ${part} overlaps by ${-gap}px`);
      await page.close();
    }
  } finally {
    await browser?.close();
    await server.close();
  }
});
