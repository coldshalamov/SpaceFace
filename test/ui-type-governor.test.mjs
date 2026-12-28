// The type governor (src/ui/orrery/typeGovernor.js) applies one voice to every label a sheet forces
// into UPPERCASE on the 2D screens: the words as written (sentence case), untracked; normal width
// instead of poster width; the reading face for running text. These tests pin the rules and the two
// properties that make the governor safe to run on any screen: it only ever narrows or calms type, it
// rewrites no text, and it leaves text no sheet uppercases alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { governType, governTree, installTypeGovernor, TYPE_GOVERNOR } from '../src/ui/orrery/typeGovernor.js';

const label = (over = {}) => ({ fontSize: 12, letterSpacingPx: 0, words: 2, chars: 12, wdth: 100, weight: 650, variation: '', ...over });
const asWritten = (patch) => { assert.equal(patch['text-transform'], 'none'); assert.equal(patch['letter-spacing'], '0'); };

test('a 12px label tracked at .24em reads as written: the capitals and the tracking come off together', () => {
  const patch = governType(label({ letterSpacingPx: 12 * 0.24 }));
  asWritten(patch);
  assert.equal(patch['font-family'], undefined, 'a short label keeps its face');
});

test('a title forced into capitals keeps its face and width and reads as written, untracked', () => {
  for (const fontSize of [28, 56]) {
    const patch = governType(label({ fontSize, wdth: 125, letterSpacingPx: fontSize * 0.2 }));
    asWritten(patch);
    assert.equal(patch['font-variation-settings'], undefined, `${fontSize}px: display sizes keep their width`);
    assert.equal(patch['font-stretch'], undefined);
  }
});

test('the case rule is the whole patch for a label already narrow and at normal width', () => {
  const patch = governType(label({ letterSpacingPx: 12 * 0.0 }));
  assert.deepEqual(Object.keys(patch).sort(), ['letter-spacing', 'text-transform']);
});

test('a poster-width label (wdth 112+) is set at normal width and keeps its weight', () => {
  const patch = governType(label({ wdth: 125, weight: 800, letterSpacingPx: 12 * 0.06 }));
  assert.equal(patch['font-stretch'], '100%');
  assert.match(patch['font-variation-settings'], /"wdth" 100, "wght" 800/); // weight within the 800 cap is kept
});

test('an interactive label keeps its own width and weight (its hover/selected state changes them)', () => {
  const patch = governType(label({ wdth: 125, weight: 900, interactive: true, letterSpacingPx: 12 * 0.2 }));
  assert.equal(patch['letter-spacing'], '0');
  assert.equal(patch['font-variation-settings'], undefined);
  assert.equal(patch['font-stretch'], undefined);
});

test('a static label at wght 900 keeps most of its weight (cap is 800)', () => {
  const patch = governType(label({ wdth: 125, weight: 900, letterSpacingPx: 12 * 0.06 }));
  assert.match(patch['font-variation-settings'], /"wght" 800/);
});

test('running text in capitals is set as written in the reading face, untracked, at least 13px', () => {
  const patch = governType(label({ words: 8, chars: 43, letterSpacingPx: 12 * 0.2 }));
  asWritten(patch);
  assert.match(patch['font-family'], /Instrument Sans/);
  assert.equal(patch['font-size'], '13px');
});

test('a label chain joined by separators keeps its face, however long: the case rule only', () => {
  const patch = governType(label({ words: 8, chars: 41, chain: true, letterSpacingPx: 12 * 0.2 }));
  asWritten(patch);
  assert.equal(patch['font-family'], undefined);
});

test('a short label is never set in the reading face', () => {
  const patch = governType(label({ words: 3, chars: 17, letterSpacingPx: 12 * 0.2 }));
  assert.equal(patch['font-family'], undefined);
});

test('the governor never widens: every declared tracking is zero', () => {
  for (const fs of [12, 13, 16, 18, 24, 28, 40, 80]) {
    for (const em of [0.1, 0.14, 0.2, 0.3]) {
      const patch = governType(label({ fontSize: fs, letterSpacingPx: fs * em }));
      assert.ok(patch, `${fs}px at ${em}em must be governed`);
      assert.equal(parseFloat(patch['letter-spacing']), 0, `${fs}px: tracking must come off, never widen`);
    }
  }
});

// A minimal DOM double: just enough surface for governTree (computed style, tree walking, inline style).
function fakeEl({ text, style, tag = 'SPAN', children = [], svg = false }) {
  const inline = new Map();
  const el = {
    nodeType: 1, tagName: tag, namespaceURI: svg ? 'http://www.w3.org/2000/svg' : 'http://www.w3.org/1999/xhtml', dataset: {},
    childNodes: [...(text ? [{ nodeType: 3, nodeValue: text }] : []), ...children], children,
    style: { setProperty: (k, v, p) => inline.set(k, `${v}${p ? ' !' + p : ''}`) }, inline, computed: style,
  };
  return el;
}

test('governTree writes important inline declarations only on measured uppercase text', () => {
  const caps = fakeEl({ text: 'MADE BY', style: { textTransform: 'uppercase', fontSize: '12px', letterSpacing: '3.36px', fontVariationSettings: '"wdth" 125, "wght" 900', fontStretch: '125%', fontWeight: '900' } });
  const plain = fakeEl({ text: 'Archivo', style: { textTransform: 'none', fontSize: '16px', letterSpacing: '0px', fontVariationSettings: 'normal', fontStretch: '100%', fontWeight: '500' } });
  const glyph = fakeEl({ text: 'MASS', tag: 'text', svg: true, style: { textTransform: 'uppercase', fontSize: '12px', letterSpacing: '4px', fontVariationSettings: 'normal', fontStretch: '100%', fontWeight: '650' } });
  const root = fakeEl({ tag: 'DIV', children: [caps, plain, glyph] });
  const all = [root, caps, plain, glyph];
  root.ownerDocument = { createTreeWalker: (start, _what, filter) => {
    const list = all.slice(all.indexOf(start) + 1).filter((n) => filter.acceptNode(n) === 1);
    let i = -1; return { nextNode: () => list[++i] || null };
  } };
  const win = { getComputedStyle: (el) => el.computed || { textTransform: 'none', fontSize: '16px', letterSpacing: '0px', fontVariationSettings: 'normal', fontStretch: '100%', fontWeight: '400' } };
  const changed = governTree(root, win);
  assert.equal(changed, 1);
  assert.match(caps.inline.get('letter-spacing'), /^0 !important$/);
  assert.match(caps.inline.get('text-transform'), /^none !important$/);
  assert.equal(plain.inline.size, 0, 'mixed-case text is not touched');
  assert.equal(glyph.inline.size, 0, 'SVG text is not touched');
  // idempotent: a second pass over the same tree finds nothing left to do
  assert.equal(governTree(root, win), 0);
});

test('installTypeGovernor is a no-op without a document or MutationObserver', () => {
  assert.doesNotThrow(() => installTypeGovernor(null));
  assert.doesNotThrow(() => installTypeGovernor({ defaultView: {} }));
});

test('a compact sentence and an interactive label read only the style inputs needed for their rules', () => {
  const doc = { createTreeWalker: () => ({ nextNode: () => null }) };
  function apply(text) {
    const el = fakeEl({ text });
    el.ownerDocument = doc;
    el.closest = () => el;
    const computed = {
      textTransform: 'uppercase', fontFamily: 'Archivo', fontSize: '12px',
      get fontVariationSettings() {
        assert.equal(text, 'Open', 'running text already has a replacement face');
        return '"wdth" 120';
      },
      get fontStretch() { assert.fail('the width axis is explicit'); },
      get fontWeight() { assert.fail('interactive states keep their own weight'); },
      get letterSpacing() { assert.fail('tracking is always cleared'); },
    };
    governTree(el, { getComputedStyle: () => computed });
    return el.inline;
  }
  const sentence = apply('Hold the button to recall the tether');
  assert.equal(sentence.get('font-size'), '13px !important');
  assert.match(sentence.get('font-family'), /Instrument Sans/);
  const button = apply('Open');
  assert.equal(button.get('text-transform'), 'none !important');
  assert.equal(button.has('font-variation-settings'), false);
});
