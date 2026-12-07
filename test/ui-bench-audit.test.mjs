import test from 'node:test';
import { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { loadPlaywright } from '../scripts/lib/load-playwright.mjs';
import { DEV_STRINGS, judgeAudit, formatAudit, applyAuditToCell } from '../scripts/lib/uiBenchAudit.mjs';

// Two layers: the judges (scripts/lib/uiBenchAudit.mjs) are pure and always run; the collector
// (tools/ui-bench-controls.js collectAuditText) needs real Chromium for layout, so it runs on one
// empty synthetic page (no server, no game) and the collector tests skip with a stated reason when
// Chromium cannot launch. The collector source is injected with its `export ` keywords stripped,
// exactly the way the bench loads it in the page.
const controlsSource = readFileSync(new URL('../tools/ui-bench-controls.js', import.meta.url), 'utf8').replace(/^export /gm, '');

const playwright = await loadPlaywright().catch(() => null);
let browser = null;
let launchWhy = '';
if (playwright?.chromium) {
  try {
    browser = await playwright.chromium.launch({ headless: true, executablePath: process.env.SF_CHROMIUM || undefined });
  } catch (error) { launchWhy = error.message.split('\n')[0]; }
}
const chromiumWhy = browser ? false
  : `headless Chromium did not launch (${launchWhy || 'playwright unavailable'}); collector rows skipped, the pure judge rows still ran`;
after(async () => { try { await browser?.close(); } catch { /* already gone */ } });

// ---- hand-built records for the pure judge rows -------------------------------------------------

const box = (left, top, width, height) => ({ left, top, right: left + width, bottom: top + height, width, height });
const run = (text, over = {}) => ({
  text, selector: 'span.x', color: 'rgb(232, 226, 212)', fontSize: 16, fontWeight: '400', textScale: 1,
  rects: [box(100, 100, 80, 20)], box: box(100, 100, 80, 20),
  fill: null, inset: null, insetExempt: false, inBar: false, clipped: null, coveredBy: null, ...over,
});
const judge = (records, extra = {}) => judgeAudit({
  id: 'test', viewport: { width: 1920, height: 1080 }, records, screenText: '', png: null, file: '.devshots/ui-bench/test.png', ...extra,
});
const tags = (lines, tag) => lines.filter(l => l.startsWith(`  ${tag}  `));

test('T1 clean card: a padded readable card produces no hard line, no inset and no contrast line', () => {
  const result = judge([run('The hangar doors hold.', {
    selector: 'p.k-body in [data-screen=test]',
    fill: { color: 'rgb(28, 35, 41)', rect: box(76, 76, 448, 68), radius: 8, alpha: 1, image: false },
    inset: 24, insetExempt: false,
  })]);
  assert.deepEqual(result.hard, [], 'a good panel is not accused');
  assert.deepEqual(result.report, [], 'a good panel produces nothing to read');
});

test('T2 zero-inset heading: one INSET report line with distance 0, and the audit still passes', () => {
  const result = judge([run('Ready', { fill: { color: 'rgb(28, 35, 41)', rect: box(100, 100, 120, 40), radius: 4, alpha: 1, image: false }, inset: 0, insetExempt: false })]);
  assert.equal(result.hard.length, 0, 'an inset is a report, never a failure');
  assert.equal(tags(result.report, 'INSET').length, 1);
  assert.match(tags(result.report, 'INSET')[0], /  INSET  .*"Ready".*0px/);
});

test('T3 inset floor: 10px reports INSET 10, 14px reports nothing, and keycaps, pills and badges are exempt', () => {
  const ten = judge([run('The doors hold.', { fill: { color: 'rgb(28, 35, 41)', rect: box(90, 90, 300, 40), radius: 8, alpha: 1, image: false }, inset: 10, insetExempt: false })]);
  assert.equal(tags(ten.report, 'INSET').length, 1);
  assert.match(tags(ten.report, 'INSET')[0], /10px to its card edge, floor 12px/);
  const fourteen = judge([run('The doors hold.', { fill: { color: 'rgb(28, 35, 41)', rect: box(86, 86, 300, 48), radius: 8, alpha: 1, image: false }, inset: 14, insetExempt: false })]);
  assert.deepEqual(fourteen.report, [], '14px inside its card is above the 12px start');
  const exempt = judge([
    run('Home', { selector: 'kbd.dp-kbd', fill: { color: 'rgb(28, 35, 41)', rect: box(98, 98, 60, 24), radius: 4, alpha: 1, image: false }, inset: 2, insetExempt: true }),
    run('Launch', { selector: 'span.pill', fill: { color: 'rgb(28, 35, 41)', rect: box(200, 200, 90, 32), radius: 16, alpha: 1, image: false }, inset: 2, insetExempt: true }),
    run('ALT', { selector: 'span.badge', fill: { color: 'rgb(28, 35, 41)', rect: box(300, 300, 40, 40), radius: 4, alpha: 1, image: false }, inset: 2, insetExempt: true }),
  ]);
  assert.deepEqual(exempt.report, [], 'a keycap, a pill and a short-label badge have no card edge to keep clear');
});

test('T4 same hue: amber text on an amber fill is a hard SAME HUE; on a dark fill nothing; grey on lamp is a report', () => {
  const amber = 'rgb(242, 185, 80)';
  const result = judge([
    run('Amber on amber', { color: amber, fill: { color: amber, rect: box(76, 76, 300, 40), radius: 8, alpha: 1, image: false }, inset: 24, insetExempt: false }),
    run('Amber on dark', { color: amber, fill: { color: 'rgb(28, 35, 41)', rect: box(76, 150, 300, 40), radius: 8, alpha: 1, image: false }, inset: 24, insetExempt: false }),
    run('Grey on lamp', { color: 'rgb(154, 154, 154)', fill: { color: amber, rect: box(76, 224, 300, 40), radius: 8, alpha: 1, image: false }, inset: 24, insetExempt: false }),
  ]);
  assert.equal(tags(result.hard, 'SAME HUE').length, 1, 'only the amber-on-amber pair is the same colour');
  assert.match(tags(result.hard, 'SAME HUE')[0], /"Amber on amber".*hue 3\d° on hue 3\d° fill/);
  assert.equal(tags(result.report, 'GREY ON LAMP').length, 1, 'grey text on the lamp band is reported, not failed');
  assert.equal(tags(result.report, 'SAME HUE').length, 0);
});

test('T5 clip and covered: overflow-cut text and text under a bar are hard lines', () => {
  const clipped = judge([run('This line keeps going and going past the box', {
    clipped: { kind: 'overflow', px: 181 },
    fill: { color: 'rgb(28, 35, 41)', rect: box(100, 100, 120, 40), radius: 4, alpha: 1, image: false },
    inset: 2, insetExempt: false,
  })]);
  assert.equal(tags(clipped.hard, 'CLIP').length, 1);
  assert.match(tags(clipped.hard, 'CLIP')[0], /181px cut by a panel that cannot scroll/);
  const covered = judge([run('Under the bar', { coveredBy: '#action-bar' })]);
  assert.equal(tags(covered.hard, 'COVERED').length, 1);
  assert.match(tags(covered.hard, 'COVERED')[0], /covered by #action-bar/);
});

test('T6 dev strings: each lead-ruled string is one DEV hard line; Pip, Spanner, Pippin and nullable are not', () => {
  const words = ['undefined', 'null', 'NaN', 'TODO', 'FIXME', 'lorem ipsum', '[object Object]', 'ui.pause.resume', 'wasp_mk2'];
  const clean = ['Pip', 'Spanner', 'Pippin', 'nullable', 'Shipyard', 'Docking clamp', 'Round 3', 'Wave 3'];
  const result = judge([...words, ...clean].map(t => run(t)));
  const dev = tags(result.hard, 'DEV');
  assert.equal(dev.length, words.length, `every ruled dev string is one DEV line, got ${dev.length}: ${dev.join(' | ')}`);
  for (const word of words) assert.ok(dev.some(l => l.includes(`"${word}"`)), `no DEV line for "${word}"`);
  for (const word of clean) assert.ok(!dev.some(l => l.includes(`"${word}"`)), `"${word}" is copy, not a dev string`);
});

test('T6 dev strings: the pattern table carries a reason for every ruled string', () => {
  assert.ok(DEV_STRINGS.length >= 8);
  for (const { pattern, why } of DEV_STRINGS) {
    assert.ok(pattern instanceof RegExp && why.length > 8, 'every dev string names its pattern and why it is a defect');
  }
  assert.ok(!DEV_STRINGS.some(({ pattern }) => /\bPip\b|\bSpanner\b/.test(pattern.source)),
    'Pip and Spanner are shipped crew characters (lead 22:15), not dev strings');
});

test('T6 wave and round: both words in one screen are one report line, either alone none', () => {
  const both = judge([], { screenText: 'Wave 3 — the Round begins' });
  assert.equal(tags(both.report, 'WAVE ROUND').length, 1);
  assert.equal(both.hard.length, 0, 'wave/round mixing is report-only (lead 22:15)');
  assert.equal(tags(judge([], { screenText: 'Wave 3' }).report, 'WAVE ROUND').length, 0);
  assert.equal(tags(judge([], { screenText: 'Round 2' }).report, 'WAVE ROUND').length, 0);
});

test('T6 screenText sweep: a dev string the collector floors skipped still fails through innerText', () => {
  const result = judge([run('All systems nominal')], { screenText: 'All systems nominal undefined' });
  assert.equal(tags(result.hard, 'DEV').length, 1);
  assert.match(tags(result.hard, 'DEV')[0], /\(screen text\)/);
});

test('T7 contrast: composited pixels under the floor report CONTRAST; a clear pair reports none', () => {
  const image = (ink) => {
    const png = new PNG({ width: 1280, height: 720 });
    const put = (x, y, v) => {
      const i = (y * 1280 + x) * 4;
      png.data[i] = v; png.data[i + 1] = v; png.data[i + 2] = v; png.data[i + 3] = 255;
    };
    for (let y = 0; y < 720; y++) for (let x = 0; x < 1280; x++) put(x, y, 20);
    // Glyph-like bars inside the run rect: Otsu needs both ink and field inside the rect.
    for (let y = 100; y < 120; y++) for (let x = 100; x < 180; x++) if (x % 4 < 2) put(x, y, ink);
    return png;
  };
  const dim = judge([run('Dim label', { color: 'rgb(120, 120, 120)', fontSize: 16 })], { png: image(120), viewport: { width: 1280, height: 720 } });
  assert.equal(tags(dim.report, 'CONTRAST').length, 1, 'about 4.2:1 on the pixels is under the 4.5 floor');
  assert.match(tags(dim.report, 'CONTRAST')[0], /:1 on the composited pixels, needs 4.5/);
  const clear = judge([run('Bright label', { color: 'rgb(255, 255, 255)', fontSize: 16 })], { png: image(255), viewport: { width: 1280, height: 720 } });
  assert.deepEqual(clear.report, [], 'about 18:1 on the pixels clears the floor');
});

test('T7 contrast: a null measure (too few pixels) is skipped, never failed', () => {
  const png = new PNG({ width: 8, height: 8 });
  const result = judge([run('Tiny', { box: box(2, 2, 2, 2), rects: [box(2, 2, 2, 2)] })], {
    png, viewport: { width: 1280, height: 720 },
  });
  assert.deepEqual(tags(result.report, 'CONTRAST'), [], 'a 2x2 rect on an 8x8 image measures nothing and is skipped');
});

test('T8 format: every line starts with two spaces and an uppercase tag and carries id, selector, numbers and the png', () => {
  const result = judge([
    run('This line keeps going', { selector: 'span.long', clipped: { kind: 'overflow', px: 40 } }),
    run('TODO later', { selector: 'p.note' }),
  ], { id: 'pause', viewport: { width: 1920, height: 1080 } });
  const lines = formatAudit(result);
  assert.ok(lines.length >= 3, `a header plus one line per defect, got ${lines.length}`);
  for (const text of lines) {
    assert.match(text, /^  [A-Z]/, `line starts with two spaces and an uppercase tag: ${JSON.stringify(text)}`);
    assert.doesNotMatch(text, /^    \[/, 'no line can be mistaken for a ui-contrast probe row');
    assert.ok(text.includes('pause@1920x1080'), `line carries the screen id and viewport: ${text}`);
    assert.ok(text.includes('.devshots/ui-bench/test.png'), `line carries the png path: ${text}`);
  }
  assert.ok(lines.some(l => l.includes('span.long')), 'defect lines carry the selector');
  assert.ok(lines[0].startsWith('  AUDIT  '), 'the block opens with a header line');
  const clean = formatAudit(judge([]));
  assert.equal(clean.length, 1);
  assert.match(clean[0], /^  AUDIT CLEAN/);
});

test('T9 exit rule: --audit folds hard lines into ok; without --audit only the finding count grows', () => {
  const result = judge([run('TODO later')]);
  assert.equal(result.hard.length, 1);
  const enforced = applyAuditToCell({ ok: true, findingCount: 2 }, result, { enforce: true });
  assert.equal(enforced.ok, false, 'a hard line under --audit fails the cell');
  assert.equal(enforced.findingCount, 3);
  const printed = applyAuditToCell({ ok: true, findingCount: 2 }, result, { enforce: false });
  assert.equal(printed.ok, true, 'without --audit the same lines never change ok');
  assert.equal(printed.findingCount, 3);
  const none = applyAuditToCell({ ok: true, findingCount: 0 }, judge([]), { enforce: true });
  assert.equal(none.ok, true, 'a clean audit leaves ok alone');
});

test('T9 exit rule: a report-only screen never fails the cell, even enforced', () => {
  const result = judge([run('The doors hold.', { inset: 4, insetExempt: false, fill: { color: 'rgb(28, 35, 41)', rect: box(90, 90, 300, 40), radius: 8, alpha: 1, image: false } })]);
  assert.ok(result.report.length >= 1 && result.hard.length === 0);
  assert.equal(applyAuditToCell({ ok: true, findingCount: 0 }, result, { enforce: true }).ok, true);
});

// ---- collector rows (real Chromium, synthetic page, no server and no game) ----------------------

const BASE_CSS = `* { margin: 0; }
  body { margin: 0; background: #101418; font: 16px/1.4 sans-serif; }
  #screens { position: absolute; inset: 0; }
  .card { position: absolute; background: #1c2329; color: #e8e2d4; padding: 24px; }`;

async function collect(html, { barSelectors = ['#action-bar', '.sx-dock'], viewport = { width: 1280, height: 720 } } = {}) {
  const context = await browser.newContext({ viewport });
  try {
    const page = await context.newPage();
    await page.setContent(html);
    await page.addScriptTag({ content: controlsSource });
    return await page.evaluate((bars) => ({
      audit: collectAuditText(document, { barSelectors: bars }),
      screenText: screenTextForAudit(document),
    }), barSelectors);
  } finally {
    await context.close().catch(() => {});
  }
}

const collected = (html, options) => collect(html, options).then(({ audit, screenText }) => ({ records: audit.records, screenText, usedColors: audit.usedColors, tokenColors: audit.tokenColors }));
const judgeHtml = (html, options, extra = {}) => collected(html, options).then((data) => judgeAudit({
  id: 'test', viewport: { width: 1280, height: 720 }, png: null, file: '.devshots/ui-bench/test.png', ...data, ...extra,
}));

test('T1 collector: a card with 24px padding and readable type is accused of nothing', { skip: chromiumWhy }, async () => {
  const html = `<style>${BASE_CSS}</style><div id="screens"><div data-screen="test">
    <div class="card" style="left:100px; top:100px; width:420px"><h2>Ready</h2><p>The hangar doors hold.</p></div>
  </div></div>`;
  const { records, ...data } = await collected(html);
  const result = judgeAudit({ id: 'test', viewport: { width: 1280, height: 720 }, png: null, file: '.devshots/ui-bench/test.png', records, ...data });
  assert.deepEqual(result.hard, [], 'a good panel is not accused');
  assert.deepEqual(result.report, [], 'and it produces nothing to read');
  assert.ok(records.length >= 2, `both runs collected, got ${records.length}`);
});

test('T2 collector: a heading touching its card edge is one INSET with distance 0, never a failure', { skip: chromiumWhy }, async () => {
  const result = await judgeHtml(`<style>${BASE_CSS} .tight { padding: 0; }</style><div id="screens"><div data-screen="test">
    <div class="card tight" style="left:100px; top:100px; width:420px"><h2>Ready</h2></div>
  </div></div>`);
  assert.equal(result.hard.length, 0, 'an inset is a report, never a failure');
  assert.equal(tags(result.report, 'INSET').length, 1);
  assert.match(tags(result.report, 'INSET')[0], /"Ready".*0px/);
});

test('T3 collector: 10px inside a card reports INSET 10; 14px does not; kbd, pill and badge are exempt', { skip: chromiumWhy }, async () => {
  const result = await judgeHtml(`<style>${BASE_CSS}
    .card { padding: 10px; } .roomy { padding: 14px; }
    .pill { position: absolute; left: 200px; top: 200px; background: #1c2329; color: #e8e2d4; border-radius: 999px; padding: 4px 12px; line-height: 24px; }
    kbd { background: #1c2329; color: #e8e2d4; padding: 2px; }
    .badge { position: absolute; left: 300px; top: 300px; height: 40px; display: inline-flex; align-items: center; background: #1c2329; color: #e8e2d4; padding: 2px; }
  </style><div id="screens"><div data-screen="test">
    <div class="card" style="left:100px; top:100px; width:300px"><p>The doors hold.</p></div>
    <div class="card roomy" style="left:500px; top:100px; width:300px"><p>The doors hold.</p></div>
    <kbd style="position:absolute; left:100px; top:400px">Home</kbd>
    <span class="pill">Launch</span>
    <span class="badge">ALT</span>
  </div></div>`);
  const insets = tags(result.report, 'INSET');
  assert.equal(insets.length, 1, `only the 10px card is too close to its edge, got: ${insets.join(' | ')}`);
  assert.match(insets[0], /10px to its card edge/);
  assert.match(insets[0], /p in \[data-screen=test\]|\.card/);
  assert.equal(result.hard.length, 0);
});

test('T4 collector: amber on amber is one SAME HUE hard line; amber on dark nothing; grey on lamp one report', { skip: chromiumWhy }, async () => {
  const amber = 'rgb(242, 185, 80)';
  const result = await judgeHtml(`<style>${BASE_CSS}
    .card { padding: 16px; width: 300px; }
    .a { background: ${amber}; color: ${amber}; }
    .b { color: ${amber}; }
    .c { background: ${amber}; color: rgb(154, 154, 154); }
  </style><div id="screens"><div data-screen="test">
    <div class="card a" style="left:100px; top:100px"><p>Amber on amber</p></div>
    <div class="card b" style="left:100px; top:200px"><p>Amber on dark</p></div>
    <div class="card c" style="left:100px; top:300px"><p>Grey on lamp</p></div>
  </div></div>`);
  assert.equal(tags(result.hard, 'SAME HUE').length, 1, `one hard same-hue line, got: ${tags(result.hard, 'SAME HUE').join(' | ')}`);
  assert.match(tags(result.hard, 'SAME HUE')[0], /"Amber on amber"/);
  assert.equal(tags(result.report, 'GREY ON LAMP').length, 1, 'grey on the lamp band is a report, not a hard line');
  assert.equal(tags(result.report, 'SAME HUE').length, 0, 'the dark card is not accused');
});

test('T5 collector: text cut by an overflow:hidden panel is CLIP; text under the action bar is COVERED; bar text is neither', { skip: chromiumWhy }, async () => {
  const result = await judgeHtml(`<style>${BASE_CSS}
    .clip { position: absolute; left: 100px; top: 100px; width: 120px; height: 40px; overflow: hidden; background: #1c2329; color: #e8e2d4; }
    .long { white-space: nowrap; }
    .under { position: absolute; left: 200px; bottom: 10px; color: #e8e2d4; }
    #action-bar { position: fixed; left: 0; right: 0; bottom: 0; height: 60px; background: #262c33; color: #e8e2d4; padding: 12px 24px; }
  </style><div id="screens"><div data-screen="test">
    <div class="clip"><span class="long">This line keeps going and going past the box</span></div>
    <p class="under">Under the bar</p>
  </div></div><div id="hud"></div><div id="action-bar"><span>Bar label</span></div>`);
  assert.equal(tags(result.hard, 'CLIP').length, 1, `one cut line, got: ${tags(result.hard, 'CLIP').join(' | ')}`);
  assert.match(tags(result.hard, 'CLIP')[0], /"This line keeps going/);
  assert.equal(tags(result.hard, 'COVERED').length, 1, `one covered line, got: ${tags(result.hard, 'COVERED').join(' | ')}`);
  assert.match(tags(result.hard, 'COVERED')[0], /"Under the bar".*#action-bar/);
  assert.ok(!result.hard.some(l => l.includes('Bar label')), 'the bar owns its own labels: they are not covered by themselves');
});

test('T5 collector: text beside a bar is not covered, and the dock bar covers too', { skip: chromiumWhy }, async () => {
  const result = await judgeHtml(`<style>${BASE_CSS}
    .high { position: absolute; left: 200px; bottom: 120px; color: #e8e2d4; }
    .docktext { position: absolute; left: 200px; bottom: 10px; color: #e8e2d4; }
    .sx-dock { position: fixed; left: 0; right: 0; bottom: 0; height: 60px; background: #262c33; }
  </style><div id="screens"><div data-screen="test">
    <p class="high">Clear of the dock</p>
    <p class="docktext">Under the dock</p>
  </div></div><div id="hud"></div><div class="sx-dock"><span>Dock label</span></div>`);
  assert.equal(tags(result.hard, 'COVERED').length, 1);
  assert.match(tags(result.hard, 'COVERED')[0], /"Under the dock".*\.sx-dock/);
  assert.ok(!result.hard.some(l => l.includes('Clear of the dock')), 'text above the bar is not covered');
});

test('T6 collector: dev strings found in the page are DEV hard lines naming their selector', { skip: chromiumWhy }, async () => {
  const result = await judgeHtml(`<style>${BASE_CSS} .card { padding: 8px; width: 400px; }</style><div id="screens"><div data-screen="devstrings">
    <div class="card" style="left:100px; top:100px"><p>undefined</p><p>null</p><p>NaN</p><p>TODO fix the latch</p></div>
    <div class="card" style="left:600px; top:100px"><p>Spanner is on watch</p><p>Pip inspects the hull</p></div>
  </div></div>`);
  const dev = tags(result.hard, 'DEV');
  for (const word of ['undefined', 'null', 'NaN', 'TODO']) assert.ok(dev.some(l => l.includes(`"${word}`)), `no DEV line for ${word}: ${dev.join(' | ')}`);
  assert.ok(!dev.some(l => l.includes('Spanner') || l.includes('Pip')), 'the crew is copy, not dev strings (lead 22:15)');
  assert.ok(dev.every(l => l.includes('[data-screen=devstrings]')), 'DEV lines name the screen they came from');
});

test('collector palette: used colours land in the tally and --dp tokens are the palette to judge them by', { skip: chromiumWhy }, async () => {
  const { audit } = await collect(`<style>${BASE_CSS}
    :root { --dp-test-ink: #e8e2d4; }
    .card { left: 100px; top: 100px; width: 300px; }
  </style><div id="screens"><div data-screen="test"><div class="card"><p>The doors hold.</p></div></div></div>`);
  assert.ok(audit.usedColors.some(({ color }) => color === 'rgb(232, 226, 224)' || color === 'rgb(232, 226, 212)'),
    `the run's text colour is tallied, got ${JSON.stringify(audit.usedColors)}`);
  assert.ok(audit.usedColors.some(({ color, uses }) => color === 'rgb(28, 35, 41)' && uses >= 1), 'the card fill is tallied');
  assert.ok(audit.tokenColors.length >= 1, `declared --dp-* colours resolve through the probe, got ${JSON.stringify(audit.tokenColors)}`);
});
