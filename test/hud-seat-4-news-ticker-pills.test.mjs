import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { startBenchServer } from '../scripts/lib/benchServer.mjs';
import { loadPlaywright } from '../scripts/lib/load-playwright.mjs';
import { judgeAudit } from '../scripts/lib/uiBenchAudit.mjs';
import {
  tickerScrollDuration,
  tickerWordBoundaryTruncate,
} from '../src/ui/marketNews.js';

const BENCH_QUERY = 'hudState=fight&minimap=objective&chrome=0';
const FLIGHT_URL = `tools/ui-bench.html?screen=flight&${BENCH_QUERY}`;
const LARGE_TEXT_FLIGHT_URL = `tools/ui-bench.html?screen=flight-large-text&${BENCH_QUERY}`;
const UTILITY_LABELS = ['Field Build', 'Overhead', 'COMMS', 'Radio · OFF'];

test('ticker truncation keeps whole words and the scroll duration holds a 40-60 px/s reading pace', () => {
  const text = 'TRAGEDY AT HELIOS: RELIEF FREIGHTER LOST WITH ALL HANDS — CONVOY LANES CLOSED';
  const fits = (candidate) => candidate.length <= 26;
  const cut = tickerWordBoundaryTruncate(text, fits);
  assert.ok(cut.endsWith(' …'), `truncated line keeps an ellipsis: ${cut}`);
  assert.ok(fits(cut), `truncated line fits its card: ${cut}`);
  const stem = cut.slice(0, -2);
  assert.ok(text.startsWith(stem), `truncation keeps a prefix of the headline: ${cut}`);
  assert.ok(text.slice(stem.length).length === 0 || /^\s/.test(text.slice(stem.length)),
    `truncation lands on a word boundary: ${cut}`);
  assert.ok(text.split(/\s+/).includes(stem.split(/\s+/).at(-1)), 'the last shown word is a whole word');
  assert.equal(tickerWordBoundaryTruncate('SHORT HEADLINE', () => true), 'SHORT HEADLINE');
  assert.equal(tickerWordBoundaryTruncate('', () => false), '');

  for (const overflow of [180, 335, 523, 900]) {
    const duration = tickerScrollDuration(overflow);
    const activeSpeed = overflow / (duration * 0.84);
    assert.ok(activeSpeed >= 40 && activeSpeed <= 60,
      `overflow ${overflow}px glides at ${activeSpeed.toFixed(1)} px/s (needs 40-60)`);
  }
});

test('the flight HUD ticker scrolls once then rests whole-word, and the utility pills keep their floor at every text size', async (t) => {
  const { chromium } = await loadPlaywright();
  const server = await startBenchServer();
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
    page.setDefaultTimeout(90_000);

    const cells = [
      { name: 'flight 1920x1080', viewport: { width: 1920, height: 1080 }, large: false },
      { name: 'flight-large-text 1920x1080', viewport: { width: 1920, height: 1080 }, large: true },
      { name: 'flight 1280x720', viewport: { width: 1280, height: 720 }, large: false },
      { name: 'flight-large-text 1280x720', viewport: { width: 1280, height: 720 }, large: true },
    ];

    for (const cell of cells) {
      await page.setViewportSize(cell.viewport);
      await page.goto(`${server.baseUrl}${cell.large ? LARGE_TEXT_FLIGHT_URL : FLIGHT_URL}`);
      await page.waitForFunction(() => window.__BENCH_READY === true
        && window.__benchHud && window.__BENCH_STATE && window.__benchMarketNews);

      const run = await page.evaluate(async () => {
        window.__benchMarketNews.render();
        const ticker = document.getElementById('sf-news-ticker');
        const item = ticker.querySelector('.sf-news-ticker__item');
        const style = getComputedStyle(item);
        const anims = document.getAnimations().filter((a) => a.animationName === 'sf-news-scroll-once');
        const timing = anims[0]?.effect?.getTiming?.() || null;
        const initial = {
          className: item.className,
          animationName: style.animationName,
          animationIterationCount: style.animationIterationCount,
          animationFillMode: style.animationFillMode,
          animationTimingFunction: style.animationTimingFunction,
          animationDuration: style.animationDuration,
          shift: item.style.getPropertyValue('--sf-news-scroll-shift'),
          dur: item.style.getPropertyValue('--sf-news-scroll-dur'),
          timingIterations: timing?.iterations ?? null,
          timingFill: timing?.fill ?? null,
          text: item.textContent,
          animCount: anims.length,
        };

        // What the bench and a player after one pass see: finish the single loop, let animationend settle.
        for (const animation of anims) animation.finish();
        await new Promise((resolve) => requestAnimationFrame(() => resolve()));
        await new Promise((resolve) => setTimeout(resolve, 120));
        const range = document.createRange();
        range.selectNodeContents(item);
        const itemRect = range.getBoundingClientRect();
        const rest = {
          className: item.className,
          text: item.textContent,
          title: item.title,
          itemWidth: itemRect.width,
          tickerWidth: ticker.clientWidth,
          animCount: document.getAnimations().filter((a) => a.animationName === 'sf-news-scroll-once').length,
        };

        // Reduced motion: the retained headline renders the word-boundary truncated line immediately,
        // with no scroll animation, via the settings field and via the document class.
        const state = window.__BENCH_STATE;
        const beforeReduce = state.settings.video.motionReduce;
        state.settings.video.motionReduce = true;
        window.__benchMarketNews.render();
        const reducedItem = document.querySelector('#sf-news-ticker .sf-news-ticker__item');
        const reducedRange = document.createRange();
        reducedRange.selectNodeContents(reducedItem);
        const reduced = {
          className: reducedItem.className,
          text: reducedItem.textContent,
          title: reducedItem.title,
          itemWidth: reducedRange.getBoundingClientRect().width,
          tickerWidth: ticker.clientWidth,
          animCount: reducedItem.getAnimations ? reducedItem.getAnimations().length : 0,
          animationName: getComputedStyle(reducedItem).animationName,
        };
        state.settings.video.motionReduce = beforeReduce;
        document.documentElement.classList.add('sf-reduce-motion');
        window.__benchMarketNews.render();
        const classReduced = document.querySelector('#sf-news-ticker .sf-news-ticker__item');
        const classReducedState = {
          className: classReduced.className,
          text: classReduced.textContent,
          animCount: classReduced.getAnimations ? classReduced.getAnimations().length : 0,
        };
        document.documentElement.classList.remove('sf-reduce-motion');

        const buttons = [...document.querySelectorAll('#sf-visor-utility-row button')]
          .filter((button) => {
            const r = button.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && getComputedStyle(button).display !== 'none';
          })
          .map((button) => {
            const rect = button.getBoundingClientRect();
            const host = [...button.querySelectorAll('span')]
              .find((node) => node.textContent.trim() && !node.classList.contains('fb-pill-key')
                && !node.classList.contains('race-tape-view-key')) || button;
            const r = document.createRange();
            r.selectNodeContents(host);
            const box = r.getBoundingClientRect();
            return {
              text: button.textContent.trim().replace(/\s+/g, ' '),
              label: host.textContent.trim(),
              rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom },
              inset: Math.min(box.left - rect.left, rect.right - box.right, box.top - rect.top, rect.bottom - box.bottom),
            };
          });

        const audit = (await import('/tools/ui-bench-controls.js'))
          .collectAuditText(document, { barSelectors: ['#action-bar', '.sx-dock'] });
        const report = window.BENCH.report();
        return {
          textScale: Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sf-text-scale')) || 1,
          initial, rest, reduced, classReducedState, buttons,
          records: audit.records,
          severed: report.severed || [],
        };
      });

      const floor = 12 * run.textScale;
      assert.equal(run.initial.className.includes('is-scroll-once'), true,
        `${cell.name}: a headline wider than the card gets the CSS scroll pass`);
      assert.match(run.initial.animationName, /sf-news-scroll-once/, `${cell.name}: compositor animation drives it`);
      assert.equal(run.initial.animationIterationCount, '1', `${cell.name}: one loop`);
      assert.equal(run.initial.animationFillMode, 'forwards', `${cell.name}: then rest`);
      assert.equal(run.initial.animationTimingFunction, 'linear', `${cell.name}: steady pace`);
      assert.equal(run.initial.timingIterations, 1, `${cell.name}: one iteration through Web Animations`);
      const shiftPx = Math.abs(Number.parseFloat(run.initial.shift));
      const durS = Number.parseFloat(run.initial.dur);
      const speed = shiftPx / (durS * 0.84);
      assert.ok(Number.isFinite(speed) && speed >= 40 && speed <= 60,
        `${cell.name}: ticker glides at ${speed.toFixed(1)} px/s (40-60)`);
      assert.ok(run.initial.animCount >= 1, `${cell.name}: the scroll animation is live`);

      assert.equal(run.rest.className.includes('is-scroll-once'), false,
        `${cell.name}: after one loop the ticker rests`);
      assert.equal(run.rest.animCount, 0, `${cell.name}: no looping animation remains`);
      assert.ok(run.rest.text.endsWith(' …'), `${cell.name}: resting ticker shows a word-boundary ellipsis: ${run.rest.text}`);
      assert.ok(run.rest.title.startsWith(run.rest.text.slice(0, -2)),
        `${cell.name}: the full headline title still starts with the shown whole words`);
      assert.ok(run.rest.itemWidth <= run.rest.tickerWidth + 1,
        `${cell.name}: resting ticker text fits inside the card (${run.rest.itemWidth} <= ${run.rest.tickerWidth})`);

      for (const reduced of [run.reduced, run.classReducedState]) {
        assert.equal(reduced.className.includes('is-scroll-once'), false,
          `${cell.name}: reduced motion adds no scrolling class`);
        assert.equal(reduced.text.endsWith(' …'), true,
          `${cell.name}: reduced motion shows the truncated line: ${reduced.text}`);
      }
      assert.equal(run.reduced.animCount, 0, `${cell.name}: reduced motion runs no ticker animation`);
      assert.ok(run.reduced.itemWidth <= run.reduced.tickerWidth + 1,
        `${cell.name}: reduced-motion truncated line fits inside the card`);

      const visibleLabels = run.buttons.map((button) => button.label);
      for (const label of UTILITY_LABELS) {
        assert.ok(visibleLabels.includes(label), `${cell.name}: utility pill "${label}" is on the row`);
      }
      for (const button of run.buttons) {
        assert.ok(button.inset >= floor - 0.05,
          `${cell.name}: "${button.label}" sits ${button.inset.toFixed(1)}px from its pill edge, floor ${floor.toFixed(1)}px`);
      }
      for (let i = 0; i < run.buttons.length; i += 1) {
        for (let j = i + 1; j < run.buttons.length; j += 1) {
          const a = run.buttons[i].rect, b = run.buttons[j].rect;
          const overlap = a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
          assert.equal(overlap, false, `${cell.name}: "${run.buttons[i].label}" does not overlap "${run.buttons[j].label}"`);
        }
      }

      const auditResult = judgeAudit({
        id: cell.large ? 'flight-large-text' : 'flight', viewport: cell.viewport,
        records: run.records, screenText: '', png: null, file: '',
      });
      const tickerRecords = run.records.filter((record) => String(record.selector).includes('sf-news-ticker__item'));
      assert.ok(tickerRecords.length >= 1, `${cell.name}: the audit sees the ticker headline`);
      assert.ok(tickerRecords.every((record) => !record.clipped),
        `${cell.name}: bench audit reports no clipped/cut-off ticker text`);
      assert.equal(run.severed.some((line) => /TRAGEDY AT HELIOS|RELIEF/i.test(line)), false,
        `${cell.name}: picture audit reports no cut-off ticker text`);
      const insetLines = auditResult.report.filter((line) => line.startsWith('  INSET  '));
      for (const label of UTILITY_LABELS) {
        assert.equal(insetLines.some((line) => line.includes(`"${label}"`)), false,
          `${cell.name}: bench audit reports "${label}" padding at or above its floor`);
      }
    }
  } finally {
    if (browser) await browser.close();
    await server.close();
  }
});

test('the ticker CSS uses a paused-at-each-end one-pass keyframe and the utility row height scales with text', () => {
  const css = readFileSync(new URL('../src/ui/orrery/visorHudSkin.js', import.meta.url), 'utf8');
  assert.match(css, /0%, 8% \{ transform:translateX\(0\); \}/, 'ticker pauses at the start');
  assert.match(css, /92%, 100% \{ transform:translateX\(var\(--sf-news-scroll-shift, 0px\)\); \}/, 'ticker pauses at the end');
  assert.match(css, /animation:sf-news-scroll-once var\(--sf-news-scroll-dur, 8s\) linear 0\.35s 1 forwards;/,
    'ticker animation is one linear forwards pass');
  assert.match(css, /--sf-utility-chip-h:calc\(46px \* var\(--sf-text-scale, 1\)\);/,
    'utility pill height grows with text scale');
  assert.match(css, /--sf-utility-chip-pad:calc\(12px \* var\(--sf-text-scale, 1\)\);/,
    'utility pill label padding grows with text scale');
  assert.match(css, /html\.sf-reduce-motion .*\.sf-news-ticker__item\.is-scroll-once \{ animation:none !important; transform:none; width:auto; \}/,
    'reduced motion stops the ticker animation');
});
