// kit.card / kit.pill (src/ui/kit/card.js, styles/kit.css): the factory owns the padding, selected moves
// the edge and not the text, a button card is a 44 px target, dispose detaches. The mini DOM has no
// style engine, so the CSS facts are read from the stylesheet text and the sheet that declares the tokens.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { card, pill } from '../src/ui/kit/index.js';
import { installDom } from './helpers/mini-dom.mjs';

const css = readFileSync(new URL('../styles/kit.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const tokens = readFileSync(new URL('../styles/deckplate.generated.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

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
/** Resolve var(--x) against the deckplate sheet to a px number at scale 1. */
function px(value) {
  const v = /^var\((--[\w-]+)\)$/.exec(value || '');
  if (!v) return Number.parseFloat(value);
  const def = new RegExp(`${v[1]}:\\s*([^;]+);`).exec(tokens);
  assert.ok(def, `${v[1]} is defined in deckplate.generated.css`);
  const inner = /calc\((\d+)px \* var\(--dp-s\)\)/.exec(def[1]);
  return inner ? Number(inner[1]) : px(def[1].trim());
}

test('a card pads 16 on every side, a compact one 12, from the tokens', () => {
  const pad = decl('.k-card', 'padding');
  assert.equal(px(pad), 16, 'a plain card pads one token value on every side');
  assert.equal(px(decl('.k-card--compact', 'padding')), 12);
  assert.equal(pad.trim().split(/\s+/).length, 1, 'one value: all four sides');
  assert.equal(px(decl('.k-card--media .k-card__text', 'padding')), 16, 'a media card keeps 16 for its text');
});

test('selected changes the edge and tint only; text colours are untouched and from the three tones', () => {
  const selected = `${rule('.k-card--selected')};${rule('.k-card.is-selected')}`;
  assert.doesNotMatch(selected.replace(/border-color|background-color/g, ''), /(^|[;\s])color\s*:/, 'selected sets no text colour');
  assert.match(selected, /--dp-lamp-edge/);
  assert.match(selected, /--dp-lamp-tint/);
  for (const part of ['.k-card__head', '.k-card__body', '.k-card__foot']) {
    assert.match(decl(part, 'color'), /^var\(--dp-text-[123]\)$/, `${part} uses a text tone`);
  }
  assert.match(decl('.k-card', 'color'), /^var\(--dp-text-1\)$/);
  const dom = installDom();
  try {
    const plain = card({ variant: 'plain', onPick() {} });
    const picked = card({ variant: 'selected', selected: true, onPick() {} });
    for (const c of [plain, picked]) c.update({ head: 'h', body: 'b', foot: 'f' });
    assert.equal(picked.root.classList.contains('is-selected'), true);
    assert.equal(plain.root.classList.contains('is-selected'), false);
    assert.equal(picked.body.className, plain.body.className, 'the text regions carry the same classes selected or not');
  } finally { dom.restore(); }
});

test('a card that is a button is at least 44 px tall; a plain card is not a button', () => {
  const dom = installDom();
  try {
    const btn = card({ onPick() {} });
    assert.equal(btn.root.tagName, 'BUTTON');
    assert.ok(btn.root.classList.contains('k-card--button'));
    assert.ok(px(decl('.k-card--button', 'min-height')) >= 44);
    const box = card({});
    assert.equal(box.root.tagName, 'DIV');
    assert.equal(box.root.classList.contains('k-card--button'), false);
  } finally { dom.restore(); }
});

test('update writes only what changed, and the pick fires until dispose detaches it', () => {
  const dom = installDom();
  try {
    const doc = dom.document;
    const live = new Set();
    const wrap = (tag) => {
      const n = doc.createElement(tag);
      const add = n.addEventListener.bind(n);
      n.addEventListener = (type, fn) => { live.add(fn); add(type, fn); };
      n.removeEventListener = (type, fn) => { live.delete(fn); n.listeners[type] = (n.listeners[type] || []).filter((f) => f !== fn); };
      return n;
    };
    const fake = { createElement: wrap };
    let picks = 0;
    const c = card({ onPick: () => { picks += 1; }, doc: fake });
    c.update({ body: 'one', label: 'L' });
    const first = c.body.firstChild;
    c.update({ body: 'one', label: 'L' });
    assert.equal(c.body.firstChild, first, 'the same value does not rewrite the node');
    c.update({ body: 'two' });
    assert.equal(c.body.textContent, 'two');
    for (const fn of c.root.listeners.click) fn({});
    assert.equal(picks, 1);
    c.update({ disabled: true });
    for (const fn of c.root.listeners.click) fn({});
    assert.equal(picks, 1, 'a disabled card does not pick');
    assert.equal(live.size, 1);
    c.dispose();
    assert.equal(live.size, 0, 'dispose detaches the listener');
    assert.equal((c.root.listeners.click || []).length, 0);
  } finally { dom.restore(); }
});

test('a pill pads 12 inline and 8 block from the scale; lamp text only on the money tone', () => {
  const [block, inline] = decl('.k-pill', 'padding').split(/\s+/).map(px);
  assert.equal(inline, 12);
  assert.ok(block >= 6 && block <= 8);
  assert.match(decl('.k-pill--money', 'color'), /--dp-lamp-text/);
  assert.doesNotMatch(`${rule('.k-pill--plain')}${rule('.k-pill--quiet')}${rule('.k-pill')}`, /lamp/);
  const dom = installDom();
  try {
    const p = pill({ label: '64 Scrap', tone: 'money' });
    assert.equal(p.root.textContent, '64 Scrap');
    assert.ok(p.root.classList.contains('k-pill--money'));
    p.update({ label: '' });
    assert.equal(p.root.hidden, true);
  } finally { dom.restore(); }
});
