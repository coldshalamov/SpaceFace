// The station foot at 901–1199 wide: every destination tab owns the point at its centre, and a click on
// the rightmost door opens People. At 1101×720 the last word used to run under COMMS · HELP.
// Check the real station over the bench still at neighbouring widths and both breakpoints.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { startBenchServer } from '../scripts/lib/benchServer.mjs';
import { loadPlaywright } from '../scripts/lib/load-playwright.mjs';

const SIZES = ['1101x720', '1100x720', '1102x720', '1101x700', '1101x760', '1280x720', '1000x720', '960x720', '940x720', '901x720', '901x641'];
// Where the foot used to wrap (901–959 wide), the Market keeps its Buy key and price dial in view above it.
const MARKET_SIZES = new Set(['901x720', '940x720', '960x720']);
const ONE_ROW_SIZES = new Set(['901x720', '940x720', '960x720', '901x641']);
const TABS = ['contracts', 'market', 'shipworks', 'bar'];

test('station foot: each tab centre hits its own tab, and the last tab opens People', { timeout: 300000 }, async () => {
  const server = await startBenchServer(), { chromium } = await loadPlaywright();
  const executablePath = process.env.SF_CHROMIUM || (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
  let browser;
  try {
    browser = await chromium.launch({ headless: true, executablePath, args: ['--disable-gpu', '--mute-audio'] });
    for (const size of SIZES) {
      const [width, height] = size.split('x').map(Number);
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
      try {
        await page.goto(`${server.baseUrl}tools/ui-bench.html?screen=station-market&chrome=0`, { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => window.__BENCH_READY === true, null, { timeout: 120000 });
        await page.waitForTimeout(600);
        const hits = await page.evaluate((tabs) => tabs.map((id) => {
          const tile = [...document.querySelectorAll(`.sxb-ops [data-nav="${id}"]`)].find(t => t.getClientRects().length);
          if (!tile) return { id, missing: true };
          const r = tile.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
          const hit = document.elementFromPoint(x, y);
          return { id, x: Math.round(x), y: Math.round(y), ok: !!hit && (hit === tile || tile.contains(hit)),
            hit: hit ? `${hit.tagName.toLowerCase()}.${[...hit.classList].join('.')}` : 'null',
            owner: hit?.closest('button') ? `${hit.closest('button').className}` : '' };
        }), TABS);
        for (const h of hits) {
          assert.ok(!h.missing, `${size}: no visible ${h.id} tab`);
          assert.ok(h.ok, `${size}: ${h.id} tab centre (${h.x},${h.y}) hits ${h.hit} (${h.owner})`);
        }
        const mkt = await page.evaluate(() => {
          const vis = e => e && e.getClientRects().length;
          const box = e => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
          const panel = document.querySelector('.sx-mkt.orr-market'), dial = document.querySelector('.sx-mkt .sx-mkt__hero');
          const buy = [...document.querySelectorAll('.sx-mkt button')].filter(vis).find(b => /buy\s*1\b/i.test(b.textContent));
          let hit = null;
          if (buy) { const r = buy.getBoundingClientRect(); const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); hit = el ? `${el.tagName.toLowerCase()}.${[...el.classList].join('.')}` : 'null'; if (el && (el === buy || buy.contains(el))) hit = true; }
          const tops = [...document.querySelector('.sxb-ops').children].filter(vis).map(c => Math.round(c.getBoundingClientRect().top));
          // The receipt lane is normally empty. Compare the actual controls.
          const keys = [...document.querySelectorAll('.sxb-ops [data-nav], .sxb-ops .sxb-launch')].filter(vis);
          const centres = keys.map(k => { const r = k.getBoundingClientRect(); return r.top + r.height / 2; });
          return { panel: panel && box(panel), dial: vis(dial) ? box(dial) : null, buy: !!buy, hit,
            oneRow: keys.some(k => k.classList.contains('sxb-launch')) && Math.max(...centres) - Math.min(...centres) < 24, tops };
        });
        if (ONE_ROW_SIZES.has(size)) assert.ok(mkt.oneRow, `${size}: the station foot wrapped to two rows (${mkt.tops})`);
        if (MARKET_SIZES.has(size)) {
          assert.ok(mkt.buy, `${size}: no visible Market Buy 1 key`);
          assert.equal(mkt.hit, true, `${size}: Buy 1 key centre hits ${mkt.hit}`);
          assert.ok(mkt.dial && mkt.panel, `${size}: no visible price dial`);
          assert.ok(mkt.dial.t >= mkt.panel.t - 1 && mkt.dial.b <= mkt.panel.b + 1 && mkt.dial.l >= mkt.panel.l - 1 && mkt.dial.r <= mkt.panel.r + 1,
            `${size}: price dial ${JSON.stringify(mkt.dial)} runs out of the Market panel ${JSON.stringify(mkt.panel)}`);
        }
        const people = hits.find(h => h.id === 'bar');
        await page.mouse.click(people.x, people.y);
        await page.locator('.sxb-ops [data-nav="bar"][aria-selected="true"]').waitFor({ timeout: 5000 });
        await page.locator('.sx-bar:visible').first().waitFor({ state: 'visible', timeout: 5000 });
        const after = await page.evaluate(() => ({
          active: [...document.querySelectorAll('.sxb-ops [data-nav][aria-selected="true"]')].map(t => t.dataset.nav),
          help: [...document.querySelectorAll('.sx-pop--help')].some(p => p.getClientRects().length && getComputedStyle(p).visibility !== 'hidden'),
        }));
        assert.equal(after.help, false, `${size}: a click on People opened Help`);
        assert.deepEqual(after.active, ['bar'], `${size}: only People should be active`);
      } finally { await page.close(); }
    }
  } finally { await browser?.close(); await server.close(); }
});
