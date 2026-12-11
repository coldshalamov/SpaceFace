// The layout kit check (fh2-d-layout-kit-check): scripts/check-ui-layout.mjs measures every
// registered screen at the show sizes through scripts/lib/ui-layout-measure.mjs, and
// judgeKitLayout fails any box that (1) exceeds its parent, (2) overlaps another control,
// (3) clips text with no full-text path, or (4) is under 44px on touch. The pure judge runs
// on fixture boxes here; the probe row drives the real layoutProbe over a real Chromium DOM
// with the same broken fixture screen, so the measured boxes — not hand-set fields — are
// what get judged.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test, { after } from 'node:test';

import {
  hasFullTextPath,
  judgeKitLayout,
  layoutProbe,
  SHOW_SIZES,
} from '../scripts/lib/ui-layout-measure.mjs';
import { judgeAudit } from '../scripts/lib/uiBenchAudit.mjs';
import { AUTOMATABLE_SURFACES } from '../scripts/ui-grammar-surfaces.mjs';
import { loadPlaywright } from '../scripts/lib/load-playwright.mjs';

const R = (left, top, width, height) => ({
  left, top, right: left + width, bottom: top + height, width, height,
});
const DRIVER_SOURCE = readFileSync(new URL('../scripts/check-ui-layout.mjs', import.meta.url), 'utf8');

test('judge: a deliberately broken fixture screen fails all four kit rules by name; deliberate choices pass', () => {
  // The show sizes and the screen list the driver runs by default.
  assert.deepEqual(SHOW_SIZES.map((s) => `${s.width}x${s.height}`),
    ['1280x720', '1920x1080', '2560x1440', '390x844']);
  assert.equal(SHOW_SIZES.filter((s) => s.touch).length, 1, 'only the phone size is a touch device');
  for (const id of ['title', 'new-game', 'pause', 'station-contracts']) {
    assert.ok(AUTOMATABLE_SURFACES.some((s) => s.id === id), `registered screen list carries ${id}`);
  }
  assert.match(DRIVER_SOURCE, /judgeKitLayout\(/);
  assert.match(DRIVER_SOURCE, /SHOW_SIZES\.map\(normalizeSize\)/, 'default run measures every show size');
  assert.match(DRIVER_SOURCE, /auditAllSurfaces\(selected, viewports\)/);

  const panel = R(0, 0, 400, 300);
  const box = (over) => ({
    key: 0, parentKey: -1, path: 'div', rect: R(0, 0, 10, 10), parentRect: null, parentPath: null,
    position: 'static', scrollable: false, interactive: false, label: '', inputType: null,
    text: '', textClipped: false, fullTextPath: false, clipDetail: null, ...over,
  });
  const boxes = [
    box({ key: 0, path: 'div.panel', rect: panel }),
    // In-flow child wider than its panel: the spill.
    box({ key: 1, parentKey: 0, path: 'div.panel > div.wide', rect: R(10, 10, 500, 40), parentRect: panel, parentPath: 'div.panel', label: 'Spilling' }),
    // The same spill inside a scroll region is reachable by scrolling: a choice, not a defect.
    box({ key: 2, parentKey: 0, path: 'div.panel > div.scroller-child', rect: R(10, 60, 500, 40), parentRect: panel, parentPath: 'div.panel', scrollable: true }),
    // An absolutely positioned child is placement, judged by occlusion instead of parent fit.
    box({ key: 3, parentKey: 0, path: 'div.panel > div.pop', rect: R(10, 110, 500, 40), parentRect: panel, parentPath: 'div.panel', position: 'absolute' }),
    box({ key: 4, parentKey: 0, path: 'button.alpha', rect: R(0, 320, 80, 48), interactive: true, label: 'Alpha' }),
    box({ key: 5, parentKey: 0, path: 'button.bravo', rect: R(50, 340, 80, 48), interactive: true, label: 'Bravo' }),
    // A control nested inside Alpha overlaps it by construction: not two controls fighting.
    box({ key: 6, parentKey: 4, path: 'button.alpha > span.inner', rect: R(2, 322, 44, 44), interactive: true, label: 'Inner' }),
    box({ key: 7, parentKey: 0, path: 'span.clipped', rect: R(10, 160, 120, 24), text: 'A very long label past its box', textClipped: true }),
    box({ key: 8, parentKey: 0, path: 'span.clipped-ok', rect: R(10, 190, 120, 24), text: 'A very long label past its box', textClipped: true, fullTextPath: true }),
    box({ key: 9, parentKey: 0, path: 'button.tiny', rect: R(200, 320, 30, 20), interactive: true, label: 'Tiny' }),
    // A native checkbox is the indicator inside its labelled row, never a 44px box.
    box({ key: 10, parentKey: 0, path: 'input[type=checkbox]', rect: R(10, 400, 13, 13), interactive: true, inputType: 'checkbox' }),
    // 3px past the panel edge is inline font-metric noise, not a spill.
    box({ key: 11, parentKey: 0, path: 'div.panel > div.kiss', rect: R(10, 270, 393, 20), parentRect: panel, parentPath: 'div.panel' }),
  ];

  const findings = judgeKitLayout({ boxes, touch: true, surfaceId: 'fixture' });
  const byRule = (rule) => findings.filter((f) => f.rule === rule);
  assert.equal(byRule('child-overflow').length, 1, `only the in-flow spill fails parent fit: ${JSON.stringify(findings)}`);
  assert.match(byRule('child-overflow')[0].victim, /div\.wide/);
  assert.match(byRule('child-overflow')[0].detail, /exceeds parent div\.panel.*right by 110px/);
  assert.deepEqual(byRule('child-overflow')[0].victimRect, { x: 10, y: 10, w: 500, h: 40 });
  assert.equal(byRule('control-overlap').length, 1, 'Alpha/Bravo overlap once; the nested inner control is not a second fight');
  assert.match(byRule('control-overlap')[0].detail, /overlap 30x28px/);
  assert.equal(byRule('text-clipped').length, 1, 'clipped text with a full-text path passes');
  assert.match(byRule('text-clipped')[0].victim, /span\.clipped(?!-ok)/);
  assert.equal(byRule('control-too-small').length, 1, 'only the tiny button fails touch size');
  assert.match(byRule('control-too-small')[0].victim, /button\.tiny/);
  assert.equal(judgeKitLayout({ boxes, touch: false }).some((f) => f.rule === 'control-too-small'), false,
    'the 44px rule is touch-only');

  assert.equal(hasFullTextPath({ text: 'Long label here' }), false, 'an ellipsis alone is not a path');
  assert.equal(hasFullTextPath({ text: 'Long label here', title: 'Long label here' }), true);
  assert.equal(hasFullTextPath({ text: 'Long label here', title: 'Short' }), false, 'a shorter title is not the full text');
  assert.equal(hasFullTextPath({ text: 'Long label here', clampFocus: true }), true);
});

test('bench audit: the same judge hard-fails overflow/overlap/touch and downgrades clipped-with-path text', () => {
  const run = (text, over = {}) => ({
    text, selector: 'span.x', color: 'rgb(232, 226, 212)', fontSize: 16, fontWeight: '400', textScale: 1,
    rects: [R(100, 100, 80, 20)], box: R(100, 100, 80, 20),
    fill: null, inset: null, insetExempt: false, inBar: false, clipped: null, coveredBy: null, ...over,
  });
  const kitBoxes = [
    { key: 0, path: 'div.panel', rect: R(0, 0, 200, 100), parentRect: null },
    { key: 1, parentKey: 0, path: 'div.panel > div.wide', rect: R(10, 10, 320, 30), parentRect: R(0, 0, 200, 100), parentPath: 'div.panel', position: 'static', label: 'Wide' },
    { key: 2, path: 'button.a', rect: R(0, 200, 80, 48), interactive: true, label: 'A' },
    { key: 3, path: 'button.b', rect: R(40, 220, 80, 48), interactive: true, label: 'B' },
    { key: 4, path: 'button.tiny', rect: R(200, 200, 30, 20), interactive: true, label: 'Tiny' },
  ];
  const result = judgeAudit({
    id: 'fixture', viewport: { width: 390, height: 844 }, png: null, file: 'fixture.png', kitBoxes,
    records: [
      run('Clipped but readable in full', { clipped: { kind: 'overflow', px: 40 }, fullTextPath: true }),
      run('Clipped and lost', { clipped: { kind: 'overflow', px: 40 } }),
    ],
  });
  assert.ok(result.hard.some((l) => l.startsWith('  OVERFLOW  ')), result.hard.join('\n'));
  assert.ok(result.hard.some((l) => l.startsWith('  CONTROL OVERLAP  ')), result.hard.join('\n'));
  assert.ok(result.hard.some((l) => l.startsWith('  TOUCH TARGET  ')), result.hard.join('\n'));
  assert.ok(result.hard.some((l) => l.startsWith('  CLIP  ') && l.includes('Clipped and lost')), result.hard.join('\n'));
  assert.ok(!result.hard.some((l) => l.includes('Clipped but readable')), 'full-text path keeps the clip a report');
  assert.ok(result.report.some((l) => l.startsWith('  CLIP PATH  ')), result.report.join('\n'));
});

// ---- live probe row: the real layoutProbe over a real DOM -----------------------------

const playwright = await loadPlaywright().catch(() => null);
let browser = null;
let launchWhy = '';
if (playwright?.chromium) {
  try {
    browser = await playwright.chromium.launch({ headless: true, executablePath: process.env.SF_CHROMIUM || undefined });
  } catch (error) { launchWhy = error.message.split('\n')[0]; }
}
const chromiumWhy = browser ? false
  : `headless Chromium did not launch (${launchWhy || 'playwright unavailable'}); probe row skipped, pure judge rows still ran`;
after(async () => { try { await browser?.close(); } catch { /* already gone */ } });

const FIXTURE_HTML = `<!doctype html><style>
  * { margin: 0; box-sizing: border-box; }
  body { font: 16px sans-serif; background: #101418; color: #e8e2d4; }
  #fixture { position: relative; width: 390px; height: 844px; }
  .wide-parent { position: absolute; left: 10px; top: 10px; width: 200px; height: 60px; background: #223; }
  .wide-child { width: 320px; height: 30px; background: #543; }
  .clip { position: absolute; left: 10px; width: 120px; height: 24px; overflow: hidden; white-space: nowrap; background: #223; }
  .d-clipped { top: 90px; }
  .clip-path { top: 130px; }
  button { position: absolute; font: 16px sans-serif; }
  .over-a { left: 10px; top: 180px; width: 80px; height: 48px; }
  .over-b { left: 60px; top: 200px; width: 80px; height: 48px; }
  .small { left: 200px; top: 180px; width: 30px; height: 20px; }
  .big { left: 200px; top: 220px; width: 80px; height: 48px; }
  .checkrow { position: absolute; left: 300px; top: 220px; }
</style><div id="fixture">
  <div class="wide-parent"><div class="wide-child">Spilling child</div></div>
  <div class="d-clipped clip">A very long label that keeps going past its box</div>
  <div class="clip-path clip" title="A very long label that keeps going past its box">A very long label that keeps going past its box</div>
  <button class="over-a">Alpha</button>
  <button class="over-b">Bravo</button>
  <button class="small">Tiny</button>
  <button class="big">Roomy</button>
  <label class="checkrow"><input type="checkbox"> Docking clamps</label>
</div>`;

test('live probe: the broken fixture screen is measured by layoutProbe and fails all four rules', { skip: chromiumWhy }, async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  try {
    const page = await context.newPage();
    await page.setContent(FIXTURE_HTML);
    await page.evaluate(() => document.fonts.ready);
    const probe = await page.evaluate(layoutProbe, { surfaceId: 'fixture', selectors: ['#fixture'] });
    assert.equal(probe.found, true, probe.error || 'fixture root found');
    assert.ok(probe.kitBoxes.length >= 8, `probe measured the fixture boxes, got ${probe.kitBoxes.length}`);
    assert.equal(probe.findings.some((f) => f.rule === 'text-clipped'), false,
      'the probe measures; judgeKitLayout judges clipped text');
    const findings = judgeKitLayout({ boxes: probe.kitBoxes, touch: true, surfaceId: 'fixture' });
    const byRule = (rule) => findings.filter((f) => f.rule === rule);
    assert.ok(byRule('child-overflow').some((f) => f.victim.includes('wide-child')),
      `in-flow child past its parent: ${JSON.stringify(findings)}`);
    assert.ok(byRule('control-overlap').some((f) => f.victim.includes('over-a') && f.occluder.includes('over-b')),
      `Alpha/Bravo overlap: ${JSON.stringify(findings)}`);
    assert.ok(byRule('text-clipped').some((f) => f.victim.includes('d-clipped')),
      `clipped without a path: ${JSON.stringify(findings)}`);
    assert.ok(!byRule('text-clipped').some((f) => f.victim.includes('clip-path')),
      'clipped with a hover title carrying the full text passes');
    assert.ok(byRule('control-too-small').some((f) => f.victim.includes('small')),
      `tiny touch target: ${JSON.stringify(findings)}`);
    assert.ok(!byRule('control-too-small').some((f) => f.victim.includes('big')),
      'a 48px roomy button passes on touch');
    assert.ok(!byRule('control-too-small').some((f) => f.victim.includes('checkbox')),
      'a native checkbox is exempt on touch');
  } finally {
    await context.close().catch(() => {});
  }
});
