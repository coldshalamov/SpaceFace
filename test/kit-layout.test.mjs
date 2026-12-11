// kit layout primitives (src/ui/kit/layout.js, styles/kit.css): stack/row/grid/panel cannot
// overflow their parent, reserve the HUD insets frameInsets publishes, and size by rem × the
// UI-scale setting. The mini DOM has no layout engine, so the no-overflow guarantee is read from
// the stylesheet construction (as test/kit-card.test.mjs does for card) and modelled at the two
// named widths; the DOM facts are driven through the real builders and the real inset writer.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { stack, row, grid, panel, clampText, applyHudInsets, Stack } from '../src/ui/kit/index.js';
import { setFrameInsets, getFrameInsets } from '../src/core/frameInsets.js';
import { installDom } from './helpers/mini-dom.mjs';

const css = readFileSync(new URL('../styles/kit.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

function rule(selector) {
  const out = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(css))) {
    if (m[1].split(',').map((s) => s.trim()).includes(selector)) out.push(m[2]);
  }
  return out.join(';');
}
function decl(selector, prop) {
  const hit = [...rule(selector).matchAll(new RegExp(`(?:^|[;\\s])${prop}\\s*:\\s*([^;]+)`, 'g'))].pop();
  return hit ? hit[1].trim() : null;
}

test('builders nest through the live route: data attributes, insets from frameInsets, clamp full-text path', () => {
  const dom = installDom();
  const before = { ...getFrameInsets() };
  try {
    // The real writer hudAvoidRects publishes through.
    setFrameInsets({ top: 0.05, bottom: 0.2, left: 0.1, right: 0.05 });
    const doc = dom.document;
    const leaf = (text) => { const s = doc.createElement('span'); s.textContent = text; return s; };
    const tree = panel([
      stack([
        row([leaf('Buy ore'), clampText('A very long commodity name that would truncate at phone width', { lines: 2 })], { gap: 'sm' }),
        grid([leaf('one'), leaf('two'), leaf('three'), leaf('four'), leaf('five'), leaf('six')], { minColumn: 16 }),
        'plain string child',
      ], { scroll: true, gap: 'lg' }),
    ]);
    assert.equal(tree.getAttribute('data-k-layout'), 'panel', 'the root panel carries its kind');
    const bodies = tree.querySelectorAll('[data-k-layout]');
    assert.deepEqual(bodies.map((n) => n.getAttribute('data-k-layout')), ['stack', 'row', 'grid']);
    assert.equal(tree.getAttribute('data-k-gap'), 'md');
    assert.equal(tree.querySelector('[data-k-layout="stack"]').getAttribute('data-k-scroll'), '');
    assert.equal(tree.querySelector('[data-k-layout="row"]').getAttribute('data-k-gap'), 'sm');
    assert.equal(tree.querySelector('[data-k-layout="grid"]').style['--k-grid-min'], 'calc(16rem * var(--ui-scale, 1))');
    // Every primitive carries the insets the live frameInsets record publishes.
    for (const kind of ['panel', 'stack', 'row', 'grid']) {
      const n = kind === 'panel' ? tree : tree.querySelector(`[data-k-layout="${kind}"]`);
      assert.equal(n.style['--k-hud-bottom'], '20dvh', `${kind} bottom inset from frameInsets`);
      assert.equal(n.style['--k-hud-top'], '5dvh', `${kind} top inset`);
      assert.equal(n.style['--k-hud-left'], '10vw', `${kind} left inset`);
      assert.equal(n.style['--k-hud-right'], '5vw', `${kind} right inset`);
    }
    // Re-applying after the HUD settles rewrites the same root.
    setFrameInsets({ top: 0, bottom: 0, left: 0, right: 0 });
    applyHudInsets(tree);
    assert.equal(tree.style['--k-hud-bottom'], '0dvh');
    // Clamped text: ellipsis class, hover title, focus stop, line count carried.
    const clamped = tree.querySelector('.k-clamp');
    assert.match(clamped.textContent, /very long commodity name/);
    assert.equal(clamped.title, clamped.textContent, 'hover shows the full text');
    assert.equal(clamped.tabIndex, 0, 'focus is the second full-text path');
    assert.equal(clamped.getAttribute('data-k-clamp'), '2');
    assert.equal(clamped.style['--k-clamp-lines'], '2');
    // The capitalized brief names are the same factories.
    assert.equal(Stack, stack);
    // Invalid construction is refused, not silently laid out wrong.
    assert.throws(() => stack([], { gap: 'huge' }), RangeError);
    assert.throws(() => grid([], { minColumn: 0 }), RangeError);
    assert.throws(() => grid([], { minColumn: Number.NaN }), RangeError);
    assert.throws(() => clampText('x', { lines: 0 }), RangeError);
  } finally {
    setFrameInsets(before);
    dom.restore();
  }
});

test('the stylesheet bounds every primitive by construction: shrinkable children, wrap or scroll, no fixed positions', () => {
  assert.equal(decl('[data-k-layout]', 'box-sizing'), 'border-box');
  assert.equal(decl('[data-k-layout]', 'min-width'), '0');
  assert.equal(decl('[data-k-layout]', 'max-width'), '100%');
  assert.equal(decl('[data-k-layout]', 'max-height'), '100%');
  assert.equal(decl('[data-k-layout] > *', 'min-width'), '0', 'a child shrinks below its content instead of pushing its parent wider');
  assert.equal(decl('[data-k-layout] > *', 'max-width'), '100%');
  assert.match(decl('[data-k-layout="row"]', 'flex-wrap'), /^wrap$/, 'row wraps instead of exceeding its parent');
  const tracks = decl('[data-k-layout="grid"]', 'grid-template-columns');
  assert.match(tracks, /repeat\(auto-fit, minmax\(min\(100%,/, 'grid tracks wrap and a track is never wider than the grid');
  const fallback = /calc\(([\d.]+)rem \* var\(--ui-scale/.exec(tracks);
  assert.ok(fallback, 'grid minimum track is rem × the UI-scale setting');
  assert.equal(Number(fallback[1]), 14, 'the default minimum track matches the builder default');
  assert.match(decl('[data-k-layout="panel"]', 'overflow'), /^auto$/, 'panel scrolls instead of spilling');
  assert.match(decl('[data-k-layout][data-k-scroll]', 'overflow-y'), /^auto$/, 'a scrolling stack scrolls');
  assert.match(decl('[data-k-layout="panel"]', 'padding-bottom'), /var\(--k-hud-bottom[,)]/, 'panel spends the bottom HUD inset');
  assert.match(decl('[data-k-layout="panel"]', 'padding-left'), /var\(--k-hud-left[,)]/, 'panel spends the left HUD inset');
  for (const gap of ['sm', 'md', 'lg']) {
    assert.match(decl(':root', `--k-lay-gap-${gap}`), /rem \* var\(--ui-scale, 1\)/, `gap ${gap} is rem × UI-scale`);
  }
  // Nothing in the layout block positions content: no absolute/fixed placement, no pixel widths.
  const layoutRules = ['[data-k-layout]', '[data-k-layout] > *', '[data-k-layout="stack"]', '[data-k-layout="row"]',
    '[data-k-layout="grid"]', '[data-k-layout="panel"]', '[data-k-layout][data-k-scroll]', '.k-clamp']
    .map(rule).join(';');
  assert.doesNotMatch(layoutRules, /position\s*:/, 'no fixed pixel positioning for content');
  assert.doesNotMatch(layoutRules, /(?:^|[;\s])(?:min-|max-)?width\s*:\s*\d+px/, 'no fixed pixel widths');
  // Clamp: ellipsis by construction, focus expands to the full text.
  assert.match(decl('.k-clamp', 'text-overflow'), /^ellipsis$/);
  assert.match(decl('.k-clamp', '-webkit-line-clamp'), /var\(--k-clamp-lines[,)]/);
  assert.match(decl('.k-clamp:focus', '-webkit-line-clamp'), /^unset$/, 'focus is a full-text path');
});

test('modelled at 1280x720 and a 360-wide phone, nested primitives never exceed their parent', () => {
  // The mini DOM cannot lay out, so model the exact CSS construction with the token values the
  // stylesheet declares: 1rem = 16px at UI-scale 1, gap md = 1rem, grid minimum track = 14rem
  // (capped by min(100%, …) per the rule asserted above), children shrinkable to 0.
  const rem = 16;
  const gapPx = 1 * rem;
  const minTrack = 14 * rem;
  const columnsAt = (width) => {
    const track = Math.min(width, minTrack);
    return Math.max(1, Math.floor((width + gapPx) / (track + gapPx)));
  };
  for (const width of [1280, 360]) {
    const cols = columnsAt(width);
    const trackWidth = (width - (cols - 1) * gapPx) / cols;
    assert.ok(trackWidth <= width, `at ${width}px a ${cols}-column grid track (${trackWidth}px) fits its parent`);
    assert.ok(trackWidth >= Math.min(width, minTrack) - 1, `at ${width}px tracks keep the declared minimum (${Math.min(width, minTrack)}px)`);
  }
  assert.equal(columnsAt(360), 1, 'a 360-wide phone gets one column, not squeezed columns');
  assert.ok(columnsAt(1280) >= 4, 'a 1280-wide frame gets a real multi-column grid');
});
